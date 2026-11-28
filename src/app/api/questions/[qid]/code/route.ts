import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { assignCodeSchema, assignQuestionCode } from "@/server/repos/question-codes";

type Ctx = { params: Promise<{ qid: string }> };

/** Chọn dạng + mức → cấp mã T..-C..-B..-D..-mức-số (mã cũ giữ làm mã phụ). */
export const PUT = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  const input = assignCodeSchema.parse(await req.json());
  const r = await withUser(user, (tx) => assignQuestionCode(tx, user, qid, input));
  if (!r.ok) throw new HttpError(r.status, r.message, r.status === 404 ? "not_found" : "invalid");
  return json(r);
});
