import { z } from "zod";
import { withUser } from "@/server/db";
import { EXTRACT_JOB } from "@/server/jobs/extract";
import { enqueueJob } from "@/server/jobs/queue";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import { writeAudit } from "@/server/repos/audit";
import { getExam } from "@/server/repos/exams";
import { limiter } from "@/server/security/rate-limit";

type Ctx = { params: Promise<{ id: string }> };
const body = z.object({ pageIds: z.array(z.string().uuid()).max(200).optional() });

/**
 * Đọc đề bằng AI (job questions.extract). Cần cấu hình model cho tác vụ OCR; nếu chưa có trả 409
 * code "no_ai_route" để giao diện chuyển sang chế độ chép-dán.
 */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  const input = body.parse(await req.json().catch(() => ({})));
  if (limiter("extract", 20, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều yêu cầu đọc đề, thử lại sau ít phút.", "rate_limited");
  const ip = await clientIp();
  const jobId = await withUser(user, async (tx) => {
    const exam = await getExam(tx, examId);
    if (!exam) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
    if (exam.status !== "pages_ready") throw new HttpError(409, "Đề chưa tách trang xong.", "not_ready");
    const r = await tx.query(
      `SELECT 1 FROM ai_task_routes r JOIN ai_provider_configs c ON c.id = r.provider_config_id
        WHERE r.owner_id = $1 AND r.task = 'ocr' AND c.deleted_at IS NULL AND c.is_enabled`,
      [user.id],
    );
    if (!r.rowCount) throw new HttpError(409, "Chưa cấu hình model AI cho tác vụ OCR. Thầy/Cô có thể dùng chế độ chép-dán.", "no_ai_route");
    const running = await tx.query("SELECT 1 FROM ai_jobs WHERE exam_id = $1 AND status IN ('queued', 'running')", [examId]);
    if (running.rowCount) throw new HttpError(409, "Đề đang được xử lý.", "busy");
    const pages = await tx.query<{ id: string }>(
      "SELECT id FROM exam_pages WHERE exam_id = $1 AND is_selected AND ($2::uuid[] IS NULL OR id = ANY($2))",
      [examId, input.pageIds?.length ? input.pageIds : null],
    );
    if (!pages.rowCount) throw new HttpError(400, "Không có trang nào được chọn.", "no_pages");
    const ids = pages.rows.map((p) => p.id);
    const id = await enqueueJob(tx, { ownerId: user.id, examId, type: EXTRACT_JOB, payload: { pageIds: ids }, maxAttempts: 2 });
    await tx.query("UPDATE exam_pages SET extraction_status = 'queued', extraction_message = NULL WHERE id = ANY($1)", [ids]);
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "exam.extract", entityType: "exam", entityId: examId, ip, details: { pages: ids.length } });
    return id;
  });
  return json({ jobId }, { status: 202 });
});
