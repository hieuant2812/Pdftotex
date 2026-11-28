import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { getReviewItem } from "@/server/repos/bank";
import { questionEditSchema, softDeleteQuestion, updateQuestionLatex } from "@/server/repos/questions";

type Ctx = { params: Promise<{ qid: string }> };

/** Chi tiết câu cho màn hình duyệt: mã, nguồn (trang, vùng), phiên bản, bản nháp tự lưu. */
export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  const q = await withUser(user, (tx) => getReviewItem(tx, qid));
  if (!q) throw new HttpError(404, "Không tìm thấy câu hỏi.", "not_found");
  return json(q);
});

export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  const input = questionEditSchema.parse(await req.json());
  const r = await withUser(user, (tx) => updateQuestionLatex(tx, user, qid, input));
  if (!r.ok) return json({ error: r.issues[0]?.message ?? "Không lưu được.", code: r.status === 404 ? "not_found" : "invalid_latex", issues: r.issues }, { status: r.status });
  return json(r);
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  const ok = await withUser(user, (tx) => softDeleteQuestion(tx, user, qid));
  if (!ok) throw new HttpError(404, "Không tìm thấy câu hỏi.", "not_found");
  return json({ ok: true });
});
