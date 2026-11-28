import { describe, expect, it } from "vitest";
import { PUBLIC_ID_RE, generateUniqueId, questionId, slugSubject } from "@/lib/ids";

describe("Mã ID câu hỏi", () => {
  it("đúng định dạng mẫu MATH-THPT-12-2026-TOAN-A8F31C", () => {
    expect(questionId({ schoolLevel: "THPT", grade: 12, year: 2026, subject: "Toán" }, "A8F31C")).toBe("MATH-THPT-12-2026-TOAN-A8F31C");
  });
  it("suy ra cấp học từ lớp", () => {
    expect(questionId({ grade: 8, year: 2025 }, "000000")).toBe("MATH-THCS-8-2025-TOAN-000000");
  });
  it("bỏ dấu tiếng Việt trong mã môn", () => {
    expect(slugSubject("Toán học")).toBe("TOANHOC");
    expect(slugSubject("Đại số")).toBe("DAISO");
  });
  it("ID ngẫu nhiên khớp regex và khác nhau", () => {
    const ids = new Set(Array.from({ length: 200 }, () => questionId({ grade: 10, year: 2026 })));
    for (const id of ids) expect(id).toMatch(PUBLIC_ID_RE);
    expect(ids.size).toBeGreaterThan(195);
  });
  it("thử lại khi trùng và báo lỗi khi hết lượt", async () => {
    let n = 0;
    const id = await generateUniqueId(() => `ID${n++}`, async (x) => x !== "ID2");
    expect(id).toBe("ID2");
    await expect(generateUniqueId(() => "X", async () => true, 3)).rejects.toThrow();
  });
});
