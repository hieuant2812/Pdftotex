import { z } from "zod";
import { withUser } from "@/server/db";
import { retryJob } from "@/server/jobs/queue";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import { writeAudit } from "@/server/repos/audit";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const ip = await clientIp();
  const ok = await withUser(user, async (tx) => {
    const done = await retryJob(tx, id);
    if (done) {
      await tx.query("UPDATE exams SET status = 'uploaded', status_message = NULL WHERE id = (SELECT exam_id FROM ai_jobs WHERE id = $1) AND status = 'failed'", [id]);
      await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "job.retry", entityType: "ai_job", entityId: id, ip });
    }
    return done;
  });
  if (!ok) throw new HttpError(409, "Chỉ chạy lại được tác vụ đã thất bại hoặc đã hủy.", "invalid_state");
  return json({ ok: true });
});
