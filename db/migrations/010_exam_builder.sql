-- Phase 7: Exam Builder – đề tạo từ ngân hàng theo ma trận, nhiều mã đề, đáp án.
CREATE TABLE exam_sets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL REFERENCES users(id),
  name         text NOT NULL,
  config       jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'generated')),
  -- Câu đã chọn theo thứ tự đề gốc (id câu hỏi) và các ô còn thiếu câu.
  selection    jsonb NOT NULL DEFAULT '[]'::jsonb,
  shortages    jsonb NOT NULL DEFAULT '[]'::jsonb,
  document_id  uuid REFERENCES latex_documents(id) ON DELETE SET NULL,
  generated_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);
CREATE INDEX exam_sets_owner_idx ON exam_sets (owner_id, updated_at DESC) WHERE deleted_at IS NULL;
ALTER TABLE exam_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_sets FORCE ROW LEVEL SECURITY;
CREATE POLICY exam_sets_owner ON exam_sets USING (app_owns(owner_id)) WITH CHECK (app_owns(owner_id));

-- Mỗi mã đề lưu bản chụp nội dung câu tại thời điểm sinh (sửa câu sau đó không làm đổi đề đã phát).
CREATE TABLE exam_set_versions (
  exam_set_id  uuid NOT NULL REFERENCES exam_sets(id) ON DELETE CASCADE,
  code         text NOT NULL,
  questions    jsonb NOT NULL,
  answer_key   jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (exam_set_id, code)
);
ALTER TABLE exam_set_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_set_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY exam_set_versions_via_parent ON exam_set_versions
  USING (EXISTS (SELECT 1 FROM exam_sets s WHERE s.id = exam_set_id AND app_owns(s.owner_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM exam_sets s WHERE s.id = exam_set_id AND app_owns(s.owner_id)));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mathexam_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON exam_sets, exam_set_versions TO mathexam_app;
  END IF;
END $$;
