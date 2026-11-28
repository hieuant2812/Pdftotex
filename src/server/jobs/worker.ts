import os from "node:os";
import { EXTRACT_JOB, onExtractFinalFailure, runExtractJob } from "./extract";
import { INGEST_JOB, JobCancelled, PermanentJobError, onIngestFinalFailure, runIngestJob } from "./ingest";
import { SOLVE_JOB, runSolveJob } from "./solve";
import { claimJob, completeJob, failJob, logJob, markCancelled, recoverStaleJobs, type JobRow } from "./queue";

interface Handler {
  run: (job: JobRow) => Promise<Record<string, unknown>>;
  onFinalFailure?: (job: JobRow, message: string) => Promise<void>;
}

/** Đăng ký handler theo loại job. Phase 2+ bổ sung ocr.page, question.extract... */
export const handlers: Record<string, Handler> = {
  [INGEST_JOB]: { run: runIngestJob, onFinalFailure: onIngestFinalFailure },
  [EXTRACT_JOB]: { run: runExtractJob, onFinalFailure: onExtractFinalFailure },
  [SOLVE_JOB]: { run: runSolveJob },
};

export const workerId = () => `${os.hostname()}:${process.pid}`;

/** Xử lý một job nếu có. Trả về true nếu đã xử lý. */
export async function processNext(id = workerId()): Promise<boolean> {
  const job = await claimJob(id, Object.keys(handlers));
  if (!job) return false;
  const handler = handlers[job.job_type];
  try {
    const result = await handler.run(job);
    await completeJob(job.id, result);
  } catch (err) {
    if (err instanceof JobCancelled) {
      await markCancelled(job.id);
      await logJob(job.id, "warning", "Tác vụ đã bị hủy theo yêu cầu");
      await handler.onFinalFailure?.(job, "Tác vụ đã bị hủy");
      return true;
    }
    const message = (err as Error).message || String(err);
    const permanent = err instanceof PermanentJobError;
    await logJob(job.id, "error", message);
    const retrying = await failJob(job, message, { retryable: !permanent });
    if (!retrying) await handler.onFinalFailure?.(job, message);
  }
  return true;
}

export async function runWorkerLoop(opts: { pollMs: number; signal?: AbortSignal }) {
  const id = workerId();
  let lastRecover = 0;
  while (!opts.signal?.aborted) {
    try {
      if (Date.now() - lastRecover > 60_000) {
        const n = await recoverStaleJobs();
        if (n) console.log(`[worker] trả ${n} job bị kẹt về hàng đợi`);
        lastRecover = Date.now();
      }
      const did = await processNext(id);
      if (!did) await new Promise((r) => setTimeout(r, opts.pollMs));
    } catch (e) {
      console.error("[worker] lỗi vòng lặp", e);
      await new Promise((r) => setTimeout(r, opts.pollMs * 4));
    }
  }
}
