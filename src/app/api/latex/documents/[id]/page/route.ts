import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, requireUser, route } from "@/server/http";
import { renderPdfPage } from "@/server/latex/sandbox";
import { getDocument } from "@/server/repos/latex";
import { storage } from "@/server/storage";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Ảnh PNG một trang PDF (xem trước trên máy không hiển thị được PDF trong trang). */
export const GET = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const n = z.coerce.number().int().min(1).max(500).parse(new URL(req.url).searchParams.get("n") ?? "1");
  const d = await withUser(user, (tx) => getDocument(tx, id));
  if (!d?.pdf_key) throw new HttpError(404, "Tài liệu chưa có bản PDF.", "not_found");
  if (d.page_count && n > d.page_count) throw new HttpError(404, "Không có trang này.", "not_found");
  const png = await renderPdfPage(await storage().get(d.pdf_key), n);
  if (!png) throw new HttpError(500, "Không tạo được ảnh trang.", "render_failed");
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=60" } });
});
