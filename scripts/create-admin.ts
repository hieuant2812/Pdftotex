/**
 * Cấp quyền quản trị cho một tài khoản đã đăng ký (và mở khóa nếu đang bị khóa):
 *   npm run db:seed-admin -- email@truong.edu.vn
 * Không tạo tài khoản mới và không nhận mật khẩu qua dòng lệnh (tránh lộ trong lịch sử shell):
 * người dùng tự đăng ký trên web trước. Tài khoản đầu tiên đăng ký tự động là quản trị viên.
 */
import pg from "pg";

async function main() {
  const email = (process.argv[2] ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) {
    console.error("Dùng: npm run db:seed-admin -- <email>");
    process.exit(1);
  }
  const url = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error("Thiếu DATABASE_ADMIN_URL hoặc DATABASE_URL");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.user_role', 'system', true)");
    const { rows } = await client.query<{ id: string }>(
      "UPDATE users SET role = 'admin', is_active = true WHERE lower(email) = $1 AND deleted_at IS NULL RETURNING id",
      [email],
    );
    if (!rows[0]) {
      await client.query("ROLLBACK");
      console.error(`Không có tài khoản ${email}. Hãy đăng ký trên web trước.`);
      process.exit(2);
    }
    await client.query(
      "INSERT INTO audit_logs (actor_id, owner_id, action, entity_type, entity_id, details) VALUES (NULL, $1, 'user.update', 'user', $1, $2)",
      [rows[0].id, JSON.stringify({ role: "admin", via: "cli" })],
    );
    await client.query("COMMIT");
    console.log(`Đã cấp quyền quản trị cho ${email}.`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
