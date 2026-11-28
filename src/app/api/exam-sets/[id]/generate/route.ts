import { z } from "zod";
import { examSetCall } from "@/server/exam-set-http";
import { json, requireUser, route } from "@/server/http";
import { generateExamSet } from "@/server/repos/exam-sets";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const body = z.object({ keepSelection: z.boolean().optional(), allowShortage: z.boolean().optional() }).parse(await req.json().catch(() => ({})));
  return examSetCall(async () => json({ result: await generateExamSet(user, id, body) }));
});
