import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { getDiagram, listVersions } from "@/server/repos/tikz";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const versions = await withUser(user, async (tx) => {
    if (!(await getDiagram(tx, id))) throw new HttpError(404, "Không tìm thấy hình.", "not_found");
    return listVersions(tx, id);
  });
  return json({ versions });
});
