import { z } from "zod";
import { HttpError, json, requireUser, route } from "@/server/http";
import { assistantInputSchema, solveWithAi } from "@/server/math/assistant";
import { assistantCall } from "@/server/math/assistant-http";
import { limiter } from "@/server/security/rate-limit";

/** Giải bằng model AI giáo viên đã cấu hình (khóa của chính giáo viên), rồi kiểm tra bằng SymPy. */
export const POST = route(async (req) => {
  const user = await requireUser();
  if (limiter("math-assistant-ai", 20, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều lượt gọi AI, thử lại sau ít phút.", "rate_limited");
  const { question } = z.object({ question: assistantInputSchema }).parse(await req.json());
  return json({ result: await assistantCall(() => solveWithAi(user, question)) });
});
