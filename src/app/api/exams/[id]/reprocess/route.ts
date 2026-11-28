import { z } from "zod";
import { withUser } from "@/server/db";
import { INGEST_JOB } from "@/server/jobs/ingest";
import { enqueueJob } from "@/server/jobs/queue";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import { writeAudit } from "@/server/repos/audit";
import { getExam } from "@/server/repos/exams";

type Ctx = { params: Promise<{ id: string }> };

/** Xếp lại job tách trang. Trang đã tách được giữ nguyên, chỉ xử lý phần còn thiếu. */
export const POST = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  const ip = await clientIp();
  const jobId = await withUser(user, async (tx) => {
    const exam = await getExam(tx, examId);
    if (!exam) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
    const running = await tx.query("SELECT 1 FROM ai_jobs WHERE exam_id = $1 AND status IN ('queued', 'running')", [examId]);
    if (running.rowCount) throw new HttpError(409, "Đề đang được xử lý.", "busy");
    const id = await enqueueJob(tx, { ownerId: user.id, examId, type: INGEST_JOB });
    await tx.query("UPDATE exams SET status = 'uploaded', status_message = NULL WHERE id = $1", [examId]);
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "exam.reprocess", entityType: "exam", entityId: examId, ip });
    return id;
  });
  return json({ jobId }, { status: 202 });
});
