import { z } from "zod";
import { examSetCall } from "@/server/exam-set-http";
import { json, requireUser, route } from "@/server/http";
import { swapQuestion } from "@/server/repos/exam-sets";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const body = z.object({ from: z.string().uuid(), to: z.string().uuid().optional() }).parse(await req.json());
  return examSetCall(async () => json({ result: await swapQuestion(user, id, body.from, body.to) }));
});
