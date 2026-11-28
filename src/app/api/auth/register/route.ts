import { NextResponse } from "next/server";
import { config } from "@/server/config";
import { registerSchema, registerUser } from "@/server/auth/service";
import { setSessionCookie } from "@/server/auth/cookies";
import { HttpError, clientIp, route } from "@/server/http";
import { limiter } from "@/server/security/rate-limit";

export const POST = route(async (req) => {
  const ip = await clientIp();
  const wait = limiter("register", 5, 60 * 60_000).consume(ip ?? "unknown");
  if (wait) throw new HttpError(429, `Quá nhiều lần đăng ký. Thử lại sau ${wait} giây.`, "rate_limited");
  const input = registerSchema.parse(await req.json());
  const cfg = config();
  const s = await registerUser(input, {
    allowRegistration: cfg.ALLOW_REGISTRATION,
    sessionDays: cfg.SESSION_DAYS,
    ip,
    userAgent: req.headers.get("user-agent"),
  });
  return setSessionCookie(NextResponse.json({ ok: true, role: s.role }, { status: 201 }), s.token, s.expiresAt);
});
