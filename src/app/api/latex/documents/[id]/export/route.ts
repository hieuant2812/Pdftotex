import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { latexCall } from "@/server/latex/http";
import { exportDocument } from "@/server/latex/service";
import { listExports } from "@/server/repos/latex";
import { limiter } from "@/server/security/rate-limit";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  return json({ exports: await withUser(user, (tx) => listExports(tx, { documentId: id })) });
});

const schema = z.object({ format: z.enum(["tex", "zip", "json", "pdf"]), final: z.boolean().default(false) });

/** Xuất bản: biên dịch lại, kiểm tra, đóng gói, đọc lại gói để xác nhận; ghi lịch sử xuất bản. */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  if (limiter("latex-compile", 40, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều lần biên dịch, thử lại sau ít phút.", "rate_limited");
  const body = schema.parse(await req.json());
  return json(await latexCall(() => exportDocument(user, id, body)));
});
