import { z } from "zod";
import { bankCall } from "@/server/bank-http";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { getReviewItem, reviewQuestion, reviewSchema } from "@/server/repos/bank";

type Ctx = { params: Promise<{ qid: string }> };

export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  const input = reviewSchema.parse(await req.json());
  return json(await bankCall(() => withUser(user, async (tx) => {
    await reviewQuestion(tx, user, qid, input);
    return getReviewItem(tx, qid);
  })));
});
