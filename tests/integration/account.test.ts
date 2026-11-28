import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDb, setupTestEnv } from "../helpers/db";

setupTestEnv();
const { withSystem, closePool } = await import("@/server/db");
const { registerUser, loginUser } = await import("@/server/auth/service");
const { findSessionUser } = await import("@/server/auth/session");
const { readZip } = await import("@/server/latex/zip");
const A = await import("@/server/repos/account");

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
async function signup(email: string) {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV" }, opts);
  return { token: s.token, user: (await withSystem((tx) => findSessionUser(tx, s.token)))! };
}

beforeEach(resetDb);
afterAll(closePool);

describe("Tài khoản", () => {
  it("đổi mật khẩu: sai mật khẩu cũ bị từ chối; đổi xong các phiên khác bị đăng xuất, phiên hiện tại còn", async () => {
    const a = await signup("a@x.vn");
    const other = await loginUser({ email: "a@x.vn", password: "MatKhau2026" }, opts);
    await expect(A.changePassword(a.user, { current: "sai", next: "MatKhauMoi2027" }, a.token, null)).rejects.toThrow(/không đúng/);
    await expect(A.changePassword(a.user, { current: "MatKhau2026", next: "ngan1" }, a.token, null)).rejects.toThrow(/10 ký tự/);
    const r = await A.changePassword(a.user, { current: "MatKhau2026", next: "MatKhauMoi2027" }, a.token, null);
    expect(r.revokedSessions).toBe(1);
    expect(await withSystem((tx) => findSessionUser(tx, a.token))).not.toBeNull();
    expect(await withSystem((tx) => findSessionUser(tx, other.token))).toBeNull();
    await expect(loginUser({ email: "a@x.vn", password: "MatKhau2026" }, opts)).rejects.toThrow();
    expect((await loginUser({ email: "a@x.vn", password: "MatKhauMoi2027" }, opts)).token).toBeTruthy();
  });

  it("tải dữ liệu của mình: zip đọc lại được, chỉ có dữ liệu của mình", async () => {
    const a = await signup("a@x.vn");
    await signup("b@x.vn");
    const r = await A.exportMyData(a.user);
    const files = readZip(r.zip);
    expect(files.map((f) => f.name)).toContain("mathexam-du-lieu/du-lieu.json");
    const data = JSON.parse(files.find((f) => f.name.endsWith("du-lieu.json"))!.data.toString("utf8"));
    expect(data.profile.email).toBe("a@x.vn");
    expect(JSON.stringify(data)).not.toContain("b@x.vn");
    expect(JSON.stringify(data)).not.toContain("password_hash");
  });
});

describe("Quản trị", () => {
  it("chỉ admin; khóa tài khoản thu hồi phiên; không bỏ admin cuối cùng; không tự khóa", async () => {
    const admin = await signup("admin@x.vn"); // tài khoản đầu tiên là admin
    const t = await signup("gv@x.vn");
    expect(admin.user.role).toBe("admin");
    await expect(A.adminListUsers(t.user)).rejects.toThrow(/quản trị viên/);
    expect((await A.adminListUsers(admin.user)).map((u) => (u as { email: string }).email)).toEqual(["admin@x.vn", "gv@x.vn"]);
    await A.adminUpdateUser(admin.user, t.user.id, { isActive: false });
    expect(await withSystem((tx) => findSessionUser(tx, t.token))).toBeNull();
    await expect(loginUser({ email: "gv@x.vn", password: "MatKhau2026" }, opts)).rejects.toThrow();
    await expect(A.adminUpdateUser(admin.user, admin.user.id, { isActive: false })).rejects.toThrow(/chính mình/);
    await A.adminUpdateUser(admin.user, t.user.id, { isActive: true, role: "admin" });
    await A.adminUpdateUser(admin.user, t.user.id, { role: "teacher" });
    const m = await A.adminMetrics(admin.user);
    expect(m.users.total).toBe(2);
    expect(m.users.admins).toBe(1);
  });

  it("dọn dẹp: xóa phiên hết hạn lâu, giữ phiên còn hạn", async () => {
    const a = await signup("a@x.vn");
    await withSystem((tx) => tx.query("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, 'cu', now() - interval '40 days')", [a.user.id]));
    const r = await A.cleanup();
    expect(r.sessions).toBe(1);
    expect(await withSystem((tx) => findSessionUser(tx, a.token))).not.toBeNull();
  });
});
