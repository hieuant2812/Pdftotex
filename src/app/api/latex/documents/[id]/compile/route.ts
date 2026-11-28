import { z } from "zod";
import { HttpError, json, requireUser, route } from "@/server/http";
import { latexCall } from "@/server/latex/http";
import { compileDocumentById } from "@/server/latex/service";
import { limiter } from "@/server/security/rate-limit";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Biên dịch thật bản hiện tại (XeLaTeX/LuaLaTeX trong hộp cát), lưu PDF và danh sách lỗi. */
export const POST = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  if (limiter("latex-compile", 40, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều lần biên dịch, thử lại sau ít phút.", "rate_limited");
  return json(await latexCall(() => compileDocumentById(user, id)));
});
