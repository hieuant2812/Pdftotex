import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { config } from "./config";
import { withSystem } from "./db";
import { SESSION_COOKIE, findSessionUser, type SessionUser } from "./auth/session";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "error",
  ) {
    super(message);
  }
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || null;
}

/** Lấy người dùng hiện tại từ cookie phiên (dùng trong Server Component và Route Handler). */
export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return withSystem((tx) => findSessionUser(tx, token));
}

export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Bạn cần đăng nhập.", "unauthenticated");
  return user;
}

/**
 * Chống CSRF cho request thay đổi dữ liệu: cookie SameSite=Lax + kiểm tra Origin/Referer
 * phải trùng host của ứng dụng.
 */
export async function assertSameOrigin(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin") ?? req.headers.get("referer");
  if (!origin) throw new HttpError(403, "Thiếu Origin.", "csrf");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Origin không hợp lệ.", "csrf");
  }
  const allowed = new Set([host, new URL(config().APP_URL).host].filter(Boolean));
  if (!allowed.has(originHost)) throw new HttpError(403, "Yêu cầu không cùng nguồn gốc.", "csrf");
}

export function json<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

/** Bọc route handler: chuẩn hóa lỗi và không lộ chi tiết nội bộ. */
export function route<A extends unknown[]>(fn: (req: Request, ...args: A) => Promise<Response>) {
  return async (req: Request, ...args: A): Promise<Response> => {
    try {
      await assertSameOrigin(req);
      return await fn(req, ...args);
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
      }
      if (err instanceof ZodError) {
        return NextResponse.json(
          { error: "Dữ liệu không hợp lệ.", code: "validation", issues: err.issues.map((i) => ({ path: i.path, message: i.message })) },
          { status: 422 },
        );
      }
      console.error("[api] lỗi không mong muốn", err);
      return NextResponse.json({ error: "Lỗi máy chủ. Vui lòng thử lại.", code: "internal" }, { status: 500 });
    }
  };
}
