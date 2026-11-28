import { z } from "zod";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { similarQuestions } from "@/server/repos/bank";

type Ctx = { params: Promise<{ qid: string }> };

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  return json({ items: await withUser(user, (tx) => similarQuestions(tx, qid)) });
});
