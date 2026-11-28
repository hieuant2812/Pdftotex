import { accountCall } from "@/server/account-http";
import { json, requireUser, route } from "@/server/http";
import { adminMetrics } from "@/server/repos/account";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ metrics: await accountCall(() => adminMetrics(user)) });
});
