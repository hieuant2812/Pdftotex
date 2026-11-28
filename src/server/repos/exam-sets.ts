/**
 * Exam Builder: đề tạo từ ngân hàng theo ma trận loại câu × mức độ, nhiều mã đề, đáp án, hướng dẫn chấm, đặc tả.
 * Mỗi lần sinh lưu bản chụp từng mã đề (câu + đáp án) để đề đã phát không đổi khi câu gốc được sửa sau đó.
 */
import { z } from "zod";
import {
  type AnswerKey, type CellCounts, KINDS, LEVELS3, type Level3, type PoolQuestion, type Shortage,
  cellsFromRatio, letterBalance, levelShare, makeVersion, selectByCells, versionCodes,
} from "@/lib/exam/builder";
import { checkQuestions } from "@/lib/latex/checks";
import { type DocQuestion, type QKind, renderBuiltinExam, renderTrondethiExam } from "@/lib/latex/exam-doc";
import { withUser } from "../db";
import { writeAudit } from "./audit";
import { type LoadedQuestion, loadDocQuestions } from "./doc-questions";
import { KIND_OF, TYPE_OF } from "./questions";
import { createDocument, getDocument, getTemplate, saveDocument } from "./latex";
import type { Tx } from "../db";

type User = { id: string; role: "teacher" | "admin" };

export class ExamSetError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

const cell = z.object({ NB: z.number().int().min(0).max(40), TH: z.number().int().min(0).max(40), VD: z.number().int().min(0).max(40) });

export const examSetConfigSchema = z.object({
  header: z.object({
    school: z.string().max(120).optional(),
    department: z.string().max(120).optional(),
    title: z.string().trim().min(1).max(160),
    subject: z.string().max(60).optional(),
    grade: z.string().max(10).optional(),
    duration: z.string().max(40).optional(),
    note: z.string().max(300).optional(),
  }),
  filters: z.object({
    grade: z.number().int().min(6).max(12).optional(),
    /** Tiền tố mã dạng, ví dụ C1 hoặc C1-B2 (chương/bài). */
    type: z.string().trim().max(30).optional(),
    collectionId: z.string().uuid().optional(),
    approvedOnly: z.boolean().default(true),
    /** Không lấy câu đã dùng ở các đề khác đã sinh. */
    avoidUsed: z.boolean().default(false),
  }).default({ approvedOnly: true, avoidUsed: false }),
  parts: z.object({ TN: z.number().int().min(0).max(40), DS: z.number().int().min(0).max(10), TLN: z.number().int().min(0).max(12) }).default({ TN: 12, DS: 4, TLN: 6 }),
  ratios: z.object({ NB: z.number().min(0).max(100), TH: z.number().min(0).max(100), VD: z.number().min(0).max(100) }).default({ NB: 40, TH: 30, VD: 30 }),
  /** Ghi đè số câu từng ô; bỏ trống thì tính từ parts × ratios. */
  cells: z.object({ TN: cell, DS: cell, TLN: cell }).optional(),
  versions: z.number().int().min(1).max(24).default(4),
  codes: z.array(z.string().regex(/^[0-9A-Za-z]{1,6}$/)).max(24).optional(),
  seed: z.number().int().min(0).max(2 ** 31 - 1).default(2026),
  shuffleQuestions: z.boolean().default(true),
  shuffleOptions: z.boolean().default(true),
  shuffleItems: z.boolean().default(false),
  pinned: z.array(z.string().uuid()).max(100).default([]),
  /** Mẫu LaTeX; bỏ trống = mẫu dựng sẵn. */
  templateId: z.string().uuid().nullable().optional(),
  answerKeys: z.boolean().default(true),
  markingGuide: z.boolean().default(true),
  specification: z.boolean().default(true),
});
export type ExamSetConfig = z.infer<typeof examSetConfigSchema>;

export const examSetInputSchema = z.object({ name: z.string().trim().min(1).max(160), config: examSetConfigSchema });

export function cellsOf(c: ExamSetConfig): CellCounts {
  return c.cells ?? cellsFromRatio(c.parts, c.ratios);
}

export function codesOf(c: ExamSetConfig): string[] {
  const codes = c.codes?.length ? c.codes : versionCodes(c.versions);
  if (new Set(codes).size !== codes.length) throw new ExamSetError(400, "Các mã đề bị trùng nhau.");
  return codes;
}

interface PoolRow {
  id: string;
  question_type: string;
  difficulty: string | null;
  dkey: string | null;
}

/** Câu đủ điều kiện: của giáo viên, không phải bản trùng, lọc theo cấu hình. Mức NB/TH/VD kiểm sau khi nạp (lấy từ mã LaTeX nếu chưa chốt). */
async function poolRows(tx: Tx, c: ExamSetConfig, excludeSetId: string | null): Promise<PoolRow[]> {
  const f = c.filters;
  const { rows } = await tx.query<PoolRow>(
    `SELECT q.id, q.question_type, q.difficulty, t.dkey
       FROM questions q
       LEFT JOIN math_problem_types t ON t.id = q.problem_type_id
      WHERE q.deleted_at IS NULL AND q.parent_id IS NULL AND q.duplicate_of IS NULL
        AND q.question_type = ANY($1::text[])
        AND ($2::int IS NULL OR q.grade = $2)
        AND ($3::text IS NULL OR t.dkey = $3 OR t.dkey LIKE $3 || '-%')
        AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM question_collection_items ci WHERE ci.collection_id = $4 AND ci.question_id = q.id))
        AND (NOT $5 OR q.teacher_review_status = 'approved')
        AND (NOT $6 OR NOT EXISTS (
              SELECT 1 FROM exam_sets s WHERE s.deleted_at IS NULL AND s.status = 'generated'
                AND s.id IS DISTINCT FROM $7 AND s.selection @> to_jsonb(q.id::text)))`,
    [KINDS.map((k) => TYPE_OF[k]), f.grade ?? null, f.type || null, f.collectionId ?? null, f.approvedOnly, f.avoidUsed, excludeSetId],
  );
  return rows;
}

const complete = (q: DocQuestion) =>
  q.kind === "TN" ? q.correctIndex !== null && q.options.length === 4
  : q.kind === "DS" ? q.items.length === 4 && q.items.every((i) => i.value !== null)
  : !!q.answer;

/** Nạp kho câu dùng được (đủ đáp án). Câu thiếu đáp án bị loại và được đếm riêng để báo cho giáo viên. */
async function loadPool(tx: Tx, c: ExamSetConfig, excludeSetId: string | null) {
  const rows = await poolRows(tx, c, excludeSetId);
  const loaded = rows.length ? await loadDocQuestions(tx, { ids: rows.map((r) => r.id) }) : [];
  const usable = loaded.filter((q) => q.kind === KIND_OF[rows.find((r) => r.id === q.questionId)!.question_type] && (LEVELS3 as readonly string[]).includes(q.level ?? "") && complete(q));
  return { usable, incomplete: loaded.length - usable.length };
}

function availability(pool: LoadedQuestion[]) {
  const a: CellCounts = { TN: { NB: 0, TH: 0, VD: 0 }, DS: { NB: 0, TH: 0, VD: 0 }, TLN: { NB: 0, TH: 0, VD: 0 } };
  for (const q of pool) if ((LEVELS3 as readonly string[]).includes(q.level ?? "")) a[q.kind][q.level as Level3]++;
  return a;
}

const toPool = (q: LoadedQuestion): PoolQuestion => ({ questionId: q.questionId, kind: q.kind, level: q.level, typeKey: q.typeKey ?? null });

export interface Plan {
  cells: CellCounts;
  available: CellCounts;
  shortages: Shortage[];
  share: Record<Level3, number>;
  incomplete: number;
  total: number;
}

/** Xem trước ma trận: số câu cần, số câu có trong ngân hàng từng ô, ô thiếu, tỉ lệ điểm thực tế. Không ghi gì. */
export async function planExamSet(user: User, config: ExamSetConfig, excludeSetId: string | null = null): Promise<Plan> {
  return withUser(user, async (tx) => {
    const cells = cellsOf(config);
    const { usable, incomplete } = await loadPool(tx, config, excludeSetId);
    const available = availability(usable);
    const shortages: Shortage[] = [];
    for (const k of KINDS) for (const l of LEVELS3) if (cells[k][l] > available[k][l]) shortages.push({ kind: k, level: l, need: cells[k][l], have: available[k][l] });
    const total = KINDS.reduce((s, k) => s + LEVELS3.reduce((t, l) => t + cells[k][l], 0), 0);
    return { cells, available, shortages, share: levelShare(cells), incomplete, total };
  });
}

// ----------------------------------------------------------------------------------- CRUD
export interface ExamSetRow {
  id: string;
  name: string;
  config: ExamSetConfig;
  status: "draft" | "generated";
  selection: string[];
  shortages: Shortage[];
  document_id: string | null;
  generated_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const SET_COLS = "id, name, config, status, selection, shortages, document_id, generated_at, created_at, updated_at";

export async function listExamSets(tx: Tx) {
  const { rows } = await tx.query<ExamSetRow & { version_count: number }>(
    `SELECT ${SET_COLS}, (SELECT count(*)::int FROM exam_set_versions v WHERE v.exam_set_id = s.id) AS version_count
       FROM exam_sets s WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 200`,
  );
  return rows;
}

export async function getExamSet(tx: Tx, id: string) {
  const { rows } = await tx.query<ExamSetRow>(`SELECT ${SET_COLS} FROM exam_sets WHERE id = $1 AND deleted_at IS NULL`, [id]);
  return rows[0] ?? null;
}

export async function listVersions(tx: Tx, id: string) {
  const { rows } = await tx.query<{ code: string; questions: DocQuestion[]; answer_key: AnswerKey | null }>(
    "SELECT code, questions, answer_key FROM exam_set_versions WHERE exam_set_id = $1 ORDER BY code", [id],
  );
  return rows;
}

export async function createExamSet(tx: Tx, user: User, input: z.infer<typeof examSetInputSchema>) {
  codesOf(input.config);
  const { rows } = await tx.query<{ id: string }>("INSERT INTO exam_sets (owner_id, name, config) VALUES ($1, $2, $3) RETURNING id", [user.id, input.name, JSON.stringify(input.config)]);
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "examset.create", entityType: "exam_set", entityId: rows[0].id, details: { name: input.name } });
  return rows[0].id;
}

export async function updateExamSet(tx: Tx, id: string, input: z.infer<typeof examSetInputSchema>) {
  codesOf(input.config);
  const { rowCount } = await tx.query("UPDATE exam_sets SET name = $2, config = $3, updated_at = now() WHERE id = $1 AND deleted_at IS NULL", [id, input.name, JSON.stringify(input.config)]);
  if (!rowCount) throw new ExamSetError(404, "Không tìm thấy đề.");
}

export async function deleteExamSet(tx: Tx, user: User, id: string) {
  const { rowCount } = await tx.query("UPDATE exam_sets SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL", [id]);
  if (!rowCount) throw new ExamSetError(404, "Không tìm thấy đề.");
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "examset.delete", entityType: "exam_set", entityId: id });
}

// ------------------------------------------------------------------------------- sinh đề
export interface GenerateRequest {
  /** Giữ bộ câu đã chọn (chỉ trộn lại / in lại), không chọn lại từ ngân hàng. */
  keepSelection?: boolean;
  /** Chấp nhận đề thiếu câu ở các ô ngân hàng không đủ. Mặc định: báo thiếu và dừng. */
  allowShortage?: boolean;
}

/** Thứ tự đề gốc: theo phần TN → DS → TLN, trong phần theo mức rồi dạng. */
function orderBase(qs: LoadedQuestion[]) {
  const rank = (q: LoadedQuestion) => LEVELS3.indexOf((q.level ?? "VD") as Level3);
  return KINDS.flatMap((k) => qs.filter((q) => q.kind === k).sort((a, b) => rank(a) - rank(b) || (a.typeKey ?? "").localeCompare(b.typeKey ?? "")));
}

const strip = ({ notes: _n, grade: _g, reviewStatus: _r, answerSource: _a, mathStatus: _m, problemTypeId: _p, ...q }: LoadedQuestion): DocQuestion & { questionId: string } => q;

async function renderAndSave(tx: Tx, user: User, set: ExamSetRow, base: LoadedQuestion[], shortages: Shortage[]) {
  const c = set.config;
  const codes = codesOf(c);
  const template = c.templateId ? await getTemplate(tx, c.templateId) : null;
  if (c.templateId && !template) throw new ExamSetError(404, "Không tìm thấy mẫu LaTeX.");
  if (template?.kind === "custom") throw new ExamSetError(400, "Mẫu này không có lệnh câu hỏi (\\cauTN, \\cauDS, \\cauTLN), chưa sinh đề tự động được.");
  if (template?.kind === "trondethi" && !template.files.some((f) => f.filename === "trondethi.sty")) throw new ExamSetError(400, "Mẫu trondethi cần file trondethi.sty.");

  const docs = base.map(strip);
  let versions: { code: string; questions: DocQuestion[]; key: AnswerKey | null }[];
  let source: string;
  if (template?.kind === "trondethi") {
    // Gói trondethi tự trộn theo seed khi biên dịch; đáp án từng mã do \tatcadapan in ra, không tính trước ở đây.
    const r = renderTrondethiExam({ header: c.header, questions: docs, versionCodes: codes, seed: c.seed, answerKeys: c.answerKeys, shuffleItems: c.shuffleItems });
    source = template.preamble.trim() ? r.tex.replace("\\begin{document}", `${template.preamble.trim()}\n\\begin{document}`) : r.tex;
    versions = codes.map((code) => ({ code, questions: docs, key: null }));
  } else {
    versions = codes.map((code) => {
      const v = makeVersion(docs, code, c.seed, { shuffleQuestions: c.shuffleQuestions, shuffleOptions: c.shuffleOptions, shuffleItems: c.shuffleItems });
      return { code, questions: v.questions, key: v.key };
    });
    source = renderBuiltinExam({
      header: c.header, versions: versions.map((v) => ({ code: v.code, questions: v.questions })),
      answerKeys: c.answerKeys, markingGuide: c.markingGuide, specification: c.specification,
    });
  }

  let documentId = set.document_id;
  const existing = documentId ? await getDocument(tx, documentId) : null;
  if (existing) {
    await saveDocument(tx, user, existing.id, { source, title: set.name, templateId: template?.id ?? existing.template_id }, "edit");
  } else {
    const builtin = template ?? (await tx.query<{ id: string }>("SELECT id FROM latex_templates WHERE owner_id IS NULL AND kind = 'builtin' AND deleted_at IS NULL LIMIT 1")).rows[0];
    documentId = (await createDocument(tx, user, { title: set.name, templateId: builtin?.id ?? null, examId: null, source }, "generate")).id;
  }

  await tx.query("DELETE FROM exam_set_versions WHERE exam_set_id = $1", [set.id]);
  for (const v of versions) {
    await tx.query("INSERT INTO exam_set_versions (exam_set_id, code, questions, answer_key) VALUES ($1, $2, $3, $4)", [set.id, v.code, JSON.stringify(v.questions), JSON.stringify(v.key)]);
  }
  await tx.query(
    "UPDATE exam_sets SET status = 'generated', selection = $2, shortages = $3, document_id = $4, generated_at = now(), updated_at = now() WHERE id = $1",
    [set.id, JSON.stringify(base.map((q) => q.questionId)), JSON.stringify(shortages), documentId],
  );
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "examset.generate", entityType: "exam_set", entityId: set.id, details: { codes, questions: base.length, shortages: shortages.length } });
  return {
    documentId: documentId!,
    codes,
    questions: base.length,
    shortages,
    issues: checkQuestions(docs),
    balance: versions.filter((v) => v.key).map((v) => ({ code: v.code, ...letterBalance(v.key!) })),
  };
}

export async function generateExamSet(user: User, id: string, req: GenerateRequest = {}) {
  return withUser(user, async (tx) => {
    const set = await getExamSet(tx, id);
    if (!set) throw new ExamSetError(404, "Không tìm thấy đề.");
    const c = set.config;
    let base: LoadedQuestion[];
    let shortages: Shortage[];
    if (req.keepSelection && set.selection.length) {
      base = await loadDocQuestions(tx, { ids: set.selection });
      if (base.length !== set.selection.length) throw new ExamSetError(409, "Một số câu trong đề đã bị xóa khỏi ngân hàng. Hãy chọn lại câu.");
      shortages = set.shortages;
    } else {
      const { usable } = await loadPool(tx, c, set.id);
      const byId = new Map(usable.map((q) => [q.questionId, q]));
      const missingPins = c.pinned.filter((p) => !byId.has(p));
      if (missingPins.length) throw new ExamSetError(400, `${missingPins.length} câu được ghim không còn thỏa điều kiện lọc (đã xóa, chưa duyệt, thiếu đáp án hoặc khác lớp/dạng).`);
      const r = selectByCells(usable.map(toPool), cellsOf(c), c.seed, new Set(c.pinned));
      shortages = r.shortages;
      if (shortages.length && !req.allowShortage) {
        throw new ExamSetError(409, "Ngân hàng chưa đủ câu cho ma trận đã chọn.", { shortages });
      }
      base = orderBase(KINDS.flatMap((k) => r.picked[k].map((p) => byId.get(p.questionId)!)));
    }
    if (!base.length) throw new ExamSetError(400, "Đề chưa có câu nào.");
    return renderAndSave(tx, user, set, base, shortages);
  });
}

/**
 * Đổi một câu trong đề lấy câu khác cùng loại, cùng mức (ưu tiên cùng dạng) chưa có trong đề,
 * hoặc lấy đúng câu `to` nếu giáo viên chọn. Sau đó sinh lại các mã đề.
 */
export async function swapQuestion(user: User, id: string, from: string, to?: string) {
  return withUser(user, async (tx) => {
    const set = await getExamSet(tx, id);
    if (!set) throw new ExamSetError(404, "Không tìm thấy đề.");
    const idx = set.selection.indexOf(from);
    if (idx < 0) throw new ExamSetError(400, "Câu này không có trong đề.");
    const current = await loadDocQuestions(tx, { ids: set.selection });
    const old = current.find((q) => q.questionId === from);
    if (!old) throw new ExamSetError(409, "Câu cần đổi đã bị xóa khỏi ngân hàng.");
    const { usable } = await loadPool(tx, set.config, set.id);
    const inSet = new Set(set.selection);
    const cands = usable.filter((q) => !inSet.has(q.questionId) && q.kind === old.kind && q.level === old.level);
    let pick: LoadedQuestion | undefined;
    if (to) {
      pick = cands.find((q) => q.questionId === to);
      if (!pick) throw new ExamSetError(400, "Câu thay thế phải cùng loại, cùng mức, đủ đáp án và chưa có trong đề.");
    } else {
      const same = cands.filter((q) => q.typeKey === old.typeKey);
      const list = same.length ? same : cands;
      pick = list[Math.floor(Math.random() * list.length)];
      if (!pick) throw new ExamSetError(409, `Ngân hàng không còn câu ${old.kind} mức ${old.level} nào khác để đổi.`);
    }
    const base = current.map((q) => (q.questionId === from ? pick! : q));
    const config = { ...set.config, pinned: set.config.pinned.filter((p) => p !== from) };
    await tx.query("UPDATE exam_sets SET config = $2 WHERE id = $1", [id, JSON.stringify(config)]);
    const r = await renderAndSave(tx, user, { ...set, config }, orderBase(base), set.shortages);
    return { ...r, replaced: { from, to: pick.questionId, code: pick.id } };
  });
}

/** Chi tiết đề cho giao diện: cấu hình, câu đã chọn (tóm tắt), các mã đề và đáp án. */
export async function examSetDetail(user: User, id: string) {
  return withUser(user, async (tx) => {
    const set = await getExamSet(tx, id);
    if (!set) return null;
    const qs = set.selection.length ? await loadDocQuestions(tx, { ids: set.selection }) : [];
    const versions = await listVersions(tx, id);
    const doc = set.document_id ? await getDocument(tx, set.document_id) : null;
    return {
      ...set,
      cells: cellsOf(set.config),
      questions: qs.map((q) => ({ questionId: q.questionId, code: q.id, kind: q.kind as QKind, level: q.level, typeKey: q.typeKey ?? null, typeName: q.typeName ?? null, stem: q.stem.slice(0, 300), reviewStatus: q.reviewStatus, pinned: set.config.pinned.includes(q.questionId) })),
      versions: versions.map((v) => ({ code: v.code, key: v.answer_key })),
      document: doc ? { id: doc.id, compile_status: doc.compile_status, page_count: doc.page_count, current_version: doc.current_version } : null,
    };
  });
}

