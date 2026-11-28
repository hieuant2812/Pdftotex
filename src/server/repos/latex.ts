import crypto from "node:crypto";
import { z } from "zod";
import { type DetectedTemplate, detectTemplate } from "@/lib/latex/detect";
import type { Tx } from "../db";
import { type DocCompileResult, type Engine, SAFE_NAME, screenTemplateFile } from "../latex/sandbox";
import { storage } from "../storage";
import { writeAudit } from "./audit";

export class LatexError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const sha = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

// ------------------------------------------------------------------------------------------ mẫu
export const templateInputSchema = z.object({
  name: z.string().trim().min(1, "Chưa đặt tên mẫu").max(120),
  description: z.string().trim().max(1000).default(""),
  engine: z.enum(["xelatex", "lualatex", "pdflatex"]).default("xelatex"),
  preamble: z.string().max(100_000).default(""),
});
export type TemplateInput = z.infer<typeof templateInputSchema>;

export interface TemplateRow {
  id: string;
  owner_id: string | null;
  name: string;
  description: string | null;
  kind: "builtin" | "trondethi" | "custom";
  engine: Engine;
  preamble: string;
  detected: Partial<DetectedTemplate>;
  is_default: boolean;
  files: { id: string; filename: string; size_bytes: number; sha256: string }[];
  updated_at: Date;
}

const TEMPLATE_SELECT = `SELECT t.id, t.owner_id, t.name, t.description, t.kind, t.engine, t.preamble, t.detected, t.is_default, t.updated_at,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'filename', f.filename, 'size_bytes', f.size_bytes, 'sha256', f.sha256) ORDER BY f.filename)
                FROM latex_template_files f WHERE f.template_id = t.id), '[]'::jsonb) AS files
  FROM latex_templates t`;

export async function listTemplates(tx: Tx) {
  const { rows } = await tx.query<TemplateRow>(`${TEMPLATE_SELECT} WHERE t.deleted_at IS NULL ORDER BY t.owner_id NULLS FIRST, t.updated_at DESC`);
  return rows;
}

export async function getTemplate(tx: Tx, id: string) {
  const { rows } = await tx.query<TemplateRow>(`${TEMPLATE_SELECT} WHERE t.id = $1 AND t.deleted_at IS NULL`, [id]);
  return rows[0] ?? null;
}

export const MAX_TEMPLATE_FILE = 2 * 1024 * 1024;
const TEMPLATE_EXT = /\.(sty|cls|tex|def|cfg|clo|png|jpg|jpeg|pdf)$/i;

function validateFiles(files: { name: string; data: Buffer }[]) {
  for (const f of files) {
    if (!SAFE_NAME.test(f.name) || f.name === "main.tex") throw new LatexError(400, `Tên file "${f.name}" không hợp lệ (chỉ chữ, số, . _ -; không dùng main.tex)`);
    if (!TEMPLATE_EXT.test(f.name)) throw new LatexError(400, `File "${f.name}": chỉ nhận .sty, .cls, .tex, .def, .cfg, .clo, ảnh PNG/JPG, PDF`);
    if (f.data.length > MAX_TEMPLATE_FILE) throw new LatexError(400, `File "${f.name}" quá 2 MB`);
    if (/\.(sty|cls|tex|def|cfg|clo)$/i.test(f.name)) {
      const errs = screenTemplateFile(f.data.toString("utf8"));
      if (errs.length) throw new LatexError(400, `File "${f.name}": ${errs.join("; ")}`);
    }
  }
}

async function redetect(tx: Tx, id: string) {
  const t = await getTemplate(tx, id);
  if (!t) return;
  const texts = [t.preamble];
  for (const f of t.files) if (/\.(sty|cls|tex|def)$/i.test(f.filename)) {
    const key = (await tx.query<{ storage_key: string }>("SELECT storage_key FROM latex_template_files WHERE id = $1", [f.id])).rows[0].storage_key;
    texts.push((await storage().get(key)).toString("utf8"));
  }
  const det = detectTemplate(...texts);
  const kind = det.questionStyle === "trondethi" ? "trondethi" : "custom";
  await tx.query("UPDATE latex_templates SET detected = $2, kind = $3, updated_at = now() WHERE id = $1", [id, JSON.stringify(det), kind]);
}

export async function createTemplate(tx: Tx, user: { id: string }, input: TemplateInput, files: { name: string; data: Buffer }[]) {
  validateFiles(files);
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO latex_templates (owner_id, name, description, engine, preamble, body_template, kind) VALUES ($1,$2,$3,$4,$5,'','custom') RETURNING id`,
    [user.id, input.name, input.description, input.engine, input.preamble],
  );
  const id = rows[0].id;
  await addTemplateFiles(tx, user, id, files, false);
  await redetect(tx, id);
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "latex.template_create", entityType: "latex_template", entityId: id, details: { files: files.map((f) => f.name) } });
  return (await getTemplate(tx, id))!;
}

async function ownTemplate(tx: Tx, id: string) {
  const t = await getTemplate(tx, id);
  if (!t) throw new LatexError(404, "Không tìm thấy mẫu.");
  if (!t.owner_id) throw new LatexError(403, "Mẫu hệ thống không sửa được. Hãy tạo mẫu riêng.");
  return t;
}

export async function addTemplateFiles(tx: Tx, user: { id: string }, id: string, files: { name: string; data: Buffer }[], detect = true) {
  await ownTemplate(tx, id);
  validateFiles(files);
  for (const f of files) {
    const key = `templates/${user.id}/${id}/${f.name}`;
    await storage().put(key, f.data, "application/octet-stream");
    await tx.query(
      `INSERT INTO latex_template_files (template_id, filename, storage_key, size_bytes, sha256) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (template_id, filename) DO UPDATE SET storage_key = EXCLUDED.storage_key, size_bytes = EXCLUDED.size_bytes, sha256 = EXCLUDED.sha256, created_at = now()`,
      [id, f.name, key, f.data.length, sha(f.data)],
    );
  }
  if (detect) await redetect(tx, id);
  return (await getTemplate(tx, id))!;
}

export async function removeTemplateFile(tx: Tx, id: string, filename: string) {
  await ownTemplate(tx, id);
  const { rows } = await tx.query<{ storage_key: string }>("DELETE FROM latex_template_files WHERE template_id = $1 AND filename = $2 RETURNING storage_key", [id, filename]);
  if (!rows[0]) throw new LatexError(404, "Không có file này trong mẫu.");
  await storage().delete(rows[0].storage_key).catch(() => undefined);
  await redetect(tx, id);
  return (await getTemplate(tx, id))!;
}

export async function updateTemplate(tx: Tx, id: string, input: TemplateInput) {
  await ownTemplate(tx, id);
  await tx.query("UPDATE latex_templates SET name = $2, description = $3, engine = $4, preamble = $5, updated_at = now() WHERE id = $1", [id, input.name, input.description, input.engine, input.preamble]);
  await redetect(tx, id);
  return (await getTemplate(tx, id))!;
}

export async function deleteTemplate(tx: Tx, user: { id: string }, id: string) {
  await ownTemplate(tx, id);
  await tx.query("UPDATE latex_templates SET deleted_at = now() WHERE id = $1", [id]);
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "latex.template_delete", entityType: "latex_template", entityId: id });
}

/** Nội dung các file của mẫu, để chép vào thư mục biên dịch hoặc gói .zip. */
export async function templateFileContents(tx: Tx, templateId: string | null) {
  if (!templateId) return [];
  const { rows } = await tx.query<{ filename: string; storage_key: string }>("SELECT filename, storage_key FROM latex_template_files WHERE template_id = $1 ORDER BY filename", [templateId]);
  return Promise.all(rows.map(async (r) => ({ name: r.filename, data: await storage().get(r.storage_key) })));
}

// ------------------------------------------------------------------------------------------ tài liệu
export const documentInputSchema = z.object({
  title: z.string().trim().min(1, "Chưa đặt tên tài liệu").max(200),
  templateId: z.string().uuid().nullable().optional(),
  examId: z.string().uuid().nullable().optional(),
  source: z.string().min(1, "Tài liệu trống").max(2_000_000),
  engine: z.enum(["xelatex", "lualatex", "pdflatex"]).optional(),
});
export type DocumentInput = z.infer<typeof documentInputSchema>;

export interface DocumentRow {
  id: string;
  title: string;
  template_id: string | null;
  template_name: string | null;
  exam_id: string | null;
  exam_title: string | null;
  source: string;
  engine: Engine;
  compile_status: "not_compiled" | "compiled" | "failed";
  compiled_version: number | null;
  errors: { file: string | null; line: number | null; message: string; context?: string }[];
  warnings: string[];
  compile_log: string | null;
  pdf_key: string | null;
  page_count: number | null;
  compiled_at: Date | null;
  current_version: number;
  updated_at: Date;
}

const DOC_SELECT = `SELECT d.id, d.title, d.template_id, t.name AS template_name, d.exam_id, e.title AS exam_title, d.source, d.engine,
    d.compile_status, d.compiled_version, d.errors, d.warnings, d.compile_log, d.pdf_key, d.page_count, d.compiled_at, d.current_version, d.updated_at
  FROM latex_documents d LEFT JOIN latex_templates t ON t.id = d.template_id LEFT JOIN exams e ON e.id = d.exam_id`;

export async function listDocuments(tx: Tx) {
  const { rows } = await tx.query<Omit<DocumentRow, "source" | "compile_log">>(
    `SELECT d.id, d.title, d.template_id, t.name AS template_name, d.exam_id, e.title AS exam_title, d.engine, d.compile_status, d.compiled_version,
            d.page_count, d.compiled_at, d.current_version, d.updated_at, d.errors, d.warnings, d.pdf_key
       FROM latex_documents d LEFT JOIN latex_templates t ON t.id = d.template_id LEFT JOIN exams e ON e.id = d.exam_id
      WHERE d.deleted_at IS NULL ORDER BY d.updated_at DESC LIMIT 200`,
  );
  return rows;
}

export async function getDocument(tx: Tx, id: string) {
  const { rows } = await tx.query<DocumentRow>(`${DOC_SELECT} WHERE d.id = $1 AND d.deleted_at IS NULL`, [id]);
  return rows[0] ?? null;
}

export async function listDocumentVersions(tx: Tx, id: string) {
  const { rows } = await tx.query<{ version: number; origin: string; created_at: Date; updated_at: Date; size: number }>(
    "SELECT version, origin, created_at, updated_at, length(source) AS size FROM latex_document_versions WHERE document_id = $1 ORDER BY version DESC",
    [id],
  );
  return rows;
}

export async function getDocumentVersion(tx: Tx, id: string, version: number) {
  const { rows } = await tx.query<{ source: string }>("SELECT source FROM latex_document_versions WHERE document_id = $1 AND version = $2", [id, version]);
  return rows[0]?.source ?? null;
}

export async function createDocument(tx: Tx, user: { id: string }, input: DocumentInput, origin: "generate" | "edit" = "edit") {
  let engine = input.engine ?? "xelatex";
  if (input.templateId) {
    const t = await getTemplate(tx, input.templateId);
    if (!t) throw new LatexError(404, "Không tìm thấy mẫu.");
    engine = input.engine ?? t.engine;
  }
  const { rows } = await tx.query<{ id: string }>(
    "INSERT INTO latex_documents (owner_id, title, template_id, exam_id, source, engine) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
    [user.id, input.title, input.templateId ?? null, input.examId ?? null, input.source, engine],
  );
  const id = rows[0].id;
  await tx.query("INSERT INTO latex_document_versions (document_id, version, origin, source, created_by) VALUES ($1, 1, $2, $3, $4)", [id, origin, input.source, user.id]);
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "latex.document_create", entityType: "latex_document", entityId: id, details: { origin } });
  return (await getDocument(tx, id))!;
}

/**
 * Lưu nội dung. "autosave" gộp vào bản tự lưu gần nhất (không sinh hàng trăm phiên bản),
 * "edit"/"restore" luôn tạo phiên bản mới. Không đổi gì thì không tạo phiên bản.
 */
export async function saveDocument(tx: Tx, user: { id: string }, id: string, patch: { source?: string; title?: string; templateId?: string | null; engine?: Engine }, origin: "edit" | "autosave" | "restore" = "edit") {
  const cur = (await tx.query<{ source: string; current_version: number }>("SELECT source, current_version FROM latex_documents WHERE id = $1 AND deleted_at IS NULL FOR UPDATE", [id])).rows[0];
  if (!cur) throw new LatexError(404, "Không tìm thấy tài liệu.");
  if (patch.templateId) {
    if (!(await getTemplate(tx, patch.templateId))) throw new LatexError(404, "Không tìm thấy mẫu.");
  }
  await tx.query(
    `UPDATE latex_documents SET title = COALESCE($2, title), template_id = CASE WHEN $3 THEN $4::uuid ELSE template_id END, engine = COALESCE($5, engine), updated_at = now() WHERE id = $1`,
    [id, patch.title ?? null, patch.templateId !== undefined, patch.templateId ?? null, patch.engine ?? null],
  );
  let version = cur.current_version;
  if (patch.source !== undefined && patch.source !== cur.source) {
    const last = (await tx.query<{ origin: string }>("SELECT origin FROM latex_document_versions WHERE document_id = $1 AND version = $2", [id, cur.current_version])).rows[0];
    if (origin === "autosave" && last?.origin === "autosave") {
      await tx.query("UPDATE latex_document_versions SET source = $3, updated_at = now() WHERE document_id = $1 AND version = $2", [id, version, patch.source]);
    } else {
      version++;
      await tx.query("INSERT INTO latex_document_versions (document_id, version, origin, source, created_by) VALUES ($1,$2,$3,$4,$5)", [id, version, origin, patch.source, user.id]);
    }
    await tx.query("UPDATE latex_documents SET source = $2, current_version = $3, updated_at = now() WHERE id = $1", [id, patch.source, version]);
  }
  return (await getDocument(tx, id))!;
}

export async function deleteDocument(tx: Tx, user: { id: string }, id: string) {
  const { rowCount } = await tx.query("UPDATE latex_documents SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL", [id]);
  if (!rowCount) return false;
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "latex.document_delete", entityType: "latex_document", entityId: id });
  return true;
}

/** Dữ liệu cần để biên dịch (đọc trong một giao dịch ngắn, biên dịch ngoài giao dịch). */
export async function prepareCompile(tx: Tx, id: string) {
  const d = await getDocument(tx, id);
  if (!d) throw new LatexError(404, "Không tìm thấy tài liệu.");
  const files = await templateFileContents(tx, d.template_id);
  return { source: d.source, version: d.current_version, engine: d.engine, files, ownerKey: id };
}

export async function saveCompileResult(tx: Tx, user: { id: string }, id: string, version: number, r: DocCompileResult) {
  let key: string | null = null;
  if (r.ok && r.pdf) {
    key = `latex/${user.id}/${id}/v${version}.pdf`;
    await storage().put(key, r.pdf, "application/pdf");
  }
  await tx.query(
    `UPDATE latex_documents SET compile_status = $2, compiled_version = $3, errors = $4, warnings = $5, compile_log = $6,
            pdf_key = COALESCE($7, pdf_key), page_count = $8, compiled_at = now() WHERE id = $1`,
    [id, r.ok ? "compiled" : "failed", version, JSON.stringify(r.errors), JSON.stringify(r.warnings), r.log.slice(-60_000), key, r.pages],
  );
  return (await getDocument(tx, id))!;
}

// ------------------------------------------------------------------------------------------ xuất bản
export interface ExportRow {
  id: string;
  document_id: string | null;
  exam_id: string | null;
  format: "tex" | "zip" | "json" | "pdf";
  filename: string | null;
  size_bytes: number | null;
  sha256: string | null;
  status: string;
  checks: unknown;
  verified: boolean;
  storage_key: string | null;
  created_at: Date;
}

export async function recordExport(
  tx: Tx,
  user: { id: string },
  e: { documentId?: string | null; examId?: string | null; templateId?: string | null; format: ExportRow["format"]; filename: string; data: Buffer | null; options: unknown; checks: unknown; status: "succeeded" | "blocked" | "failed"; verified: boolean; log?: string },
) {
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO exports (owner_id, exam_id, template_id, document_id, format, options, status, filename, size_bytes, sha256, checks, verified, compile_log, finished_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now()) RETURNING id`,
    [user.id, e.examId ?? null, e.templateId ?? null, e.documentId ?? null, e.format, JSON.stringify(e.options ?? {}), e.status, e.filename,
      e.data?.length ?? null, e.data ? sha(e.data) : null, JSON.stringify(e.checks ?? []), e.verified, e.log?.slice(-20_000) ?? null],
  );
  const id = rows[0].id;
  if (e.data) {
    const key = `exports/${user.id}/${id}/${e.filename}`;
    await storage().put(key, e.data, "application/octet-stream");
    await tx.query("UPDATE exports SET storage_key = $2 WHERE id = $1", [id, key]);
  }
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "latex.export", entityType: "export", entityId: id, details: { format: e.format, status: e.status } });
  return (await tx.query<ExportRow>("SELECT id, document_id, exam_id, format, filename, size_bytes, sha256, status, checks, verified, storage_key, created_at FROM exports WHERE id = $1", [id])).rows[0];
}

export async function listExports(tx: Tx, opts: { documentId?: string | null } = {}) {
  const { rows } = await tx.query<ExportRow>(
    `SELECT id, document_id, exam_id, format, filename, size_bytes, sha256, status, checks, verified, storage_key, created_at FROM exports
      WHERE ($1::uuid IS NULL OR document_id = $1) ORDER BY created_at DESC LIMIT 50`,
    [opts.documentId ?? null],
  );
  return rows;
}

export async function getExport(tx: Tx, id: string) {
  const { rows } = await tx.query<ExportRow>("SELECT id, document_id, exam_id, format, filename, size_bytes, sha256, status, checks, verified, storage_key, created_at FROM exports WHERE id = $1", [id]);
  return rows[0] ?? null;
}
