import { z } from "zod";
import { withUser } from "@/server/db";
import { requestCancel } from "@/server/jobs/queue";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import { writeAudit } from "@/server/repos/audit";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const ip = await clientIp();
  const ok = await withUser(user, async (tx) => {
    const done = await requestCancel(tx, id);
    if (done) await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "job.cancel", entityType: "ai_job", entityId: id, ip });
    return done;
  });
  if (!ok) throw new HttpError(409, "Tác vụ không ở trạng thái có thể hủy.", "invalid_state");
  return json({ ok: true });
});
