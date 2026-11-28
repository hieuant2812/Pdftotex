import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { TikzError, approveDiagram } from "@/server/repos/tikz";

type Ctx = { params: Promise<{ id: string }> };

/** Giáo viên duyệt hình (chỉ khi đã biên dịch được và không còn bước kiểm tra lỗi). */
export const POST = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  try {
    return json(await withUser(user, (tx) => approveDiagram(tx, user, id)));
  } catch (e) {
    if (e instanceof TikzError) throw new HttpError(e.status, e.message, "tikz");
    throw e;
  }
});
