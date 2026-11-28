import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { latexCall } from "@/server/latex/http";
import { deleteTemplate, getTemplate, templateInputSchema, updateTemplate } from "@/server/repos/latex";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const t = await withUser(user, (tx) => getTemplate(tx, id));
  if (!t) throw new HttpError(404, "Không tìm thấy mẫu.", "not_found");
  return json(t);
});

export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const input = templateInputSchema.parse(await req.json());
  return json(await latexCall(() => withUser(user, (tx) => updateTemplate(tx, id, input))));
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  await latexCall(() => withUser(user, (tx) => deleteTemplate(tx, user, id)));
  return json({ ok: true });
});
