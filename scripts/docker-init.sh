#!/bin/sh
# Khởi tạo lần đầu cho container PostgreSQL (chỉ chạy khi volume dữ liệu còn trống).
# Mật khẩu của role ứng dụng lấy từ biến DB_APP_PASSWORD, không ghi cứng trong mã.
set -eu
: "${DB_APP_PASSWORD:?Thiếu DB_APP_PASSWORD}"
psql -v ON_ERROR_STOP=1 -v app_pw="$DB_APP_PASSWORD" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
SELECT format('CREATE ROLE mathexam_app LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE', :'app_pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mathexam_app') \gexec
GRANT CONNECT ON DATABASE :"DBNAME" TO mathexam_app;
SQL
