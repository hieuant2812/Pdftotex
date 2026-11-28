import { z } from "zod";
import { bankCall } from "@/server/bank-http";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { collectionSchema, deleteCollection, updateCollection } from "@/server/repos/bank";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const input = collectionSchema.parse(await req.json());
  await bankCall(() => withUser(user, (tx) => updateCollection(tx, user, id, input)));
  return json({ ok: true });
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  await bankCall(() => withUser(user, (tx) => deleteCollection(tx, user, id)));
  return json({ ok: true });
});
