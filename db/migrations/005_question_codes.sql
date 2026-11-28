-- Mã câu hỏi theo quy ước của giáo viên (28/11/2026):
--   T<lớp>-C<chương>-B<bài>-D<số dạng, 3 chữ số>-<NB|TH|VD>-<số thứ tự, 3 chữ số>   ví dụ T10-C1-B2-D124-TH-007
-- Số dạng lấy theo danh mục math_problem_types. Số thứ tự đánh riêng trong mỗi (giáo viên, dạng), không lặp giữa các mức,
-- nên đổi mức chỉ đổi phần mức. Mã cũ được giữ trong question_code_aliases để tra cứu.
-- Dạng giáo viên tự thêm (không có trong danh mục) đánh số từ 901 để không làm lệch số của danh mục gốc.

-- Dạng tự thêm: owner_id khác NULL. Danh mục hệ thống: owner_id NULL.
ALTER TABLE math_problem_types ADD COLUMN owner_id uuid REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE math_problem_types DROP CONSTRAINT math_problem_types_subject_grade_dkey_key;
CREATE UNIQUE INDEX math_problem_types_dkey_uniq
  ON math_problem_types (subject, grade, dkey, COALESCE(owner_id, '00000000-0000-0000-0000-000000000000'::uuid));
ALTER TABLE math_problem_types ADD CONSTRAINT math_problem_types_custom_no CHECK (owner_id IS NULL OR type_no >= 901);

DROP POLICY math_problem_types_read ON math_problem_types;
DROP POLICY math_problem_types_write ON math_problem_types;
CREATE POLICY math_problem_types_read ON math_problem_types FOR SELECT USING (owner_id IS NULL OR app_owns(owner_id));
CREATE POLICY math_problem_types_write ON math_problem_types FOR ALL
  USING (CASE WHEN owner_id IS NULL THEN app_is_system() ELSE app_owns(owner_id) END)
  WITH CHECK (CASE WHEN owner_id IS NULL THEN app_is_system() ELSE app_owns(owner_id) END);

ALTER TABLE questions
  ADD COLUMN code text CHECK (code ~ '^T(6|7|8|9|10|11|12)-C[0-9]+-B[0-9]+-D[0-9]{3,}-(NB|TH|VD)-[0-9]{3,}$'),
  ADD COLUMN code_seq integer CHECK (code_seq > 0);
-- Mỗi giáo viên một dãy mã; câu đã xóa mềm vẫn giữ mã để không cấp trùng.
CREATE UNIQUE INDEX questions_owner_code_uniq ON questions (owner_id, code) WHERE code IS NOT NULL;
CREATE UNIQUE INDEX questions_owner_type_seq_uniq ON questions (owner_id, problem_type_id, code_seq) WHERE code_seq IS NOT NULL;

CREATE TABLE question_code_aliases (
  owner_id     uuid NOT NULL REFERENCES users(id),
  code         text NOT NULL,
  question_id  uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  reason       text NOT NULL CHECK (reason IN ('level_changed', 'type_changed', 'imported')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, code)
);
CREATE INDEX question_code_aliases_q_idx ON question_code_aliases (question_id);
ALTER TABLE question_code_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE question_code_aliases FORCE ROW LEVEL SECURITY;
CREATE POLICY question_code_aliases_owner ON question_code_aliases USING (app_owns(owner_id)) WITH CHECK (app_owns(owner_id));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mathexam_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON question_code_aliases TO mathexam_app;
  END IF;
END $$;
