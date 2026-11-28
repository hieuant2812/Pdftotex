import { createHash, randomBytes } from "node:crypto";
import type { Tx } from "../db";

export const SESSION_COOKIE = "mx_session";

export interface SessionUser {
  id: string;
  email: string;
  full_name: string;
  school: string | null;
  role: "teacher" | "admin";
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Tạo phiên mới. Phải gọi trong ngữ cảnh system. */
export async function createSession(
  tx: Tx,
  userId: string,
  days: number,
  meta: { userAgent?: string | null; ip?: string | null },
): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + days * 86_400_000);
  await tx.query(
    `INSERT INTO sessions (user_id, token_hash, user_agent, ip_address, expires_at) VALUES ($1, $2, $3, $4, $5)`,
    [userId, hashToken(token), meta.userAgent?.slice(0, 300) ?? null, meta.ip ?? null, expiresAt],
  );
  return { token, expiresAt };
}

/** Tra cứu phiên còn hiệu lực. Phải gọi trong ngữ cảnh system. */
export async function findSessionUser(tx: Tx, token: string): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  const { rows } = await tx.query<SessionUser & { session_id: string; last_seen_at: Date }>(
    `SELECT u.id, u.email, u.full_name, u.school, u.role, s.id AS session_id, s.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
        AND u.is_active AND u.deleted_at IS NULL`,
    [hashToken(token)],
  );
  const row = rows[0];
  if (!row) return null;
  // Cập nhật last_seen tối đa 5 phút/lần để tránh ghi liên tục.
  if (Date.now() - new Date(row.last_seen_at).getTime() > 5 * 60_000) {
    await tx.query("UPDATE sessions SET last_seen_at = now() WHERE id = $1", [row.session_id]);
  }
  return { id: row.id, email: row.email, full_name: row.full_name, school: row.school, role: row.role };
}

export async function revokeSession(tx: Tx, token: string) {
  await tx.query("UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL", [hashToken(token)]);
}
