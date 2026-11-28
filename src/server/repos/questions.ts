import { z } from "zod";
import { EXTRACTION_PROMPT_VERSION, NO_QUESTION_MARK, cleanModelOutput } from "@/lib/extraction-prompt";
import { generateUniqueId, questionId } from "@/lib/ids";
import {
  type Issue, type ParsedQuestion, type QKind, type SerializeInput, hasErrors, isAnswerComplete, parseTrondethi, serializeQuestion,
} from "@/lib/trondethi";
import type { Tx } from "../db";
import { writeAudit } from "./audit";
import { syncCodeLevel } from "./question-codes";
import { approvedDiagramsForExam } from "./tikz";

export const TYPE_OF: Record<QKind, string> = { TN: "multiple_choice", DS: "true_false", TLN: "short_answer" };
export const KIND_OF: Record<string, QKind> = { multiple_choice: "TN", true_false: "DS", short_answer: "TLN" };

interface ExamCtx {
  id: string;
  owner_id: string;
  grade: number | null;
  school_level: "THCS" | "THPT" | null;
  academic_year: string | null;
  subject: string;
}

async function loadExam(tx: Tx, examId: string): Promise<ExamCtx | null> {
  const { rows } = await tx.query<ExamCtx>(
    "SELECT id, owner_id, grade, school_level, academic_year, subject FROM exams WHERE id = $1 AND deleted_at IS NULL",
    [examId],
  );
  return rows[0] ?? null;
}

function correctAnswerText(q: Pick<ParsedQuestion, "kind" | "correctIndex" | "items" | "answer">): string | null {
  if (!isAnswerComplete(q)) return null;
  if (q.kind === "TN") return "ABCD"[q.correctIndex!];
  if (q.kind === "DS") return q.items.map((i) => (i.value ? "Đ" : "S")).join("");
  return q.answer;
}

async function insertParsedQuestion(
  tx: Tx, exam: ExamCtx, q: ParsedQuestion, ctx: { pageId: string; extractionId: string; sortIndex: number; source: "ai" | "manual"; actorId: string | null },
) {
  const year = exam.academic_year ? Number(exam.academic_year.slice(5)) : new Date().getFullYear();
  const publicId = await generateUniqueId(
    () => questionId({ schoolLevel: exam.school_level, grade: exam.grade, year, subject: exam.subject }),
    async (id) => ((await tx.query("SELECT 1 FROM questions WHERE public_id = $1", [id])).rowCount ?? 0) > 0,
  );
  const latex = serializeQuestion(toInput(q), "extract");
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO questions (public_id, owner_id, source_exam_id, source_page_id, source_question_number, school_level, grade,
        academic_year, question_type, difficulty_ai, ocr_content, content, correct_answer, latex_source, status, extraction_id,
        sort_index, has_figure, issues, answer_source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'question_extracted',$15,$16,$17,$18,
             CASE WHEN $13::text IS NULL THEN NULL ELSE 'printed' END) RETURNING id`,
    [publicId, exam.owner_id, exam.id, ctx.pageId, q.sourceNumber, exam.school_level, exam.grade, exam.academic_year, TYPE_OF[q.kind],
      q.level, q.source, q.stem, correctAnswerText(q), latex, ctx.extractionId, ctx.sortIndex, q.hasFigure, JSON.stringify(q.issues)],
  );
  const qid = rows[0].id;
  await writeChildren(tx, qid, q, ctx.source === "ai" ? "ai" : "imported");
  await tx.query(
    "INSERT INTO question_versions (question_id, version, origin, snapshot, created_by) VALUES ($1, 1, 'ocr', $2, $3)",
    [qid, JSON.stringify({ latex, source: ctx.source }), ctx.actorId],
  );
  return qid;
}

async function writeChildren(tx: Tx, qid: string, q: ParsedQuestion, solutionSource: "ai" | "imported" | "teacher") {
  await tx.query("DELETE FROM question_options WHERE question_id = $1", [qid]);
  if (q.kind === "TN") {
    for (let j = 0; j < q.options.length; j++) {
      await tx.query("INSERT INTO question_options (question_id, label, content, is_correct, sort_order) VALUES ($1,$2,$3,$4,$5)", [
        qid, "ABCD"[j], q.options[j], q.correctIndex === null ? null : q.correctIndex === j, j,
      ]);
    }
  } else if (q.kind === "DS") {
    for (let j = 0; j < q.items.length && j < 4; j++) {
      await tx.query("INSERT INTO question_options (question_id, label, content, is_correct, sort_order) VALUES ($1,$2,$3,$4,$5)", [
        qid, "abcd"[j], q.items[j].text, q.items[j].value, j,
      ]);
    }
  }
  await tx.query("DELETE FROM question_solutions WHERE question_id = $1 AND is_primary", [qid]);
  if (q.solution) {
    await tx.query("INSERT INTO question_solutions (question_id, content, source, is_primary) VALUES ($1, $2, $3, true)", [qid, q.solution, solutionSource]);
  }
}

const toInput = (q: ParsedQuestion): SerializeInput => ({
  kind: q.kind, level: q.level, stem: q.stem, options: q.options, correctIndex: q.correctIndex, items: q.items, answer: q.answer,
  solution: q.solution, cot: q.keys.cot ?? null, sourceNumber: q.sourceNumber, hasFigure: q.hasFigure,
});

export interface SaveExtractionInput {
  examId: string;
  pageId: string;
  source: "ai" | "manual";
  rawOutput: string;
  provider?: string | null;
  model?: string | null;
  jobId?: string | null;
  truncated?: boolean;
  actorId: string | null;
}

export interface SaveExtractionResult {
  extractionId: string;
  status: "parsed" | "parse_failed" | "empty";
  questionCount: number;
  errorCount: number;
  warningCount: number;
  issues: Issue[];
  replacedCount: number;
  keptEditedCount: number;
}

/**
 * Lưu một lần đọc trang (AI hoặc chép-dán) và tạo câu hỏi từ đó.
 * Đọc lại trang: các câu của lần trước CHƯA được giáo viên sửa sẽ được thay; câu đã sửa được giữ nguyên.
 * Câu có lỗi cấu trúc vẫn được lưu (kèm danh sách lỗi) để giáo viên sửa, không bị âm thầm bỏ đi.
 */
export async function saveExtraction(tx: Tx, input: SaveExtractionInput): Promise<SaveExtractionResult> {
  const exam = await loadExam(tx, input.examId);
  if (!exam) throw new Error("Không tìm thấy đề thi");
  const page = await tx.query("SELECT 1 FROM exam_pages WHERE id = $1 AND exam_id = $2", [input.pageId, input.examId]);
  if (!page.rowCount) throw new Error("Không tìm thấy trang");

  const code = cleanModelOutput(input.rawOutput);
  const isEmpty = code.includes(NO_QUESTION_MARK) && !/\\cau(TN|DS|TLN)/.test(code);
  const parsed = isEmpty ? { questions: [], issues: [] as Issue[] } : parseTrondethi(code, "extract");
  const issues: Issue[] = [...parsed.issues];
  if (input.truncated) issues.unshift({ severity: "warning", message: "Model dừng vì hết giới hạn độ dài, có thể thiếu câu cuối trang" });
  if (/%\s*TIEP-TRANG-SAU/.test(code)) issues.push({ severity: "info", message: "Có câu tiếp tục ở trang sau: cần ghép lại khi duyệt" });
  const status: SaveExtractionResult["status"] = isEmpty ? "empty" : parsed.questions.length ? "parsed" : "parse_failed";
  const errorCount = parsed.questions.filter(hasErrors).length + parsed.issues.filter((i) => i.severity === "error").length;
  const warningCount = parsed.questions.reduce((n, q) => n + q.issues.filter((i) => i.severity === "warning").length, 0);

  // Thay câu cũ của trang (chỉ câu chưa sửa, chưa duyệt).
  // "Chưa sửa" = chưa có phiên bản do giáo viên sửa (phiên bản do AI giải thêm vẫn tính là chưa sửa).
  const old = await tx.query<{ id: string; teacher_edited: boolean; teacher_review_status: string }>(
    `SELECT q.id, q.teacher_review_status,
            EXISTS (SELECT 1 FROM question_versions v WHERE v.question_id = q.id AND v.origin = 'teacher_edit') AS teacher_edited
       FROM questions q
       WHERE q.source_page_id = $1 AND q.deleted_at IS NULL AND q.extraction_id IS NOT NULL`,
    [input.pageId],
  );
  const replaceable = status === "parse_failed" ? [] : old.rows.filter((r) => !r.teacher_edited && r.teacher_review_status === "pending");
  if (replaceable.length) await tx.query("UPDATE questions SET deleted_at = now() WHERE id = ANY($1)", [replaceable.map((r) => r.id)]);
  if (status !== "parse_failed") {
    await tx.query("UPDATE page_extractions SET status = 'superseded' WHERE page_id = $1 AND status <> 'superseded'", [input.pageId]);
  }

  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO page_extractions (owner_id, exam_id, page_id, job_id, source, provider, model, prompt_version, raw_output, status,
        question_count, error_count, warning_count, report, truncated)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
    [exam.owner_id, exam.id, input.pageId, input.jobId ?? null, input.source, input.provider ?? null, input.model ?? null,
      EXTRACTION_PROMPT_VERSION, input.rawOutput, status, parsed.questions.length, errorCount, warningCount,
      JSON.stringify({ issues }), input.truncated ?? false],
  );
  const extractionId = rows[0].id;
  let idx = 0;
  for (const q of parsed.questions) {
    await insertParsedQuestion(tx, exam, q, { pageId: input.pageId, extractionId, sortIndex: idx++, source: input.source, actorId: input.actorId });
  }
  await tx.query("UPDATE exam_pages SET extraction_status = $2, extraction_message = $3 WHERE id = $1", [
    input.pageId,
    status === "parse_failed" ? "failed" : "done",
    status === "parse_failed" ? "Kết quả không có lệnh \\cauTN/\\cauDS/\\cauTLN đọc được" : null,
  ]);
  return {
    extractionId, status, questionCount: parsed.questions.length, errorCount, warningCount, issues,
    replacedCount: replaceable.length, keptEditedCount: old.rows.length - replaceable.length,
  };
}

export interface QuestionView {
  id: string;
  public_id: string;
  /** Mã theo quy ước giáo viên (T10-C1-B2-D124-TH-007), null khi chưa chọn dạng. */
  code: string | null;
  code_aliases: string[];
  problem_type_id: string | null;
  problem_type_dkey: string | null;
  problem_type_name: string | null;
  grade: number | null;
  kind: QKind;
  page_id: string | null;
  page_number: number | null;
  source_question_number: string | null;
  sort_index: number | null;
  content: string;
  latex_source: string | null;
  difficulty: string | null;
  difficulty_ai: string | null;
  correct_answer: string | null;
  has_figure: boolean;
  tikz_validation_status: string;
  issues: Issue[];
  teacher_review_status: string;
  current_version: number;
  extraction_source: string | null;
  updated_at: Date;
  /** Nguồn đáp án: printed (bảng đáp án in sẵn), teacher, ai; null = chưa có. */
  answer_source: "printed" | "teacher" | "ai" | null;
  math_validation_status: "not_checked" | "passed" | "failed" | "inconclusive";
  /** Đề xuất của AI (chỉ là gợi ý, giáo viên chốt). */
  problem_type_ai_id: string | null;
  problem_type_ai_dkey: string | null;
  problem_type_ai_name: string | null;
  problem_type_ai_note: string | null;
  /** Lần giải AI gần nhất: đáp án, kết luận SymPy, lời giải. */
  ai_solve: AiSolveView | null;
}

export interface AiSolveView {
  answer: string | null;
  status: "passed" | "failed" | "inconclusive";
  messages: string[];
  applied: boolean;
  agrees: boolean | null;
  solution: string;
  model: string | null;
  current: boolean;
  checks: { item: string; spec: string; status: string; computed: string; expected: string; message: string }[];
}

export async function listExamQuestions(tx: Tx, examId: string): Promise<QuestionView[]> {
  const { rows } = await tx.query(
    `SELECT q.id, q.public_id, q.code, q.problem_type_id, t.dkey AS problem_type_dkey, t.name AS problem_type_name, q.grade,
            COALESCE((SELECT array_agg(a.code ORDER BY a.created_at) FROM question_code_aliases a WHERE a.question_id = q.id), '{}') AS code_aliases,
            q.question_type, q.source_page_id AS page_id, p.page_number, q.source_question_number, q.sort_index,
            q.content, q.latex_source, q.difficulty, q.difficulty_ai, q.correct_answer, q.has_figure, q.tikz_validation_status, q.issues,
            q.teacher_review_status, q.current_version, e.source AS extraction_source, q.updated_at,
            q.answer_source, q.math_validation_status, q.problem_type_ai_id, ta.dkey AS problem_type_ai_dkey, ta.name AS problem_type_ai_name,
            q.problem_type_ai_note,
            (SELECT jsonb_build_object('answer', s.verification->'answer', 'status', s.verification->'status', 'messages', s.verification->'messages',
                    'applied', s.verification->'applied', 'agrees', s.verification->'agrees', 'checks', s.verification->'checks',
                    'solution', s.content, 'model', s.ai_model, 'version', s.verification->'version')
               FROM question_solutions s WHERE s.question_id = q.id AND s.source = 'ai' AND s.verification ? 'run'
              ORDER BY s.created_at DESC LIMIT 1) AS ai_solve
       FROM questions q
       LEFT JOIN exam_pages p ON p.id = q.source_page_id
       LEFT JOIN page_extractions e ON e.id = q.extraction_id
       LEFT JOIN math_problem_types t ON t.id = q.problem_type_id
       LEFT JOIN math_problem_types ta ON ta.id = q.problem_type_ai_id
      WHERE q.source_exam_id = $1 AND q.deleted_at IS NULL AND q.parent_id IS NULL
      ORDER BY p.page_number NULLS LAST, q.sort_index NULLS LAST, q.created_at`,
    [examId],
  );
  return rows.map(({ question_type, ai_solve, ...r }) => ({
    ...r,
    kind: KIND_OF[question_type] ?? "TN",
    ai_solve: ai_solve
      ? { ...ai_solve, messages: ai_solve.messages ?? [], checks: ai_solve.checks ?? [], current: ai_solve.version === r.current_version }
      : null,
  })) as QuestionView[];
}

export const questionEditSchema = z.object({
  latex: z.string().min(1).max(50_000),
  /** Mức do giáo viên chốt; null = chưa chốt. */
  difficulty: z.enum(["NB", "TH", "VD"]).nullable(),
});

/** Sửa một câu bằng mã trondethi (kiểu đọc đề). Lưu phiên bản mới, không ghi đè lịch sử. */
export async function updateQuestionLatex(tx: Tx, user: { id: string }, questionId: string, input: z.infer<typeof questionEditSchema>) {
  const cur = await tx.query<{ id: string; current_version: number; owner_id: string; code: string | null }>(
    "SELECT id, current_version, owner_id, code FROM questions WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    [questionId],
  );
  if (!cur.rows[0]) return { ok: false as const, status: 404, issues: [{ severity: "error", message: "Không tìm thấy câu hỏi" }] as Issue[] };
  if (cur.rows[0].code && !input.difficulty) {
    return { ok: false as const, status: 400, issues: [{ severity: "error", message: "Câu đã có mã nên phải có mức NB, TH hoặc VD." }] as Issue[] };
  }
  const parsed = parseTrondethi(input.latex, "extract");
  if (parsed.questions.length !== 1) {
    return { ok: false as const, status: 400, issues: [{ severity: "error", message: `Cần đúng một lệnh \\cau..., đọc được ${parsed.questions.length}` }, ...parsed.issues] as Issue[] };
  }
  const q = parsed.questions[0];
  const blocking = q.issues.filter((i) => i.severity === "error");
  if (blocking.length) return { ok: false as const, status: 400, issues: q.issues };
  const version = cur.rows[0].current_version + 1;
  const latex = serializeQuestion({ ...toInput(q), level: q.level }, "extract");
  await tx.query(
    `UPDATE questions SET question_type = $2, content = $3, correct_answer = $4, latex_source = $5, difficulty = $6,
        answer_source = CASE WHEN $4::text IS NULL THEN NULL WHEN $4::text IS DISTINCT FROM correct_answer THEN 'teacher' ELSE answer_source END,
        math_validation_status = CASE WHEN $4::text IS DISTINCT FROM correct_answer THEN 'not_checked' ELSE math_validation_status END,
        difficulty_ai = COALESCE(difficulty_ai, $7), source_question_number = $8, has_figure = $9, issues = $10, current_version = $11,
        teacher_review_status = CASE WHEN teacher_review_status = 'approved' THEN 'pending' ELSE teacher_review_status END
      WHERE id = $1`,
    [questionId, TYPE_OF[q.kind], q.stem, correctAnswerText(q), latex, input.difficulty, q.level, q.sourceNumber, q.hasFigure,
      JSON.stringify(q.issues), version],
  );
  await writeChildren(tx, questionId, q, "teacher");
  await syncCodeLevel(tx, user, questionId, input.difficulty);
  await tx.query("DELETE FROM question_metadata WHERE question_id = $1 AND key = 'draft'", [questionId]);
  await tx.query("INSERT INTO question_versions (question_id, version, origin, snapshot, created_by) VALUES ($1,$2,'teacher_edit',$3,$4)", [
    questionId, version, JSON.stringify({ latex, difficulty: input.difficulty }), user.id,
  ]);
  await writeAudit(tx, { actorId: user.id, ownerId: cur.rows[0].owner_id, action: "question.update", entityType: "question", entityId: questionId, details: { version } });
  return { ok: true as const, version, issues: q.issues };
}

export async function softDeleteQuestion(tx: Tx, user: { id: string }, questionId: string) {
  const { rows } = await tx.query<{ owner_id: string }>(
    "UPDATE questions SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING owner_id",
    [questionId],
  );
  if (rows[0]) await writeAudit(tx, { actorId: user.id, ownerId: rows[0].owner_id, action: "question.delete", entityType: "question", entityId: questionId });
  return rows.length > 0;
}

/**
 * Xuất file ngân hàng trondethi cho đề: phương án đúng đặt đầu, chỉ dùng khóa của gói.
 * Câu chưa đủ đáp án hoặc còn lỗi được xuất dưới dạng CHÚ THÍCH để không sinh đáp án sai.
 */
export async function exportExamTrondethi(tx: Tx, examId: string) {
  const { rows: examRows } = await tx.query<{ title: string; grade: number | null }>("SELECT title, grade FROM exams WHERE id = $1 AND deleted_at IS NULL", [examId]);
  if (!examRows[0]) return null;
  const qs = await listExamQuestions(tx, examId);
  const out: string[] = [];
  let exported = 0;
  const skipped: string[] = [];
  const aiUnverified: string[] = [];
  const diagrams = await approvedDiagramsForExam(tx, examId);
  const figureMissing: string[] = [];
  let figures = 0;
  for (const q of qs) {
    const parsed = q.latex_source ? parseTrondethi(q.latex_source, "extract").questions[0] : undefined;
    // Hình TikZ đã được giáo viên duyệt thay cho dòng mô tả [Hình: ...]; hình chưa duyệt không đưa vào file.
    const diag = diagrams.get(q.id);
    if (parsed && diag) {
      const fig = `\n\\begin{center}\n${diag.tikz_source}\n\\end{center}\n`;
      const re = /\\textit\{\[Hình:[^\]]*\]\}/;
      parsed.stem = re.test(parsed.stem) ? parsed.stem.replace(re, () => fig) : `${parsed.stem}${fig}`;
      figures++;
    } else if (parsed && q.has_figure) {
      figureMissing.push(`${q.code ?? q.public_id}${q.source_question_number ? ` (câu ${q.source_question_number})` : ""}`);
    }
    const label = `${q.code ?? q.public_id}${q.source_question_number ? ` (câu ${q.source_question_number} trang ${q.page_number})` : ""}`;
    if (!parsed) {
      skipped.push(`${label}: không có mã`);
      continue;
    }
    const level = q.difficulty ?? parsed.level;
    const id = q.code ?? q.public_id;
    // Đáp án do AI đề xuất mà SymPy bác bỏ: không xuất (tránh đưa đáp án sai vào đề).
    const aiRejected = q.answer_source === "ai" && q.math_validation_status === "failed";
    const code = hasErrors(parsed) || aiRejected ? null : serializeQuestion({ ...toInput(parsed), id, level }, "bank");
    if (code && q.answer_source === "ai" && q.math_validation_status !== "passed") aiUnverified.push(label);
    if (code) {
      out.push(code);
      exported++;
    } else {
      const why = hasErrors(parsed) ? "còn lỗi cấu trúc" : aiRejected ? "đáp án AI bị SymPy bác bỏ" : "chưa có đáp án";
      skipped.push(`${label}: ${why}`);
      const raw = serializeQuestion({ ...toInput(parsed), id, level }, "extract") ?? q.latex_source ?? "";
      out.push(`% CHƯA XUẤT (${why}):\n${raw.split("\n").map((l) => `% ${l}`).join("\n")}`);
    }
  }
  const header = [
    `% ${examRows[0].title}`,
    `% Xuất từ MathExam AI ${new Date().toISOString().slice(0, 10)}: ${exported}/${qs.length} câu dùng được với gói trondethi.`,
    "% Quy ước: phương án ĐẦU TIÊN trong \\cauTN là đáp án đúng (gói tự đảo). Cần XeLaTeX hoặc LuaLaTeX.",
    ...(qs.some((q) => !q.code) ? [`% ${qs.filter((q) => !q.code).length} câu chưa chọn dạng nên còn dùng mã nội bộ MATH-...; chọn dạng để cấp mã T..-C..-B..-D..-mức-số.`] : []),
    ...(figures ? [`% ${figures} câu có hình TikZ đã duyệt: preamble cần \\usepackage{tikz} và \\usepackage{pgfplots} (\\pgfplotsset{compat=1.18}).`] : []),
    ...(figureMissing.length ? ["% Câu có hình nhưng CHƯA có hình TikZ được duyệt (còn dòng mô tả [Hình: ...]):", ...figureMissing.map((s) => `%   - ${s}`)] : []),
    ...(aiUnverified.length ? ["% Đáp án do AI giải, SymPy CHƯA kiểm được, cần Thầy/Cô xem lại:", ...aiUnverified.map((s) => `%   - ${s}`)] : []),
    ...(skipped.length ? ["% Câu chưa xuất (đang để dạng chú thích bên dưới):", ...skipped.map((s) => `%   - ${s}`)] : []),
    "",
  ];
  return { tex: header.join("\n") + out.join("\n\n") + "\n", exported, total: qs.length, skipped, aiUnverified, figures, figureMissing };
}
