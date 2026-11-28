import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { deleteProviderConfig } from "@/server/repos/ai-settings";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const ok = await withUser(user, (tx) => deleteProviderConfig(tx, user, id));
  if (!ok) throw new HttpError(404, "Không tìm thấy cấu hình.", "not_found");
  return json({ ok: true });
});
