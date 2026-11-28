import { HttpError, requireUser, route } from "@/server/http";
import { exportMyData } from "@/server/repos/account";
import { limiter } from "@/server/security/rate-limit";

/** Tải toàn bộ dữ liệu của chính mình (.zip). */
export const GET = route(async () => {
  const user = await requireUser();
  if (limiter("data-export", 5, 60 * 60_000).consume(user.id)) throw new HttpError(429, "Đã tải nhiều lần trong giờ này, thử lại sau.", "rate_limited");
  const r = await exportMyData(user);
  return new Response(new Uint8Array(r.zip), {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${r.filename}"`, "cache-control": "no-store" },
  });
});
