-- Phase 4: TikZ Studio. Hình được dựng từ dữ liệu (spec) bằng bộ máy hình học / SymPy, biên dịch thật bằng XeLaTeX,
-- kiểm tra tự động, rồi GIÁO VIÊN duyệt (không tự duyệt).
ALTER TABLE tikz_diagrams
  ADD COLUMN title       text NOT NULL DEFAULT '',
  ADD COLUMN exam_id     uuid REFERENCES exams(id) ON DELETE SET NULL,
  ADD COLUMN spec        jsonb,                         -- dữ liệu đầu vào: mô hình hình học, biểu thức, bảng nhập tay, số liệu biểu đồ
  ADD COLUMN checks      jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN compile_log text,
  ADD COLUMN width_cm    real,
  ADD COLUMN height_cm   real,
  ADD COLUMN approved_by uuid REFERENCES users(id),
  ADD COLUMN approved_at timestamptz;
CREATE INDEX tikz_diagrams_owner_updated_idx ON tikz_diagrams (owner_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX tikz_diagrams_question_idx ON tikz_diagrams (question_id) WHERE deleted_at IS NULL;

ALTER TABLE tikz_versions ADD COLUMN spec jsonb;
ALTER TABLE tikz_versions DROP CONSTRAINT tikz_versions_origin_check;
ALTER TABLE tikz_versions ADD CONSTRAINT tikz_versions_origin_check
  CHECK (origin IN ('engine', 'ai_generated', 'teacher_edit', 'ai_fix_labels', 'restore'));
