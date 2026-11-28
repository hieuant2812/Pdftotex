import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { pageUpdateSchema, updatePage } from "@/server/repos/exams";

type Ctx = { params: Promise<{ id: string; pageId: string }> };

/** Xoay trang, chỉnh nghiêng, chọn/bỏ chọn trang để xử lý. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const p = await ctx.params;
  const examId = z.string().uuid().parse(p.id);
  const pageId = z.string().uuid().parse(p.pageId);
  const patch = pageUpdateSchema.parse(await req.json());
  const page = await withUser(user, (tx) => updatePage(tx, user, examId, pageId, patch));
  if (!page) throw new HttpError(404, "Không tìm thấy trang.", "not_found");
  return json({ page });
});
