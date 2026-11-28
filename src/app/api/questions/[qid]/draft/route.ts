import { z } from "zod";
import { bankCall } from "@/server/bank-http";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { saveDraft } from "@/server/repos/bank";

type Ctx = { params: Promise<{ qid: string }> };

export const PUT = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  const { latex } = z.object({ latex: z.string().max(50_000) }).parse(await req.json());
  await bankCall(() => withUser(user, (tx) => saveDraft(tx, qid, latex)));
  return json({ ok: true, savedAt: new Date().toISOString() });
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  await bankCall(() => withUser(user, (tx) => saveDraft(tx, qid, null)));
  return json({ ok: true });
});
