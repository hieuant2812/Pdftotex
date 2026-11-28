import { withUser } from "@/server/db";
import { examSetCall } from "@/server/exam-set-http";
import { json, requireUser, route } from "@/server/http";
import { createExamSet, examSetInputSchema, listExamSets } from "@/server/repos/exam-sets";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ examSets: await withUser(user, (tx) => listExamSets(tx)) });
});

export const POST = route(async (req) => {
  const user = await requireUser();
  const input = examSetInputSchema.parse(await req.json());
  return examSetCall(async () => json({ id: await withUser(user, (tx) => createExamSet(tx, user, input)) }, { status: 201 }));
});
