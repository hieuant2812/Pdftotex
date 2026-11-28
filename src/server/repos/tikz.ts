import { z } from "zod";
import { type FigureCheck, figureSpecSchema } from "@/lib/tikz/figure";
import { generateUniqueId, tikzId } from "@/lib/ids";
import type { Tx } from "../db";
import { storage } from "../storage";
import type { FullCheck } from "../tikz/build";
import { writeAudit } from "./audit";

export const diagramInputSchema = z.object({
  title: z.string().trim().max(200).default(""),
  spec: figureSpecSchema.nullable().optional(),
  tikz: z.string().min(1, "Chưa có mã TikZ").max(60_000),
  questionId: z.string().uuid().nullable().optional(),
});
export type DiagramInput = z.infer<typeof diagramInputSchema>;

export interface DiagramRow {
  id: string;
  public_id: string;
  title: string;
  figure_kind: string;
  question_id: string | null;
  exam_id: string | null;
  question_code: string | null;
  question_number: string | null;
  spec: unknown;
  tikz_source: string;
  checks: FigureCheck[];
  validation_status: "not_checked" | "compiled" | "compile_failed" | "needs_teacher" | "teacher_approved";
  render_key: string | null;
  width_cm: number | null;
  height_cm: number | null;
  current_version: number;
  approved_at: Date | null;
  updated_at: Date;
}

const SELECT = `SELECT d.id, d.public_id, d.title, d.figure_kind, d.question_id, d.exam_id, q.code AS question_code,
       q.source_question_number AS question_number, d.spec, d.tikz_source, d.checks, d.validation_status, d.render_key,
       d.width_cm, d.height_cm, d.current_version, d.approved_at, d.updated_at
  FROM tikz_diagrams d LEFT JOIN questions q ON q.id = d.question_id`;

export async function listDiagrams(tx: Tx, opts: { questionId?: string | null; examId?: string | null; limit?: number } = {}) {
  const { rows } = await tx.query<DiagramRow>(
    `${SELECT} WHERE d.deleted_at IS NULL AND ($1::uuid IS NULL OR d.question_id = $1) AND ($2::uuid IS NULL OR d.exam_id = $2)
      ORDER BY d.updated_at DESC LIMIT $3`,
    [opts.questionId ?? null, opts.examId ?? null, opts.limit ?? 100],
  );
  return rows;
}

export async function getDiagram(tx: Tx, id: string) {
  const { rows } = await tx.query<DiagramRow>(`${SELECT} WHERE d.id = $1 AND d.deleted_at IS NULL`, [id]);
  return rows[0] ?? null;
}

export async function listVersions(tx: Tx, id: string) {
  const { rows } = await tx.query<{ version: number; origin: string; tikz_source: string; spec: unknown; created_at: Date }>(
    "SELECT version, origin, tikz_source, spec, created_at FROM tikz_versions WHERE diagram_id = $1 ORDER BY version DESC",
    [id],
  );
  return rows;
}

async function questionContext(tx: Tx, questionId: string | null | undefined) {
  if (!questionId) return null;
  const { rows } = await tx.query<{ id: string; source_exam_id: string | null; grade: number | null; school_level: "THCS" | "THPT" | null }>(
    "SELECT id, source_exam_id, grade, school_level FROM questions WHERE id = $1 AND deleted_at IS NULL",
    [questionId],
  );
  if (!rows[0]) throw new TikzError(404, "Không tìm thấy câu hỏi để gắn hình.");
  return rows[0];
}

export class TikzError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function saveRender(ownerId: string, diagramId: string, version: number, png: Buffer | null) {
  if (!png) return null;
  const key = `tikz/${ownerId}/${diagramId}/v${version}.png`;
  await storage().put(key, png, "image/png");
  return key;
}

/** Trạng thái hình của câu hỏi theo hình gắn với câu (hình đã duyệt mới là "passed"). */
async function syncQuestionStatus(tx: Tx, questionId: string | null) {
  if (!questionId) return;
  await tx.query(
    `UPDATE questions q SET tikz_validation_status = COALESCE((
        SELECT CASE WHEN bool_or(d.validation_status = 'teacher_approved') THEN 'passed'
                    WHEN bool_or(d.validation_status = 'compile_failed') THEN 'failed'
                    WHEN bool_or(d.validation_status = 'needs_teacher') THEN 'needs_teacher'
                    ELSE 'not_checked' END
          FROM tikz_diagrams d WHERE d.question_id = q.id AND d.deleted_at IS NULL), 'not_applicable')
      WHERE q.id = $1`,
    [questionId],
  );
}

export async function createDiagram(tx: Tx, user: { id: string }, input: DiagramInput, figureKind: string, check: FullCheck) {
  const q = await questionContext(tx, input.questionId);
  const publicId = await generateUniqueId(
    () => tikzId({ schoolLevel: q?.school_level ?? null, grade: q?.grade ?? null, year: new Date().getFullYear(), subject: "Toán" }),
    async (id) => ((await tx.query("SELECT 1 FROM tikz_diagrams WHERE public_id = $1", [id])).rowCount ?? 0) > 0,
  );
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO tikz_diagrams (public_id, owner_id, question_id, exam_id, figure_kind, title, spec, tikz_source, checks, compile_log,
        validation_status, width_cm, height_cm)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [publicId, user.id, q?.id ?? null, q?.source_exam_id ?? null, figureKind, input.title, input.spec ? JSON.stringify(input.spec) : null, input.tikz,
      JSON.stringify(check.checks), check.compile.log.slice(-8000), check.status, check.compile.widthCm, check.compile.heightCm],
  );
  const id = rows[0].id;
  const key = await saveRender(user.id, id, 1, check.compile.png);
  await tx.query("UPDATE tikz_diagrams SET render_key = $2 WHERE id = $1", [id, key]);
  await tx.query("INSERT INTO tikz_versions (diagram_id, version, origin, tikz_source, spec, created_by) VALUES ($1, 1, $2, $3, $4, $5)", [
    id, input.spec ? "engine" : "teacher_edit", input.tikz, input.spec ? JSON.stringify(input.spec) : null, user.id,
  ]);
  if (q) await tx.query("UPDATE questions SET has_figure = true WHERE id = $1", [q.id]);
  await syncQuestionStatus(tx, q?.id ?? null);
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "tikz.create", entityType: "tikz_diagram", entityId: id, details: { publicId, status: check.status } });
  return (await getDiagram(tx, id))!;
}

/** Sửa hình: luôn tạo phiên bản mới; hình đã duyệt quay về chờ duyệt (phải duyệt lại). */
export async function updateDiagram(tx: Tx, user: { id: string }, id: string, input: DiagramInput, figureKind: string, check: FullCheck, origin: "teacher_edit" | "restore" | "engine" = "teacher_edit") {
  const cur = await tx.query<{ current_version: number; owner_id: string; question_id: string | null }>(
    "SELECT current_version, owner_id, question_id FROM tikz_diagrams WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    [id],
  );
  if (!cur.rows[0]) throw new TikzError(404, "Không tìm thấy hình.");
  const q = input.questionId === undefined ? null : await questionContext(tx, input.questionId);
  const version = cur.rows[0].current_version + 1;
  const key = await saveRender(cur.rows[0].owner_id, id, version, check.compile.png);
  await tx.query(
    `UPDATE tikz_diagrams SET title = $2, spec = $3, tikz_source = $4, checks = $5, compile_log = $6, validation_status = $7,
            width_cm = $8, height_cm = $9, render_key = $10, current_version = $11, figure_kind = $12,
            question_id = CASE WHEN $13 THEN $14::uuid ELSE question_id END,
            exam_id = CASE WHEN $13 THEN $15::uuid ELSE exam_id END,
            approved_by = NULL, approved_at = NULL, updated_at = now()
      WHERE id = $1`,
    [id, input.title, input.spec ? JSON.stringify(input.spec) : null, input.tikz, JSON.stringify(check.checks), check.compile.log.slice(-8000), check.status,
      check.compile.widthCm, check.compile.heightCm, key, version, figureKind, input.questionId !== undefined, q?.id ?? null, q?.source_exam_id ?? null],
  );
  await tx.query("INSERT INTO tikz_versions (diagram_id, version, origin, tikz_source, spec, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [
    id, version, origin, input.tikz, input.spec ? JSON.stringify(input.spec) : null, user.id,
  ]);
  await syncQuestionStatus(tx, cur.rows[0].question_id);
  if (q && q.id !== cur.rows[0].question_id) {
    await tx.query("UPDATE questions SET has_figure = true WHERE id = $1", [q.id]);
    await syncQuestionStatus(tx, q.id);
  }
  await writeAudit(tx, { actorId: user.id, ownerId: cur.rows[0].owner_id, action: "tikz.update", entityType: "tikz_diagram", entityId: id, details: { version, status: check.status } });
  return (await getDiagram(tx, id))!;
}

/** Giáo viên duyệt: chỉ khi lần biên dịch gần nhất thành công và không còn bước kiểm tra lỗi. */
export async function approveDiagram(tx: Tx, user: { id: string }, id: string) {
  const d = await getDiagram(tx, id);
  if (!d) throw new TikzError(404, "Không tìm thấy hình.");
  if (d.validation_status === "compile_failed" || d.validation_status === "not_checked") throw new TikzError(409, "Hình chưa biên dịch được, chưa thể duyệt.");
  const failed = d.checks.filter((c) => c.status === "failed");
  if (failed.length) throw new TikzError(409, `Còn ${failed.length} bước kiểm tra lỗi: ${failed.map((c) => c.label).join(", ")}.`);
  await tx.query("UPDATE tikz_diagrams SET validation_status = 'teacher_approved', approved_by = $2, approved_at = now(), updated_at = now() WHERE id = $1", [id, user.id]);
  await syncQuestionStatus(tx, d.question_id);
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "tikz.approve", entityType: "tikz_diagram", entityId: id, details: { version: d.current_version } });
  return (await getDiagram(tx, id))!;
}

export async function deleteDiagram(tx: Tx, user: { id: string }, id: string) {
  const { rows } = await tx.query<{ owner_id: string; question_id: string | null }>(
    "UPDATE tikz_diagrams SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING owner_id, question_id",
    [id],
  );
  if (!rows[0]) return false;
  await syncQuestionStatus(tx, rows[0].question_id);
  await writeAudit(tx, { actorId: user.id, ownerId: rows[0].owner_id, action: "tikz.delete", entityType: "tikz_diagram", entityId: id });
  return true;
}

/** Hình đã duyệt của các câu trong đề (dùng khi xuất file). */
export async function approvedDiagramsForExam(tx: Tx, examId: string) {
  const { rows } = await tx.query<{ question_id: string; tikz_source: string; public_id: string }>(
    `SELECT DISTINCT ON (d.question_id) d.question_id, d.tikz_source, d.public_id
       FROM tikz_diagrams d JOIN questions q ON q.id = d.question_id
      WHERE q.source_exam_id = $1 AND d.deleted_at IS NULL AND d.validation_status = 'teacher_approved'
      ORDER BY d.question_id, d.approved_at DESC`,
    [examId],
  );
  return new Map(rows.map((r) => [r.question_id, r]));
}

/** Thông tin ngắn của câu hỏi khi mở TikZ Studio từ thẻ câu hỏi. */
export async function questionBrief(tx: Tx, questionId: string) {
  const { rows } = await tx.query<{ id: string; code: string | null; public_id: string; source_question_number: string | null; content: string; source_exam_id: string | null; exam_title: string | null }>(
    `SELECT q.id, q.code, q.public_id, q.source_question_number, q.content, q.source_exam_id, e.title AS exam_title
       FROM questions q LEFT JOIN exams e ON e.id = q.source_exam_id WHERE q.id = $1 AND q.deleted_at IS NULL`,
    [questionId],
  );
  return rows[0] ?? null;
}

/** Hình đã duyệt của một danh sách câu hỏi. */
export async function approvedDiagramsFor(tx: Tx, questionIds: string[]) {
  if (!questionIds.length) return new Map<string, { question_id: string; tikz_source: string; public_id: string }>();
  const { rows } = await tx.query<{ question_id: string; tikz_source: string; public_id: string }>(
    `SELECT DISTINCT ON (d.question_id) d.question_id, d.tikz_source, d.public_id
       FROM tikz_diagrams d
      WHERE d.question_id = ANY($1::uuid[]) AND d.deleted_at IS NULL AND d.validation_status = 'teacher_approved'
      ORDER BY d.question_id, d.approved_at DESC`,
    [questionIds],
  );
  return new Map(rows.map((r) => [r.question_id, r]));
}
