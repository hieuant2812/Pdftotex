/**
 * Mã câu hỏi theo quy ước của giáo viên: T<lớp>-C<chương>-B<bài>-D<dạng>-<mức>-<số thứ tự>
 *   ví dụ T10-C1-B2-D124-TH-007
 * - Số dạng theo danh mục dạng toán (3 chữ số; dạng giáo viên tự thêm từ 901).
 * - Số thứ tự riêng cho mỗi (giáo viên, dạng), không lặp giữa các mức → đổi mức chỉ đổi phần mức.
 */
export const CODE_LEVELS = ["NB", "TH", "VD"] as const;
export type CodeLevel = (typeof CODE_LEVELS)[number];

export interface CodeParts {
  grade: number;
  chapter: number;
  lesson: number;
  typeNo: number;
  level: CodeLevel;
  seq: number;
}

const pad3 = (n: number) => String(n).padStart(3, "0");

/** Phần đầu chung của mọi mã trong một dạng (không gồm mức và số thứ tự). */
export const codePrefix = (p: Pick<CodeParts, "grade" | "chapter" | "lesson" | "typeNo">) =>
  `T${p.grade}-C${p.chapter}-B${p.lesson}-D${pad3(p.typeNo)}`;

export const buildCode = (p: CodeParts) => `${codePrefix(p)}-${p.level}-${pad3(p.seq)}`;

/** Nhận cả mã cũ của giáo viên (D06, VDC) để nhập file cũ. */
export const CODE_RE = /^T(\d{1,2})-C(\d+)-B(\d+)-D(\d+)-(NB|TH|VD|VDC)-(\d+)$/;

export function parseCode(code: string): (Omit<CodeParts, "level"> & { level: CodeLevel | "VDC" }) | null {
  const m = CODE_RE.exec(code.trim());
  if (!m) return null;
  return { grade: +m[1], chapter: +m[2], lesson: +m[3], typeNo: +m[4], level: m[5] as CodeLevel | "VDC", seq: +m[6] };
}

/** Số dạng đầu tiên dành cho dạng giáo viên tự thêm. */
export const CUSTOM_TYPE_START = 901;
