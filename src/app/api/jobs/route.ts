import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { listJobs } from "@/server/repos/stats";

export const GET = route(async (req) => {
  const user = await requireUser();
  const examId = new URL(req.url).searchParams.get("examId") || undefined;
  return json({ jobs: await withUser(user, (tx) => listJobs(tx, { examId, limit: 100 })) });
});
