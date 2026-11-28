import { pool } from "@/server/db";

export const dynamic = "force-dynamic";

/** Kiểm tra sống: kết nối DB. Không trả thông tin nhạy cảm. */
export async function GET() {
  try {
    await pool().query("SELECT 1");
    return Response.json({ ok: true, db: "ok" });
  } catch {
    return Response.json({ ok: false, db: "error" }, { status: 503 });
  }
}
