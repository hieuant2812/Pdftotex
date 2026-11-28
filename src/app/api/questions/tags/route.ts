import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { listTags } from "@/server/repos/bank";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ tags: await withUser(user, (tx) => listTags(tx)) });
});
