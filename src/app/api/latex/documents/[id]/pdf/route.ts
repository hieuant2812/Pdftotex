import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, requireUser, route } from "@/server/http";
import { getDocument } from "@/server/repos/latex";
import { storage } from "@/server/storage";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** PDF của lần biên dịch thành công gần nhất. */
export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const d = await withUser(user, (tx) => getDocument(tx, id));
  if (!d?.pdf_key) throw new HttpError(404, "Tài liệu chưa có bản PDF.", "not_found");
  const body = await storage().get(d.pdf_key);
  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=\"tai-lieu.pdf\"", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
});
