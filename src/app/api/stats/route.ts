import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { dashboardStats } from "@/server/repos/stats";

export const GET = route(async () => {
  const user = await requireUser();
  return json(await withUser(user, (tx) => dashboardStats(tx)));
});
