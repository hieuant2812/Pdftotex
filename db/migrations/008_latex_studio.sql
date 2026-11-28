-- Phase 5: LaTeX Studio – mẫu (kèm file .sty/.cls của giáo viên), tài liệu LaTeX có phiên bản, xuất bản có kiểm tra.

SELECT set_config('app.user_role', 'system', true);
ALTER TABLE latex_templates
  ADD COLUMN description text,
  ADD COLUMN kind text NOT NULL DEFAULT 'custom' CHECK (kind IN ('builtin', 'trondethi', 'custom'));

INSERT INTO latex_templates (owner_id, name, kind, engine, preamble, body_template, description, is_default)
SELECT NULL, 'Mẫu đề dựng sẵn (không cần gói riêng)', 'builtin', 'xelatex', '', '',
       'Đề thi theo cấu trúc 3 phần (trắc nghiệm, đúng sai, trả lời ngắn) chỉ dùng gói có sẵn trong TeX Live. Ứng dụng tự trộn mã đề nên biết chắc đáp án.', true
WHERE NOT EXISTS (SELECT 1 FROM latex_templates WHERE owner_id IS NULL AND kind = 'builtin');

-- File đi kèm mẫu (gói .sty, lớp .cls, hình...). Nội dung nằm trong storage riêng tư, không trong DB.
CREATE TABLE latex_template_files (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id  uuid NOT NULL REFERENCES latex_templates(id) ON DELETE CASCADE,
  filename     text NOT NULL CHECK (filename ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$'),
  storage_key  text NOT NULL,
  size_bytes   integer NOT NULL,
  sha256       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, filename)
);
ALTER TABLE latex_template_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE latex_template_files FORCE ROW LEVEL SECURITY;
CREATE POLICY latex_template_files_owner ON latex_template_files
  USING (EXISTS (SELECT 1 FROM latex_templates t WHERE t.id = template_id AND (t.owner_id IS NULL OR app_owns(t.owner_id))))
  WITH CHECK (EXISTS (SELECT 1 FROM latex_templates t WHERE t.id = template_id AND t.owner_id IS NOT NULL AND app_owns(t.owner_id)));

CREATE TABLE latex_documents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        uuid NOT NULL REFERENCES users(id),
  title           text NOT NULL,
  template_id     uuid REFERENCES latex_templates(id) ON DELETE SET NULL,
  exam_id         uuid REFERENCES exams(id) ON DELETE SET NULL,
  source          text NOT NULL,
  engine          text NOT NULL DEFAULT 'xelatex' CHECK (engine IN ('pdflatex', 'xelatex', 'lualatex')),
  compile_status  text NOT NULL DEFAULT 'not_compiled' CHECK (compile_status IN ('not_compiled', 'compiled', 'failed')),
  compiled_version integer,
  errors          jsonb NOT NULL DEFAULT '[]'::jsonb,
  warnings        jsonb NOT NULL DEFAULT '[]'::jsonb,
  compile_log     text,
  pdf_key         text,
  page_count      integer,
  compiled_at     timestamptz,
  current_version integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);
CREATE INDEX latex_documents_owner_idx ON latex_documents (owner_id, updated_at DESC) WHERE deleted_at IS NULL;
ALTER TABLE latex_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE latex_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY latex_documents_owner ON latex_documents USING (app_owns(owner_id)) WITH CHECK (app_owns(owner_id));

CREATE TABLE latex_document_versions (
  document_id  uuid NOT NULL REFERENCES latex_documents(id) ON DELETE CASCADE,
  version      integer NOT NULL,
  origin       text NOT NULL CHECK (origin IN ('generate', 'edit', 'autosave', 'restore')),
  source       text NOT NULL,
  created_by   uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, version)
);
ALTER TABLE latex_document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE latex_document_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY latex_document_versions_via_parent ON latex_document_versions
  USING (EXISTS (SELECT 1 FROM latex_documents d WHERE d.id = document_id AND app_owns(d.owner_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM latex_documents d WHERE d.id = document_id AND app_owns(d.owner_id)));

ALTER TABLE exports
  ADD COLUMN document_id uuid REFERENCES latex_documents(id) ON DELETE SET NULL,
  ADD COLUMN filename text,
  ADD COLUMN size_bytes integer,
  ADD COLUMN sha256 text,
  ADD COLUMN checks jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN verified boolean NOT NULL DEFAULT false;
CREATE INDEX exports_owner_idx ON exports (owner_id, created_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mathexam_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON latex_template_files, latex_documents, latex_document_versions TO mathexam_app;
  END IF;
END $$;
