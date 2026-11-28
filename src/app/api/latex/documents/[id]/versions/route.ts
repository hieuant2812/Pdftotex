import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { getDocument, getDocumentVersion, listDocumentVersions } from "@/server/repos/latex";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Danh sách phiên bản; ?v=n trả mã nguồn của phiên bản đó. */
export const GET = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const v = new URL(req.url).searchParams.get("v");
  return json(
    await withUser(user, async (tx) => {
      if (!(await getDocument(tx, id))) throw new HttpError(404, "Không tìm thấy tài liệu.", "not_found");
      if (v) {
        const source = await getDocumentVersion(tx, id, z.coerce.number().int().positive().parse(v));
        if (source === null) throw new HttpError(404, "Không có phiên bản này.", "not_found");
        return { source };
      }
      return { versions: await listDocumentVersions(tx, id) };
    }),
  );
});
