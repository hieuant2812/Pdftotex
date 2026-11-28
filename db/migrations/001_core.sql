-- MathExam AI Professional – lược đồ lõi (Phase 1 + nền móng cho Phase 2–8)
-- Tương thích PostgreSQL 14+ và Supabase. Nguồn chuẩn của lược đồ là các file migration này.

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- tìm kiếm gần đúng theo nội dung

-- ---------------------------------------------------------------------------
-- Hàm ngữ cảnh dùng cho Row Level Security.
-- Ứng dụng đặt app.user_id / app.user_role ở đầu mỗi transaction (SET LOCAL).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_current_role() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('app.user_role', true), ''), 'anonymous')
$$;

CREATE OR REPLACE FUNCTION app_is_privileged() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT app_current_role() IN ('system', 'admin')
$$;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- Người dùng và phiên đăng nhập
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL,
  password_hash  text NOT NULL,
  full_name      text NOT NULL,
  school         text,
  role           text NOT NULL DEFAULT 'teacher' CHECK (role IN ('admin', 'teacher')),
  is_active      boolean NOT NULL DEFAULT true,
  last_login_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at     timestamptz
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email)) WHERE deleted_at IS NULL;
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE,          -- SHA-256 của token, không lưu token gốc
  user_agent    text,
  ip_address    text,
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- ---------------------------------------------------------------------------
-- Đề thi, file nguồn, trang, vùng tài liệu
-- ---------------------------------------------------------------------------
CREATE TABLE exams (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL REFERENCES users(id),
  title            text NOT NULL,
  subject          text NOT NULL DEFAULT 'Toán',
  school_level     text CHECK (school_level IN ('THCS', 'THPT')),
  grade            smallint CHECK (grade BETWEEN 6 AND 12),
  academic_year    text,                       -- ví dụ "2025-2026"
  semester         text CHECK (semester IN ('HK1', 'HK2', 'CN')),
  exam_type        text,                       -- giữa kỳ, cuối kỳ, khảo sát, HSG, TN THPT...
  school_name      text,
  duration_minutes smallint CHECK (duration_minutes BETWEEN 1 AND 600),
  author_name      text,
  notes            text,
  status           text NOT NULL DEFAULT 'uploaded' CHECK (status IN (
                     'uploaded', 'processing', 'pages_ready', 'failed',
                     'ocr_completed', 'question_extracted', 'ai_solved', 'tikz_generated',
                     'tikz_validation_required', 'latex_generated', 'compilation_failed',
                     'awaiting_review', 'teacher_approved', 'exported')),
  status_message   text,
  page_count       integer NOT NULL DEFAULT 0,
  metadata_source  text NOT NULL DEFAULT 'teacher' CHECK (metadata_source IN ('teacher', 'ai_suggested', 'ai_confirmed')),
  ai_metadata_suggestion jsonb,               -- Phase 2: đề xuất metadata của AI, chờ giáo viên xác nhận
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
CREATE INDEX exams_owner_idx ON exams (owner_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX exams_grade_idx ON exams (grade) WHERE deleted_at IS NULL;
CREATE TRIGGER exams_updated_at BEFORE UPDATE ON exams FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Một đề có thể gồm nhiều file (PDF hoặc nhiều ảnh chụp từng trang).
CREATE TABLE exam_files (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id           uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  owner_id          uuid NOT NULL REFERENCES users(id),
  original_filename text NOT NULL,
  mime_type         text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes        bigint NOT NULL CHECK (size_bytes > 0),
  sha256            text NOT NULL,
  storage_key       text NOT NULL,             -- khóa trong object storage, KHÔNG lưu nhị phân trong DB
  sort_order        integer NOT NULL DEFAULT 0,
  page_count        integer,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX exam_files_exam_idx ON exam_files (exam_id, sort_order);
CREATE INDEX exam_files_sha_idx ON exam_files (owner_id, sha256);

CREATE TABLE exam_pages (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id            uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  file_id            uuid NOT NULL REFERENCES exam_files(id) ON DELETE CASCADE,
  owner_id           uuid NOT NULL REFERENCES users(id),
  page_number        integer NOT NULL CHECK (page_number >= 1),   -- thứ tự trong đề (liên tục qua các file)
  source_page_index  integer NOT NULL CHECK (source_page_index >= 0), -- chỉ số trang trong file nguồn
  width_px           integer NOT NULL,
  height_px          integer NOT NULL,
  render_dpi         integer,
  image_key          text NOT NULL,            -- ảnh trang đã tách (PNG) để xem và OCR
  thumb_key          text NOT NULL,
  rotation           smallint NOT NULL DEFAULT 0 CHECK (rotation IN (0, 90, 180, 270)),
  skew_correction    real NOT NULL DEFAULT 0 CHECK (skew_correction BETWEEN -15 AND 15),
  is_selected        boolean NOT NULL DEFAULT true,  -- giáo viên chọn trang để xử lý
  quality            jsonb NOT NULL DEFAULT '{}'::jsonb, -- blur, contrast, skew...
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exam_id, page_number),
  UNIQUE (file_id, source_page_index)
);
CREATE INDEX exam_pages_exam_idx ON exam_pages (exam_id, page_number);
CREATE TRIGGER exam_pages_updated_at BEFORE UPDATE ON exam_pages FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Vùng trên trang: do giáo viên đánh dấu hoặc OCR phát hiện.
-- bbox chuẩn hóa [0,1] theo ảnh GỐC chưa xoay: {x, y, w, h}.
CREATE TABLE document_regions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id             uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  page_id             uuid NOT NULL REFERENCES exam_pages(id) ON DELETE CASCADE,
  owner_id            uuid NOT NULL REFERENCES users(id),
  region_type         text NOT NULL CHECK (region_type IN (
                        'question', 'figure', 'ocr_area', 'text', 'formula', 'table',
                        'variation_table', 'sign_table', 'graph', 'chart', 'photo')),
  figure_kind         text CHECK (figure_kind IN (
                        'plane_geometry', 'solid_geometry', 'function_graph', 'variation_table',
                        'sign_table', 'data_table', 'chart', 'flowchart', 'math_illustration',
                        'real_world_simulation', 'photo')),
  bbox                jsonb NOT NULL CHECK (
                        (bbox ? 'x') AND (bbox ? 'y') AND (bbox ? 'w') AND (bbox ? 'h')),
  label               text,
  source              text NOT NULL DEFAULT 'teacher' CHECK (source IN ('teacher', 'ocr', 'layout_ai')),
  raw_text            text,                    -- Phase 2: nội dung gốc OCR
  latex_text          text,                    -- Phase 2: LaTeX dự kiến
  content_type        text,
  confidence          real CHECK (confidence BETWEEN 0 AND 1),
  verification_status text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'needs_review', 'verified', 'rejected')),
  reading_order       integer,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  deleted_at          timestamptz
);
CREATE INDEX document_regions_page_idx ON document_regions (page_id) WHERE deleted_at IS NULL;
CREATE TRIGGER document_regions_updated_at BEFORE UPDATE ON document_regions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Câu hỏi (Phase 2+). Tạo sẵn để thống kê Dashboard truy vấn dữ liệu thật.
-- ---------------------------------------------------------------------------
CREATE TABLE questions (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_id                text NOT NULL UNIQUE,  -- ví dụ MATH-THPT-12-2026-TOAN-A8F31C, không đổi khi sửa
  owner_id                 uuid NOT NULL REFERENCES users(id),
  parent_id                uuid REFERENCES questions(id) ON DELETE CASCADE, -- câu 4 → 4a, 4b...
  sub_label                text,                  -- 'a', 'b'...
  source_exam_id           uuid REFERENCES exams(id) ON DELETE SET NULL,
  source_page_id           uuid REFERENCES exam_pages(id) ON DELETE SET NULL,
  source_region_id         uuid REFERENCES document_regions(id) ON DELETE SET NULL,
  source_bbox              jsonb,
  source_question_number   text,
  school_level             text CHECK (school_level IN ('THCS', 'THPT')),
  grade                    smallint CHECK (grade BETWEEN 6 AND 12),
  semester                 text,
  academic_year            text,
  chapter                  text,
  topic                    text,
  subtopic                 text,
  question_type            text NOT NULL CHECK (question_type IN (
                             'multiple_choice', 'multiple_select', 'true_false', 'short_answer',
                             'essay', 'composite')),
  difficulty               text CHECK (difficulty IN ('NB', 'TH', 'VD', 'VDC')),
  difficulty_ai            text CHECK (difficulty_ai IN ('NB', 'TH', 'VD', 'VDC')),
  difficulty_reason        text,
  difficulty_confidence    real CHECK (difficulty_confidence BETWEEN 0 AND 1),
  competencies             text[] NOT NULL DEFAULT '{}',
  ocr_content              text,                  -- bản OCR ban đầu, không bị ghi đè
  content                  text NOT NULL DEFAULT '',  -- nội dung đã chuẩn hóa (LaTeX inline)
  correct_answer           text,
  latex_source             text,
  ocr_confidence           real CHECK (ocr_confidence BETWEEN 0 AND 1),
  status                   text NOT NULL DEFAULT 'question_extracted' CHECK (status IN (
                             'question_extracted', 'ai_solved', 'tikz_generated', 'tikz_validation_required',
                             'latex_generated', 'compilation_failed', 'awaiting_review', 'teacher_approved', 'exported')),
  math_validation_status   text NOT NULL DEFAULT 'not_checked' CHECK (math_validation_status IN ('not_checked', 'passed', 'failed', 'inconclusive')),
  tikz_validation_status   text NOT NULL DEFAULT 'not_applicable' CHECK (tikz_validation_status IN ('not_applicable', 'not_checked', 'passed', 'failed', 'needs_teacher')),
  latex_validation_status  text NOT NULL DEFAULT 'not_checked' CHECK (latex_validation_status IN ('not_checked', 'passed', 'failed')),
  teacher_review_status    text NOT NULL DEFAULT 'pending' CHECK (teacher_review_status IN ('pending', 'approved', 'rejected', 'changes_requested')),
  reviewed_by              uuid REFERENCES users(id),
  reviewed_at              timestamptz,
  duplicate_of             uuid REFERENCES questions(id),
  current_version          integer NOT NULL DEFAULT 1,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  deleted_at               timestamptz
);
CREATE INDEX questions_owner_idx ON questions (owner_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX questions_filter_idx ON questions (grade, difficulty, question_type) WHERE deleted_at IS NULL;
CREATE INDEX questions_exam_idx ON questions (source_exam_id);
CREATE INDEX questions_content_trgm ON questions USING gin (content gin_trgm_ops);
CREATE TRIGGER questions_updated_at BEFORE UPDATE ON questions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE question_options (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id  uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label        text NOT NULL,                  -- A, B, C, D hoặc a, b, c, d (đúng/sai)
  content      text NOT NULL,
  is_correct   boolean,
  sort_order   integer NOT NULL DEFAULT 0,
  UNIQUE (question_id, label)
);

CREATE TABLE question_solutions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id   uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  mode          text NOT NULL DEFAULT 'standard',  -- standard, concise, detailed, coordinate, grading_guide...
  method_grade  smallint,
  content       text NOT NULL,
  source        text NOT NULL CHECK (source IN ('ai', 'teacher', 'imported')),
  ai_model      text,
  verification  jsonb NOT NULL DEFAULT '{}'::jsonb,  -- kết quả SymPy / kiểm tra công cụ
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
  is_primary    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX question_solutions_q_idx ON question_solutions (question_id);

CREATE TABLE question_metadata (
  question_id  uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  key          text NOT NULL,
  value        jsonb NOT NULL,
  PRIMARY KEY (question_id, key)
);

-- Lịch sử phiên bản: không bao giờ ghi đè dữ liệu cũ.
CREATE TABLE question_versions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id     uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  version         integer NOT NULL,
  origin          text NOT NULL CHECK (origin IN ('ocr', 'ai_normalized', 'teacher_edit', 'ai_edit', 'restore', 'autosave')),
  snapshot        jsonb NOT NULL,             -- nội dung, đáp án, lời giải, latex, tikz tại thời điểm đó
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (question_id, version)
);

CREATE TABLE question_tags (
  question_id uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  tag         text NOT NULL,
  PRIMARY KEY (question_id, tag)
);
CREATE INDEX question_tags_tag_idx ON question_tags (tag);

CREATE TABLE question_collections (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id),
  parent_id   uuid REFERENCES question_collections(id) ON DELETE CASCADE,  -- folder lồng nhau
  name        text NOT NULL,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

CREATE TABLE question_collection_items (
  collection_id uuid NOT NULL REFERENCES question_collections(id) ON DELETE CASCADE,
  question_id   uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  sort_order    integer NOT NULL DEFAULT 0,
  added_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, question_id)
);

-- ---------------------------------------------------------------------------
-- TikZ và LaTeX (Phase 4–5)
-- ---------------------------------------------------------------------------
CREATE TABLE tikz_diagrams (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_id          text NOT NULL UNIQUE,
  owner_id           uuid NOT NULL REFERENCES users(id),
  question_id        uuid REFERENCES questions(id) ON DELETE SET NULL,
  source_region_id   uuid REFERENCES document_regions(id) ON DELETE SET NULL,
  figure_kind        text NOT NULL,
  geometry_model     jsonb,                    -- mô hình điểm/cạnh/mặt (cạnh có thuộc tính visible/hidden/auxiliary...)
  tikz_source        text NOT NULL,
  render_key         text,                     -- ảnh render xem trước trong storage
  validation_status  text NOT NULL DEFAULT 'not_checked' CHECK (validation_status IN ('not_checked', 'compiled', 'compile_failed', 'needs_teacher', 'teacher_approved')),
  current_version    integer NOT NULL DEFAULT 1,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz
);
CREATE INDEX tikz_diagrams_owner_idx ON tikz_diagrams (owner_id) WHERE deleted_at IS NULL;

CREATE TABLE tikz_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  diagram_id  uuid NOT NULL REFERENCES tikz_diagrams(id) ON DELETE CASCADE,
  version     integer NOT NULL,
  origin      text NOT NULL CHECK (origin IN ('ai_generated', 'teacher_edit', 'ai_fix_labels', 'restore')),
  tikz_source text NOT NULL,
  geometry_model jsonb,
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (diagram_id, version)
);

CREATE TABLE latex_templates (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      uuid REFERENCES users(id),     -- NULL = template hệ thống
  name          text NOT NULL,
  engine        text NOT NULL DEFAULT 'xelatex' CHECK (engine IN ('pdflatex', 'xelatex', 'lualatex')),
  preamble      text NOT NULL,
  body_template text NOT NULL,
  detected      jsonb NOT NULL DEFAULT '{}'::jsonb,   -- package, macro, môi trường nhận diện được
  question_mapping jsonb NOT NULL DEFAULT '{}'::jsonb, -- ví dụ \cauTN, \cauDS, \cauTLN (trondethi), ex/choice/loigiai
  is_default    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);

-- ---------------------------------------------------------------------------
-- Pipeline, job nền bền vững, kiểm định, xuất bản
-- ---------------------------------------------------------------------------
CREATE TABLE ai_jobs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      uuid NOT NULL REFERENCES users(id),
  exam_id       uuid REFERENCES exams(id) ON DELETE CASCADE,
  job_type      text NOT NULL,                 -- document.ingest, ocr.page, question.extract...
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  priority      integer NOT NULL DEFAULT 100,
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  checkpoint    jsonb NOT NULL DEFAULT '{}'::jsonb,  -- trạng thái để tiếp tục từ bước bị lỗi
  result        jsonb,
  progress      real NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 1),
  progress_label text,
  attempts      integer NOT NULL DEFAULT 0,
  max_attempts  integer NOT NULL DEFAULT 3,
  last_error    text,
  run_after     timestamptz NOT NULL DEFAULT now(),
  locked_by     text,
  locked_at     timestamptz,
  started_at    timestamptz,
  finished_at   timestamptz,
  cancel_requested boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_jobs_claim_idx ON ai_jobs (priority, run_after) WHERE status = 'queued';
CREATE INDEX ai_jobs_owner_idx ON ai_jobs (owner_id, created_at DESC);
CREATE INDEX ai_jobs_exam_idx ON ai_jobs (exam_id);
CREATE TRIGGER ai_jobs_updated_at BEFORE UPDATE ON ai_jobs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE ai_job_logs (
  id         bigserial PRIMARY KEY,
  job_id     uuid NOT NULL REFERENCES ai_jobs(id) ON DELETE CASCADE,
  level      text NOT NULL CHECK (level IN ('debug', 'info', 'warning', 'error')),
  message    text NOT NULL,
  data       jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_job_logs_job_idx ON ai_job_logs (job_id, id);

CREATE TABLE validation_reports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      uuid NOT NULL REFERENCES users(id),
  subject_type  text NOT NULL CHECK (subject_type IN ('question', 'tikz_diagram', 'latex_document', 'export', 'exam_page')),
  subject_id    uuid NOT NULL,
  dimension     text NOT NULL CHECK (dimension IN ('ocr_accuracy', 'completeness', 'answer', 'solution', 'difficulty', 'latex', 'tikz', 'compilation', 'image_quality')),
  checker       text NOT NULL,                 -- 'sympy', 'latex_compiler', 'tikz_lint', 'ai:<model>', 'teacher'
  checker_kind  text NOT NULL CHECK (checker_kind IN ('ai_confidence', 'tool_check', 'teacher')),
  severity      text NOT NULL CHECK (severity IN ('critical', 'warning', 'info')),
  passed        boolean,
  message       text NOT NULL,
  details       jsonb,
  resolved_at   timestamptz,
  resolved_by   uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX validation_reports_subject_idx ON validation_reports (subject_type, subject_id);
CREATE INDEX validation_reports_open_idx ON validation_reports (owner_id, severity) WHERE resolved_at IS NULL;

CREATE TABLE exports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      uuid NOT NULL REFERENCES users(id),
  exam_id       uuid REFERENCES exams(id) ON DELETE SET NULL,
  template_id   uuid REFERENCES latex_templates(id) ON DELETE SET NULL,
  format        text NOT NULL CHECK (format IN ('tex', 'zip', 'json', 'pdf')),
  options       jsonb NOT NULL DEFAULT '{}'::jsonb,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'compiling', 'succeeded', 'failed', 'blocked')),
  storage_key   text,
  compile_log   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);

CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  actor_id    uuid REFERENCES users(id),
  owner_id    uuid REFERENCES users(id),      -- chủ dữ liệu bị tác động (cho RLS)
  action      text NOT NULL,                   -- auth.login, exam.upload, page.rotate...
  entity_type text,
  entity_id   uuid,
  details     jsonb,
  ip_address  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_owner_idx ON audit_logs (owner_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- AI Provider Manager và chi phí
-- ---------------------------------------------------------------------------
CREATE TABLE ai_provider_configs (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id               uuid NOT NULL REFERENCES users(id),
  name                   text NOT NULL,
  provider               text NOT NULL CHECK (provider IN ('anthropic', 'openai', 'google', 'openai_compatible')),
  base_url               text,
  api_key_encrypted      text NOT NULL,        -- AES-256-GCM, khóa ở APP_ENCRYPTION_KEY phía server
  api_key_last4          text NOT NULL,
  is_enabled             boolean NOT NULL DEFAULT true,
  last_test_at           timestamptz,
  last_test_ok           boolean,
  last_test_message      text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  deleted_at             timestamptz
);
CREATE TRIGGER ai_provider_configs_updated_at BEFORE UPDATE ON ai_provider_configs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Mỗi tác vụ AI chọn model riêng, có fallback.
CREATE TABLE ai_task_routes (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id             uuid NOT NULL REFERENCES users(id),
  task                 text NOT NULL CHECK (task IN ('ocr', 'math_reasoning', 'classification', 'tikz_generation', 'tikz_review', 'latex_repair', 'editing')),
  provider_config_id   uuid NOT NULL REFERENCES ai_provider_configs(id) ON DELETE CASCADE,
  model                text NOT NULL,
  temperature          real NOT NULL DEFAULT 0 CHECK (temperature BETWEEN 0 AND 2),
  max_tokens           integer NOT NULL DEFAULT 4096 CHECK (max_tokens BETWEEN 1 AND 200000),
  timeout_seconds      integer NOT NULL DEFAULT 120 CHECK (timeout_seconds BETWEEN 5 AND 1800),
  max_retries          integer NOT NULL DEFAULT 2 CHECK (max_retries BETWEEN 0 AND 10),
  input_cost_per_mtok  numeric(12, 4) NOT NULL DEFAULT 0,
  output_cost_per_mtok numeric(12, 4) NOT NULL DEFAULT 0,
  fallback_route_id    uuid REFERENCES ai_task_routes(id) ON DELETE SET NULL,
  priority             integer NOT NULL DEFAULT 0, -- 0 = chính; >0 = dự phòng
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, task, priority)
);
CREATE TRIGGER ai_task_routes_updated_at BEFORE UPDATE ON ai_task_routes FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE ai_usage_records (
  id                 bigserial PRIMARY KEY,
  owner_id           uuid NOT NULL REFERENCES users(id),
  job_id             uuid REFERENCES ai_jobs(id) ON DELETE SET NULL,
  provider_config_id uuid REFERENCES ai_provider_configs(id) ON DELETE SET NULL,
  task               text NOT NULL,
  provider           text NOT NULL,
  model              text NOT NULL,
  input_tokens       integer NOT NULL DEFAULT 0,
  output_tokens      integer NOT NULL DEFAULT 0,
  cost_usd           numeric(12, 6) NOT NULL DEFAULT 0,
  latency_ms         integer,
  success            boolean NOT NULL,
  error              text,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_usage_owner_idx ON ai_usage_records (owner_id, created_at DESC);
