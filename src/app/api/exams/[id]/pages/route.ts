import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { getExam, setAllPagesSelected } from "@/server/repos/exams";

type Ctx = { params: Promise<{ id: string }> };

/** Chọn / bỏ chọn tất cả trang. */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  const { selectAll } = z.object({ selectAll: z.boolean() }).parse(await req.json());
  await withUser(user, async (tx) => {
    if (!(await getExam(tx, examId))) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
    await setAllPagesSelected(tx, examId, selectAll);
  });
  return json({ ok: true });
});
