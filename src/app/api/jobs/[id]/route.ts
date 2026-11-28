import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const data = await withUser(user, async (tx) => {
    const job = await tx.query(
      `SELECT id, job_type, status, progress, progress_label, attempts, max_attempts, last_error, created_at, started_at, finished_at, result, exam_id
         FROM ai_jobs WHERE id = $1`,
      [id],
    );
    if (!job.rows[0]) return null;
    const logs = await tx.query("SELECT level, message, data, created_at FROM ai_job_logs WHERE job_id = $1 ORDER BY id DESC LIMIT 200", [id]);
    return { job: job.rows[0], logs: logs.rows };
  });
  if (!data) throw new HttpError(404, "Không tìm thấy tác vụ.", "not_found");
  return json(data);
});
