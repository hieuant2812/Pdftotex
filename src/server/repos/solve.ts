import {
  type CatalogLine, SOLVE_BATCH_SIZE, SOLVE_PROMPT_VERSION, type SolveItem, parseSolveOutput, readAnswer, solvePrompt,
} from "@/lib/solve-prompt";
import { type Issue, type QKind, parseTrondethi, serializeQuestion } from "@/lib/trondethi";
import type { Tx } from "../db";
import { type MathCheckResult, runMathChecks } from "../math/check";
import { writeAudit } from "./audit";

const KIND_OF: Record<string, QKind> = { multiple_choice: "TN", true_false: "DS", short_answer: "TLN" };

export interface SolveTarget {
  id: string;
  public_id: string;
  code: string | null;
  kind: QKind;
  latex_source: string;
  correct_answer: string | null;
  answer_source: string | null;
  grade: number | null;
}

/**
 * Câu cần giải của một đề. Mặc định chỉ lấy câu chưa có lời giải AI ở phiên bản hiện tại
 * (để không tốn lượt miễn phí giải lại); force = giải lại tất cả câu được chọn.
 */
export async function loadSolveTargets(tx: Tx, examId: string, opts: { questionIds?: string[] | null; force?: boolean } = {}) {
  const { rows } = await tx.query<SolveTarget & { question_type: string }>(
    `SELECT q.id, q.public_id, q.code, q.question_type, q.latex_source, q.correct_answer, q.answer_source, COALESCE(q.grade, e.grade) AS grade
       FROM questions q JOIN exams e ON e.id = q.source_exam_id
       LEFT JOIN exam_pages p ON p.id = q.source_page_id
      WHERE q.source_exam_id = $1 AND q.deleted_at IS NULL AND q.parent_id IS NULL AND q.latex_source IS NOT NULL
        AND q.question_type IN ('multiple_choice', 'true_false', 'short_answer')
        AND ($2::uuid[] IS NULL OR q.id = ANY($2))
        AND ($3 OR NOT EXISTS (SELECT 1 FROM question_solutions s WHERE s.question_id = q.id AND s.source = 'ai'
                                  AND (s.verification->>'version')::int = q.current_version))
      ORDER BY p.page_number NULLS LAST, q.sort_index NULLS LAST, q.created_at`,
    [examId, opts.questionIds?.length ? opts.questionIds : null, opts.force ?? false],
  );
  return rows.map(({ question_type, ...r }) => ({ ...r, kind: KIND_OF[question_type] })) as SolveTarget[];
}

/** Danh mục dạng cho lời nhắc: dạng hệ thống + dạng giáo viên tự thêm, theo lớp của đề. */
export async function loadCatalog(tx: Tx, ownerId: string, grade: number | null): Promise<CatalogLine[]> {
  const { rows } = await tx.query<CatalogLine>(
    `SELECT dkey, name FROM math_problem_types
      WHERE is_active AND subject = 'Toán' AND (owner_id IS NULL OR owner_id = $1) AND ($2::int IS NULL OR grade = $2)
      ORDER BY grade, chapter_no, lesson_no, type_no`,
    [ownerId, grade],
  );
  return rows;
}

/** Mã đưa cho model: bỏ lời giải cũ và khóa nội bộ để model tự giải độc lập, id = mã công khai cố định. */
export function promptLatex(t: SolveTarget) {
  const q = parseTrondethi(t.latex_source, "extract").questions[0];
  if (!q) return null;
  return serializeQuestion({ kind: q.kind, id: t.public_id, stem: q.stem, options: q.options, items: q.items.map((i) => ({ ...i, value: null })), answer: null }, "extract");
}

export function buildSolvePrompts(targets: SolveTarget[], catalog: CatalogLine[], grade: number | null, batchSize = SOLVE_BATCH_SIZE) {
  const batches: { ids: string[]; prompt: string }[] = [];
  for (let i = 0; i < targets.length; i += batchSize) {
    const part = targets.slice(i, i + batchSize).flatMap((t) => {
      const latex = promptLatex(t);
      return latex ? [{ id: t.public_id, kind: t.kind, latex, qid: t.id }] : [];
    });
    if (part.length) batches.push({ ids: part.map((p) => p.qid), prompt: solvePrompt({ grade, questions: part, catalog }) });
  }
  return batches;
}

// ---------------------------------------------------------------------------------------------
// Kiểm tra đáp án AI bằng SymPy (chạy NGOÀI giao dịch DB vì có thể mất vài giây).

export interface QuestionVerdict {
  status: "passed" | "failed" | "inconclusive";
  messages: string[];
  checks: (MathCheckResult & { item: string; spec: string })[];
}

export interface PreparedSolve {
  rawOutput: string;
  items: SolveItem[];
  issues: Issue[];
  checks: Map<string, MathCheckResult & { spec: string }>;
}

export async function prepareSolve(rawOutput: string): Promise<PreparedSolve> {
  const { items, issues } = parseSolveOutput(rawOutput);
  const specs = items.flatMap((it) => Object.entries(it.checks).map(([k, spec]) => ({ id: `${it.id}#${k}`, spec })));
  const results = await runMathChecks(specs);
  const checks = new Map<string, MathCheckResult & { spec: string }>();
  results.forEach((r, i) => checks.set(specs[i]?.id ?? r.id, { ...r, spec: specs[i]?.spec ?? "" }));
  return { rawOutput, items, issues, checks };
}

/** Số đơn giản (2.5, 2,5, -3/4) → giá trị để so sánh; null nếu không phải số. */
export function numberOf(s: string | null | undefined): number | null {
  if (!s) return null;
  const t = s.replace(/\$/g, "").replace(/\s/g, "").replace(/\\dfrac\{(-?\d+)\}\{(\d+)\}|\\frac\{(-?\d+)\}\{(\d+)\}/, (_, a, b, c, d) => `${a ?? c}/${b ?? d}`).replace(",", ".");
  const m = /^(-?\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/.exec(t);
  if (!m) return null;
  return m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1]);
}

export const sameAnswer = (a: string | null, b: string | null) => {
  if (a == null || b == null) return false;
  const na = numberOf(a);
  const nb = numberOf(b);
  if (na !== null && nb !== null) return Math.abs(na - nb) < 1e-9 * Math.max(1, Math.abs(na));
  return a.replace(/[\s$]/g, "") === b.replace(/[\s$]/g, "");
};

const specAnswer = (spec: string) => /(?:^|;)\s*dapan\s*=\s*([^;]+)/.exec(spec)?.[1].trim() ?? null;

/**
 * Kết luận kiểm tra cho một câu, so với đáp án AI:
 *  - passed: mọi phần có đặc tả đều khớp và câu được kiểm đủ (DS: cả 4 ý).
 *  - failed: có phần SymPy tính ra khác đáp án AI.
 *  - inconclusive: không có đặc tả, SymPy không giải được, hoặc chỉ kiểm được một phần.
 */
export function verdictFor(it: SolveItem, kind: QKind, checks: PreparedSolve["checks"]): QuestionVerdict {
  const got = Object.keys(it.checks).map((k) => ({ ...(checks.get(`${it.id}#${k}`) ?? { id: it.id, status: "inconclusive" as const, computed: "", expected: "", message: "chưa chạy", spec: it.checks[k] }), item: k }));
  const messages: string[] = [];
  if (!got.length) return { status: "inconclusive", messages: ["AI không đưa đặc tả kiểm tra (câu không kiểm được bằng SymPy)"], checks: [] };
  if (kind === "DS") {
    let failed = false;
    let verified = 0;
    for (const c of got) {
      const idx = "abcd".indexOf(c.item);
      if (idx < 0) {
        messages.push(`Đặc tả kiemtra không gắn với ý nào (cần kiemtra_a..kiemtra_d)`);
        continue;
      }
      if (c.status === "inconclusive") {
        messages.push(`Ý ${c.item}: chưa kiểm được (${c.message || "SymPy không kết luận"})`);
        continue;
      }
      // dongnhat trả về tính đúng của đẳng thức ở "computed"; các loại khác: khớp đặc tả ⇔ mệnh đề đúng.
      const truth = /loai\s*=\s*dongnhat/.test(c.spec) ? c.computed === "đúng" : c.status === "passed";
      const ai = it.ds?.[idx] ?? null;
      if (ai === null) messages.push(`Ý ${c.item}: SymPy kết luận ${truth ? "Đúng" : "Sai"}, AI chưa ghi cờ`);
      else if (ai !== truth) {
        failed = true;
        messages.push(`Ý ${c.item}: AI ghi ${ai ? "Đúng" : "Sai"} nhưng SymPy kết luận ${truth ? "Đúng" : "Sai"}`);
      } else verified++;
    }
    if (failed) return { status: "failed", messages, checks: got };
    if (verified === 4) return { status: "passed", messages: ["SymPy xác nhận cả 4 ý"], checks: got };
    messages.unshift(`SymPy xác nhận ${verified}/4 ý`);
    return { status: "inconclusive", messages, checks: got };
  }
  const c = got.find((g) => g.item === "") ?? got[0];
  if (kind === "TLN" && it.tln && c.status !== "inconclusive") {
    const sa = specAnswer(c.spec);
    if (sa && numberOf(sa) !== null && !sameAnswer(sa, it.tln)) {
      return { status: "inconclusive", messages: [`Đặc tả kiểm tra (dapan=${sa}) không khớp đáp án AI ghi (${it.tln})`], checks: got };
    }
  }
  if (c.status === "passed") return { status: "passed", messages: [`SymPy xác nhận${c.message ? ` (${c.message})` : ""}`], checks: got };
  if (c.status === "failed") return { status: "failed", messages: [`SymPy tính ra ${c.computed}, khác ${c.expected}`], checks: got };
  return { status: "inconclusive", messages: [`SymPy chưa kiểm được: ${c.message || "không kết luận"}`], checks: got };
}

// ---------------------------------------------------------------------------------------------

export interface SolveReportItem {
  questionId: string;
  publicId: string;
  answer: string | null;
  applied: boolean;
  agreesWithExisting: boolean | null;
  verdict: QuestionVerdict["status"];
  messages: string[];
  level: string | null;
  dkey: string | null;
  newType: string | null;
}

export interface SolveReport {
  runId: string;
  items: SolveReportItem[];
  missing: string[];
  unknownIds: string[];
  issues: Issue[];
  applied: number;
  passed: number;
  failed: number;
  inconclusive: number;
}

const answerText = (kind: QKind, it: SolveItem) =>
  kind === "TN" ? (it.tn === null ? null : "ABCD"[it.tn])
  : kind === "DS" ? (it.ds && it.ds.every((v) => v !== null) ? it.ds.map((v) => (v ? "Đ" : "S")).join("") : null)
  : it.tln;

/**
 * Ghi kết quả giải (AI tự động hoặc chép-dán) vào ngân hàng câu hỏi.
 * Nguyên tắc:
 *  - KHÔNG ghi đè đáp án in sẵn hoặc giáo viên đã nhập; AI khác đáp án đó thì chỉ ghi chú để giáo viên xem.
 *  - Đáp án AI chỉ được nhận khi SymPy không bác bỏ (failed thì chỉ lưu đề xuất, không đưa vào câu).
 *  - Mức và dạng AI chỉ là đề xuất (difficulty_ai, problem_type_ai_id); giáo viên chốt bằng một lần bấm.
 *  - Không tự duyệt câu nào.
 */
export async function applySolveOutput(
  tx: Tx,
  input: { examId: string; prepared: PreparedSolve; source: "ai" | "manual"; provider?: string | null; model?: string | null; jobId?: string | null; actorId: string | null; expectedIds?: string[] },
): Promise<SolveReport> {
  const { rows: examRows } = await tx.query<{ owner_id: string; grade: number | null }>(
    "SELECT owner_id, grade FROM exams WHERE id = $1 AND deleted_at IS NULL", [input.examId],
  );
  const exam = examRows[0];
  if (!exam) throw new Error("Không tìm thấy đề thi");
  const { rows: qs } = await tx.query<SolveTarget & { question_type: string; current_version: number; has_primary: boolean; source_number: string | null }>(
    `SELECT q.id, q.public_id, q.code, q.question_type, q.latex_source, q.correct_answer, q.answer_source, COALESCE(q.grade, $2) AS grade,
            q.current_version, q.source_question_number AS source_number,
            EXISTS (SELECT 1 FROM question_solutions s WHERE s.question_id = q.id AND s.is_primary) AS has_primary
       FROM questions q WHERE q.source_exam_id = $1 AND q.deleted_at IS NULL FOR UPDATE`,
    [input.examId, exam.grade],
  );
  const byKey = new Map<string, (typeof qs)[number]>();
  for (const q of qs) {
    byKey.set(q.public_id, q);
    if (q.code) byKey.set(q.code, q);
  }
  const { rows: runRows } = await tx.query<{ id: string }>(
    `INSERT INTO solve_runs (owner_id, exam_id, job_id, source, provider, model, prompt_version, raw_output)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [exam.owner_id, input.examId, input.jobId ?? null, input.source, input.provider ?? null, input.model ?? null, SOLVE_PROMPT_VERSION, input.prepared.rawOutput],
  );
  const runId = runRows[0].id;
  const report: SolveReport = { runId, items: [], missing: [], unknownIds: [], issues: [...input.prepared.issues], applied: 0, passed: 0, failed: 0, inconclusive: 0 };
  const seen = new Set<string>();
  const modelLabel = input.source === "manual" ? "chép-dán" : (input.model ?? "ai");

  for (const raw of input.prepared.items) {
    const q = byKey.get(raw.id);
    if (!q) {
      report.unknownIds.push(raw.id);
      continue;
    }
    if (seen.has(q.id)) {
      report.issues.push({ severity: "warning", message: `${raw.id} xuất hiện nhiều lần, chỉ lấy lần đầu` });
      continue;
    }
    seen.add(q.id);
    const kind = KIND_OF[q.question_type];
    const it = readAnswer(raw, kind);
    const verdict = verdictFor(it, kind, input.prepared.checks);
    const aiAnswer = answerText(kind, it);
    const parsed = parseTrondethi(q.latex_source, "extract").questions[0];
    const messages = [...it.issues.map((i) => i.message), ...verdict.messages];

    // Dạng đề xuất
    let typeId: string | null = null;
    let typeName: string | null = null;
    if (it.dkey) {
      const { rows } = await tx.query<{ id: string; name: string }>(
        `SELECT id, name FROM math_problem_types WHERE dkey = $1 AND is_active AND (owner_id IS NULL OR owner_id = $2)
           AND ($3::int IS NULL OR grade = $3) ORDER BY owner_id NULLS FIRST LIMIT 1`,
        [it.dkey, exam.owner_id, q.grade],
      );
      typeId = rows[0]?.id ?? null;
      typeName = rows[0]?.name ?? null;
      if (!typeId) messages.push(`Dạng ${it.dkey} không có trong danh mục lớp ${q.grade ?? "?"}`);
    }

    const hasExisting = q.correct_answer !== null && q.answer_source !== "ai";
    let agrees: boolean | null = null;
    let applied = false;
    let mathStatus: QuestionVerdict["status"] = verdict.status;
    let newLatex: string | null = null;

    if (hasExisting) {
      agrees = aiAnswer === null ? null : kind === "TLN" ? sameAnswer(aiAnswer, q.correct_answer) : aiAnswer === q.correct_answer;
      if (agrees === false) {
        messages.unshift(`AI giải ra ${aiAnswer}, khác đáp án ${q.answer_source === "teacher" ? "Thầy/Cô đã nhập" : "in sẵn"} ${q.correct_answer}: cần xem lại`);
        // SymPy ủng hộ đáp án AI → đáp án đang có nhiều khả năng sai; ngược lại chưa kết luận được.
        mathStatus = verdict.status === "passed" ? "failed" : "inconclusive";
      } else if (agrees === null) mathStatus = "inconclusive";
      if (agrees && parsed && !q.has_primary && it.solution) {
        newLatex = serializeQuestion({ ...toSer(parsed), solution: it.solution }, "extract");
      }
    } else if (aiAnswer === null && !(kind === "DS" && it.ds?.some((v) => v !== null))) {
      messages.unshift("AI chưa giải được câu này");
      mathStatus = "inconclusive";
    } else if (verdict.status === "failed") {
      messages.unshift(`Không nhận đáp án AI ${aiAnswer ?? ""} vì SymPy không khớp`);
    } else if (parsed) {
      const items = kind === "DS" ? parsed.items.map((i, j) => ({ ...i, value: i.value ?? it.ds?.[j] ?? null })) : parsed.items;
      newLatex = serializeQuestion({
        ...toSer(parsed),
        correctIndex: kind === "TN" ? it.tn : parsed.correctIndex,
        items,
        answer: kind === "TLN" ? it.tln : parsed.answer,
        solution: parsed.solution || it.solution || null,
      }, "extract");
      applied = true;
    }

    if (newLatex) {
      const p2 = parseTrondethi(newLatex, "extract").questions[0];
      const version = q.current_version + 1;
      const correct = p2 ? correctText(p2) : null;
      await tx.query(
        `UPDATE questions SET latex_source = $2, correct_answer = COALESCE($3, correct_answer), current_version = $4,
                answer_source = CASE WHEN $5 THEN 'ai' ELSE answer_source END,
                status = CASE WHEN status = 'question_extracted' THEN 'ai_solved' ELSE status END
          WHERE id = $1`,
        [q.id, newLatex, applied ? correct : null, version, applied],
      );
      if (p2) {
        if (kind === "TN" && applied) {
          await tx.query("UPDATE question_options SET is_correct = (sort_order = $2) WHERE question_id = $1", [q.id, p2.correctIndex]);
        } else if (kind === "DS" && applied) {
          for (let j = 0; j < p2.items.length; j++) {
            await tx.query("UPDATE question_options SET is_correct = $3 WHERE question_id = $1 AND sort_order = $2", [q.id, j, p2.items[j].value]);
          }
        }
      }
      await tx.query("INSERT INTO question_versions (question_id, version, origin, snapshot, created_by) VALUES ($1,$2,'ai_normalized',$3,$4)", [
        q.id, version, JSON.stringify({ latex: newLatex, solveRun: runId, source: input.source }), input.actorId,
      ]);
      q.current_version = version;
    }

    const primary = !!newLatex && !q.has_primary && !!it.solution && (applied || agrees === true);
    await tx.query(
      `UPDATE questions SET math_validation_status = $2, difficulty_ai = COALESCE($3, difficulty_ai),
              problem_type_ai_id = COALESCE($4, problem_type_ai_id),
              problem_type_ai_note = CASE WHEN $4::uuid IS NOT NULL THEN NULL ELSE COALESCE($5, problem_type_ai_note) END
        WHERE id = $1`,
      [q.id, mathStatus, it.level, typeId, it.newType],
    );
    const verification = {
      version: q.current_version, run: runId, answer: aiAnswer, partial: kind === "DS" ? it.ds : undefined,
      verdict: verdict.status, status: mathStatus, messages, agrees, applied,
      level: it.level, dkey: it.dkey, typeName, newType: it.newType,
      checks: verdict.checks.map((c) => ({ item: c.item, spec: c.spec, status: c.status, computed: c.computed, expected: c.expected, message: c.message })),
    };
    if (it.solution || aiAnswer) {
      await tx.query(
        "INSERT INTO question_solutions (question_id, content, source, ai_model, verification, is_primary) VALUES ($1,$2,'ai',$3,$4,$5)",
        [q.id, it.solution || "(không có lời giải)", modelLabel, JSON.stringify(verification), primary],
      );
    }
    await tx.query(
      "UPDATE validation_reports SET resolved_at = now() WHERE subject_type = 'question' AND subject_id = $1 AND checker = 'sympy' AND resolved_at IS NULL",
      [q.id],
    );
    await tx.query(
      `INSERT INTO validation_reports (owner_id, subject_type, subject_id, dimension, checker, checker_kind, severity, passed, message, details)
       VALUES ($1,'question',$2,'answer','sympy','tool_check',$3,$4,$5,$6)`,
      [exam.owner_id, q.id, mathStatus === "failed" ? "critical" : mathStatus === "inconclusive" ? "warning" : "info",
        mathStatus === "inconclusive" ? null : mathStatus === "passed", messages.join(". ").slice(0, 2000) || "SymPy xác nhận", JSON.stringify(verification)],
    );
    report.items.push({ questionId: q.id, publicId: q.public_id, answer: aiAnswer, applied, agreesWithExisting: agrees, verdict: mathStatus, messages, level: it.level, dkey: it.dkey, newType: it.newType });
    if (applied) report.applied++;
    report[mathStatus]++;
  }
  if (input.expectedIds) {
    for (const id of input.expectedIds) if (!seen.has(id)) report.missing.push(qs.find((q) => q.id === id)?.public_id ?? id);
  }
  if (report.unknownIds.length) report.issues.push({ severity: "warning", message: `Không tìm thấy câu có id: ${report.unknownIds.join(", ")}` });
  await tx.query("UPDATE solve_runs SET question_ids = $2, report = $3 WHERE id = $1", [runId, [...seen], JSON.stringify(report)]);
  if (input.actorId) {
    await writeAudit(tx, { actorId: input.actorId, ownerId: exam.owner_id, action: "questions.solve", entityType: "exam", entityId: input.examId, details: { runId, source: input.source, items: report.items.length } });
  }
  return report;
}

const toSer = (q: ReturnType<typeof parseTrondethi>["questions"][number]) => ({
  kind: q.kind, level: q.level, stem: q.stem, options: q.options, correctIndex: q.correctIndex, items: q.items, answer: q.answer,
  solution: q.solution, cot: q.keys.cot ?? null, sourceNumber: q.sourceNumber, hasFigure: q.hasFigure,
});

function correctText(q: ReturnType<typeof parseTrondethi>["questions"][number]) {
  if (q.kind === "TN") return q.correctIndex === null ? null : "ABCD"[q.correctIndex];
  if (q.kind === "DS") return q.items.length === 4 && q.items.every((i) => i.value !== null) ? q.items.map((i) => (i.value ? "Đ" : "S")).join("") : null;
  return q.answer;
}
