import { z } from "zod";
import { withUser } from "@/server/db";
import { enqueueJob } from "@/server/jobs/queue";
import { SOLVE_JOB, solveRoutes } from "@/server/jobs/solve";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import { writeAudit } from "@/server/repos/audit";
import { getExam } from "@/server/repos/exams";
import { loadSolveTargets } from "@/server/repos/solve";
import { limiter } from "@/server/security/rate-limit";

type Ctx = { params: Promise<{ id: string }> };
const body = z.object({ questionIds: z.array(z.string().uuid()).max(500).optional(), force: z.boolean().optional() });

/**
 * Giải + phân loại bằng AI (job questions.solve). Chưa cấu hình model trả 409 "no_ai_route"
 * để giao diện chuyển sang chép-dán.
 */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  const input = body.parse(await req.json().catch(() => ({})));
  if (limiter("solve", 20, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều yêu cầu giải, thử lại sau ít phút.", "rate_limited");
  const ip = await clientIp();
  const res = await withUser(user, async (tx) => {
    const exam = await getExam(tx, examId);
    if (!exam) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
    if (!(await solveRoutes(tx, user.id)).length) {
      throw new HttpError(409, "Chưa cấu hình model AI cho tác vụ Giải toán hoặc OCR. Thầy/Cô có thể dùng chế độ chép-dán.", "no_ai_route");
    }
    const running = await tx.query("SELECT 1 FROM ai_jobs WHERE exam_id = $1 AND status IN ('queued', 'running')", [examId]);
    if (running.rowCount) throw new HttpError(409, "Đề đang được xử lý.", "busy");
    const targets = await loadSolveTargets(tx, examId, { questionIds: input.questionIds, force: input.force });
    if (!targets.length) throw new HttpError(400, "Không có câu nào cần giải (mọi câu đã có lời giải AI ở phiên bản hiện tại).", "nothing_to_solve");
    const jobId = await enqueueJob(tx, { ownerId: user.id, examId, type: SOLVE_JOB, payload: { questionIds: targets.map((t) => t.id), force: input.force ?? false }, maxAttempts: 2 });
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "exam.solve", entityType: "exam", entityId: examId, ip, details: { questions: targets.length } });
    return { jobId, questions: targets.length };
  });
  return json(res, { status: 202 });
});
