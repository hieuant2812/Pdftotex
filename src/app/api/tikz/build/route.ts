import { figureSpecSchema } from "@/lib/tikz/figure";
import { HttpError, json, requireUser, route } from "@/server/http";
import { limiter } from "@/server/security/rate-limit";
import { buildFigure } from "@/server/tikz/build";

export const runtime = "nodejs";

/** Dựng mã TikZ từ dữ liệu (mô hình hình học, biểu thức, bảng, số liệu). Chưa biên dịch, chưa lưu. */
export const POST = route(async (req) => {
  const user = await requireUser();
  if (limiter("tikz-build", 120, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều yêu cầu, thử lại sau ít phút.", "rate_limited");
  const spec = figureSpecSchema.parse((await req.json()).spec);
  return json(await buildFigure(spec));
});
