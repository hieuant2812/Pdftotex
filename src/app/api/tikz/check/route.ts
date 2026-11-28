import { z } from "zod";
import { figureSpecSchema } from "@/lib/tikz/figure";
import { HttpError, json, requireUser, route } from "@/server/http";
import { limiter } from "@/server/security/rate-limit";
import { checkFigure } from "@/server/tikz/build";

export const runtime = "nodejs";
const body = z.object({ tikz: z.string().min(1).max(60_000), spec: figureSpecSchema.nullable().optional() });

/** Biên dịch thật (XeLaTeX) + kiểm tra hình, trả ảnh xem trước. Không lưu. */
export const POST = route(async (req) => {
  const user = await requireUser();
  if (limiter("tikz-compile", 60, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều lần biên dịch, thử lại sau ít phút.", "rate_limited");
  const input = body.parse(await req.json());
  const r = await checkFigure(input.tikz, input.spec ?? null);
  return json({
    status: r.status, checks: r.checks, log: r.compile.log, widthCm: r.compile.widthCm, heightCm: r.compile.heightCm,
    png: r.compile.png ? `data:image/png;base64,${r.compile.png.toString("base64")}` : null,
  });
});
