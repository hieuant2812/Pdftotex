import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { deleteRegion } from "@/server/repos/regions";

type Ctx = { params: Promise<{ id: string; regionId: string }> };

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const p = await ctx.params;
  const ok = await withUser(user, (tx) => deleteRegion(tx, user, z.string().uuid().parse(p.id), z.string().uuid().parse(p.regionId)));
  if (!ok) throw new HttpError(404, "Không tìm thấy vùng.", "not_found");
  return json({ ok: true });
});
