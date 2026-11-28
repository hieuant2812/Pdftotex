/**
 * Phase 8: tài khoản (đổi mật khẩu, tải dữ liệu của mình), quản trị (người dùng, chỉ số hệ thống) và dọn dẹp định kỳ.
 */
import { z } from "zod";
import { hashPassword, validatePasswordStrength, verifyPassword } from "../auth/password";
import { hashToken } from "../auth/session";
import { type Tx, withSystem, withUser } from "../db";
import { createZip } from "../latex/zip";
import { storage } from "../storage";
import { writeAudit } from "./audit";

type User = { id: string; role: "teacher" | "admin" };

export class AccountError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// ------------------------------------------------------------------------------- tài khoản
export const passwordChangeSchema = z.object({ current: z.string().min(1).max(200), next: z.string().min(1).max(200) });
export const profileSchema = z.object({ fullName: z.string().trim().min(2).max(120), school: z.string().trim().max(200).optional().or(z.literal("")) });

/** Đổi mật khẩu; thu hồi mọi phiên khác (giữ phiên đang dùng). */
export async function changePassword(user: User, input: z.infer<typeof passwordChangeSchema>, currentToken: string | null, ip: string | null) {
  const weak = validatePasswordStrength(input.next);
  if (weak) throw new AccountError(422, weak);
  if (input.next === input.current) throw new AccountError(422, "Mật khẩu mới phải khác mật khẩu cũ.");
  const row = await withSystem(async (tx) => (await tx.query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1 AND deleted_at IS NULL", [user.id])).rows[0]);
  if (!row || !(await verifyPassword(input.current, row.password_hash))) throw new AccountError(403, "Mật khẩu hiện tại không đúng.");
  const hash = await hashPassword(input.next);
  return withSystem(async (tx) => {
    await tx.query("UPDATE users SET password_hash = $2 WHERE id = $1", [user.id, hash]);
    const { rowCount } = await tx.query(
      "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND ($2::text IS NULL OR token_hash <> $2)",
      [user.id, currentToken ? hashToken(currentToken) : null],
    );
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "user.password", entityType: "user", entityId: user.id, ip, details: { revokedSessions: rowCount } });
    return { revokedSessions: rowCount ?? 0 };
  });
}

export async function updateProfile(user: User, input: z.infer<typeof profileSchema>) {
  await withSystem(async (tx) => {
    await tx.query("UPDATE users SET full_name = $2, school = $3 WHERE id = $1", [user.id, input.fullName, input.school || null]);
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "user.update", entityType: "user", entityId: user.id, details: { self: true } });
  });
}

export async function listMySessions(user: User, currentToken: string | null) {
  return withUser(user, async (tx) => {
    const { rows } = await tx.query<{ id: string; user_agent: string | null; ip_address: string | null; created_at: Date; last_seen_at: Date; token_hash: string }>(
      "SELECT id, user_agent, ip_address, created_at, last_seen_at, token_hash FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_seen_at DESC",
      [user.id],
    );
    const cur = currentToken ? hashToken(currentToken) : null;
    return rows.map(({ token_hash, ...r }) => ({ ...r, current: token_hash === cur }));
  });
}

export async function revokeMySession(user: User, id: string) {
  await withUser(user, (tx) => tx.query("UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL", [id, user.id]));
}

/**
 * Gói dữ liệu của chính giáo viên (.zip): hồ sơ, đề (thông tin), câu hỏi (mã LaTeX, đáp án, phân loại), bộ sưu tập,
 * đề tạo từ ngân hàng, tài liệu LaTeX, hình TikZ, nhật ký gần đây. Không kèm file PDF gốc (có thể rất lớn, tải
 * từng đề trong Exam Studio) và không kèm khóa API (đã mã hóa, không dùng được ở nơi khác).
 */
export async function exportMyData(user: User) {
  const data = await withUser(user, async (tx) => {
    const q = async (sql: string) => (await tx.query(sql, [user.id])).rows;
    return {
      profile: (await q("SELECT id, email, full_name, school, role, created_at, last_login_at FROM users WHERE id = $1"))[0],
      exams: await q("SELECT id, title, subject, grade, school_level, academic_year, exam_type, school_name, status, page_count, created_at FROM exams WHERE owner_id = $1 AND deleted_at IS NULL ORDER BY created_at"),
      questions: await q(`SELECT q.id, q.public_id, q.code, q.source_exam_id, q.source_question_number, q.grade, q.question_type, q.difficulty, q.content, q.latex_source,
                                 q.correct_answer, q.teacher_review_status, q.review_note, q.math_validation_status, q.duplicate_of, t.dkey, t.name AS type_name,
                                 COALESCE((SELECT array_agg(g.tag ORDER BY g.tag) FROM question_tags g WHERE g.question_id = q.id), '{}') AS tags, q.created_at, q.updated_at
                            FROM questions q LEFT JOIN math_problem_types t ON t.id = q.problem_type_id
                           WHERE q.owner_id = $1 AND q.deleted_at IS NULL ORDER BY q.created_at`),
      collections: await q(`SELECT c.id, c.name, c.description, COALESCE((SELECT array_agg(i.question_id) FROM question_collection_items i WHERE i.collection_id = c.id), '{}') AS question_ids
                              FROM question_collections c WHERE c.owner_id = $1 AND c.deleted_at IS NULL`),
      examSets: await q(`SELECT s.id, s.name, s.config, s.status, s.selection, s.generated_at,
                                COALESCE((SELECT json_agg(json_build_object('code', v.code, 'answer_key', v.answer_key) ORDER BY v.code) FROM exam_set_versions v WHERE v.exam_set_id = s.id), '[]') AS versions
                           FROM exam_sets s WHERE s.owner_id = $1 AND s.deleted_at IS NULL`),
      latexDocuments: await q("SELECT id, title, engine, source, current_version, compile_status, updated_at FROM latex_documents WHERE owner_id = $1 AND deleted_at IS NULL"),
      tikzDiagrams: await q("SELECT id, title, figure_kind, tikz_source, spec, validation_status, question_id, updated_at FROM tikz_diagrams WHERE owner_id = $1 AND deleted_at IS NULL"),
      activity: await q("SELECT action, entity_type, entity_id, created_at FROM audit_logs WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1000"),
    };
  });
  const today = new Date().toISOString().slice(0, 10);
  const readme = [
    `Dữ liệu MathExam AI của ${(data.profile as { email: string }).email}, xuất ngày ${today}.`,
    "",
    "du-lieu.json: hồ sơ, đề, câu hỏi (mã LaTeX theo gói trondethi), bộ sưu tập, đề tạo từ ngân hàng, tài liệu LaTeX, hình TikZ, nhật ký.",
    "cau-hoi/*.tex: mỗi đề một file, gồm các câu theo đúng mã đã lưu.",
    "Không kèm file PDF gốc và khóa API AI.",
  ].join("\n");
  const byExam = new Map<string, string[]>();
  for (const qq of data.questions as { source_exam_id: string | null; latex_source: string | null }[]) {
    if (!qq.latex_source) continue;
    const k = qq.source_exam_id ?? "khong-thuoc-de";
    byExam.set(k, [...(byExam.get(k) ?? []), qq.latex_source]);
  }
  const zip = createZip([
    { name: "mathexam-du-lieu/README.txt", data: Buffer.from(readme, "utf8") },
    { name: "mathexam-du-lieu/du-lieu.json", data: Buffer.from(JSON.stringify(data, null, 2), "utf8") },
    ...[...byExam.entries()].map(([k, list]) => ({ name: `mathexam-du-lieu/cau-hoi/${k}.tex`, data: Buffer.from(list.join("\n\n") + "\n", "utf8") })),
  ]);
  await withSystem((tx) => writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "data.export", entityType: "user", entityId: user.id, details: { bytes: zip.length } }));
  return { zip, filename: `mathexam-du-lieu-${today}.zip`, counts: { exams: data.exams.length, questions: data.questions.length } };
}

// ------------------------------------------------------------------------------- quản trị
export function assertAdmin(user: User) {
  if (user.role !== "admin") throw new AccountError(403, "Chỉ quản trị viên mới dùng được chức năng này.");
}

export async function adminListUsers(admin: User) {
  assertAdmin(admin);
  return withSystem(async (tx) =>
    (await tx.query(
      `SELECT u.id, u.email, u.full_name, u.school, u.role, u.is_active, u.last_login_at, u.created_at,
              (SELECT count(*)::int FROM exams e WHERE e.owner_id = u.id AND e.deleted_at IS NULL) AS exams,
              (SELECT count(*)::int FROM questions q WHERE q.owner_id = u.id AND q.deleted_at IS NULL) AS questions,
              (SELECT COALESCE(sum(f.size_bytes), 0)::bigint FROM exam_files f JOIN exams e ON e.id = f.exam_id WHERE e.owner_id = u.id AND e.deleted_at IS NULL) AS storage_bytes
         FROM users u WHERE u.deleted_at IS NULL ORDER BY u.created_at`,
    )).rows,
  );
}

export const adminUserPatchSchema = z.object({ isActive: z.boolean().optional(), role: z.enum(["admin", "teacher"]).optional() });

/** Khóa/mở tài khoản, đổi vai trò. Không tự khóa mình, không bỏ quản trị viên cuối cùng. Khóa thì thu hồi mọi phiên. */
export async function adminUpdateUser(admin: User, id: string, patch: z.infer<typeof adminUserPatchSchema>) {
  assertAdmin(admin);
  if (id === admin.id && (patch.isActive === false || patch.role === "teacher")) throw new AccountError(400, "Không thể tự khóa hoặc tự bỏ quyền quản trị của chính mình.");
  return withSystem(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(4242002)");
    const cur = (await tx.query<{ role: string; is_active: boolean }>("SELECT role, is_active FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE", [id])).rows[0];
    if (!cur) throw new AccountError(404, "Không tìm thấy người dùng.");
    const losesAdmin = cur.role === "admin" && cur.is_active && (patch.role === "teacher" || patch.isActive === false);
    if (losesAdmin) {
      const n = Number((await tx.query<{ n: string }>("SELECT count(*) AS n FROM users WHERE role = 'admin' AND is_active AND deleted_at IS NULL")).rows[0].n);
      if (n <= 1) throw new AccountError(400, "Phải còn ít nhất một quản trị viên đang hoạt động.");
    }
    await tx.query("UPDATE users SET is_active = COALESCE($2, is_active), role = COALESCE($3, role) WHERE id = $1", [id, patch.isActive ?? null, patch.role ?? null]);
    if (patch.isActive === false) await tx.query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [id]);
    await writeAudit(tx, { actorId: admin.id, ownerId: id, action: "user.update", entityType: "user", entityId: id, details: patch });
  });
}

/** Chỉ số vận hành cho trang quản trị: hàng đợi job, lỗi gần đây, lượt gọi AI, biên dịch, dung lượng. */
export async function adminMetrics(admin: User) {
  assertAdmin(admin);
  return withSystem(async (tx) => {
    const one = async <T>(sql: string) => (await tx.query<T & object>(sql)).rows;
    return {
      users: (await one<{ total: number; active: number; admins: number }>("SELECT count(*)::int AS total, count(*) FILTER (WHERE is_active)::int AS active, count(*) FILTER (WHERE role = 'admin')::int AS admins FROM users WHERE deleted_at IS NULL"))[0],
      jobs: await one<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM ai_jobs WHERE created_at > now() - interval '7 days' GROUP BY status ORDER BY status"),
      jobTypes: await one<{ job_type: string; succeeded: number; failed: number; avg_s: number | null }>(
        `SELECT job_type, count(*) FILTER (WHERE status = 'succeeded')::int AS succeeded, count(*) FILTER (WHERE status = 'failed')::int AS failed,
                round(avg(extract(epoch FROM finished_at - started_at)) FILTER (WHERE status = 'succeeded')::numeric, 1)::float AS avg_s
           FROM ai_jobs WHERE created_at > now() - interval '7 days' GROUP BY job_type ORDER BY job_type`),
      stuck: (await one<{ n: number }>("SELECT count(*)::int AS n FROM ai_jobs WHERE status = 'running' AND (locked_at IS NULL OR locked_at < now() - interval '10 minutes')"))[0].n,
      recentFailures: await one<{ id: string; job_type: string; error: string | null; finished_at: Date; email: string }>(
        `SELECT j.id, j.job_type, left(j.last_error, 300) AS error, j.finished_at, u.email
           FROM ai_jobs j JOIN users u ON u.id = j.owner_id WHERE j.status = 'failed' ORDER BY j.finished_at DESC NULLS LAST LIMIT 10`),
      ai: await one<{ provider: string; model: string; calls: number; ok: number; input_tokens: number; output_tokens: number; cost_usd: number }>(
        `SELECT provider, model, count(*)::int AS calls, count(*) FILTER (WHERE success)::int AS ok, COALESCE(sum(input_tokens), 0)::int AS input_tokens,
                COALESCE(sum(output_tokens), 0)::int AS output_tokens, COALESCE(sum(cost_usd), 0)::float AS cost_usd
           FROM ai_usage_records WHERE created_at > now() - interval '30 days' GROUP BY provider, model ORDER BY calls DESC`),
      latex: (await one<{ compiled: number; failed: number; exports: number; blocked: number }>(
        `SELECT (SELECT count(*)::int FROM latex_documents WHERE compile_status = 'compiled' AND deleted_at IS NULL) AS compiled,
                (SELECT count(*)::int FROM latex_documents WHERE compile_status = 'failed' AND deleted_at IS NULL) AS failed,
                (SELECT count(*)::int FROM exports WHERE status = 'succeeded' AND created_at > now() - interval '30 days') AS exports,
                (SELECT count(*)::int FROM exports WHERE status = 'blocked' AND created_at > now() - interval '30 days') AS blocked`))[0],
      storage: (await one<{ files: number; bytes: number }>("SELECT count(*)::int AS files, COALESCE(sum(size_bytes), 0)::float AS bytes FROM exam_files"))[0],
      content: (await one<{ exams: number; questions: number; approved: number; exam_sets: number }>(
        `SELECT (SELECT count(*)::int FROM exams WHERE deleted_at IS NULL) AS exams, (SELECT count(*)::int FROM questions WHERE deleted_at IS NULL) AS questions,
                (SELECT count(*)::int FROM questions WHERE deleted_at IS NULL AND teacher_review_status = 'approved') AS approved,
                (SELECT count(*)::int FROM exam_sets WHERE deleted_at IS NULL) AS exam_sets`))[0],
    };
  });
}

// ------------------------------------------------------------------------------- dọn dẹp
export interface CleanupReport {
  sessions: number;
  jobLogs: number;
  blockedExports: number;
  exportFiles: number;
}

/**
 * Dọn dữ liệu tạm (an toàn, không đụng nội dung của giáo viên):
 *  - phiên hết hạn hoặc đã thu hồi quá 30 ngày;
 *  - log chi tiết của job đã xong quá 90 ngày (giữ bản ghi job);
 *  - bản ghi xuất bị chặn quá 30 ngày;
 *  - file xuất (zip/pdf) quá `exportDays` ngày: xóa file trong kho, giữ bản ghi lịch sử (tạo lại được từ tài liệu).
 */
export async function cleanup(opts: { exportDays?: number } = {}): Promise<CleanupReport> {
  const exportDays = opts.exportDays ?? 90;
  const r = await withSystem(async (tx: Tx) => {
    const sessions = (await tx.query("DELETE FROM sessions WHERE (expires_at < now() - interval '30 days') OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')")).rowCount ?? 0;
    const jobLogs = (await tx.query(
      "DELETE FROM ai_job_logs l USING ai_jobs j WHERE j.id = l.job_id AND j.status IN ('succeeded','failed','cancelled') AND j.finished_at < now() - interval '90 days'",
    )).rowCount ?? 0;
    const blockedExports = (await tx.query("DELETE FROM exports WHERE status = 'blocked' AND created_at < now() - interval '30 days'")).rowCount ?? 0;
    const old = (await tx.query<{ id: string; storage_key: string }>(
      "SELECT id, storage_key FROM exports WHERE storage_key IS NOT NULL AND created_at < now() - make_interval(days => $1) LIMIT 1000",
      [exportDays],
    )).rows;
    return { sessions, jobLogs, blockedExports, old };
  });
  let exportFiles = 0;
  for (const e of r.old) {
    try {
      await storage().delete(e.storage_key);
      await withSystem((tx) => tx.query("UPDATE exports SET storage_key = NULL WHERE id = $1", [e.id]));
      exportFiles++;
    } catch (err) {
      console.error("[cleanup] không xóa được", e.storage_key, (err as Error).message);
    }
  }
  return { sessions: r.sessions, jobLogs: r.jobLogs, blockedExports: r.blockedExports, exportFiles };
}
