import { describe, expect, it } from "vitest";
import { buildCode, codePrefix, parseCode } from "@/lib/question-code";

describe("Mã câu hỏi theo quy ước giáo viên", () => {
  it("đúng mẫu T10-C1-B2-D124-TH-007", () => {
    expect(buildCode({ grade: 10, chapter: 1, lesson: 2, typeNo: 124, level: "TH", seq: 7 })).toBe("T10-C1-B2-D124-TH-007");
    expect(codePrefix({ grade: 12, chapter: 2, lesson: 6, typeNo: 5 })).toBe("T12-C2-B6-D005");
  });
  it("đọc được mã cũ trong file mẫu (D06, VDC)", () => {
    expect(parseCode("T10-C1-B2-D06-VDC-097")).toEqual({ grade: 10, chapter: 1, lesson: 2, typeNo: 6, level: "VDC", seq: 97 });
    expect(parseCode("MATH-THPT-12-2026-TOAN-A8F31C")).toBeNull();
  });
});
