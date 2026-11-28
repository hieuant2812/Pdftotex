import { NextResponse } from "next/server";
import { config } from "@/server/config";
import { loginSchema, loginUser } from "@/server/auth/service";
import { setSessionCookie } from "@/server/auth/cookies";
import { HttpError, clientIp, route } from "@/server/http";
import { limiter } from "@/server/security/rate-limit";

export const POST = route(async (req) => {
  const ip = await clientIp();
  const input = loginSchema.parse(await req.json());
  // Giới hạn theo IP và theo email để chống dò mật khẩu.
  const wait =
    limiter("login-ip", 20, 15 * 60_000).consume(ip ?? "unknown") ||
    limiter("login-email", 8, 15 * 60_000).consume(input.email);
  if (wait) throw new HttpError(429, `Đăng nhập sai quá nhiều lần. Thử lại sau ${wait} giây.`, "rate_limited");
  const s = await loginUser(input, { sessionDays: config().SESSION_DAYS, ip, userAgent: req.headers.get("user-agent") });
  return setSessionCookie(NextResponse.json({ ok: true }), s.token, s.expiresAt);
});
