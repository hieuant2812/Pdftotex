/**
 * Nạp / cập nhật danh mục dạng toán từ db/seeds/math_problem_types.csv (idempotent).
 * Dạng toán không còn trong file được đánh dấu is_active = false, KHÔNG xóa,
 * để câu hỏi đã gắn dạng vẫn truy ngược được.
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export async function seedTaxonomy(client: pg.Client, log = console.log) {
  const file = path.join(__dirname, "..", "db", "seeds", "math_problem_types.csv");
  const [header, ...rows] = parseCsv(fs.readFileSync(file, "utf8"));
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  await client.query("BEGIN");
  try {
    await client.query("SELECT set_config('app.user_role', 'system', true)");
    for (const r of rows) {
      await client.query(
        `INSERT INTO math_problem_types (key, subject, grade, dkey, chapter_no, lesson_no, type_no, name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, is_active = true
           WHERE math_problem_types.name IS DISTINCT FROM EXCLUDED.name OR NOT math_problem_types.is_active`,
        [r[idx.key], r[idx.subject], Number(r[idx.grade]), r[idx.dkey], Number(r[idx.chapter_no]), Number(r[idx.lesson_no]), Number(r[idx.type_no]), r[idx.name]],
      );
    }
    const res = await client.query("UPDATE math_problem_types SET is_active = false WHERE is_active AND owner_id IS NULL AND NOT (key = ANY($1))", [rows.map((r) => r[idx.key])]);
    await client.query("COMMIT");
    log(`Danh mục dạng toán: ${rows.length} dạng${res.rowCount ? `, ${res.rowCount} dạng ngừng dùng` : ""}.`);
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}
