import type { DocQuestion } from "@/lib/latex/exam-doc";
import { parseTrondethi } from "@/lib/trondethi";
import type { Tx } from "../db";
import { approvedDiagramsFor } from "./tikz";

export interface LoadedQuestion extends DocQuestion {
  questionId: string;
  grade: number | null;
  reviewStatus: string;
  answerSource: string | null;
  mathStatus: string;
  problemTypeId: string | null;
  /** Ghi chú khi nạp (ví dụ đáp án AI bị SymPy bác nên bỏ). */
  notes: string[];
}

interface Row {
  id: string;
  public_id: string;
  code: string | null;
  latex_source: string | null;
  difficulty: string | null;
  answer_source: string | null;
  math_validation_status: string;
  teacher_review_status: string;
  grade: number | null;
  problem_type_id: string | null;
  dkey: string | null;
  type_name: string | null;
}

/**
 * Nạp câu hỏi ở dạng dùng cho tài liệu LaTeX: theo đề (thứ tự trên đề) hoặc theo danh sách id (giữ thứ tự đã chọn).
 * Hình TikZ chỉ lấy hình đã được giáo viên duyệt. Đáp án AI bị SymPy bác không được dùng.
 */
export async function loadDocQuestions(tx: Tx, sel: { examId?: string; ids?: string[]; approvedOnly?: boolean }): Promise<LoadedQuestion[]> {
  const { rows } = await tx.query<Row>(
    `SELECT q.id, q.public_id, q.code, q.latex_source, q.difficulty, q.answer_source, q.math_validation_status, q.teacher_review_status,
            q.grade, q.problem_type_id, t.dkey, t.name AS type_name
       FROM questions q
       LEFT JOIN math_problem_types t ON t.id = q.problem_type_id
       LEFT JOIN exam_pages p ON p.id = q.source_page_id
      WHERE q.deleted_at IS NULL AND q.parent_id IS NULL
        AND ($1::uuid IS NULL OR q.source_exam_id = $1)
        AND ($2::uuid[] IS NULL OR q.id = ANY($2::uuid[]))
        AND (NOT $3 OR q.teacher_review_status = 'approved')
      ORDER BY p.page_number NULLS LAST, q.sort_index NULLS LAST, q.created_at`,
    [sel.examId ?? null, sel.ids ?? null, sel.approvedOnly ?? false],
  );
  const figs = await approvedDiagramsFor(tx, rows.map((r) => r.id));
  const out: LoadedQuestion[] = [];
  for (const r of rows) {
    const p = r.latex_source ? parseTrondethi(r.latex_source, "extract").questions[0] : undefined;
    if (!p) continue;
    const notes: string[] = [];
    const rejected = r.answer_source === "ai" && r.math_validation_status === "failed";
    if (rejected) notes.push("Đáp án AI bị SymPy bác, chưa dùng");
    out.push({
      questionId: r.id,
      id: r.code ?? r.public_id,
      kind: p.kind,
      level: r.difficulty ?? p.level,
      stem: p.stem,
      options: p.options,
      correctIndex: rejected ? null : p.correctIndex,
      items: rejected ? p.items.map((i) => ({ ...i, value: null })) : p.items,
      answer: rejected ? null : p.answer,
      solution: p.solution,
      figure: figs.get(r.id)?.tikz_source ?? null,
      typeKey: r.dkey,
      typeName: r.type_name,
      grade: r.grade,
      reviewStatus: r.teacher_review_status,
      answerSource: r.answer_source,
      mathStatus: r.math_validation_status,
      problemTypeId: r.problem_type_id,
      notes,
    });
  }
  if (sel.ids) {
    const order = new Map(sel.ids.map((id, i) => [id, i]));
    out.sort((a, b) => (order.get(a.questionId) ?? 0) - (order.get(b.questionId) ?? 0));
  }
  return out;
}
