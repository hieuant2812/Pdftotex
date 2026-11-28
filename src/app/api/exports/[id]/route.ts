import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, requireUser, route } from "@/server/http";
import { getExport } from "@/server/repos/latex";
import { storage } from "@/server/storage";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

const TYPES: Record<string, string> = { tex: "application/x-tex; charset=utf-8", zip: "application/zip", json: "application/json; charset=utf-8", pdf: "application/pdf" };

/** Tải file đã xuất bản (chỉ chủ sở hữu). */
export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const e = await withUser(user, (tx) => getExport(tx, id));
  if (!e?.storage_key) throw new HttpError(404, "Không tìm thấy file xuất bản.", "not_found");
  const body = await storage().get(e.storage_key);
  const ascii = (e.filename ?? `export.${e.format}`).replace(/[^A-Za-z0-9._-]/g, "_");
  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": TYPES[e.format], "Content-Disposition": `attachment; filename="${ascii}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
});
