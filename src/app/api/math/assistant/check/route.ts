import { z } from "zod";
import { HttpError, json, requireUser, route } from "@/server/http";
import { assistantInputSchema, checkAssistantOutput } from "@/server/math/assistant";
import { assistantCall } from "@/server/math/assistant-http";
import { limiter } from "@/server/security/rate-limit";

/** Kiểm tra kết quả giáo viên dán từ công cụ AI bên ngoài. */
export const POST = route(async (req) => {
  const user = await requireUser();
  if (limiter("math-assistant-check", 60, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều yêu cầu, thử lại sau ít phút.", "rate_limited");
  const { question, output } = z.object({ question: assistantInputSchema, output: z.string().min(1).max(30_000) }).parse(await req.json());
  return json({ result: await assistantCall(() => checkAssistantOutput(question, output, "paste")) });
});
