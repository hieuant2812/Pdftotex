-- Phase 6: ngân hàng câu hỏi – tìm kiếm không dấu, phát hiện câu gần giống (trigram), duyệt, bộ sưu tập, thẻ.
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE OR REPLACE FUNCTION app_unaccent(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT AS $$ SELECT lower(public.unaccent('public.unaccent'::regdictionary, t)) $$;

CREATE INDEX questions_content_norm_trgm ON questions USING gin (app_unaccent(content) gin_trgm_ops) WHERE deleted_at IS NULL;

ALTER TABLE questions ADD COLUMN review_note text;
CREATE INDEX questions_review_idx ON questions (owner_id, teacher_review_status) WHERE deleted_at IS NULL;
CREATE INDEX question_collections_owner_idx ON question_collections (owner_id) WHERE deleted_at IS NULL;
CREATE INDEX question_collection_items_q_idx ON question_collection_items (question_id);
