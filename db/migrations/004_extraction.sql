-- Phase 2: đọc đề thành câu hỏi (AI tự động hoặc giáo viên chép-dán qua chat AI miễn phí).
-- Mỗi lần đọc một trang lưu nguyên văn kết quả (page_extractions); câu hỏi sinh ra trỏ về lần đọc đó.

CREATE TABLE page_extractions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        uuid NOT NULL REFERENCES users(id),
  exam_id         uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  page_id         uuid NOT NULL REFERENCES exam_pages(id) ON DELETE CASCADE,
  job_id          uuid REFERENCES ai_jobs(id) ON DELETE SET NULL,
  source          text NOT NULL CHECK (source IN ('ai', 'manual')),
  provider        text,
  model           text,
  prompt_version  text NOT NULL,
  raw_output      text NOT NULL,            -- nguyên văn, không sửa
  status          text NOT NULL CHECK (status IN ('parsed', 'parse_failed', 'empty', 'superseded')),
  question_count  integer NOT NULL DEFAULT 0,
  error_count     integer NOT NULL DEFAULT 0,
  warning_count   integer NOT NULL DEFAULT 0,
  report          jsonb NOT NULL DEFAULT '{}'::jsonb,
  truncated       boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX page_extractions_page_idx ON page_extractions (page_id, created_at DESC);
CREATE INDEX page_extractions_exam_idx ON page_extractions (exam_id);

-- Trạng thái đọc của từng trang để giao diện biết trang nào cần chép-dán.
ALTER TABLE exam_pages
  ADD COLUMN extraction_status text NOT NULL DEFAULT 'not_started' CHECK (extraction_status IN (
    'not_started', 'queued', 'done', 'needs_manual', 'failed')),
  ADD COLUMN extraction_message text;

ALTER TABLE questions
  ADD COLUMN extraction_id uuid REFERENCES page_extractions(id) ON DELETE SET NULL,
  ADD COLUMN sort_index integer,
  ADD COLUMN has_figure boolean NOT NULL DEFAULT false,
  ADD COLUMN issues jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX questions_extraction_idx ON questions (extraction_id);

ALTER TABLE page_extractions ENABLE ROW LEVEL SECURITY;
ALTER TABLE page_extractions FORCE ROW LEVEL SECURITY;
CREATE POLICY page_extractions_owner ON page_extractions USING (app_owns(owner_id)) WITH CHECK (app_owns(owner_id));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mathexam_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON page_extractions TO mathexam_app;
  END IF;
END $$;
