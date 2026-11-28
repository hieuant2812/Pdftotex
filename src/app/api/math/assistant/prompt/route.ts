import { z } from "zod";
import { json, requireUser, route } from "@/server/http";
import { assistantInputSchema, assistantPrompt } from "@/server/math/assistant";
import { assistantCall } from "@/server/math/assistant-http";

export const POST = route(async (req) => {
  const user = await requireUser();
  const { question } = z.object({ question: assistantInputSchema }).parse(await req.json());
  return json({ prompt: await assistantCall(() => assistantPrompt(user, question)) });
});
