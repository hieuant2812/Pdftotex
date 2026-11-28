import sharp from "sharp";
import { config } from "../config";
import { withSystem } from "../db";
import { analyzePage, type PageQuality } from "../documents/image-quality";
import { effectiveDpi, pdfInfo, renderPdfPage } from "../documents/pdf";
import { storage, storageKeys } from "../storage";
import { heartbeat, logJob, type JobRow } from "./queue";

export const INGEST_JOB = "document.ingest";

export class JobCancelled extends Error {}
export class PermanentJobError extends Error {}

interface FileRow {
  id: string;
  mime_type: string;
  storage_key: string;
  original_filename: string;
  page_count: number | null;
  sort_order: number;
}

const MAX_SIDE = 4000;
const THUMB_WIDTH = 260;

/**
 * Job tách trang: đọc từng file nguồn của đề, tách mỗi trang PDF / mỗi ảnh thành ảnh PNG
 * chuẩn hóa, tạo thumbnail, phân tích chất lượng (mờ, tương phản, nghiêng) và ghi exam_pages.
 * Idempotent: trang đã xử lý (file_id, source_page_index) được bỏ qua khi job chạy lại,
 * nên job bị gián đoạn sẽ tiếp tục từ trang chưa xong.
 */
export async function runIngestJob(job: JobRow): Promise<Record<string, unknown>> {
  const examId = job.exam_id;
  if (!examId) throw new PermanentJobError("Job thiếu exam_id");
  const store = storage();
  const cfg = config();

  const { exam, files } = await withSystem(async (tx) => {
    const e = await tx.query<{ id: string; owner_id: string; deleted_at: Date | null }>(
      "SELECT id, owner_id, deleted_at FROM exams WHERE id = $1",
      [examId],
    );
    const f = await tx.query<FileRow>(
      "SELECT id, mime_type, storage_key, original_filename, page_count, sort_order FROM exam_files WHERE exam_id = $1 ORDER BY sort_order, created_at",
      [examId],
    );
    return { exam: e.rows[0], files: f.rows };
  });
  if (!exam || exam.deleted_at) throw new PermanentJobError("Đề thi không tồn tại hoặc đã bị xóa");
  if (!files.length) throw new PermanentJobError("Đề thi chưa có file nguồn");

  await withSystem((tx) => tx.query("UPDATE exams SET status = 'processing', status_message = NULL WHERE id = $1", [examId]));

  // Bước 1: xác định số trang từng file.
  const sources = new Map<string, Buffer>();
  const pdfSizes = new Map<string, { width: number; height: number }[]>();
  const pageCounts = new Map<string, number>();
  let total = 0;
  for (const f of files) {
    const buf = await store.get(f.storage_key);
    sources.set(f.id, buf);
    let count = 1;
    if (f.mime_type === "application/pdf") {
      let info;
      try {
        info = await pdfInfo(buf);
      } catch (e) {
        throw new PermanentJobError(`Không đọc được PDF "${f.original_filename}": ${(e as Error).message}`);
      }
      count = info.pages;
      pdfSizes.set(f.id, info.pageSizes);
    }
    total += count;
    pageCounts.set(f.id, count);
    if (f.page_count !== count) {
      await withSystem((tx) => tx.query("UPDATE exam_files SET page_count = $2 WHERE id = $1", [f.id, count]));
    }
  }
  if (total > cfg.MAX_PDF_PAGES) {
    throw new PermanentJobError(`Đề có ${total} trang, vượt giới hạn ${cfg.MAX_PDF_PAGES} trang mỗi đề.`);
  }
  await logJob(job.id, "info", `Bắt đầu tách ${total} trang từ ${files.length} file`);

  const done = await withSystem(async (tx) => {
    const { rows } = await tx.query<{ file_id: string; source_page_index: number }>(
      "SELECT file_id, source_page_index FROM exam_pages WHERE exam_id = $1",
      [examId],
    );
    return new Set(rows.map((r) => `${r.file_id}:${r.source_page_index}`));
  });

  // Bước 2: tách và phân tích từng trang.
  let pageNumber = 0;
  let processed = done.size;
  const warnings: string[] = [];
  for (const f of files) {
    const buf = sources.get(f.id)!;
    const count = pageCounts.get(f.id)!;
    for (let idx = 0; idx < count; idx++) {
      pageNumber++;
      if (done.has(`${f.id}:${idx}`)) continue;

      const hb = await heartbeat(job.id, processed / total, `Đang xử lý trang ${pageNumber}/${total}`, { lastPage: pageNumber - 1 });
      if (hb.cancelRequested) throw new JobCancelled();

      let png: Buffer;
      let dpi: number | null = null;
      if (f.mime_type === "application/pdf") {
        dpi = effectiveDpi(cfg.PAGE_RENDER_DPI, pdfSizes.get(f.id)?.[idx]);
        png = await renderPdfPage(buf, idx + 1, dpi);
      } else {
        png = await sharp(buf, { limitInputPixels: 120_000_000 })
          .rotate() // áp hướng EXIF của ảnh chụp điện thoại
          .flatten({ background: "#ffffff" })
          .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
          .png({ compressionLevel: 8 })
          .toBuffer();
      }
      const meta = await sharp(png).metadata();
      const thumb = await sharp(png).resize({ width: THUMB_WIDTH }).webp({ quality: 75 }).toBuffer();
      let quality: PageQuality | Record<string, never> = {};
      try {
        quality = await analyzePage(png);
      } catch (e) {
        await logJob(job.id, "warning", `Không phân tích được chất lượng trang ${pageNumber}`, { error: (e as Error).message });
      }

      const imageKey = storageKeys.pageImage(exam.owner_id, examId, f.id, idx);
      const thumbKey = storageKeys.pageThumb(exam.owner_id, examId, f.id, idx);
      await store.put(imageKey, png, "image/png");
      await store.put(thumbKey, thumb, "image/webp");

      await withSystem(async (tx) => {
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO exam_pages (exam_id, file_id, owner_id, page_number, source_page_index, width_px, height_px,
                                   render_dpi, image_key, thumb_key, quality)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (file_id, source_page_index) DO NOTHING RETURNING id`,
          [examId, f.id, exam.owner_id, pageNumber, idx, meta.width, meta.height, dpi, imageKey, thumbKey, JSON.stringify(quality)],
        );
        const pageId = ins.rows[0]?.id;
        if (!pageId || !("blurScore" in quality)) return;
        const issues: { message: string; details: Record<string, unknown> }[] = [];
        if (quality.isBlurry) issues.push({ message: `Trang ${pageNumber} có dấu hiệu bị mờ (điểm nét ${quality.blurScore}).`, details: { blurScore: quality.blurScore } });
        if (quality.lowContrast) issues.push({ message: `Trang ${pageNumber} có độ tương phản thấp (${quality.contrast}). Có thể dùng chế độ tăng tương phản.`, details: { contrast: quality.contrast } });
        if (quality.isSkewed) issues.push({ message: `Trang ${pageNumber} có thể bị nghiêng khoảng ${quality.skewAngle}°.`, details: { skewAngle: quality.skewAngle, confidence: quality.skewConfidence } });
        for (const it of issues) {
          warnings.push(it.message);
          await tx.query(
            `INSERT INTO validation_reports (owner_id, subject_type, subject_id, dimension, checker, checker_kind, severity, passed, message, details)
             VALUES ($1, 'exam_page', $2, 'image_quality', 'image_quality_heuristic', 'tool_check', 'warning', false, $3, $4)`,
            [exam.owner_id, pageId, it.message, JSON.stringify(it.details)],
          );
        }
      });
      processed++;
    }
  }

  await withSystem((tx) =>
    tx.query(
      `UPDATE exams SET status = 'pages_ready', page_count = (SELECT count(*) FROM exam_pages WHERE exam_id = $1),
              status_message = $2 WHERE id = $1`,
      [examId, warnings.length ? `${warnings.length} cảnh báo chất lượng ảnh` : null],
    ),
  );
  await logJob(job.id, "info", `Hoàn tất tách ${total} trang`, { warnings: warnings.length });
  return { pages: total, warnings };
}

export async function onIngestFinalFailure(job: JobRow, message: string) {
  if (!job.exam_id) return;
  await withSystem((tx) =>
    tx.query("UPDATE exams SET status = 'failed', status_message = $2 WHERE id = $1 AND deleted_at IS NULL", [job.exam_id, message.slice(0, 500)]),
  );
}
