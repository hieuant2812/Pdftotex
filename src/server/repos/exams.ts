import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Tx } from "../db";
import { EXT_BY_MIME, type AllowedMime } from "../documents/validate";
import { INGEST_JOB } from "../jobs/ingest";
import { enqueueJob } from "../jobs/queue";
import { storage, storageKeys } from "../storage";
import { writeAudit } from "./audit";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const examMetadataSchema = z.object({
  title: z.string().trim().min(1, "Vui lòng nhập tên đề.").max(300),
  subject: z.string().trim().min(1).max(60).default("Toán"),
  schoolLevel: z.enum(["THCS", "THPT"]).nullable().optional(),
  grade: z.coerce.number().int().min(6).max(12).nullable().optional(),
  academicYear: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{4}$/, "Năm học dạng 2025-2026")
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null)),
  semester: z.enum(["HK1", "HK2", "CN"]).nullable().optional(),
  examType: optionalText(80),
  schoolName: optionalText(200),
  durationMinutes: z.coerce.number().int().min(1).max(600).nullable().optional(),
  authorName: optionalText(120),
  notes: optionalText(4000),
}).superRefine((v, ctx) => {
  if (v.grade && v.schoolLevel) {
    const expected = v.grade >= 10 ? "THPT" : "THCS";
    if (expected !== v.schoolLevel) ctx.addIssue({ code: "custom", path: ["grade"], message: `Lớp ${v.grade} thuộc cấp ${expected}.` });
  }
});
export type ExamMetadata = z.infer<typeof examMetadataSchema>;

export interface ExamRow {
  id: string;
  title: string;
  subject: string;
  school_level: string | null;
  grade: number | null;
  academic_year: string | null;
  semester: string | null;
  exam_type: string | null;
  school_name: string | null;
  duration_minutes: number | null;
  author_name: string | null;
  notes: string | null;
  status: string;
  status_message: string | null;
  page_count: number;
  created_at: Date;
  updated_at: Date;
}

export interface UploadedFile {
  filename: string;
  mime: AllowedMime;
  data: Buffer;
}

const EXAM_COLS = `id, title, subject, school_level, grade, academic_year, semester, exam_type, school_name,
  duration_minutes, author_name, notes, status, status_message, page_count, created_at, updated_at`;

/**
 * Tạo đề + lưu file vào storage + xếp job tách trang, trong một transaction DB.
 * Nếu transaction thất bại, các file đã ghi vào storage được dọn dẹp.
 */
export async function createExamWithFiles(
  tx: Tx,
  user: { id: string },
  meta: ExamMetadata,
  files: UploadedFile[],
  ip: string | null,
): Promise<{ examId: string; jobId: string }> {
  const store = storage();
  const examId = randomUUID();
  const writtenKeys: string[] = [];
  try {
    const level = meta.schoolLevel ?? (meta.grade ? (meta.grade >= 10 ? "THPT" : "THCS") : null);
    await tx.query(
      `INSERT INTO exams (id, owner_id, title, subject, school_level, grade, academic_year, semester, exam_type,
                          school_name, duration_minutes, author_name, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [examId, user.id, meta.title, meta.subject, level, meta.grade ?? null, meta.academicYear ?? null, meta.semester ?? null,
        meta.examType, meta.schoolName, meta.durationMinutes ?? null, meta.authorName, meta.notes],
    );
    for (const [i, f] of files.entries()) {
      const fileId = randomUUID();
      const key = storageKeys.sourceFile(user.id, examId, fileId, EXT_BY_MIME[f.mime]);
      await store.put(key, f.data, f.mime);
      writtenKeys.push(key);
      await tx.query(
        `INSERT INTO exam_files (id, exam_id, owner_id, original_filename, mime_type, size_bytes, sha256, storage_key, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [fileId, examId, user.id, f.filename, f.mime, f.data.length, createHash("sha256").update(f.data).digest("hex"), key, i],
      );
    }
    const jobId = await enqueueJob(tx, { ownerId: user.id, examId, type: INGEST_JOB, payload: { fileCount: files.length } });
    await writeAudit(tx, {
      actorId: user.id,
      ownerId: user.id,
      action: "exam.upload",
      entityType: "exam",
      entityId: examId,
      details: { title: meta.title, files: files.map((f) => ({ name: f.filename, size: f.data.length })) },
      ip,
    });
    return { examId, jobId };
  } catch (e) {
    await Promise.all(writtenKeys.map((k) => store.delete(k).catch(() => undefined)));
    throw e;
  }
}

/** Kiểm tra trùng file đã tải trước đó (cùng SHA-256). */
export async function findDuplicateFiles(tx: Tx, hashes: string[]) {
  const { rows } = await tx.query<{ sha256: string; exam_id: string; title: string }>(
    `SELECT DISTINCT ON (f.sha256) f.sha256, e.id AS exam_id, e.title FROM exam_files f JOIN exams e ON e.id = f.exam_id
      WHERE f.sha256 = ANY($1) AND e.deleted_at IS NULL ORDER BY f.sha256, e.created_at DESC`,
    [hashes],
  );
  return rows;
}

export async function listExams(tx: Tx, opts: { q?: string; grade?: number; status?: string; limit?: number; offset?: number } = {}) {
  const where = ["deleted_at IS NULL"];
  const params: unknown[] = [];
  if (opts.q) {
    params.push(`%${opts.q}%`);
    where.push(`(title ILIKE $${params.length} OR school_name ILIKE $${params.length})`);
  }
  if (opts.grade) {
    params.push(opts.grade);
    where.push(`grade = $${params.length}`);
  }
  if (opts.status) {
    params.push(opts.status);
    where.push(`status = $${params.length}`);
  }
  params.push(Math.min(opts.limit ?? 50, 200), opts.offset ?? 0);
  const { rows } = await tx.query<ExamRow & { thumb_page_id: string | null; total: string }>(
    `SELECT ${EXAM_COLS},
            (SELECT p.id FROM exam_pages p WHERE p.exam_id = exams.id ORDER BY page_number LIMIT 1) AS thumb_page_id,
            count(*) OVER () AS total
       FROM exams WHERE ${where.join(" AND ")}
      ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return { items: rows.map(({ total: _t, ...r }) => r), total: Number(rows[0]?.total ?? 0) };
}

export async function getExam(tx: Tx, examId: string): Promise<ExamRow | null> {
  const { rows } = await tx.query<ExamRow>(`SELECT ${EXAM_COLS} FROM exams WHERE id = $1 AND deleted_at IS NULL`, [examId]);
  return rows[0] ?? null;
}

export interface PageRow {
  id: string;
  page_number: number;
  file_id: string;
  source_page_index: number;
  width_px: number;
  height_px: number;
  render_dpi: number | null;
  rotation: 0 | 90 | 180 | 270;
  skew_correction: number;
  is_selected: boolean;
  quality: Record<string, unknown>;
}

export async function getExamPages(tx: Tx, examId: string): Promise<PageRow[]> {
  const { rows } = await tx.query<PageRow>(
    `SELECT id, page_number, file_id, source_page_index, width_px, height_px, render_dpi, rotation, skew_correction, is_selected, quality
       FROM exam_pages WHERE exam_id = $1 ORDER BY page_number`,
    [examId],
  );
  return rows;
}

export async function getExamFiles(tx: Tx, examId: string) {
  const { rows } = await tx.query<{ id: string; original_filename: string; mime_type: string; size_bytes: string; page_count: number | null }>(
    "SELECT id, original_filename, mime_type, size_bytes, page_count FROM exam_files WHERE exam_id = $1 ORDER BY sort_order",
    [examId],
  );
  return rows;
}

export async function updateExamMetadata(tx: Tx, user: { id: string }, examId: string, meta: ExamMetadata, ip: string | null) {
  const level = meta.schoolLevel ?? (meta.grade ? (meta.grade >= 10 ? "THPT" : "THCS") : null);
  const { rowCount } = await tx.query(
    `UPDATE exams SET title = $2, subject = $3, school_level = $4, grade = $5, academic_year = $6, semester = $7,
            exam_type = $8, school_name = $9, duration_minutes = $10, author_name = $11, notes = $12, metadata_source = 'teacher'
      WHERE id = $1 AND deleted_at IS NULL`,
    [examId, meta.title, meta.subject, level, meta.grade ?? null, meta.academicYear ?? null, meta.semester ?? null,
      meta.examType, meta.schoolName, meta.durationMinutes ?? null, meta.authorName, meta.notes],
  );
  if (rowCount) {
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "exam.update", entityType: "exam", entityId: examId, details: { title: meta.title }, ip });
  }
  return (rowCount ?? 0) > 0;
}

/** Xóa mềm đề: ẩn khỏi hệ thống, hủy job đang chờ. File storage được xóa để giải phóng dung lượng và bảo vệ dữ liệu. */
export async function softDeleteExam(tx: Tx, user: { id: string }, examId: string, ip: string | null) {
  const { rows } = await tx.query<{ owner_id: string }>(
    "UPDATE exams SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING owner_id",
    [examId],
  );
  if (!rows[0]) return false;
  await tx.query(
    `UPDATE ai_jobs SET cancel_requested = true,
            status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END
      WHERE exam_id = $1 AND status IN ('queued', 'running')`,
    [examId],
  );
  await writeAudit(tx, { actorId: user.id, ownerId: rows[0].owner_id, action: "exam.delete", entityType: "exam", entityId: examId, ip });
  return { ownerId: rows[0].owner_id };
}

export const pageUpdateSchema = z.object({
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
  skewCorrection: z.number().min(-15).max(15).optional(),
  isSelected: z.boolean().optional(),
});

export async function updatePage(tx: Tx, user: { id: string }, examId: string, pageId: string, patch: z.infer<typeof pageUpdateSchema>) {
  const { rows } = await tx.query<PageRow>(
    `UPDATE exam_pages SET rotation = COALESCE($3, rotation), skew_correction = COALESCE($4, skew_correction),
            is_selected = COALESCE($5, is_selected)
      WHERE id = $2 AND exam_id = $1
      RETURNING id, page_number, file_id, source_page_index, width_px, height_px, render_dpi, rotation, skew_correction, is_selected, quality`,
    [examId, pageId, patch.rotation ?? null, patch.skewCorrection ?? null, patch.isSelected ?? null],
  );
  if (rows[0]) {
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "page.update", entityType: "exam_page", entityId: pageId, details: patch });
  }
  return rows[0] ?? null;
}

export async function setAllPagesSelected(tx: Tx, examId: string, selected: boolean) {
  await tx.query("UPDATE exam_pages SET is_selected = $2 WHERE exam_id = $1", [examId, selected]);
}

export async function getPageImageInfo(tx: Tx, examId: string, pageId: string) {
  const { rows } = await tx.query<{ id: string; owner_id: string; image_key: string; thumb_key: string; rotation: number; skew_correction: number }>(
    `SELECT p.id, p.owner_id, p.image_key, p.thumb_key, p.rotation, p.skew_correction
       FROM exam_pages p JOIN exams e ON e.id = p.exam_id
      WHERE p.id = $2 AND p.exam_id = $1 AND e.deleted_at IS NULL`,
    [examId, pageId],
  );
  return rows[0] ?? null;
}

export async function deleteExamStorage(ownerId: string, examId: string) {
  await storage().deletePrefix(storageKeys.examPrefix(ownerId, examId));
}
