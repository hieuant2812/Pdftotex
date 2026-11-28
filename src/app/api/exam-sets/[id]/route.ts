import { z } from "zod";
import { withUser } from "@/server/db";
import { examSetCall } from "@/server/exam-set-http";
import { HttpError, json, requireUser, route } from "@/server/http";
import { deleteExamSet, examSetDetail, examSetInputSchema, updateExamSet } from "@/server/repos/exam-sets";

type Ctx = { params: Promise<{ id: string }> };
const idOf = async (ctx: Ctx) => z.string().uuid().parse((await ctx.params).id);

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const d = await examSetDetail(user, await idOf(ctx));
  if (!d) throw new HttpError(404, "Không tìm thấy đề.", "not_found");
  return json({ examSet: d });
});

export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = await idOf(ctx);
  const input = examSetInputSchema.parse(await req.json());
  return examSetCall(async () => {
    await withUser(user, (tx) => updateExamSet(tx, id, input));
    return json({ ok: true });
  });
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = await idOf(ctx);
  return examSetCall(async () => {
    await withUser(user, (tx) => deleteExamSet(tx, user, id));
    return json({ ok: true });
  });
});
