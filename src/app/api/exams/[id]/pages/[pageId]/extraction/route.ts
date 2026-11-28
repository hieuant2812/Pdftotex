import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import { writeAudit } from "@/server/repos/audit";
import { saveExtraction } from "@/server/repos/questions";

type Ctx = { params: Promise<{ id: string; pageId: string }> };
const body = z.object({ rawOutput: z.string().trim().min(1, "Chưa dán kết quả.").max(200_000) });

/** Chế độ chép-dán: giáo viên dán kết quả từ chat AI miễn phí cho một trang. */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const p = await ctx.params;
  const examId = z.string().uuid().parse(p.id);
  const pageId = z.string().uuid().parse(p.pageId);
  const input = body.parse(await req.json());
  const ip = await clientIp();
  const result = await withUser(user, async (tx) => {
    const page = await tx.query("SELECT 1 FROM exam_pages WHERE id = $1 AND exam_id = $2", [pageId, examId]);
    if (!page.rowCount) throw new HttpError(404, "Không tìm thấy trang.", "not_found");
    const r = await saveExtraction(tx, { examId, pageId, source: "manual", rawOutput: input.rawOutput, actorId: user.id });
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "page.extraction_manual", entityType: "exam_page", entityId: pageId, ip, details: { questions: r.questionCount } });
    return r;
  });
  return json(result, { status: result.status === "parse_failed" ? 422 : 201 });
});
