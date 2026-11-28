import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { getExam } from "@/server/repos/exams";
import { listExamQuestions } from "@/server/repos/questions";

type Ctx = { params: Promise<{ id: string }> };

/** Câu hỏi đã tách của đề + trạng thái đọc từng trang + job đọc đề / giải gần nhất. */
export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  const data = await withUser(user, async (tx) => {
    const exam = await getExam(tx, examId);
    if (!exam) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
    const questions = await listExamQuestions(tx, examId);
    const pages = await tx.query(
      `SELECT p.id, p.page_number, p.is_selected, p.extraction_status, p.extraction_message,
              (SELECT json_build_object('id', e.id, 'source', e.source, 'model', e.model, 'status', e.status, 'question_count', e.question_count,
                                        'error_count', e.error_count, 'report', e.report, 'created_at', e.created_at)
                 FROM page_extractions e WHERE e.page_id = p.id ORDER BY e.created_at DESC LIMIT 1) AS last_extraction
         FROM exam_pages p WHERE p.exam_id = $1 ORDER BY p.page_number`,
      [examId],
    );
    const job = await tx.query(
      `SELECT id, status, progress, progress_label, last_error, result, created_at FROM ai_jobs
        WHERE exam_id = $1 AND job_type = 'questions.extract' ORDER BY created_at DESC LIMIT 1`,
      [examId],
    );
    const solveJob = await tx.query(
      `SELECT id, status, progress, progress_label, last_error, result, created_at FROM ai_jobs
        WHERE exam_id = $1 AND job_type = 'questions.solve' ORDER BY created_at DESC LIMIT 1`,
      [examId],
    );
    const solveRoute = await tx.query(
      `SELECT 1 FROM ai_task_routes r JOIN ai_provider_configs c ON c.id = r.provider_config_id
        WHERE r.owner_id = $1 AND r.task IN ('math_reasoning', 'ocr') AND c.deleted_at IS NULL AND c.is_enabled`,
      [user.id],
    );
    const route = await tx.query(
      `SELECT 1 FROM ai_task_routes r JOIN ai_provider_configs c ON c.id = r.provider_config_id
        WHERE r.owner_id = $1 AND r.task = 'ocr' AND c.deleted_at IS NULL AND c.is_enabled`,
      [user.id],
    );
    return {
      questions, pages: pages.rows, job: job.rows[0] ?? null, solveJob: solveJob.rows[0] ?? null,
      aiConfigured: (route.rowCount ?? 0) > 0, solveConfigured: (solveRoute.rowCount ?? 0) > 0, grade: exam.grade,
    };
  });
  return json(data);
});
