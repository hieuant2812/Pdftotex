import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { testProviderConfig } from "@/server/repos/ai-settings";
import { limiter } from "@/server/security/rate-limit";

type Ctx = { params: Promise<{ id: string }> };

/** Gọi thật tới nhà cung cấp (liệt kê model) để xác minh API key. */
export const POST = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const wait = limiter("ai-test", 10, 60_000).consume(user.id);
  if (wait) throw new HttpError(429, `Thử lại sau ${wait} giây.`, "rate_limited");
  const id = z.string().uuid().parse((await ctx.params).id);
  const result = await withUser(user, (tx) => testProviderConfig(tx, user, id));
  if (!result) throw new HttpError(404, "Không tìm thấy cấu hình.", "not_found");
  return json(result);
});
