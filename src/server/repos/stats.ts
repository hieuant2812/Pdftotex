import type { Tx } from "../db";

/** Số liệu Dashboard – tất cả truy vấn từ dữ liệu thật trong DB (theo RLS của người dùng). */
export interface DashboardStats {
  exams: number;
  pages: number;
  questions: number;
  /** Theo khung GDPT 2018 (NB–TH–VD). VD gồm cả câu VDC của khung cũ; legacyVdc đếm riêng số câu đó. */
  byDifficulty: Record<"NB" | "TH" | "VD", number>;
  legacyVdc: number;
  pendingReview: number;
  approved: number;
  tikzDiagrams: number;
  latexErrors: number;
  aiCostUsd: number;
  activeJobs: number;
  failedJobs: number;
  qualityWarnings: number;
  byMonth: { month: string; exams: number; pages: number }[];
  byGrade: { grade: number | null; exams: number; questions: number }[];
}

export async function dashboardStats(tx: Tx): Promise<DashboardStats> {
  const one = async <T extends Record<string, unknown>>(sql: string) => (await tx.query<T>(sql)).rows[0];
  const base = await one<Record<string, string>>(`
    SELECT
      (SELECT count(*) FROM exams WHERE deleted_at IS NULL) AS exams,
      (SELECT count(*) FROM exam_pages p JOIN exams e ON e.id = p.exam_id WHERE e.deleted_at IS NULL) AS pages,
      (SELECT count(*) FROM questions WHERE deleted_at IS NULL AND parent_id IS NULL) AS questions,
      (SELECT count(*) FROM questions WHERE deleted_at IS NULL AND difficulty = 'NB') AS nb,
      (SELECT count(*) FROM questions WHERE deleted_at IS NULL AND difficulty = 'TH') AS th,
      (SELECT count(*) FROM questions WHERE deleted_at IS NULL AND difficulty = 'VD') AS vd,
      (SELECT count(*) FROM questions WHERE deleted_at IS NULL AND difficulty = 'VDC') AS vdc,
      (SELECT count(*) FROM questions WHERE deleted_at IS NULL AND teacher_review_status = 'pending') AS pending,
      (SELECT count(*) FROM questions WHERE deleted_at IS NULL AND teacher_review_status = 'approved') AS approved,
      (SELECT count(*) FROM tikz_diagrams WHERE deleted_at IS NULL) AS tikz,
      (SELECT count(*) FROM validation_reports WHERE resolved_at IS NULL AND dimension IN ('latex', 'compilation') AND severity = 'critical') AS latex_errors,
      (SELECT COALESCE(sum(cost_usd), 0) FROM ai_usage_records) AS cost,
      (SELECT count(*) FROM ai_jobs WHERE status IN ('queued', 'running')) AS active_jobs,
      (SELECT count(*) FROM ai_jobs WHERE status = 'failed') AS failed_jobs,
      (SELECT count(*) FROM validation_reports WHERE resolved_at IS NULL AND dimension = 'image_quality') AS quality_warnings
  `);
  const byMonth = await tx.query<{ month: string; exams: string; pages: string }>(`
    WITH months AS (
      SELECT to_char(date_trunc('month', now()) - make_interval(months => g), 'YYYY-MM') AS month
        FROM generate_series(0, 11) g)
    SELECT m.month,
           (SELECT count(*) FROM exams e WHERE e.deleted_at IS NULL AND to_char(e.created_at, 'YYYY-MM') = m.month) AS exams,
           (SELECT count(*) FROM exam_pages p JOIN exams e ON e.id = p.exam_id
             WHERE e.deleted_at IS NULL AND to_char(p.created_at, 'YYYY-MM') = m.month) AS pages
      FROM months m ORDER BY m.month`);
  const byGrade = await tx.query<{ grade: number | null; exams: string; questions: string }>(`
    SELECT g.grade,
           (SELECT count(*) FROM exams e WHERE e.deleted_at IS NULL AND e.grade IS NOT DISTINCT FROM g.grade) AS exams,
           (SELECT count(*) FROM questions q WHERE q.deleted_at IS NULL AND q.parent_id IS NULL AND q.grade IS NOT DISTINCT FROM g.grade) AS questions
      FROM (SELECT generate_series(6, 12)::smallint AS grade) g ORDER BY g.grade`);
  const n = (v: unknown) => Number(v ?? 0);
  return {
    exams: n(base.exams),
    pages: n(base.pages),
    questions: n(base.questions),
    byDifficulty: { NB: n(base.nb), TH: n(base.th), VD: n(base.vd) + n(base.vdc) },
    legacyVdc: n(base.vdc),
    pendingReview: n(base.pending),
    approved: n(base.approved),
    tikzDiagrams: n(base.tikz),
    latexErrors: n(base.latex_errors),
    aiCostUsd: n(base.cost),
    activeJobs: n(base.active_jobs),
    failedJobs: n(base.failed_jobs),
    qualityWarnings: n(base.quality_warnings),
    byMonth: byMonth.rows.map((r) => ({ month: r.month, exams: n(r.exams), pages: n(r.pages) })),
    byGrade: byGrade.rows.map((r) => ({ grade: r.grade, exams: n(r.exams), questions: n(r.questions) })),
  };
}

export async function listJobs(tx: Tx, opts: { examId?: string; limit?: number } = {}) {
  const params: unknown[] = [];
  let where = "";
  if (opts.examId) {
    params.push(opts.examId);
    where = "WHERE j.exam_id = $1";
  }
  params.push(opts.limit ?? 50);
  const { rows } = await tx.query<{
    id: string; job_type: string; status: string; progress: number; progress_label: string | null; attempts: number;
    max_attempts: number; last_error: string | null; created_at: Date; finished_at: Date | null; exam_id: string | null; exam_title: string | null;
  }>(
    `SELECT j.id, j.job_type, j.status, j.progress, j.progress_label, j.attempts, j.max_attempts, j.last_error,
            j.created_at, j.finished_at, j.exam_id, e.title AS exam_title
       FROM ai_jobs j LEFT JOIN exams e ON e.id = j.exam_id ${where}
      ORDER BY j.created_at DESC LIMIT $${params.length}`,
    params,
  );
  return rows;
}

export async function listQualityWarnings(tx: Tx, examId: string) {
  const { rows } = await tx.query<{ page_id: string; message: string; severity: string }>(
    `SELECT v.subject_id AS page_id, v.message, v.severity FROM validation_reports v
       JOIN exam_pages p ON p.id = v.subject_id
      WHERE v.subject_type = 'exam_page' AND p.exam_id = $1 AND v.resolved_at IS NULL ORDER BY p.page_number`,
    [examId],
  );
  return rows;
}
