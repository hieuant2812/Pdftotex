import { z } from "zod";
import { CODE_LEVELS, CUSTOM_TYPE_START, type CodeLevel, buildCode, codePrefix } from "@/lib/question-code";
import type { Tx } from "../db";
import { writeAudit } from "./audit";

export interface ProblemTypeRow {
  id: string;
  grade: number;
  chapter_no: number;
  lesson_no: number;
  type_no: number;
  dkey: string;
  name: string;
  is_custom: boolean;
}

/** Danh mục dạng toán (của hệ thống + dạng giáo viên tự thêm), lọc theo lớp và từ khóa. */
export async function listProblemTypes(tx: Tx, opts: { grade?: number | null; q?: string | null; chapter?: number; lesson?: number; limit?: number }) {
  const { rows } = await tx.query<ProblemTypeRow>(
    `SELECT id, grade, chapter_no, lesson_no, type_no, dkey, name, owner_id IS NOT NULL AS is_custom
       FROM math_problem_types
      WHERE is_active AND subject = 'Toán'
        AND ($1::int IS NULL OR grade = $1)
        AND ($2::int IS NULL OR chapter_no = $2) AND ($3::int IS NULL OR lesson_no = $3)
        AND ($4::text IS NULL OR name ILIKE '%' || $4 || '%' OR dkey ILIKE '%' || $4 || '%')
      ORDER BY grade, chapter_no, lesson_no, type_no
      LIMIT $5`,
    [opts.grade ?? null, opts.chapter ?? null, opts.lesson ?? null, opts.q?.trim() || null, opts.limit ?? 400],
  );
  return rows;
}

export const customTypeSchema = z.object({
  grade: z.number().int().min(6).max(12),
  chapter: z.number().int().min(1).max(30),
  lesson: z.number().int().min(1).max(60),
  name: z.string().trim().min(3, "Tên dạng quá ngắn.").max(300),
});

/** Giáo viên thêm dạng mới khi không có trong danh mục: đánh số từ 901 trong lớp, không đụng số của danh mục gốc. */
export async function createCustomType(tx: Tx, user: { id: string }, input: z.infer<typeof customTypeSchema>) {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('custom_type:' || $1::text || ':' || $2::text))", [user.id, input.grade]);
  const { rows: maxRows } = await tx.query<{ n: number | null }>(
    "SELECT max(type_no) AS n FROM math_problem_types WHERE owner_id = $1 AND grade = $2",
    [user.id, input.grade],
  );
  const typeNo = Math.max(CUSTOM_TYPE_START, (maxRows[0].n ?? CUSTOM_TYPE_START - 1) + 1);
  const dkey = `C${input.chapter}-B${input.lesson}-D${typeNo}`;
  const { rows } = await tx.query<ProblemTypeRow>(
    `INSERT INTO math_problem_types (key, subject, grade, dkey, chapter_no, lesson_no, type_no, name, owner_id)
     VALUES ($1, 'Toán', $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, grade, chapter_no, lesson_no, type_no, dkey, name, true AS is_custom`,
    [`gv:${user.id}:Toán|${input.grade}|${dkey}`, input.grade, dkey, input.chapter, input.lesson, typeNo, input.name, user.id],
  );
  await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "problem_type.create", entityType: "math_problem_type", entityId: rows[0].id, details: { dkey, name: input.name } });
  return rows[0];
}

export const assignCodeSchema = z.object({
  problemTypeId: z.string().uuid(),
  level: z.enum(CODE_LEVELS),
});

/**
 * Cấp hoặc cập nhật mã câu hỏi khi giáo viên chọn dạng + mức.
 *  - Cùng dạng, đổi mức: giữ số thứ tự, chỉ đổi phần mức.
 *  - Đổi dạng: số thứ tự mới trong dạng mới.
 *  - Mã cũ (nếu có và khác) được lưu làm mã phụ để tra cứu.
 * Số thứ tự mới = lớn nhất đã từng dùng trong dạng (kể cả mã phụ, câu đã xóa) + 1, nên không bao giờ cấp trùng mã cũ.
 */
export async function assignQuestionCode(tx: Tx, user: { id: string }, questionId: string, input: z.infer<typeof assignCodeSchema>) {
  const { rows: qRows } = await tx.query<{ id: string; owner_id: string; code: string | null; code_seq: number | null; problem_type_id: string | null; grade: number | null; difficulty: string | null }>(
    "SELECT id, owner_id, code, code_seq, problem_type_id, grade, difficulty FROM questions WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    [questionId],
  );
  const q = qRows[0];
  if (!q) return { ok: false as const, status: 404, message: "Không tìm thấy câu hỏi." };
  const { rows: tRows } = await tx.query<ProblemTypeRow>(
    "SELECT id, grade, chapter_no, lesson_no, type_no, dkey, name, owner_id IS NOT NULL AS is_custom FROM math_problem_types WHERE id = $1 AND is_active",
    [input.problemTypeId],
  );
  const t = tRows[0];
  if (!t) return { ok: false as const, status: 400, message: "Không tìm thấy dạng toán." };

  const parts = { grade: t.grade, chapter: t.chapter_no, lesson: t.lesson_no, typeNo: t.type_no };
  let seq: number;
  if (q.problem_type_id === t.id && q.code_seq) {
    seq = q.code_seq;
  } else {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('code:' || $1::text || ':' || $2::text))", [q.owner_id, t.id]);
    const prefix = codePrefix(parts) + "-";
    const { rows } = await tx.query<{ n: number | null }>(
      `SELECT max(n) AS n FROM (
         SELECT code_seq AS n FROM questions WHERE owner_id = $1 AND problem_type_id = $2 AND code_seq IS NOT NULL
         UNION ALL
         SELECT substring(code from '-([0-9]+)$')::int FROM question_code_aliases WHERE owner_id = $1 AND starts_with(code, $3)
       ) s`,
      [q.owner_id, t.id, prefix],
    );
    seq = (rows[0].n ?? 0) + 1;
  }
  const code = buildCode({ ...parts, level: input.level as CodeLevel, seq });
  if (q.code && q.code !== code) {
    await tx.query(
      `INSERT INTO question_code_aliases (owner_id, code, question_id, reason) VALUES ($1, $2, $3, $4)
       ON CONFLICT (owner_id, code) DO NOTHING`,
      [q.owner_id, q.code, q.id, q.problem_type_id === t.id ? "level_changed" : "type_changed"],
    );
  }
  // Mã mới trùng một mã phụ của chính câu này (đổi qua rồi đổi lại): bỏ mã phụ đó.
  await tx.query("DELETE FROM question_code_aliases WHERE owner_id = $1 AND code = $2 AND question_id = $3", [q.owner_id, code, q.id]);
  await tx.query(
    "UPDATE questions SET code = $2, code_seq = $3, problem_type_id = $4, difficulty = $5, grade = COALESCE(grade, $6) WHERE id = $1",
    [q.id, code, seq, t.id, input.level, t.grade],
  );
  await writeAudit(tx, { actorId: user.id, ownerId: q.owner_id, action: "question.code", entityType: "question", entityId: q.id, details: { code, previous: q.code } });
  const warning = q.grade && q.grade !== t.grade ? `Câu thuộc đề lớp ${q.grade} nhưng dạng thuộc lớp ${t.grade}.` : null;
  return { ok: true as const, code, previous: q.code, warning };
}

/** Khi giáo viên đổi mức ở chỗ khác (sửa câu), mã đã cấp đổi theo. */
export async function syncCodeLevel(tx: Tx, user: { id: string }, questionId: string, level: string | null) {
  const { rows } = await tx.query<{ code: string | null; problem_type_id: string | null }>(
    "SELECT code, problem_type_id FROM questions WHERE id = $1",
    [questionId],
  );
  const r = rows[0];
  if (!r?.code || !r.problem_type_id || !level || r.code.includes(`-${level}-`)) return null;
  return assignQuestionCode(tx, user, questionId, { problemTypeId: r.problem_type_id, level: level as CodeLevel });
}

/** Tìm câu theo mã hiện tại hoặc mã phụ (mã cũ). */
export async function findByCode(tx: Tx, code: string) {
  const { rows } = await tx.query<{ id: string; code: string; source_exam_id: string | null; via_alias: boolean }>(
    `SELECT q.id, q.code, q.source_exam_id, false AS via_alias FROM questions q WHERE q.code = $1 AND q.deleted_at IS NULL
     UNION ALL
     SELECT q.id, q.code, q.source_exam_id, true FROM question_code_aliases a JOIN questions q ON q.id = a.question_id
      WHERE a.code = $1 AND q.deleted_at IS NULL`,
    [code.trim()],
  );
  return rows;
}
