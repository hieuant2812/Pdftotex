import { z } from "zod";
import { HttpError, json, requireUser, route } from "@/server/http";
import { type ToolkitResult, runAnalysis } from "@/server/math/check";
import { limiter } from "@/server/security/rate-limit";

const schema = z.object({
  op: z.enum(["solve", "diff", "integrate", "limit", "simplify", "evaluate"]),
  expr: z.string().trim().min(1).max(500),
  var: z.string().regex(/^[a-z]$/).optional(),
  order: z.number().int().min(1).max(5).optional(),
  a: z.string().max(100).optional(),
  b: z.string().max(100).optional(),
  at: z.string().max(100).optional(),
  side: z.enum(["+", "-", "+-"]).optional(),
  mode: z.enum(["simplify", "factor", "expand", "together", "apart", "trig"]).optional(),
});

/** Tính toán bằng SymPy (bộ đọc biểu thức riêng, không eval). Lỗi trả về nguyên văn lý do, không đoán kết quả. */
export const POST = route(async (req) => {
  const user = await requireUser();
  if (limiter("math-toolkit", 120, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều phép tính, thử lại sau ít phút.", "rate_limited");
  const input = schema.parse(await req.json());
  const r = await runAnalysis<ToolkitResult>({ task: "toolkit", ...input });
  if (!r.ok) throw new HttpError(422, r.message.replace(/^không đọc được đặc tả: /, ""), "math");
  return json({ result: r.result });
});
