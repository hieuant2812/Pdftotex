import { z } from "zod";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { latexCall, readTemplateForm } from "@/server/latex/http";
import { addTemplateFiles, removeTemplateFile } from "@/server/repos/latex";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const { files } = await readTemplateForm(req);
  return json(await latexCall(() => withUser(user, (tx) => addTemplateFiles(tx, user, id, files))));
});

export const DELETE = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const name = z.string().min(1).max(100).parse(new URL(req.url).searchParams.get("name"));
  return json(await latexCall(() => withUser(user, (tx) => removeTemplateFile(tx, id, name))));
});
