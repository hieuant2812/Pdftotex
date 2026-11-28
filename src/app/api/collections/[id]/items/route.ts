import { z } from "zod";
import { bankCall } from "@/server/bank-http";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { addToCollection, removeFromCollection } from "@/server/repos/bank";

type Ctx = { params: Promise<{ id: string }> };
const body = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });

export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const { ids } = body.parse(await req.json());
  await bankCall(() => withUser(user, (tx) => addToCollection(tx, id, ids)));
  return json({ ok: true });
});

export const DELETE = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const { ids } = body.parse(await req.json());
  await bankCall(() => withUser(user, (tx) => removeFromCollection(tx, id, ids)));
  return json({ ok: true });
});
