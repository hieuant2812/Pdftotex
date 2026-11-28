import sharp from "sharp";
import { EXTRACTION_SYSTEM, extractionPrompt } from "@/lib/extraction-prompt";
import { ProviderError, estimateCostUsd, generate, type ProviderId } from "../ai/providers";
import { config } from "../config";
import { withSystem } from "../db";
import { applyOrientation } from "../documents/image-quality";
import { saveExtraction } from "../repos/questions";
import { decryptSecret } from "../security/secret-box";
import { storage } from "../storage";
import { JobCancelled, PermanentJobError } from "./ingest";
import { heartbeat, logJob, type JobRow } from "./queue";

export const EXTRACT_JOB = "questions.extract";

interface RouteRow {
  id: string;
  priority: number;
  model: string;
  temperature: number;
  max_tokens: number;
  timeout_seconds: number;
  max_retries: number;
  input_cost_per_mtok: number;
  output_cost_per_mtok: number;
  provider_config_id: string;
  provider: ProviderId;
  base_url: string | null;
  api_key_encrypted: string;
}

interface PageInfo {
  id: string;
  page_number: number;
  image_key: string;
  rotation: number;
}

/** Thời gian chờ tối đa khi bị giới hạn lượt/phút trước khi thử lại cùng model. */
const MAX_RATE_WAIT_MS = 65_000;
const IMAGE_MAX_SIDE = 2000;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ảnh gửi cho AI: đã xoay theo chỉnh sửa của giáo viên, JPEG, cạnh dài ≤ 2000px để tiết kiệm hạn mức. */
async function pageImage(p: PageInfo) {
  const src = await storage().get(p.image_key);
  const oriented = await applyOrientation(src, p.rotation as 0 | 90 | 180 | 270, 0);
  const jpeg = await sharp(oriented).resize({ width: IMAGE_MAX_SIDE, height: IMAGE_MAX_SIDE, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return { mime: "image/jpeg", base64: jpeg.toString("base64") };
}

/**
 * Job đọc đề: gửi từng trang đã chọn cho model OCR (theo cấu hình ai_task_routes, có dự phòng),
 * đọc kết quả dạng trondethi và tạo câu hỏi. Khi mọi model hết lượt miễn phí, các trang còn lại
 * được đánh dấu "cần chép-dán" để giáo viên làm tiếp bằng chat AI miễn phí; không coi là lỗi.
 */
export async function runExtractJob(job: JobRow): Promise<Record<string, unknown>> {
  const examId = job.exam_id;
  if (!examId) throw new PermanentJobError("Job thiếu exam_id");
  const payload = job.payload as { pageIds?: string[] };
  const checkpoint = (job.checkpoint ?? {}) as { finished?: string[] };
  const finished = new Set(checkpoint.finished ?? []);

  const { exam, routes, pages, totalPages } = await withSystem(async (tx) => {
    const e = await tx.query<{ id: string; owner_id: string; grade: number | null }>(
      "SELECT id, owner_id, grade FROM exams WHERE id = $1 AND deleted_at IS NULL",
      [examId],
    );
    if (!e.rows[0]) return { exam: null, routes: [], pages: [], totalPages: 0 };
    const r = await tx.query<RouteRow>(
      `SELECT r.id, r.priority, r.model, r.temperature, r.max_tokens, r.timeout_seconds, r.max_retries,
              r.input_cost_per_mtok::float AS input_cost_per_mtok, r.output_cost_per_mtok::float AS output_cost_per_mtok,
              c.id AS provider_config_id, c.provider, c.base_url, c.api_key_encrypted
         FROM ai_task_routes r JOIN ai_provider_configs c ON c.id = r.provider_config_id
        WHERE r.owner_id = $1 AND r.task = 'ocr' AND c.deleted_at IS NULL AND c.is_enabled
        ORDER BY r.priority`,
      [e.rows[0].owner_id],
    );
    const p = await tx.query<PageInfo>(
      `SELECT id, page_number, image_key, rotation FROM exam_pages
        WHERE exam_id = $1 AND is_selected AND ($2::uuid[] IS NULL OR id = ANY($2)) ORDER BY page_number`,
      [examId, payload.pageIds?.length ? payload.pageIds : null],
    );
    const t = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM exam_pages WHERE exam_id = $1", [examId]);
    return { exam: e.rows[0], routes: r.rows, pages: p.rows, totalPages: t.rows[0].n };
  });
  if (!exam) throw new PermanentJobError("Đề thi không tồn tại hoặc đã bị xóa");
  if (!routes.length) {
    await markPages(pages.map((p) => p.id), "needs_manual", "Chưa cấu hình model cho tác vụ OCR: dùng chế độ chép-dán");
    throw new PermanentJobError("Chưa cấu hình model cho tác vụ \"OCR & nhận diện công thức\" trong Cài đặt AI.");
  }

  const exhausted = new Set<string>(); // route hết lượt trong ngày
  const summary = { done: 0, needsManual: 0, failed: 0, questions: 0 };
  const todo = pages.filter((p) => !finished.has(p.id));
  for (let n = 0; n < todo.length; n++) {
    const page = todo[n];
    const hb = await heartbeat(job.id, n / Math.max(todo.length, 1), `Đang đọc trang ${page.page_number}`, { finished: [...finished] });
    if (hb.cancelRequested) throw new JobCancelled();

    const available = routes.filter((r) => !exhausted.has(r.id));
    if (!available.length) {
      const rest = todo.slice(n).map((p) => p.id);
      await markPages(rest, "needs_manual", "Model AI đã hết lượt miễn phí: dùng chế độ chép-dán hoặc thử lại sau");
      summary.needsManual += rest.length;
      await logJob(job.id, "warning", `Hết lượt ở mọi model, ${rest.length} trang chuyển sang chép-dán`);
      break;
    }

    const image = await pageImage(page);
    const prompt = extractionPrompt({ pageNumber: page.page_number, totalPages, grade: exam.grade });
    let saved = false;
    let lastError = "";
    for (const route of available) {
      const apiKey = decryptSecret(route.api_key_encrypted, config().APP_ENCRYPTION_KEY);
      for (let attempt = 0; attempt <= route.max_retries; attempt++) {
        const started = Date.now();
        try {
          const out = await generate(
            { provider: route.provider, apiKey, baseUrl: route.base_url },
            { model: route.model, system: EXTRACTION_SYSTEM, prompt, images: [image], maxTokens: route.max_tokens, temperature: route.temperature, timeoutMs: route.timeout_seconds * 1000 },
          );
          await recordUsage(exam.owner_id, job.id, route, out.inputTokens, out.outputTokens, out.latencyMs, true, null);
          const res = await withSystem((tx) =>
            saveExtraction(tx, {
              examId, pageId: page.id, source: "ai", rawOutput: out.text, provider: route.provider, model: route.model,
              jobId: job.id, truncated: out.truncated, actorId: null,
            }),
          );
          await logJob(job.id, res.status === "parse_failed" ? "warning" : "info",
            `Trang ${page.page_number}: ${res.questionCount} câu (${route.model}), ${res.errorCount} câu có lỗi cấu trúc`, { extractionId: res.extractionId });
          summary.questions += res.questionCount;
          if (res.status === "parse_failed") summary.failed++;
          else summary.done++;
          saved = true;
          break;
        } catch (e) {
          const err = e as Error;
          lastError = err.message;
          await recordUsage(exam.owner_id, job.id, route, 0, 0, Date.now() - started, false, err.message);
          if (err instanceof ProviderError && err.rateLimited) {
            const wait = err.retryAfterMs ?? 30_000;
            if (err.daily || wait > MAX_RATE_WAIT_MS || attempt === route.max_retries) {
              exhausted.add(route.id);
              await logJob(job.id, "warning", `${route.model} hết lượt${err.daily ? " trong ngày" : ""}: ${err.message.slice(0, 200)}`);
              break;
            }
            await logJob(job.id, "info", `${route.model} giới hạn lượt/phút, chờ ${Math.ceil(wait / 1000)} giây`);
            await waitWithHeartbeat(job.id, wait, n / todo.length, page.page_number, finished);
            continue;
          }
          const fatal = err instanceof ProviderError && [400, 401, 403, 404].includes(err.status);
          await logJob(job.id, "warning", `Trang ${page.page_number}, ${route.model} lỗi: ${err.message.slice(0, 300)}`);
          if (fatal) break; // sai key / sai model: chuyển sang route dự phòng ngay
          await sleep(Math.min(2000 * 2 ** attempt, 15_000));
        }
      }
      if (saved) break;
    }
    if (!saved) {
      const allLimited = routes.every((r) => exhausted.has(r.id));
      if (allLimited) {
        n--; // để vòng sau đánh dấu trang này cùng các trang còn lại
        continue;
      }
      await markPages([page.id], "failed", `AI không đọc được trang: ${lastError.slice(0, 300)}`);
      summary.failed++;
    }
    finished.add(page.id);
  }
  await heartbeat(job.id, 1, "Hoàn tất", { finished: [...finished] });
  return summary;
}

async function waitWithHeartbeat(jobId: string, ms: number, progress: number, pageNumber: number, finished: Set<string>) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const hb = await heartbeat(jobId, progress, `Chờ hết giới hạn lượt/phút (trang ${pageNumber})`, { finished: [...finished] });
    if (hb.cancelRequested) throw new JobCancelled();
    await sleep(Math.min(5000, until - Date.now()));
  }
}

async function markPages(ids: string[], status: "needs_manual" | "failed" | "queued", message: string | null) {
  if (!ids.length) return;
  // Trang đã có kết quả đọc trước đó (AI hoặc chép-dán) vẫn giữ trạng thái "Đã đọc", chỉ ghi thêm lý do lần này lỗi.
  await withSystem((tx) =>
    tx.query(
      `UPDATE exam_pages p SET extraction_message = $3,
              extraction_status = CASE WHEN EXISTS (SELECT 1 FROM page_extractions e WHERE e.page_id = p.id AND e.status IN ('parsed', 'empty'))
                                       THEN 'done' ELSE $2 END
        WHERE p.id = ANY($1)`,
      [ids, status, message],
    ),
  );
}

async function recordUsage(ownerId: string, jobId: string, r: RouteRow, inTok: number, outTok: number, latency: number, ok: boolean, error: string | null) {
  await withSystem((tx) =>
    tx.query(
      `INSERT INTO ai_usage_records (owner_id, job_id, provider_config_id, task, provider, model, input_tokens, output_tokens, cost_usd, latency_ms, success, error)
       VALUES ($1,$2,$3,'ocr',$4,$5,$6,$7,$8,$9,$10,$11)`,
      [ownerId, jobId, r.provider_config_id, r.provider, r.model, inTok, outTok, estimateCostUsd(inTok, outTok, r.input_cost_per_mtok, r.output_cost_per_mtok),
        latency, ok, error?.slice(0, 500) ?? null],
    ),
  );
}

/** Job thất bại hẳn: các trang đang chờ chuyển sang chép-dán để giáo viên không bị kẹt. */
export async function onExtractFinalFailure(job: JobRow, message: string) {
  if (!job.exam_id) return;
  await withSystem((tx) =>
    tx.query(
      `UPDATE exam_pages p SET extraction_message = $2,
              extraction_status = CASE WHEN EXISTS (SELECT 1 FROM page_extractions e WHERE e.page_id = p.id AND e.status IN ('parsed', 'empty'))
                                       THEN 'done' ELSE 'needs_manual' END
        WHERE p.exam_id = $1 AND p.extraction_status = 'queued'`,
      [job.exam_id, `Đọc tự động thất bại: ${message.slice(0, 300)}`],
    ),
  );
}
