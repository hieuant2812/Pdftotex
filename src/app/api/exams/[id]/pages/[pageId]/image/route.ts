import { z } from "zod";
import { withUser } from "@/server/db";
import { applyOrientation, enhanceContrast } from "@/server/documents/image-quality";
import { HttpError, requireUser, route } from "@/server/http";
import { getPageImageInfo } from "@/server/repos/exams";
import { storage, storageKeys } from "@/server/storage";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string; pageId: string }> };

/**
 * Ảnh trang. Chỉ chủ sở hữu đọc được (kiểm tra qua RLS), không có URL công khai.
 * variant: thumb | original | oriented (đã áp xoay) | enhanced (đã xoay + tăng tương phản)
 */
export const GET = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const p = await ctx.params;
  const examId = z.string().uuid().parse(p.id);
  const pageId = z.string().uuid().parse(p.pageId);
  const variant = z.enum(["thumb", "original", "oriented", "enhanced"]).parse(new URL(req.url).searchParams.get("variant") ?? "oriented");
  const info = await withUser(user, (tx) => getPageImageInfo(tx, examId, pageId));
  if (!info) throw new HttpError(404, "Không tìm thấy trang.", "not_found");

  const store = storage();
  let body: Buffer;
  let type = "image/webp";
  if (variant === "thumb") {
    body = await store.get(info.thumb_key);
  } else if (variant === "original") {
    body = await store.get(info.image_key);
    type = "image/png";
  } else {
    // Bản đã xoay được cache theo góc; xoay lại sẽ tạo key mới.
    const tag = `${variant}-r${info.rotation}`;
    const key = storageKeys.pageVariant(info.owner_id, examId, pageId, tag);
    if (await store.exists(key)) {
      body = await store.get(key);
    } else {
      const src = await store.get(info.image_key);
      body = await applyOrientation(src, info.rotation, 0);
      if (variant === "enhanced") body = await enhanceContrast(body);
      await store.put(key, body, "image/webp");
    }
  }
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": type,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
