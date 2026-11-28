import { SOLVE_SYSTEM } from "@/lib/solve-prompt";
import { ProviderError, estimateCostUsd, generate, type ProviderId } from "../ai/providers";
import { config } from "../config";
import { type Tx, withSystem } from "../db";
import { applySolveOutput, buildSolvePrompts, loadCatalog, loadSolveTargets, prepareSolve } from "../repos/solve";
import { decryptSecret } from "../security/secret-box";
import { sleep } from "./extract";
import { JobCancelled, PermanentJobError } from "./ingest";
import { heartbeat, logJob, type JobRow } from "./queue";

export const SOLVE_JOB = "questions.solve";
const MAX_RATE_WAIT_MS = 65_000;

interface RouteRow {
  id: string;
  task: string;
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

/** Model cho việc giải: ưu tiên tác vụ "Giải toán", rồi dùng tiếp model OCR (thường cùng là Gemini miễn phí). */
export async function solveRoutes(tx: Tx, ownerId: string) {
  const { rows } = await tx.query<RouteRow>(
    `SELECT r.id, r.task, r.model, r.temperature, r.max_tokens, r.timeout_seconds, r.max_retries,
            r.input_cost_per_mtok::float AS input_cost_per_mtok, r.output_cost_per_mtok::float AS output_cost_per_mtok,
            c.id AS provider_config_id, c.provider, c.base_url, c.api_key_encrypted
       FROM ai_task_routes r JOIN ai_provider_configs c ON c.id = r.provider_config_id
      WHERE r.owner_id = $1 AND r.task IN ('math_reasoning', 'ocr') AND c.deleted_at IS NULL AND c.is_enabled
      ORDER BY (r.task = 'math_reasoning') DESC, r.priority`,
    [ownerId],
  );
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = `${r.provider_config_id}|${r.model}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Job giải + phân loại: gửi từng nhóm câu cho model, kiểm tra đáp án bằng SymPy rồi ghi đề xuất.
 * Câu đã giải ở phiên bản hiện tại không gửi lại (khi chạy lại sau lỗi hoặc hết lượt sẽ tự làm tiếp phần còn lại).
 * Hết lượt miễn phí ở mọi model: dừng, không coi là lỗi; giáo viên dùng chép-dán cho phần còn lại.
 */
export async function runSolveJob(job: JobRow): Promise<Record<string, unknown>> {
  const examId = job.exam_id;
  if (!examId) throw new PermanentJobError("Job thiếu exam_id");
  const payload = job.payload as { questionIds?: string[]; force?: boolean };
  const ctx = await withSystem(async (tx) => {
    const e = await tx.query<{ owner_id: string; grade: number | null }>("SELECT owner_id, grade FROM exams WHERE id = $1 AND deleted_at IS NULL", [examId]);
    if (!e.rows[0]) return null;
    const targets = await loadSolveTargets(tx, examId, { questionIds: payload.questionIds, force: payload.force && job.attempts <= 1 });
    const catalog = await loadCatalog(tx, e.rows[0].owner_id, e.rows[0].grade);
    const routes = await solveRoutes(tx, e.rows[0].owner_id);
    return { exam: e.rows[0], targets, catalog, routes };
  });
  if (!ctx) throw new PermanentJobError("Đề thi không tồn tại hoặc đã bị xóa");
  if (!ctx.routes.length) throw new PermanentJobError("Chưa cấu hình model cho tác vụ \"Giải toán\" hoặc \"OCR\" trong Cài đặt AI. Thầy/Cô có thể dùng chế độ chép-dán.");
  const batches = buildSolvePrompts(ctx.targets, ctx.catalog, ctx.exam.grade);
  const summary = { questions: ctx.targets.length, batches: batches.length, solved: 0, applied: 0, passed: 0, failed: 0, inconclusive: 0, remaining: 0 };
  const exhausted = new Set<string>();

  for (let n = 0; n < batches.length; n++) {
    const batch = batches[n];
    const hb = await heartbeat(job.id, n / batches.length, `Đang giải nhóm ${n + 1}/${batches.length}`);
    if (hb.cancelRequested) throw new JobCancelled();
    const available = ctx.routes.filter((r) => !exhausted.has(r.id));
    if (!available.length) {
      summary.remaining = batches.slice(n).reduce((s, b) => s + b.ids.length, 0);
      await logJob(job.id, "warning", `Hết lượt ở mọi model, còn ${summary.remaining} câu chưa giải: dùng chép-dán hoặc chạy lại sau`);
      break;
    }
    let done = false;
    let lastError = "";
    for (const route of available) {
      const apiKey = decryptSecret(route.api_key_encrypted, config().APP_ENCRYPTION_KEY);
      for (let attempt = 0; attempt <= route.max_retries; attempt++) {
        const started = Date.now();
        try {
          const out = await generate(
            { provider: route.provider, apiKey, baseUrl: route.base_url },
            { model: route.model, system: SOLVE_SYSTEM, prompt: batch.prompt, maxTokens: Math.max(route.max_tokens, 8192), temperature: Math.min(route.temperature, 0.3), timeoutMs: route.timeout_seconds * 1000 },
          );
          await recordUsage(ctx.exam.owner_id, job.id, route, out.inputTokens, out.outputTokens, out.latencyMs, true, null);
          const prepared = await prepareSolve(out.text);
          const report = await withSystem((tx) =>
            applySolveOutput(tx, { examId, prepared, source: "ai", provider: route.provider, model: route.model, jobId: job.id, actorId: null, expectedIds: batch.ids }),
          );
          summary.solved += report.items.length;
          summary.applied += report.applied;
          summary.passed += report.passed;
          summary.failed += report.failed;
          summary.inconclusive += report.inconclusive;
          await logJob(job.id, report.missing.length || out.truncated ? "warning" : "info",
            `Nhóm ${n + 1}: giải ${report.items.length}/${batch.ids.length} câu (${route.model}); SymPy: ${report.passed} khớp, ${report.failed} không khớp, ${report.inconclusive} chưa kiểm được`
              + (report.missing.length ? `; thiếu ${report.missing.join(", ")}` : "") + (out.truncated ? "; model bị cắt do giới hạn độ dài" : ""),
            { runId: report.runId });
          done = true;
          break;
        } catch (e) {
          const err = e as Error;
          lastError = err.message;
          if (!(err instanceof ProviderError)) throw err; // lỗi ghi DB / bộ kiểm tra: để job thử lại
          await recordUsage(ctx.exam.owner_id, job.id, route, 0, 0, Date.now() - started, false, err.message);
          if (err.rateLimited) {
            const wait = err.retryAfterMs ?? 30_000;
            if (err.daily || wait > MAX_RATE_WAIT_MS || attempt === route.max_retries) {
              exhausted.add(route.id);
              await logJob(job.id, "warning", `${route.model} hết lượt${err.daily ? " trong ngày" : ""}: ${err.message.slice(0, 200)}`);
              break;
            }
            await logJob(job.id, "info", `${route.model} giới hạn lượt/phút, chờ ${Math.ceil(wait / 1000)} giây`);
            const until = Date.now() + wait;
            while (Date.now() < until) {
              const h = await heartbeat(job.id, n / batches.length, "Chờ hết giới hạn lượt/phút");
              if (h.cancelRequested) throw new JobCancelled();
              await sleep(Math.min(5000, until - Date.now()));
            }
            continue;
          }
          await logJob(job.id, "warning", `Nhóm ${n + 1}, ${route.model} lỗi: ${err.message.slice(0, 300)}`);
          if ([400, 401, 403, 404].includes(err.status)) break;
          await sleep(Math.min(2000 * 2 ** attempt, 15_000));
        }
      }
      if (done) break;
    }
    if (!done) {
      if (ctx.routes.every((r) => exhausted.has(r.id))) {
        n--;
        continue;
      }
      summary.remaining += batch.ids.length;
      await logJob(job.id, "error", `Nhóm ${n + 1} không giải được: ${lastError.slice(0, 300)}`);
    }
  }
  await heartbeat(job.id, 1, "Hoàn tất");
  return summary;
}

async function recordUsage(ownerId: string, jobId: string, r: RouteRow, inTok: number, outTok: number, latency: number, ok: boolean, error: string | null) {
  await withSystem((tx) =>
    tx.query(
      `INSERT INTO ai_usage_records (owner_id, job_id, provider_config_id, task, provider, model, input_tokens, output_tokens, cost_usd, latency_ms, success, error)
       VALUES ($1,$2,$3,'math_reasoning',$4,$5,$6,$7,$8,$9,$10,$11)`,
      [ownerId, jobId, r.provider_config_id, r.provider, r.model, inTok, outTok, estimateCostUsd(inTok, outTok, r.input_cost_per_mtok, r.output_cost_per_mtok),
        latency, ok, error?.slice(0, 500) ?? null],
    ),
  );
}
