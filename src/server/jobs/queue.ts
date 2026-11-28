import type { Tx } from "../db";
import { withSystem } from "../db";

/**
 * Hàng đợi job bền vững trên PostgreSQL (bảng ai_jobs).
 *  - Lấy job bằng SELECT ... FOR UPDATE SKIP LOCKED: nhiều worker chạy song song không trùng việc.
 *  - Trạng thái và checkpoint nằm trong DB: server khởi động lại không mất việc;
 *    job "running" có khóa quá hạn được trả lại hàng đợi.
 *  - Lỗi được thử lại với backoff tăng dần, tối đa max_attempts.
 */
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface JobRow {
  id: string;
  owner_id: string;
  exam_id: string | null;
  job_type: string;
  status: JobStatus;
  payload: Record<string, unknown>;
  checkpoint: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
  progress: number;
  progress_label: string | null;
  last_error: string | null;
  cancel_requested: boolean;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
}

export async function enqueueJob(
  tx: Tx,
  job: { ownerId: string; examId?: string | null; type: string; payload?: Record<string, unknown>; priority?: number; maxAttempts?: number },
): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO ai_jobs (owner_id, exam_id, job_type, payload, priority, max_attempts)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [job.ownerId, job.examId ?? null, job.type, JSON.stringify(job.payload ?? {}), job.priority ?? 100, job.maxAttempts ?? 3],
  );
  return rows[0].id;
}

export async function claimJob(workerId: string, types: string[]): Promise<JobRow | null> {
  return withSystem(async (tx) => {
    const { rows } = await tx.query<JobRow>(
      `UPDATE ai_jobs SET status = 'running', locked_by = $1, locked_at = now(),
              started_at = COALESCE(started_at, now()), attempts = attempts + 1
        WHERE id = (
          SELECT id FROM ai_jobs
           WHERE status = 'queued' AND run_after <= now() AND job_type = ANY($2) AND NOT cancel_requested
           ORDER BY priority, run_after, created_at
           FOR UPDATE SKIP LOCKED
           LIMIT 1)
        RETURNING *`,
      [workerId, types],
    );
    return rows[0] ?? null;
  });
}

/** Trả job bị kẹt (worker chết giữa chừng) về hàng đợi. */
export async function recoverStaleJobs(staleAfterSeconds = 600): Promise<number> {
  return withSystem(async (tx) => {
    const res = await tx.query(
      `UPDATE ai_jobs SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'queued' END,
              locked_by = NULL, locked_at = NULL,
              last_error = COALESCE(last_error, '') || ' [worker mất kết nối, đã trả lại hàng đợi]',
              finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END
        WHERE status = 'running' AND locked_at < now() - make_interval(secs => $1)`,
      [staleAfterSeconds],
    );
    return res.rowCount ?? 0;
  });
}

export async function heartbeat(jobId: string, progress: number, label: string | null, checkpoint?: Record<string, unknown>) {
  return withSystem(async (tx) => {
    const { rows } = await tx.query<{ cancel_requested: boolean }>(
      `UPDATE ai_jobs SET locked_at = now(), progress = $2, progress_label = $3,
              checkpoint = COALESCE($4::jsonb, checkpoint)
        WHERE id = $1 RETURNING cancel_requested`,
      [jobId, Math.max(0, Math.min(1, progress)), label, checkpoint ? JSON.stringify(checkpoint) : null],
    );
    return { cancelRequested: rows[0]?.cancel_requested ?? false };
  });
}

export async function completeJob(jobId: string, result: Record<string, unknown>) {
  await withSystem((tx) =>
    tx.query(
      `UPDATE ai_jobs SET status = 'succeeded', result = $2, progress = 1, finished_at = now(), locked_by = NULL, locked_at = NULL
        WHERE id = $1`,
      [jobId, JSON.stringify(result)],
    ),
  );
}

export async function failJob(job: Pick<JobRow, "id" | "attempts" | "max_attempts">, error: string, opts: { retryable: boolean }) {
  const willRetry = opts.retryable && job.attempts < job.max_attempts;
  const delaySec = Math.min(600, 10 * 2 ** (job.attempts - 1));
  await withSystem((tx) =>
    tx.query(
      `UPDATE ai_jobs SET status = $2, last_error = $3, locked_by = NULL, locked_at = NULL,
              run_after = CASE WHEN $2 = 'queued' THEN now() + make_interval(secs => $4) ELSE run_after END,
              finished_at = CASE WHEN $2 = 'failed' THEN now() ELSE NULL END
        WHERE id = $1`,
      [job.id, willRetry ? "queued" : "failed", error.slice(0, 4000), delaySec],
    ),
  );
  return willRetry;
}

export async function markCancelled(jobId: string) {
  await withSystem((tx) =>
    tx.query(`UPDATE ai_jobs SET status = 'cancelled', finished_at = now(), locked_by = NULL, locked_at = NULL WHERE id = $1`, [jobId]),
  );
}

export async function logJob(jobId: string, level: "debug" | "info" | "warning" | "error", message: string, data?: unknown) {
  await withSystem((tx) =>
    tx.query(`INSERT INTO ai_job_logs (job_id, level, message, data) VALUES ($1, $2, $3, $4)`, [
      jobId,
      level,
      message,
      data === undefined ? null : JSON.stringify(data),
    ]),
  );
}

/** Giáo viên yêu cầu chạy lại job thất bại/đã hủy: giữ checkpoint để tiếp tục, không làm lại từ đầu. */
export async function retryJob(tx: Tx, jobId: string): Promise<boolean> {
  const res = await tx.query(
    `UPDATE ai_jobs SET status = 'queued', attempts = 0, last_error = NULL, run_after = now(), finished_at = NULL,
            cancel_requested = false
      WHERE id = $1 AND status IN ('failed', 'cancelled')`,
    [jobId],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function requestCancel(tx: Tx, jobId: string): Promise<boolean> {
  const res = await tx.query(
    `UPDATE ai_jobs SET cancel_requested = true,
            status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END,
            finished_at = CASE WHEN status = 'queued' THEN now() ELSE finished_at END
      WHERE id = $1 AND status IN ('queued', 'running')`,
    [jobId],
  );
  return (res.rowCount ?? 0) > 0;
}
