import { z } from "zod";
import { accountCall } from "@/server/account-http";
import { json, requireUser, route } from "@/server/http";
import { adminUpdateUser, adminUserPatchSchema } from "@/server/repos/account";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const patch = adminUserPatchSchema.parse(await req.json());
  await accountCall(() => adminUpdateUser(user, id, patch));
  return json({ ok: true });
});
