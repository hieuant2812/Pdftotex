import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { createRegion, listRegions, regionCreateSchema } from "@/server/repos/regions";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  return json({ regions: await withUser(user, (tx) => listRegions(tx, examId)) });
});

/** Đánh dấu vùng câu hỏi / hình vẽ / vùng OCR. bbox theo hướng ảnh gốc, chuẩn hóa [0,1]. */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  const input = regionCreateSchema.parse(await req.json());
  const id = await withUser(user, (tx) => createRegion(tx, user, examId, input));
  if (!id) throw new HttpError(404, "Không tìm thấy trang.", "not_found");
  return json({ id }, { status: 201 });
});
