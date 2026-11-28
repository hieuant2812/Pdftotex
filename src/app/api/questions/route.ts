import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { searchQuestions, searchSchema } from "@/server/repos/bank";

export const runtime = "nodejs";

/** Tìm câu hỏi trong ngân hàng: theo mã, nội dung (không dấu, gần đúng), lớp, loại, mức, dạng, trạng thái duyệt, bộ sưu tập, thẻ. */
export const GET = route(async (req) => {
  const user = await requireUser();
  const f = searchSchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return json(await withUser(user, (tx) => searchQuestions(tx, f)));
});
