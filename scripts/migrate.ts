/**
 * Chạy các migration SQL theo thứ tự tên file. Dùng DATABASE_ADMIN_URL (role sở hữu schema)
 * nếu có, ngược lại dùng DATABASE_URL.
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { seedTaxonomy } from "./seed-taxonomy";

export async function migrate(connectionString: string, log = console.log) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const dir = path.join(__dirname, "..", "db", "migrations");
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const { rows } = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const done = new Set(rows.map((r) => r.name));
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = fs.readFileSync(path.join(dir, file), "utf8");
      log(`→ Áp dụng ${file}`);
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${file} lỗi: ${(e as Error).message}`);
      }
    }
    await seedTaxonomy(client, log);
    log("Database đã ở phiên bản mới nhất.");
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  const url = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error("Thiếu DATABASE_ADMIN_URL hoặc DATABASE_URL");
    process.exit(1);
  }
  migrate(url).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
