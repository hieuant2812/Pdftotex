import { accountCall, currentToken } from "@/server/account-http";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import { changePassword, passwordChangeSchema } from "@/server/repos/account";
import { limiter } from "@/server/security/rate-limit";

export const PUT = route(async (req) => {
  const user = await requireUser();
  if (limiter("password-change", 5, 15 * 60_000).consume(user.id)) throw new HttpError(429, "Thử quá nhiều lần, chờ vài phút.", "rate_limited");
  const input = passwordChangeSchema.parse(await req.json());
  const r = await accountCall(async () => changePassword(user, input, await currentToken(), await clientIp()));
  return json({ ok: true, ...r });
});
