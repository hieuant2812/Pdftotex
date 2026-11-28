-- Khung mức độ nhận thức và danh mục dạng toán (theo tài liệu Thầy Hiếu cung cấp 28/11/2026,
-- xem docs/reference/muc-do-nhan-thuc.md).
--  * Khung hiện hành 'gdpt2018': 3 mức NB – TH – VD (VD gộp VD và VDC của chương trình cũ).
--  * Khung 'legacy': 4 mức NB – TH – VD – VDC, giữ để nhập đề cũ mà không mất thông tin.

CREATE TABLE cognitive_levels (
  framework    text NOT NULL CHECK (framework IN ('gdpt2018', 'legacy')),
  code         text NOT NULL CHECK (code IN ('NB', 'TH', 'VD', 'VDC')),
  sort_order   smallint NOT NULL,
  name         text NOT NULL,
  requirement  text NOT NULL,
  actions      text NOT NULL,
  task_traits  text NOT NULL,
  PRIMARY KEY (framework, code)
);

INSERT INTO cognitive_levels VALUES
 ('gdpt2018', 'NB', 1, 'Nhận biết',
  'Nhận biết, nhớ lại và tái hiện các khái niệm, định lí, công thức hoặc tính chất toán học cơ bản đã học.',
  'Đọc, đếm, viết, liệt kê, làm quen hoặc nhận dạng trực tiếp các đối tượng toán học.',
  'Câu hỏi dễ, học sinh đọc hiểu và chọn ngay đáp án mà không cần đặt bút tính toán hay suy luận trung gian.'),
 ('gdpt2018', 'TH', 2, 'Thông hiểu',
  'Hiểu rõ ý nghĩa của thông tin, khái niệm; diễn đạt theo ý hiểu cá nhân và biết kết nối các kiến thức để giải bài toán.',
  'Mô tả, giải thích, biểu diễn, sắp xếp hoặc thực hiện các phép biến đổi toán học.',
  'Thực hiện 1–2 bước suy luận logic, lắp ghép công thức hoặc biến đổi toán học cơ bản.'),
 ('gdpt2018', 'VD', 3, 'Vận dụng',
  'Vận dụng linh hoạt kiến thức, kỹ năng vào tình huống mới, điều kiện mới hoặc giải quyết vấn đề mang tính thực tiễn.',
  'Tính toán phức tạp, chứng minh, lí giải, lập luận, so sánh, phân biệt và mô hình hóa.',
  'Bài toán khó dùng để phân loại học sinh: tổng hợp nhiều mạch kiến thức, nhiều bước, chuyển tình huống thực tế sang mô hình toán học. Gộp VD và VDC của chương trình cũ.'),
 ('legacy', 'NB', 1, 'Nhận biết', 'Như khung hiện hành.', 'Như khung hiện hành.', 'Như khung hiện hành.'),
 ('legacy', 'TH', 2, 'Thông hiểu', 'Như khung hiện hành.', 'Như khung hiện hành.', 'Như khung hiện hành.'),
 ('legacy', 'VD', 3, 'Vận dụng', 'Vận dụng kiến thức vào tình huống quen thuộc hoặc tương tự.', 'Tính toán, lập luận nhiều bước.', 'Mức vận dụng của chương trình cũ.'),
 ('legacy', 'VDC', 4, 'Vận dụng cao', 'Vận dụng vào tình huống mới, phức tạp.', 'Tổng hợp, sáng tạo.', 'Mức vận dụng cao của chương trình cũ; khi quy đổi sang khung hiện hành thuộc VD.');

-- Danh mục dạng toán. key = "<môn>|<lớp>|C<chương>-B<bài>-D<dạng>" (duy nhất toàn hệ thống);
-- dkey chỉ duy nhất trong một lớp. Dữ liệu nạp từ db/seeds/math_problem_types.csv.
CREATE TABLE math_problem_types (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key         text NOT NULL UNIQUE,
  subject     text NOT NULL DEFAULT 'Toán',
  grade       smallint NOT NULL CHECK (grade BETWEEN 6 AND 12),
  dkey        text NOT NULL CHECK (dkey ~ '^C[0-9]+-B[0-9]+-D[0-9]+$'),
  chapter_no  smallint NOT NULL,
  lesson_no   smallint NOT NULL,
  type_no     integer NOT NULL,
  name        text NOT NULL,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subject, grade, dkey)
);
CREATE INDEX math_problem_types_lookup ON math_problem_types (grade, chapter_no, lesson_no, type_no);
CREATE INDEX math_problem_types_name_trgm ON math_problem_types USING gin (name gin_trgm_ops);
CREATE TRIGGER math_problem_types_updated_at BEFORE UPDATE ON math_problem_types FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Câu hỏi: gắn khung mức độ và dạng toán.
ALTER TABLE questions
  ADD COLUMN level_framework text NOT NULL DEFAULT 'gdpt2018' CHECK (level_framework IN ('gdpt2018', 'legacy')),
  ADD COLUMN problem_type_id uuid REFERENCES math_problem_types(id) ON DELETE SET NULL,
  ADD COLUMN problem_type_ai_id uuid REFERENCES math_problem_types(id) ON DELETE SET NULL,
  ADD CONSTRAINT questions_level_in_framework CHECK (
    level_framework = 'legacy' OR (COALESCE(difficulty, 'NB') <> 'VDC' AND COALESCE(difficulty_ai, 'NB') <> 'VDC'));
CREATE INDEX questions_problem_type_idx ON questions (problem_type_id) WHERE deleted_at IS NULL;

-- Mẫu ma trận (tỉ lệ mức độ) cho Exam Builder: cấu hình được, không cố định.
-- owner_id NULL = mẫu hệ thống.
CREATE TABLE matrix_templates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid REFERENCES users(id),
  name        text NOT NULL,
  framework   text NOT NULL DEFAULT 'gdpt2018' CHECK (framework IN ('gdpt2018', 'legacy')),
  ratios      jsonb NOT NULL,     -- ví dụ {"NB": 40, "TH": 30, "VD": 30} (phần trăm)
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  CHECK (jsonb_typeof(ratios) = 'object')
);
INSERT INTO matrix_templates (owner_id, name, framework, ratios, notes) VALUES
  (NULL, 'Cấu trúc 4:3:3 (NB 40% – TH 30% – VD 30%)', 'gdpt2018', '{"NB": 40, "TH": 30, "VD": 30}',
   'Tỉ lệ đang áp dụng cho đề thi cấp Quốc gia và kiểm tra định kỳ. Giáo viên có thể tạo mẫu khác.');

-- RLS: danh mục và khung mức độ là dữ liệu tham chiếu, ai cũng đọc; chỉ system sửa.
ALTER TABLE cognitive_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE cognitive_levels FORCE ROW LEVEL SECURITY;
CREATE POLICY cognitive_levels_read ON cognitive_levels FOR SELECT USING (true);
CREATE POLICY cognitive_levels_write ON cognitive_levels FOR ALL USING (app_is_system()) WITH CHECK (app_is_system());

ALTER TABLE math_problem_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE math_problem_types FORCE ROW LEVEL SECURITY;
CREATE POLICY math_problem_types_read ON math_problem_types FOR SELECT USING (true);
CREATE POLICY math_problem_types_write ON math_problem_types FOR ALL USING (app_is_system()) WITH CHECK (app_is_system());

ALTER TABLE matrix_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE matrix_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY matrix_templates_read ON matrix_templates FOR SELECT USING (owner_id IS NULL OR app_owns(owner_id));
CREATE POLICY matrix_templates_write ON matrix_templates FOR ALL
  USING (CASE WHEN owner_id IS NULL THEN app_is_system() ELSE app_owns(owner_id) END)
  WITH CHECK (CASE WHEN owner_id IS NULL THEN app_is_system() ELSE app_owns(owner_id) END);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mathexam_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON cognitive_levels, math_problem_types, matrix_templates TO mathexam_app;
  END IF;
END $$;
