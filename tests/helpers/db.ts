import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";

/**
 * Cấu hình môi trường kiểm thử tích hợp: database PostgreSQL thật (mathexam_test),
 * kết nối ứng dụng bằng role thường (mathexam_app) để RLS được áp dụng như production.
 */
export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://mathexam_app:app_dev_pw@localhost:5432/mathexam_test";
export const TEST_ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? "postgres://mathexam_owner:owner_dev_pw@localhost:5432/mathexam_test";

export function setupTestEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mx-storage-"));
  Object.assign(process.env, {
    DATABASE_URL: TEST_DB_URL,
    STORAGE_DRIVER: "local",
    STORAGE_LOCAL_DIR: dir,
    APP_ENCRYPTION_KEY: "test-encryption-key-0123456789-abcdefghij",
    PAGE_RENDER_DPI: "100",
    MAX_PDF_PAGES: "10",
    ALLOW_REGISTRATION: "true",
  });
  return dir;
}

export async function resetDb() {
  const c = new pg.Client({ connectionString: TEST_ADMIN_URL });
  await c.connect();
  try {
    // Không dùng TRUNCATE users CASCADE vì sẽ xóa luôn dữ liệu tham chiếu của hệ thống (mẫu ma trận...).
    await c.query("SELECT set_config('app.user_role', 'system', false)");
    await c.query(`TRUNCATE sessions, exams, exam_files, exam_pages, document_regions, questions, question_options, question_solutions,
      question_metadata, question_versions, question_tags, question_collections, question_collection_items, tikz_diagrams, tikz_versions,
      ai_jobs, ai_job_logs, validation_reports, exports, audit_logs, ai_provider_configs, ai_task_routes, ai_usage_records, page_extractions, question_code_aliases, solve_runs,
      latex_template_files, latex_documents, latex_document_versions, exam_sets, exam_set_versions RESTART IDENTITY`);
    await c.query("DELETE FROM matrix_templates WHERE owner_id IS NOT NULL");
    await c.query("DELETE FROM latex_templates WHERE owner_id IS NOT NULL");
    await c.query("DELETE FROM math_problem_types WHERE owner_id IS NOT NULL");
    await c.query("DELETE FROM users");
  } finally {
    await c.end();
  }
}

export async function adminQuery<T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, params: unknown[] = []) {
  const c = new pg.Client({ connectionString: TEST_ADMIN_URL });
  await c.connect();
  try {
    await c.query("SELECT set_config('app.user_role', 'system', false)");
    return (await c.query<T>(sql, params)).rows;
  } finally {
    await c.end();
  }
}
