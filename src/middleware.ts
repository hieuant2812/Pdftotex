import { NextResponse, type NextRequest } from "next/server";

/**
 * Chuyển hướng sớm khi chưa có cookie phiên. Việc xác thực thật (tra phiên trong DB)
 * diễn ra ở server component / route handler vì Edge middleware không truy cập DB.
 */
const PUBLIC = ["/login", "/register", "/api/auth/login", "/api/auth/register", "/api/health"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (!req.cookies.get("mx_session")) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Bạn cần đăng nhập.", code: "unauthenticated" }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
