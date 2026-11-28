import { randomBytes } from "node:crypto";

/**
 * Mã ID công khai của câu hỏi, không phụ thuộc số thứ tự câu trong đề gốc.
 * Định dạng: MATH-<CẤP>-<LỚP>-<NĂM>-<MÔN>-<6 HEX>, ví dụ MATH-THPT-12-2026-TOAN-A8F31C.
 * Phần ngẫu nhiên 24 bit; tính duy nhất được đảm bảo bởi ràng buộc UNIQUE trong DB
 * và cơ chế thử lại khi trùng (generateUniqueId).
 */
export interface IdParts {
  schoolLevel?: "THCS" | "THPT" | null;
  grade?: number | null;
  year?: number | null;
  subject?: string | null;
}

export function slugSubject(s: string | null | undefined): string {
  const base = (s ?? "Toán")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return base.slice(0, 8) || "TOAN";
}

export function buildPublicId(prefix: string, parts: IdParts, random = randomBytes(3).toString("hex").toUpperCase()): string {
  const level = parts.schoolLevel ?? (parts.grade ? (parts.grade >= 10 ? "THPT" : "THCS") : "XX");
  const grade = parts.grade ? String(parts.grade) : "00";
  const year = parts.year ?? new Date().getFullYear();
  return [prefix, level, grade, String(year), slugSubject(parts.subject), random].join("-");
}

export const questionId = (p: IdParts, random?: string) => buildPublicId("MATH", p, random);
export const tikzId = (p: IdParts, random?: string) => buildPublicId("TIKZ", p, random);

export const PUBLIC_ID_RE = /^(MATH|TIKZ)-(THCS|THPT|XX)-(\d{1,2})-(\d{4})-([A-Z0-9]{1,8})-([0-9A-F]{6})$/;

export async function generateUniqueId(build: () => string, exists: (id: string) => Promise<boolean>, attempts = 8): Promise<string> {
  for (let i = 0; i < attempts; i++) {
    const id = build();
    if (!(await exists(id))) return id;
  }
  throw new Error("Không sinh được ID duy nhất sau nhiều lần thử");
}
