import { z } from "zod";
import { examSetCall } from "@/server/exam-set-http";
import { json, requireUser, route } from "@/server/http";
import { examSetConfigSchema, planExamSet } from "@/server/repos/exam-sets";

/** Xem trước ma trận (không ghi dữ liệu). */
export const POST = route(async (req) => {
  const user = await requireUser();
  const body = z.object({ config: examSetConfigSchema, examSetId: z.string().uuid().nullable().optional() }).parse(await req.json());
  return examSetCall(async () => json({ plan: await planExamSet(user, body.config, body.examSetId ?? null) }));
});
