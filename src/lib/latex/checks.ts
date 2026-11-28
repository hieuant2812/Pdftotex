/** Kiểm tra câu hỏi trước khi xuất bản (theo docs/LATEX_EXPORT.md). Lỗi "error" chặn xuất bản cuối. */
import type { DocQuestion } from "./exam-doc";

export interface ExportIssue {
  severity: "error" | "warning";
  questionId: string | null;
  message: string;
}

export const CODE_RE = /^T(\d{1,2})-C(\d+)-B(\d+)-D(\d{3})-(NB|TH|VD)-(\d{3})$/;

export function balanced(s: string): boolean {
  let d = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") {
      i++;
      continue;
    }
    if (s[i] === "{") d++;
    else if (s[i] === "}" && --d < 0) return false;
  }
  return d === 0;
}

const norm = (s: string) => s.replace(/\s+/g, "").replace(/\.$/, "");

/** Kết luận a) Đúng/Sai trong lời giải đúng/sai. */
export function solutionVerdicts(sol: string): (boolean | null)[] {
  return ["a", "b", "c", "d"].map((l) => {
    const m = new RegExp(`(?:^|[\\s(;.,])${l}\\)\\s*(?:\\\\textbf\\{)?\\s*(Đúng|Sai)`, "i").exec(sol);
    return m ? /^đ/i.test(m[1]) : null;
  });
}

export function checkQuestions(qs: DocQuestion[]): ExportIssue[] {
  const out: ExportIssue[] = [];
  const seen = new Map<string, number>();
  for (const q of qs) seen.set(q.id, (seen.get(q.id) ?? 0) + 1);
  for (const [id, n] of seen) if (n > 1) out.push({ severity: "error", questionId: id, message: `Mã ${id} bị trùng ${n} lần` });
  for (const q of qs) {
    const e = (message: string) => out.push({ severity: "error", questionId: q.id, message });
    const w = (message: string) => out.push({ severity: "warning", questionId: q.id, message });
    const m = CODE_RE.exec(q.id);
    if (!m) w("Chưa có mã theo quy ước (chưa chọn dạng)");
    else if (q.level && m[5] !== q.level) e(`Mức trong mã (${m[5]}) khác mức của câu (${q.level})`);
    if (!q.level) w("Chưa chốt mức độ");
    else if (!["NB", "TH", "VD"].includes(q.level)) e(`Mức ${q.level} không thuộc khung NB/TH/VD`);
    const texts = [q.stem, ...q.options, ...q.items.map((i) => i.text), q.solution, q.answer ?? ""];
    if (texts.some((t) => !balanced(t))) e("Ngoặc { } không cân");
    if (!q.stem.trim()) e("Thiếu nội dung câu hỏi");
    if (/\\textit\{\[Hình:/.test(q.stem) && !q.figure) w("Câu có hình nhưng chưa có hình TikZ được duyệt");
    if (!q.solution.trim()) w("Chưa có lời giải");
    if (q.kind === "TN") {
      if (q.options.length !== 4) e(`Cần 4 phương án, có ${q.options.length}`);
      else if (new Set(q.options.map(norm)).size < 4) e("Có phương án trùng nhau");
      if (q.correctIndex === null) e("Chưa có đáp án đúng");
    } else if (q.kind === "DS") {
      if (q.items.length !== 4) e(`Cần đúng 4 ý, có ${q.items.length}`);
      if (q.items.some((i) => i.value === null)) e("Chưa đủ đúng/sai cho 4 ý");
      const v = solutionVerdicts(q.solution);
      const bad = q.items.map((it, j) => (v[j] !== null && it.value !== null && v[j] !== it.value ? "abcd"[j] : null)).filter(Boolean);
      if (bad.length) e(`Lời giải kết luận ngược đáp án ở ý ${bad.join(", ")}`);
    } else {
      if (!q.answer) e("Chưa có đáp án");
      else if (q.answer.length > 4) e(`Đáp án trả lời ngắn quá 4 ký tự (${q.answer})`);
      else if (!/^-?[\d]+([.,]\d+)?$/.test(q.answer)) w(`Đáp án "${q.answer}" không phải số`);
    }
  }
  return out;
}
