-- Phase 8: viết rõ schema trong các hàm dùng cho RLS để chúng chạy đúng cả khi search_path rỗng
-- (pg_dump/pg_restore đặt search_path = ''), cần cho script sao lưu scripts/backup.sh.
CREATE OR REPLACE FUNCTION public.app_is_privileged() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT public.app_current_role() IN ('system', 'admin') $$;

CREATE OR REPLACE FUNCTION public.app_is_system() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT public.app_current_role() = 'system' $$;

CREATE OR REPLACE FUNCTION public.app_owns(owner uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT owner = public.app_current_user_id() OR public.app_current_role() = 'system' $$;
