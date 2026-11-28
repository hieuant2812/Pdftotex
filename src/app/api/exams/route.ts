import { createHash } from "node:crypto";
import { config } from "@/server/config";
import { withUser } from "@/server/db";
import { checkUpload, sanitizeFilename, type AllowedMime } from "@/server/documents/validate";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import { createExamWithFiles, examMetadataSchema, findDuplicateFiles, listExams, type UploadedFile } from "@/server/repos/exams";
import { limiter } from "@/server/security/rate-limit";

export const runtime = "nodejs";

export const GET = route(async (req) => {
  const user = await requireUser();
  const url = new URL(req.url);
  const grade = Number(url.searchParams.get("grade")) || undefined;
  const result = await withUser(user, (tx) =>
    listExams(tx, {
      q: url.searchParams.get("q")?.slice(0, 100) || undefined,
      grade,
      status: url.searchParams.get("status") || undefined,
      limit: Number(url.searchParams.get("limit")) || 50,
      offset: Number(url.searchParams.get("offset")) || 0,
    }),
  );
  return json(result);
});

/**
 * Tải đề lên (multipart/form-data):
 *  - files: một hoặc nhiều file PDF/JPG/PNG/WEBP
 *  - metadata: JSON thông tin đề
 *  - mode: "single" (gộp tất cả file thành một đề, ví dụ nhiều ảnh chụp từng trang)
 *          | "batch" (mỗi file thành một đề riêng, tên đề lấy từ tên file)
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  const cfg = config();
  const wait = limiter("upload", 30, 10 * 60_000).consume(user.id);
  if (wait) throw new HttpError(429, `Bạn tải lên quá nhiều trong thời gian ngắn. Thử lại sau ${wait} giây.`, "rate_limited");

  const maxBytes = cfg.MAX_UPLOAD_MB * 1024 * 1024;
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes * cfg.MAX_FILES_PER_UPLOAD + 1024 * 1024) throw new HttpError(413, "Tổng dung lượng tải lên quá lớn.", "too_large");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "Dữ liệu tải lên không hợp lệ.", "bad_form");
  }
  const entries = form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f);
  if (!entries.length) throw new HttpError(422, "Chưa chọn file nào.", "no_files");
  if (entries.length > cfg.MAX_FILES_PER_UPLOAD) throw new HttpError(422, `Tối đa ${cfg.MAX_FILES_PER_UPLOAD} file mỗi lần tải.`, "too_many_files");

  const files: UploadedFile[] = [];
  const errors: string[] = [];
  for (const f of entries) {
    const name = sanitizeFilename(f.name);
    const data = Buffer.from(await f.arrayBuffer());
    const check = checkUpload(name, data, maxBytes);
    if (!check.ok) errors.push(check.error!);
    else files.push({ filename: name, mime: check.mime as AllowedMime, data });
  }
  if (errors.length) throw new HttpError(422, errors.join(" "), "invalid_files");

  const mode = form.get("mode") === "batch" ? "batch" : "single";
  let rawMeta: Record<string, unknown> = {};
  try {
    rawMeta = JSON.parse(String(form.get("metadata") ?? "{}"));
  } catch {
    throw new HttpError(422, "Thông tin đề không hợp lệ.", "bad_metadata");
  }
  const ip = await clientIp();

  const groups: { meta: unknown; files: UploadedFile[] }[] =
    mode === "batch"
      ? files.map((f) => ({ meta: { ...rawMeta, title: f.filename.replace(/\.[^.]+$/, "") }, files: [f] }))
      : [{ meta: rawMeta, files }];
  const parsed = groups.map((g) => ({ meta: examMetadataSchema.parse(g.meta), files: g.files }));

  const created = await withUser(user, async (tx) => {
    const duplicates = await findDuplicateFiles(tx, files.map((f) => createHash("sha256").update(f.data).digest("hex")));
    const out: { examId: string; jobId: string }[] = [];
    for (const g of parsed) out.push(await createExamWithFiles(tx, user, g.meta, g.files, ip));
    return { exams: out, duplicates };
  });
  return json(
    {
      exams: created.exams,
      duplicates: created.duplicates.map((d) => ({ examId: d.exam_id, title: d.title })),
    },
    { status: 201 },
  );
});
