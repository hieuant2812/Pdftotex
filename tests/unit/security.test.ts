import { describe, expect, it } from "vitest";
import { hashPassword, validatePasswordStrength, verifyPassword } from "@/server/auth/password";
import { hashToken, newSessionToken } from "@/server/auth/session";
import { RateLimiter } from "@/server/security/rate-limit";
import { decryptSecret, encryptSecret } from "@/server/security/secret-box";

const KEY = "k".repeat(40);

describe("Mật khẩu (scrypt)", () => {
  it("hash và xác minh đúng/sai", async () => {
    const h = await hashPassword("MatKhau2026!");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("MatKhau2026!", h)).toBe(true);
    expect(await verifyPassword("MatKhau2026?", h)).toBe(false);
    expect(await verifyPassword("x", "khong-hop-le")).toBe(false);
  });
  it("hai lần hash khác nhau (salt ngẫu nhiên)", async () => {
    expect(await hashPassword("abcdef12345")).not.toBe(await hashPassword("abcdef12345"));
  });
  it("chính sách độ mạnh", () => {
    expect(validatePasswordStrength("ngan1")).not.toBeNull();
    expect(validatePasswordStrength("chiconchuthoi")).not.toBeNull();
    expect(validatePasswordStrength("thayhieu2026")).toBeNull();
  });
});

describe("Mã hóa API key (AES-256-GCM)", () => {
  it("mã hóa/giải mã và không lộ bản rõ", () => {
    const box = encryptSecret("sk-secret-123456", KEY);
    expect(box).not.toContain("sk-secret");
    expect(decryptSecret(box, KEY)).toBe("sk-secret-123456");
  });
  it("sai khóa hoặc dữ liệu bị sửa thì thất bại", () => {
    const box = encryptSecret("sk-secret-123456", KEY);
    expect(() => decryptSecret(box, "z".repeat(40))).toThrow();
    const parts = box.split(":");
    parts[3] = Buffer.from("tampered").toString("base64");
    expect(() => decryptSecret(parts.join(":"), KEY)).toThrow();
  });
  it("từ chối khóa quá ngắn", () => {
    expect(() => encryptSecret("a", "short")).toThrow(/APP_ENCRYPTION_KEY/);
  });
});

describe("Token phiên", () => {
  it("token ngẫu nhiên 256 bit, lưu dạng SHA-256", () => {
    const t = newSessionToken();
    expect(t.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).not.toBe(hashToken(newSessionToken()));
  });
});

describe("Rate limiter", () => {
  it("chặn khi vượt ngưỡng và mở lại sau cửa sổ", () => {
    let now = 0;
    const rl = new RateLimiter(3, 1000, () => now);
    expect([rl.consume("a"), rl.consume("a"), rl.consume("a")]).toEqual([0, 0, 0]);
    expect(rl.consume("a")).toBeGreaterThan(0);
    expect(rl.consume("b")).toBe(0);
    now = 1001;
    expect(rl.consume("a")).toBe(0);
  });
});
