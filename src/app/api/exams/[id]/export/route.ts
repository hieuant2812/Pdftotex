import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, requireUser, route } from "@/server/http";
import { writeAudit } from "@/server/repos/audit";
import { exportExamTrondethi } from "@/server/repos/questions";

type Ctx = { params: Promise<{ id: string }> };

/** Tải file .tex ngân hàng câu hỏi theo gói trondethi. */
export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  const r = await withUser(user, async (tx) => {
    const out = await exportExamTrondethi(tx, examId);
    if (out) await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "exam.export", entityType: "exam", entityId: examId, details: { exported: out.exported, total: out.total } });
    return out;
  });
  if (!r) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
  return new Response(r.tex, {
    headers: {
      "Content-Type": "application/x-tex; charset=utf-8",
      "Content-Disposition": `attachment; filename="de-${examId.slice(0, 8)}-trondethi.tex"`,
      "Cache-Control": "private, no-store",
      "X-Exported-Count": String(r.exported),
      "X-Total-Count": String(r.total),
    },
  });
});
