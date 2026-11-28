import { z } from "zod";
import { hasErrors, isAnswerComplete, parseTrondethi, type QKind } from "@/lib/trondethi";
import type { Tx } from "../db";
import { writeAudit } from "./audit";
import { KIND_OF, TYPE_OF } from "./questions";

export class BankError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// ----------------------------------------------------------------------------- tìm kiếm
export const searchSchema = z.object({
  q: z.string().trim().max(200).optional(),
  grade: z.coerce.number().int().min(6).max(12).optional(),
  kind: z.enum(["TN", "DS", "TLN"]).optional(),
  level: z.enum(["NB", "TH", "VD", "none"]).optional(),
  /** Tiền tố mã dạng, ví dụ C1-B2 hoặc C1-B2-D123 (theo lớp đã chọn). */
  type: z.string().trim().max(30).optional(),
  review: z.enum(["pending", "approved", "rejected", "changes_requested"]).optional(),
  collection: z.string().uuid().optional(),
  exam: z.string().uuid().optional(),
  tag: z.string().trim().max(40).optional(),
  figure: z.enum(["yes", "no"]).optional(),
  answer: z.enum(["missing", "has"]).optional(),
  duplicates: z.enum(["hide", "only"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type SearchInput = z.infer<typeof searchSchema>;

export interface BankRow {
  id: string;
  public_id: string;
  code: string | null;
  kind: QKind;
  grade: number | null;
  difficulty: string | null;
  content: string;
  latex_source: string | null;
  correct_answer: string | null;
  teacher_review_status: string;
  review_note: string | null;
  math_validation_status: string;
  tikz_validation_status: string;
  has_figure: boolean;
  answer_source: string | null;
  duplicate_of: string | null;
  duplicate_code: string | null;
  exam_id: string | null;
  exam_title: string | null;
  source_question_number: string | null;
  dkey: string | null;
  type_name: string | null;
  tags: string[];
  score: number | null;
  current_version: number;
  updated_at: Date;
}

const CODE_LIKE = /^(T\d|MATH-|[A-Z]\d*-)/i;

export async function searchQuestions(tx: Tx, f: SearchInput) {
  const q = f.q?.trim() || null;
  const codeLike = !!q && CODE_LIKE.test(q) && !/\s/.test(q);
  const params: unknown[] = [
    q, codeLike, f.grade ?? null, f.kind ? TYPE_OF[f.kind] : null, f.level ?? null, f.type ?? null, f.review ?? null,
    f.collection ?? null, f.exam ?? null, f.tag ?? null, f.figure ?? null, f.answer ?? null, f.duplicates ?? null, f.limit, f.offset,
  ];
  const { rows } = await tx.query<BankRow & { question_type: string; total: string }>(
    `WITH base AS (
       SELECT q.*, t.dkey, t.name AS type_name,
              CASE WHEN $1::text IS NULL OR $2 THEN NULL ELSE similarity(app_unaccent(q.content), app_unaccent($1)) END AS score
         FROM questions q
         LEFT JOIN math_problem_types t ON t.id = q.problem_type_id
        WHERE q.deleted_at IS NULL AND q.parent_id IS NULL
          AND ($1::text IS NULL OR (
                CASE WHEN $2 THEN q.code ILIKE $1 || '%' OR q.public_id ILIKE $1 || '%'
                       OR EXISTS (SELECT 1 FROM question_code_aliases a WHERE a.question_id = q.id AND a.code ILIKE $1 || '%')
                     ELSE app_unaccent(q.content) LIKE '%' || app_unaccent($1) || '%'
                       OR app_unaccent(COALESCE(q.latex_source, '')) LIKE '%' || app_unaccent($1) || '%'
                       OR app_unaccent(q.content) % app_unaccent($1) END))
          AND ($3::int IS NULL OR q.grade = $3)
          AND ($4::text IS NULL OR q.question_type = $4)
          AND ($5::text IS NULL OR ($5 = 'none' AND q.difficulty IS NULL) OR q.difficulty = $5)
          AND ($6::text IS NULL OR t.dkey LIKE $6 || '%')
          AND ($7::text IS NULL OR q.teacher_review_status = $7)
          AND ($8::uuid IS NULL OR EXISTS (SELECT 1 FROM question_collection_items ci WHERE ci.collection_id = $8 AND ci.question_id = q.id))
          AND ($9::uuid IS NULL OR q.source_exam_id = $9)
          AND ($10::text IS NULL OR EXISTS (SELECT 1 FROM question_tags g WHERE g.question_id = q.id AND g.tag = $10))
          AND ($11::text IS NULL OR q.has_figure = ($11 = 'yes'))
          AND ($12::text IS NULL OR (q.correct_answer IS NULL) = ($12 = 'missing'))
          AND ($13::text IS NULL OR (q.duplicate_of IS NULL) = ($13 = 'hide'))
     )
     SELECT b.id, b.public_id, b.code, b.question_type, b.grade, b.difficulty, b.content, b.latex_source, b.correct_answer,
            b.teacher_review_status, b.review_note, b.math_validation_status, b.tikz_validation_status, b.has_figure, b.answer_source,
            b.duplicate_of, d.code AS duplicate_code, b.source_exam_id AS exam_id, e.title AS exam_title, b.source_question_number,
            b.dkey, b.type_name, b.score, b.current_version, b.updated_at,
            COALESCE((SELECT array_agg(g.tag ORDER BY g.tag) FROM question_tags g WHERE g.question_id = b.id), '{}') AS tags,
            count(*) OVER () AS total
       FROM base b
       LEFT JOIN exams e ON e.id = b.source_exam_id
       LEFT JOIN questions d ON d.id = b.duplicate_of
      ORDER BY ${q && !codeLike ? "b.score DESC NULLS LAST," : ""} b.updated_at DESC
      LIMIT $14 OFFSET $15`,
    params,
  );
  return {
    total: Number(rows[0]?.total ?? 0),
    items: rows.map(({ question_type, total: _t, ...r }) => ({ ...r, kind: KIND_OF[question_type] ?? "TN" })) as BankRow[],
  };
}

// ----------------------------------------------------------------------------- câu gần giống / trùng
/** Câu có nội dung gần giống (so khớp trigram trên văn bản bỏ dấu). Không phải tìm kiếm ngữ nghĩa bằng AI. */
export async function similarQuestions(tx: Tx, id: string, threshold = 0.45, limit = 10) {
  const { rows } = await tx.query<{ id: string; code: string | null; public_id: string; content: string; score: number; duplicate_of: string | null; exam_title: string | null }>(
    `SELECT x.id, x.code, x.public_id, x.content, similarity(app_unaccent(x.content), app_unaccent(q.content)) AS score, x.duplicate_of, e.title AS exam_title
       FROM questions q JOIN questions x ON x.id <> q.id AND x.deleted_at IS NULL AND x.parent_id IS NULL
       LEFT JOIN exams e ON e.id = x.source_exam_id
      WHERE q.id = $1 AND similarity(app_unaccent(x.content), app_unaccent(q.content)) >= $2
      ORDER BY score DESC LIMIT $3`,
    [id, threshold, limit],
  );
  return rows;
}

/** Quét cả ngân hàng tìm các cặp câu gần trùng (chưa đánh dấu). */
export async function duplicateCandidates(tx: Tx, threshold = 0.7, limit = 100) {
  await tx.query("SELECT set_limit($1)", [threshold]);
  const { rows } = await tx.query<{ a_id: string; a_code: string | null; a_content: string; b_id: string; b_code: string | null; b_content: string; score: number; a_exam: string | null; b_exam: string | null }>(
    `SELECT a.id AS a_id, COALESCE(a.code, a.public_id) AS a_code, a.content AS a_content, ea.title AS a_exam,
            b.id AS b_id, COALESCE(b.code, b.public_id) AS b_code, b.content AS b_content, eb.title AS b_exam,
            similarity(app_unaccent(a.content), app_unaccent(b.content)) AS score
       FROM questions a
       JOIN questions b ON a.id < b.id AND app_unaccent(a.content) % app_unaccent(b.content)
       LEFT JOIN exams ea ON ea.id = a.source_exam_id
       LEFT JOIN exams eb ON eb.id = b.source_exam_id
      WHERE a.deleted_at IS NULL AND b.deleted_at IS NULL AND a.parent_id IS NULL AND b.parent_id IS NULL
        AND a.duplicate_of IS NULL AND b.duplicate_of IS NULL AND length(a.content) > 8
      ORDER BY score DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

/** Giáo viên xác nhận câu trùng (câu này là bản trùng của câu gốc) hoặc bỏ đánh dấu. */
export async function markDuplicate(tx: Tx, user: { id: string }, id: string, ofId: string | null) {
  if (ofId === id) throw new BankError(400, "Câu không thể trùng với chính nó.");
  if (ofId) {
    const { rows } = await tx.query<{ duplicate_of: string | null }>("SELECT duplicate_of FROM questions WHERE id = $1 AND deleted_at IS NULL", [ofId]);
    if (!rows[0]) throw new BankError(404, "Không tìm thấy câu gốc.");
    if (rows[0].duplicate_of) throw new BankError(400, "Câu gốc đang được đánh dấu là bản trùng của câu khác; hãy chọn câu gốc thật.");
  }
  const { rowCount } = await tx.query("UPDATE questions SET duplicate_of = $2 WHERE id = $1 AND deleted_at IS NULL", [id, ofId]);
  if (!rowCount) throw new BankError(404, "Không tìm thấy câu hỏi.");
  if (ofId) await tx.query("UPDATE questions SET duplicate_of = $2 WHERE duplicate_of = $1", [id, ofId]);
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "question.duplicate", entityType: "question", entityId: id, details: { of: ofId } });
}

// ----------------------------------------------------------------------------- thẻ
export const tagsSchema = z.array(z.string().trim().min(1).max(40).regex(/^[^,;]+$/, "Thẻ không chứa dấu phẩy")).max(20);

export async function setTags(tx: Tx, id: string, tags: string[]) {
  const uniq = [...new Set(tags.map((t) => t.trim()))];
  if (!(await tx.query("SELECT 1 FROM questions WHERE id = $1 AND deleted_at IS NULL", [id])).rowCount) throw new BankError(404, "Không tìm thấy câu hỏi.");
  await tx.query("DELETE FROM question_tags WHERE question_id = $1", [id]);
  for (const t of uniq) await tx.query("INSERT INTO question_tags (question_id, tag) VALUES ($1, $2)", [id, t]);
  return uniq;
}

export async function listTags(tx: Tx) {
  const { rows } = await tx.query<{ tag: string; n: string }>(
    "SELECT g.tag, count(*) AS n FROM question_tags g JOIN questions q ON q.id = g.question_id AND q.deleted_at IS NULL GROUP BY g.tag ORDER BY g.tag",
  );
  return rows.map((r) => ({ tag: r.tag, count: Number(r.n) }));
}

// ----------------------------------------------------------------------------- duyệt
export const reviewSchema = z.object({
  status: z.enum(["approved", "rejected", "changes_requested", "pending"]),
  note: z.string().trim().max(1000).optional(),
});

/** Giáo viên duyệt câu. Chỉ duyệt được câu đúng cấu trúc, đủ đáp án, và đáp án AI không bị SymPy bác. */
export async function reviewQuestion(tx: Tx, user: { id: string }, id: string, input: z.infer<typeof reviewSchema>) {
  const { rows } = await tx.query<{ latex_source: string | null; difficulty: string | null; answer_source: string | null; math_validation_status: string; owner_id: string }>(
    "SELECT latex_source, difficulty, answer_source, math_validation_status, owner_id FROM questions WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    [id],
  );
  const r = rows[0];
  if (!r) throw new BankError(404, "Không tìm thấy câu hỏi.");
  if (input.status === "approved") {
    const p = r.latex_source ? parseTrondethi(r.latex_source, "extract").questions[0] : undefined;
    if (!p) throw new BankError(409, "Câu chưa có mã LaTeX đọc được.");
    if (hasErrors(p)) throw new BankError(409, `Câu còn lỗi cấu trúc: ${p.issues.filter((i) => i.severity === "error").map((i) => i.message).join("; ")}`);
    if (!isAnswerComplete(p)) throw new BankError(409, "Câu chưa đủ đáp án.");
    if (r.answer_source === "ai" && r.math_validation_status === "failed") throw new BankError(409, "Đáp án do AI giải đã bị SymPy bác; sửa đáp án trước khi duyệt.");
    if (!r.difficulty && !p.level) throw new BankError(409, "Câu chưa chốt mức độ.");
  }
  if ((input.status === "rejected" || input.status === "changes_requested") && !input.note) throw new BankError(400, "Ghi rõ lý do khi từ chối hoặc yêu cầu sửa.");
  await tx.query(
    "UPDATE questions SET teacher_review_status = $2, review_note = $3, reviewed_by = $4, reviewed_at = CASE WHEN $2 = 'pending' THEN NULL ELSE now() END WHERE id = $1",
    [id, input.status, input.note || null, input.status === "pending" ? null : user.id],
  );
  await writeAudit(tx, { actorId: user.id, ownerId: r.owner_id, action: "question.review", entityType: "question", entityId: id, details: { status: input.status } });
}

/** Bản nháp tự lưu khi đang sửa ở màn hình duyệt (không tạo phiên bản cho tới khi bấm Lưu). */
export async function saveDraft(tx: Tx, id: string, latex: string | null) {
  if (!(await tx.query("SELECT 1 FROM questions WHERE id = $1 AND deleted_at IS NULL", [id])).rowCount) throw new BankError(404, "Không tìm thấy câu hỏi.");
  if (latex === null) await tx.query("DELETE FROM question_metadata WHERE question_id = $1 AND key = 'draft'", [id]);
  else {
    await tx.query(
      `INSERT INTO question_metadata (question_id, key, value) VALUES ($1, 'draft', $2)
       ON CONFLICT (question_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [id, JSON.stringify({ latex, savedAt: new Date().toISOString() })],
    );
  }
}

export interface ReviewItem {
  id: string;
  public_id: string;
  code: string | null;
  kind: QKind;
  latex_source: string | null;
  difficulty: string | null;
  teacher_review_status: string;
  review_note: string | null;
  math_validation_status: string;
  answer_source: string | null;
  tikz_validation_status: string;
  has_figure: boolean;
  exam_id: string | null;
  exam_title: string | null;
  page_id: string | null;
  page_number: number | null;
  source_bbox: { x: number; y: number; w: number; h: number } | null;
  source_question_number: string | null;
  dkey: string | null;
  type_name: string | null;
  current_version: number;
  draft: { latex: string; savedAt: string } | null;
  tags: string[];
  versions: { version: number; origin: string; created_at: Date; latex: string | null }[];
}

export async function getReviewItem(tx: Tx, id: string): Promise<ReviewItem | null> {
  const { rows } = await tx.query<ReviewItem & { question_type: string }>(
    `SELECT q.id, q.public_id, q.code, q.question_type, q.latex_source, q.difficulty, q.teacher_review_status, q.review_note, q.math_validation_status,
            q.answer_source, q.tikz_validation_status, q.has_figure, q.source_exam_id AS exam_id, e.title AS exam_title, q.source_page_id AS page_id,
            p.page_number, q.source_bbox, q.source_question_number, t.dkey, t.name AS type_name, q.current_version,
            (SELECT m.value FROM question_metadata m WHERE m.question_id = q.id AND m.key = 'draft') AS draft,
            COALESCE((SELECT array_agg(g.tag ORDER BY g.tag) FROM question_tags g WHERE g.question_id = q.id), '{}') AS tags,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('version', v.version, 'origin', v.origin, 'created_at', v.created_at, 'latex', v.snapshot->>'latex') ORDER BY v.version DESC)
                        FROM question_versions v WHERE v.question_id = q.id), '[]'::jsonb) AS versions
       FROM questions q
       LEFT JOIN exams e ON e.id = q.source_exam_id
       LEFT JOIN exam_pages p ON p.id = q.source_page_id
       LEFT JOIN math_problem_types t ON t.id = q.problem_type_id
      WHERE q.id = $1 AND q.deleted_at IS NULL`,
    [id],
  );
  if (!rows[0]) return null;
  const { question_type, ...r } = rows[0];
  return { ...r, kind: KIND_OF[question_type] ?? "TN" };
}

/** Danh sách id cần duyệt theo đề / bộ sưu tập / trạng thái (thứ tự ổn định). */
export async function reviewQueue(tx: Tx, sel: { exam?: string; collection?: string; status?: string; ids?: string[] }) {
  const { rows } = await tx.query<{ id: string; teacher_review_status: string }>(
    `SELECT q.id, q.teacher_review_status FROM questions q
       LEFT JOIN exam_pages p ON p.id = q.source_page_id
       LEFT JOIN question_collection_items ci ON ci.question_id = q.id AND ci.collection_id = $2
      WHERE q.deleted_at IS NULL AND q.parent_id IS NULL
        AND ($1::uuid IS NULL OR q.source_exam_id = $1)
        AND ($2::uuid IS NULL OR ci.collection_id IS NOT NULL)
        AND ($3::text IS NULL OR q.teacher_review_status = $3)
        AND ($4::uuid[] IS NULL OR q.id = ANY($4::uuid[]))
      ORDER BY ci.sort_order NULLS LAST, q.source_exam_id, p.page_number NULLS LAST, q.sort_index NULLS LAST, q.created_at
      LIMIT 1000`,
    [sel.exam ?? null, sel.collection ?? null, sel.status ?? null, sel.ids ?? null],
  );
  return rows;
}

// ----------------------------------------------------------------------------- bộ sưu tập
export const collectionSchema = z.object({
  name: z.string().trim().min(1, "Chưa đặt tên").max(120),
  description: z.string().trim().max(500).optional(),
  parentId: z.string().uuid().nullable().optional(),
});

export async function listCollections(tx: Tx) {
  const { rows } = await tx.query<{ id: string; name: string; description: string | null; parent_id: string | null; count: string; updated_at: Date }>(
    `SELECT c.id, c.name, c.description, c.parent_id, c.updated_at,
            (SELECT count(*) FROM question_collection_items i JOIN questions q ON q.id = i.question_id AND q.deleted_at IS NULL WHERE i.collection_id = c.id) AS count
       FROM question_collections c WHERE c.deleted_at IS NULL ORDER BY c.name`,
  );
  return rows.map((r) => ({ ...r, count: Number(r.count) }));
}

export async function createCollection(tx: Tx, user: { id: string }, input: z.infer<typeof collectionSchema>) {
  const { rows } = await tx.query<{ id: string }>(
    "INSERT INTO question_collections (owner_id, name, description, parent_id) VALUES ($1,$2,$3,$4) RETURNING id",
    [user.id, input.name, input.description ?? null, input.parentId ?? null],
  );
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "collection.create", entityType: "collection", entityId: rows[0].id });
  return rows[0].id;
}

export async function updateCollection(tx: Tx, user: { id: string }, id: string, input: z.infer<typeof collectionSchema>) {
  const { rowCount } = await tx.query("UPDATE question_collections SET name = $2, description = $3, updated_at = now() WHERE id = $1 AND deleted_at IS NULL", [id, input.name, input.description ?? null]);
  if (!rowCount) throw new BankError(404, "Không tìm thấy bộ sưu tập.");
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "collection.update", entityType: "collection", entityId: id });
}

export async function deleteCollection(tx: Tx, user: { id: string }, id: string) {
  const { rowCount } = await tx.query("UPDATE question_collections SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL", [id]);
  if (!rowCount) throw new BankError(404, "Không tìm thấy bộ sưu tập.");
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "collection.delete", entityType: "collection", entityId: id });
}

export async function addToCollection(tx: Tx, id: string, questionIds: string[]) {
  if (!(await tx.query("SELECT 1 FROM question_collections WHERE id = $1 AND deleted_at IS NULL", [id])).rowCount) throw new BankError(404, "Không tìm thấy bộ sưu tập.");
  const own = await tx.query<{ id: string }>("SELECT id FROM questions WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL", [questionIds]);
  if (own.rows.length !== new Set(questionIds).size) throw new BankError(404, "Có câu hỏi không tồn tại.");
  const max = (await tx.query<{ m: number | null }>("SELECT max(sort_order) AS m FROM question_collection_items WHERE collection_id = $1", [id])).rows[0].m ?? 0;
  let n = max;
  for (const qid of questionIds) {
    n++;
    await tx.query("INSERT INTO question_collection_items (collection_id, question_id, sort_order) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [id, qid, n]);
  }
  await tx.query("UPDATE question_collections SET updated_at = now() WHERE id = $1", [id]);
}

export async function removeFromCollection(tx: Tx, id: string, questionIds: string[]) {
  await tx.query("DELETE FROM question_collection_items WHERE collection_id = $1 AND question_id = ANY($2::uuid[])", [id, questionIds]);
  await tx.query("UPDATE question_collections SET updated_at = now() WHERE id = $1", [id]);
}

export async function collectionQuestionIds(tx: Tx, id: string) {
  const { rows } = await tx.query<{ question_id: string }>(
    "SELECT i.question_id FROM question_collection_items i JOIN questions q ON q.id = i.question_id AND q.deleted_at IS NULL WHERE i.collection_id = $1 ORDER BY i.sort_order",
    [id],
  );
  return rows.map((r) => r.question_id);
}
