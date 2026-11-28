import { accountCall } from "@/server/account-http";
import { json, requireUser, route } from "@/server/http";
import { profileSchema, updateProfile } from "@/server/repos/account";

export const PATCH = route(async (req) => {
  const user = await requireUser();
  const input = profileSchema.parse(await req.json());
  await accountCall(() => updateProfile(user, input));
  return json({ ok: true });
});
