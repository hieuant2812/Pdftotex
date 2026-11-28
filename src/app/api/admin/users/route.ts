import { accountCall } from "@/server/account-http";
import { json, requireUser, route } from "@/server/http";
import { adminListUsers } from "@/server/repos/account";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ users: await accountCall(() => adminListUsers(user)) });
});
