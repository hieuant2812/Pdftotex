-- Row Level Security: mỗi giáo viên chỉ thấy dữ liệu của mình.
-- Ngữ cảnh: SET LOCAL app.user_id = '<uuid>', app.user_role = 'teacher' | 'admin' | 'system'.
--  * 'system' dùng cho xác thực (tra cứu phiên) và worker nền.
--  * 'admin' được quản lý tài khoản và xem nhật ký, KHÔNG tự động đọc đề của giáo viên khác.
-- FORCE RLS để cả chủ sở hữu bảng cũng bị áp chính sách. Superuser/BYPASSRLS vẫn bỏ qua RLS,
-- vì vậy ứng dụng phải kết nối bằng role thường (xem docs/SECURITY.md).

CREATE OR REPLACE FUNCTION app_is_system() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT app_current_role() = 'system' $$;

CREATE OR REPLACE FUNCTION app_owns(owner uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT owner = app_current_user_id() OR app_current_role() = 'system' $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'exams', 'exam_files', 'exam_pages', 'document_regions', 'questions', 'question_collections',
    'tikz_diagrams', 'ai_jobs', 'validation_reports', 'exports', 'ai_provider_configs',
    'ai_task_routes', 'ai_usage_records'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (app_owns(owner_id)) WITH CHECK (app_owns(owner_id))', t || '_owner', t);
  END LOOP;
END $$;

-- Bảng con: quyền theo bản ghi cha.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('question_options', 'questions', 'question_id'),
    ('question_solutions', 'questions', 'question_id'),
    ('question_metadata', 'questions', 'question_id'),
    ('question_versions', 'questions', 'question_id'),
    ('question_tags', 'questions', 'question_id'),
    ('question_collection_items', 'question_collections', 'collection_id'),
    ('tikz_versions', 'tikz_diagrams', 'diagram_id'),
    ('ai_job_logs', 'ai_jobs', 'job_id')
  ) AS v(child, parent, fk) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', r.child);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', r.child);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I AND app_owns(p.owner_id))) '
      || 'WITH CHECK (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I AND app_owns(p.owner_id)))',
      r.child || '_via_parent', r.child, r.parent, r.child, r.fk, r.parent, r.child, r.fk);
  END LOOP;
END $$;

-- Template LaTeX: template hệ thống (owner_id NULL) ai cũng đọc được, chỉ system được sửa.
ALTER TABLE latex_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE latex_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY latex_templates_read ON latex_templates FOR SELECT
  USING (owner_id IS NULL OR app_owns(owner_id));
CREATE POLICY latex_templates_write ON latex_templates FOR ALL
  USING (CASE WHEN owner_id IS NULL THEN app_is_system() ELSE app_owns(owner_id) END)
  WITH CHECK (CASE WHEN owner_id IS NULL THEN app_is_system() ELSE app_owns(owner_id) END);

-- Người dùng: tự xem/sửa hồ sơ của mình; admin và system quản lý tài khoản.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_self ON users
  USING (id = app_current_user_id() OR app_is_privileged())
  WITH CHECK (id = app_current_user_id() OR app_is_privileged());

-- Phiên đăng nhập: chỉ tầng xác thực (system) hoặc chính chủ.
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY sessions_owner ON sessions
  USING (user_id = app_current_user_id() OR app_is_system())
  WITH CHECK (user_id = app_current_user_id() OR app_is_system());

-- Nhật ký: chủ dữ liệu, admin và system được đọc; chỉ được thêm, không sửa/xóa.
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_logs_read ON audit_logs FOR SELECT
  USING (owner_id = app_current_user_id() OR actor_id = app_current_user_id() OR app_is_privileged());
CREATE POLICY audit_logs_insert ON audit_logs FOR INSERT
  WITH CHECK (actor_id = app_current_user_id() OR app_is_system());

-- Cấp quyền cho role ứng dụng nếu đã được tạo (scripts/create-db-role.sql).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mathexam_app') THEN
    GRANT USAGE ON SCHEMA public TO mathexam_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO mathexam_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO mathexam_app;
    REVOKE UPDATE, DELETE ON audit_logs FROM mathexam_app;
  END IF;
END $$;
