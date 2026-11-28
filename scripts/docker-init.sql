-- Khởi tạo lần đầu cho container PostgreSQL (docker-compose). Đổi mật khẩu trước khi dùng thật.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE ROLE mathexam_app LOGIN PASSWORD 'change-me' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
