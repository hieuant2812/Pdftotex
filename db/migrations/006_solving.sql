-- Phase 3: giải toán + phân loại + kiểm tra độc lập bằng SymPy.
-- answer_source: đáp án lấy từ đâu. 'printed' = bảng đáp án in sẵn trên đề; 'teacher' = giáo viên nhập/sửa;
-- 'ai' = AI giải (chỉ là đề xuất, kèm kết quả kiểm tra SymPy). AI không bao giờ ghi đè đáp án 'printed'/'teacher'.
ALTER TABLE questions
  ADD COLUMN answer_source text CHECK (answer_source IN ('printed', 'teacher', 'ai')),
  ADD COLUMN problem_type_ai_note text;           -- AI đề xuất dạng mới khi không có trong danh mục

-- Đáp án đã có trước Phase 3: dung= trong kết quả đọc đề chỉ được ghi khi có bảng đáp án in sẵn.
UPDATE questions q SET answer_source = CASE WHEN q.current_version > 1 THEN 'teacher' ELSE 'printed' END
 WHERE q.correct_answer IS NOT NULL AND q.answer_source IS NULL;

CREATE TABLE solve_runs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL REFERENCES users(id),
  exam_id        uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  job_id         uuid REFERENCES ai_jobs(id) ON DELETE SET NULL,
  source         text NOT NULL CHECK (source IN ('ai', 'manual')),
  provider       text,
  model          text,
  prompt_version text NOT NULL,
  question_ids   uuid[] NOT NULL DEFAULT '{}',
  raw_output     text NOT NULL,
  report         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX solve_runs_exam_idx ON solve_runs (exam_id, created_at DESC);
ALTER TABLE solve_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE solve_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY solve_runs_owner ON solve_runs USING (app_owns(owner_id)) WITH CHECK (app_owns(owner_id));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mathexam_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON solve_runs TO mathexam_app;
  END IF;
END $$;
