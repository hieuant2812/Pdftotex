import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, requireUser, route } from "@/server/http";
import { getDiagram } from "@/server/repos/tikz";
import { storage } from "@/server/storage";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Ảnh xem trước của hình (bản biên dịch gần nhất). Chỉ chủ sở hữu xem được. */
export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const d = await withUser(user, (tx) => getDiagram(tx, id));
  if (!d?.render_key) throw new HttpError(404, "Hình chưa có ảnh xem trước.", "not_found");
  const body = await storage().get(d.render_key);
  return new Response(new Uint8Array(body), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=60" } });
});
