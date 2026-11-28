-- Chạy một lần bằng tài khoản quản trị PostgreSQL TRƯỚC khi chạy migration.
-- Thay mật khẩu trước khi dùng. Role này KHÔNG có BYPASSRLS nên RLS luôn được áp dụng.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mathexam_app') THEN
    CREATE ROLE mathexam_app LOGIN PASSWORD 'change-me' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
