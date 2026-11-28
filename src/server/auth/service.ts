import { z } from "zod";
import { withSystem } from "../db";
import { writeAudit } from "../repos/audit";
import { hashPassword, validatePasswordStrength, verifyPassword } from "./password";
import { createSession } from "./session";
import { HttpError } from "../http";

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email không hợp lệ.").max(200),
  password: z.string().min(1).max(200),
  fullName: z.string().trim().min(2, "Vui lòng nhập họ tên.").max(120),
  school: z.string().trim().max(200).optional().or(z.literal("")),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email không hợp lệ."),
  password: z.string().min(1).max(200),
});

// Hash giả để thời gian phản hồi khi email không tồn tại tương đương khi sai mật khẩu.
let dummyHash: Promise<string> | null = null;

export async function registerUser(
  input: z.infer<typeof registerSchema>,
  opts: { allowRegistration: boolean; sessionDays: number; ip: string | null; userAgent: string | null },
) {
  const weak = validatePasswordStrength(input.password);
  if (weak) throw new HttpError(422, weak, "weak_password");
  const passwordHash = await hashPassword(input.password);

  return withSystem(async (tx) => {
    // Khóa để hai đăng ký đầu tiên đồng thời không cùng trở thành admin.
    await tx.query("SELECT pg_advisory_xact_lock(4242001)");
    const { rows: countRows } = await tx.query<{ n: string }>("SELECT count(*) AS n FROM users WHERE deleted_at IS NULL");
    const isFirst = Number(countRows[0].n) === 0;
    if (!isFirst && !opts.allowRegistration) {
      throw new HttpError(403, "Hệ thống đang tắt đăng ký mới. Liên hệ quản trị viên.", "registration_closed");
    }
    const exists = await tx.query("SELECT 1 FROM users WHERE lower(email) = $1 AND deleted_at IS NULL", [input.email]);
    if (exists.rowCount) throw new HttpError(409, "Email này đã được đăng ký.", "email_taken");

    const { rows } = await tx.query<{ id: string; role: "admin" | "teacher" }>(
      `INSERT INTO users (email, password_hash, full_name, school, role) VALUES ($1, $2, $3, $4, $5) RETURNING id, role`,
      [input.email, passwordHash, input.fullName, input.school || null, isFirst ? "admin" : "teacher"],
    );
    const user = rows[0];
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "auth.register", entityType: "user", entityId: user.id, ip: opts.ip });
    const session = await createSession(tx, user.id, opts.sessionDays, { userAgent: opts.userAgent, ip: opts.ip });
    return { userId: user.id, role: user.role, ...session };
  });
}

export async function loginUser(
  input: z.infer<typeof loginSchema>,
  opts: { sessionDays: number; ip: string | null; userAgent: string | null },
) {
  const user = await withSystem(async (tx) => {
    const { rows } = await tx.query<{ id: string; password_hash: string; is_active: boolean }>(
      "SELECT id, password_hash, is_active FROM users WHERE lower(email) = $1 AND deleted_at IS NULL",
      [input.email],
    );
    return rows[0] ?? null;
  });

  if (!user) {
    dummyHash ??= hashPassword("dummy-password-for-timing-1");
    await verifyPassword(input.password, await dummyHash);
    throw new HttpError(401, "Email hoặc mật khẩu không đúng.", "invalid_credentials");
  }
  const ok = await verifyPassword(input.password, user.password_hash);
  if (!ok || !user.is_active) {
    await withSystem((tx) =>
      writeAudit(tx, { actorId: null, ownerId: user.id, action: "auth.login_failed", entityType: "user", entityId: user.id, ip: opts.ip }),
    );
    throw new HttpError(401, "Email hoặc mật khẩu không đúng.", "invalid_credentials");
  }
  return withSystem(async (tx) => {
    await tx.query("UPDATE users SET last_login_at = now() WHERE id = $1", [user.id]);
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "auth.login", entityType: "user", entityId: user.id, ip: opts.ip });
    return createSession(tx, user.id, opts.sessionDays, { userAgent: opts.userAgent, ip: opts.ip });
  });
}
