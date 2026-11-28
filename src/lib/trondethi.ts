/**
 * Đọc / ghi mã câu hỏi theo gói trondethi của giáo viên (docs/reference/latex/trondethi.sty):
 *   \cauTN[khoa]{đề}{PA1}{PA2}{PA3}{PA4}
 *   \cauDS[khoa]{đề}{ \y{ý a}{d} \y{ý b}{s} \y{ý c}{d} \y{ý d}{s} }
 *   \cauTLN[khoa]{đề}{đáp án}
 * Khóa của gói: id, muc, loigiai, dung (A–D), cot (auto/1/2/4). Gói báo lỗi với khóa lạ.
 *
 * Hai chế độ đọc:
 *  - "bank": file ngân hàng của giáo viên. Không có dung= thì phương án ĐẦU là đáp án đúng (quy ước của gói).
 *  - "extract": mã do AI / chép-dán sinh ra khi đọc đề. Phương án giữ đúng thứ tự trên đề, đáp án chỉ lấy từ
 *    dung=; thiếu dung= nghĩa là CHƯA BIẾT đáp án (không được đoán). Ý đúng/sai và đáp án TLN dùng "?" khi chưa biết.
 *    Khóa riêng chỉ dùng nội bộ: cau (số câu trên đề gốc), hinh (co/khong), dang (D124 hoặc moi:<tên>), kiemtra (đặc tả
 *    cho bộ kiểm tra SymPy). Khi xuất file sẽ bỏ đi.
 * Dùng chung cho server và trình duyệt (xem trước khi dán), không phụ thuộc Node.
 */

export type QKind = "TN" | "DS" | "TLN";
export type ParseMode = "bank" | "extract";
export type Severity = "error" | "warning" | "info";

export interface Issue {
  severity: Severity;
  message: string;
}

export interface ParsedQuestion {
  kind: QKind;
  line: number;
  /** Mã nguồn đúng của lệnh này trong văn bản đầu vào. */
  source: string;
  keys: Record<string, string>;
  stem: string;
  /** TN: 4 phương án theo thứ tự trên đề (extract) hoặc trong file (bank). */
  options: string[];
  /** TN: chỉ số 0–3 của phương án đúng, null nếu chưa biết. */
  correctIndex: number | null;
  /** DS: 4 ý; value null = chưa biết. */
  items: { text: string; value: boolean | null }[];
  /** TLN: đáp án, null nếu chưa biết. */
  answer: string | null;
  solution: string;
  level: string | null;
  sourceNumber: string | null;
  hasFigure: boolean;
  issues: Issue[];
}

export interface ParseResult {
  questions: ParsedQuestion[];
  issues: Issue[];
}

const PACKAGE_KEYS = new Set(["id", "muc", "loigiai", "dung", "cot"]);
const EXTRACT_KEYS = new Set(["cau", "hinh", "dang", "kiemtra"]);
export const LEVELS = ["NB", "TH", "VD"] as const;

/** Bỏ chú thích LaTeX (% đến hết dòng, trừ \%), giữ nguyên số dòng. */
export function stripComments(src: string): string {
  return src
    .split("\n")
    .map((line) => {
      for (let i = 0; i < line.length; i++) {
        if (line[i] === "\\") {
          i++;
          continue;
        }
        if (line[i] === "%") return line.slice(0, i);
      }
      return line;
    })
    .join("\n");
}

export function skipWs(s: string, i: number) {
  while (i < s.length && /\s/.test(s[i])) i++;
  return i;
}

/** Đọc nhóm {...} cân bằng bắt đầu tại s[i] === "{". Trả về nội dung và vị trí sau "}". */
export function readGroup(s: string, i: number): { body: string; end: number } | null {
  if (s[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") {
      j++;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return { body: s.slice(i + 1, j), end: j + 1 };
    }
  }
  return null;
}

/** Đọc [ ... ] ở mức ngoài cùng (dấu ] nằm trong {} không tính). */
export function readOptional(s: string, i: number): { body: string; end: number } | null {
  if (s[i] !== "[") return null;
  let depth = 0;
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") {
      j++;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === "]" && depth === 0) return { body: s.slice(i + 1, j), end: j + 1 };
  }
  return null;
}

function splitTopLevel(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") {
      cur += c + (s[i + 1] ?? "");
      i++;
      continue;
    }
    if (c === "{") depth++;
    if (c === "}") depth--;
    if (c === sep && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

export function parseKeys(body: string): { keys: Record<string, string>; issues: Issue[] } {
  const keys: Record<string, string> = {};
  const issues: Issue[] = [];
  for (const part of splitTopLevel(body, ",")) {
    if (!part.trim()) continue;
    const eq = part.indexOf("=");
    if (eq < 0) {
      issues.push({ severity: "error", message: `Khóa "${part.trim()}" thiếu dấu =` });
      continue;
    }
    const k = part.slice(0, eq).trim();
    let v = part.slice(eq + 1).trim();
    if (v.startsWith("{") && readGroup(v, 0)?.end === v.length) v = v.slice(1, -1);
    if (k in keys) issues.push({ severity: "error", message: `Khóa ${k}= bị lặp` });
    keys[k] = v;
  }
  return { keys, issues };
}

const ARG_COUNT: Record<QKind, number> = { TN: 5, DS: 2, TLN: 2 };

export function parseTrondethi(input: string, mode: ParseMode): ParseResult {
  const src = stripComments(input.replace(/\r\n?/g, "\n"));
  const questions: ParsedQuestion[] = [];
  const issues: Issue[] = [];
  const re = /\\cau(TN|DS|TLN)(?![A-Za-z])/g;
  let m: RegExpExecArray | null;
  let lastEnd = 0;
  while ((m = re.exec(src))) {
    if (m.index < lastEnd) continue;
    const kind = m[1] as QKind;
    const line = src.slice(0, m.index).split("\n").length;
    const q: ParsedQuestion = {
      kind, line, source: "", keys: {}, stem: "", options: [], correctIndex: null, items: [], answer: null,
      solution: "", level: null, sourceNumber: null, hasFigure: false, issues: [],
    };
    let i = skipWs(src, m.index + m[0].length);
    const opt = readOptional(src, i);
    if (src[i] === "[" && !opt) {
      q.issues.push({ severity: "error", message: "Khối tùy chọn [ ... ] không đóng" });
      questions.push(q);
      break;
    }
    if (opt) {
      const parsed = parseKeys(opt.body);
      q.keys = parsed.keys;
      q.issues.push(...parsed.issues);
      i = opt.end;
    }
    const args: string[] = [];
    while (args.length < ARG_COUNT[kind]) {
      const k = skipWs(src, i);
      const g = readGroup(src, k);
      if (!g) break;
      args.push(g.body);
      i = g.end;
    }
    lastEnd = i;
    q.source = input.replace(/\r\n?/g, "\n").slice(m.index, i);
    if (args.length < ARG_COUNT[kind]) {
      const need = kind === "TN" ? "1 đề + 4 phương án" : kind === "DS" ? "{đề}{các ý \\y}" : "{đề}{đáp án}";
      q.issues.push({ severity: "error", message: `\\cau${kind} cần ${need}, chỉ đọc được ${args.length} nhóm {…}` });
    }
    fill(q, args, mode);
    questions.push(q);
  }
  if (!questions.length) issues.push({ severity: "error", message: "Không tìm thấy lệnh \\cauTN, \\cauDS hoặc \\cauTLN nào." });

  // Kiểm tra toàn văn bản
  const ids = new Map<string, number>();
  for (const q of questions) if (q.keys.id) ids.set(q.keys.id, (ids.get(q.keys.id) ?? 0) + 1);
  const dup = [...ids].filter(([, n]) => n > 1).map(([id]) => id);
  if (dup.length) issues.push({ severity: "error", message: `ID bị trùng: ${dup.join(", ")}` });
  const stems = new Map<string, number>();
  for (const q of questions) {
    const k = q.stem.replace(/\s+/g, " ").trim();
    if (k) stems.set(k, (stems.get(k) ?? 0) + 1);
  }
  const dupStems = [...stems].filter(([, n]) => n > 1).length;
  if (dupStems) issues.push({ severity: "warning", message: `${dupStems} đề bài bị lặp nguyên văn` });
  return { questions, issues };
}

function fill(q: ParsedQuestion, args: string[], mode: ParseMode) {
  const k = q.keys;
  for (const key of Object.keys(k)) {
    if (!PACKAGE_KEYS.has(key) && !(mode === "extract" && EXTRACT_KEYS.has(key))) {
      q.issues.push({ severity: "error", message: `Khóa lạ "${key}=" (gói trondethi sẽ báo lỗi khi biên dịch)` });
    }
  }
  q.stem = (args[0] ?? "").trim();
  if (args.length && !q.stem) q.issues.push({ severity: "error", message: "Đề bài trống" });
  q.solution = (k.loigiai ?? "").trim();
  q.sourceNumber = k.cau?.trim() || null;
  q.hasFigure = /^(co|có|1|true)$/i.test(k.hinh?.trim() ?? "") || /\\begin\{tikzpicture\}|\\includegraphics/.test(q.stem);

  const muc = k.muc?.trim().toUpperCase();
  if (muc) {
    if (muc === "VDC") {
      q.level = "VD";
      q.issues.push({ severity: "warning", message: "muc=VDC: khung hiện hành chỉ có NB/TH/VD, câu được tính là VD" });
    } else if ((LEVELS as readonly string[]).includes(muc)) q.level = muc;
    else q.issues.push({ severity: "error", message: `muc=${k.muc} không hợp lệ (NB, TH, VD)` });
  } else if (mode === "bank") q.issues.push({ severity: "warning", message: "Thiếu muc=" });
  if (mode === "bank" && !k.id) q.issues.push({ severity: "warning", message: "Thiếu id=" });
  if (k.cot && !["auto", "1", "2", "4"].includes(k.cot.trim())) q.issues.push({ severity: "error", message: `cot=${k.cot} không hợp lệ (auto, 1, 2, 4)` });

  if (q.kind === "TN") {
    q.options = args.slice(1, 5).map((s) => s.trim());
    if (q.options.length === 4) {
      if (q.options.some((o) => !o)) q.issues.push({ severity: "error", message: "Có phương án trống" });
      const norm = q.options.map((o) => o.replace(/\s+/g, "").replace(/[.;]$/, ""));
      if (new Set(norm).size < 4) q.issues.push({ severity: "error", message: "Có hai phương án giống nhau" });
    }
    const dung = k.dung?.trim().toUpperCase();
    if (dung) {
      const idx = "ABCD".indexOf(dung);
      if (idx < 0 || dung.length !== 1) q.issues.push({ severity: "error", message: `dung=${k.dung} không hợp lệ (A, B, C, D)` });
      else q.correctIndex = idx;
    } else if (mode === "bank") q.correctIndex = 0;
    else q.issues.push({ severity: "warning", message: "Chưa có đáp án (thiếu dung=)" });
  } else if (q.kind === "DS") {
    q.items = parseDsItems(args[1] ?? "", q.issues);
    if (q.items.length && q.items.every((it) => it.value !== null)) {
      const vals = q.items.map((it) => it.value);
      if (vals.every((v) => v) || vals.every((v) => !v)) q.issues.push({ severity: "info", message: "Cả 4 ý cùng Đúng hoặc cùng Sai" });
      const concl = [...q.solution.matchAll(/([a-d])\)\s*(Đúng|Sai)/g)];
      if (concl.length === 4) {
        const sol = concl.map((c) => c[2] === "Đúng");
        if (sol.some((v, j) => v !== vals[j])) {
          q.issues.push({
            severity: "error",
            message: `Lời giải kết luận ${sol.map((v) => (v ? "Đ" : "S")).join("")} nhưng đáp án các ý là ${vals.map((v) => (v ? "Đ" : "S")).join("")}`,
          });
        }
      }
    } else if (q.items.some((it) => it.value === null)) {
      q.issues.push({ severity: "warning", message: "Có ý chưa biết Đúng/Sai (?)" });
    }
  } else {
    const a = (args[1] ?? "").trim();
    if (!a || a === "?") {
      q.answer = null;
      if (args.length >= 2) q.issues.push({ severity: "warning", message: "Chưa có đáp án trả lời ngắn" });
    } else {
      q.answer = a;
      if (!/^-?\d+([.,]\d+)?$/.test(a)) q.issues.push({ severity: "warning", message: `Đáp án "${a}" không phải số` });
      else if (a.length > 4) q.issues.push({ severity: "warning", message: `Đáp án "${a}" dài hơn 4 ký tự của phiếu trả lời` });
    }
  }
}

function parseDsItems(body: string, issues: Issue[]) {
  const items: { text: string; value: boolean | null }[] = [];
  const re = /\\y(?![A-Za-z])/g;
  let m: RegExpExecArray | null;
  let bad = 0;
  while ((m = re.exec(body))) {
    let i = skipWs(body, m.index + 2);
    const t = readGroup(body, i);
    if (!t) {
      bad++;
      continue;
    }
    i = skipWs(body, t.end);
    const v = readGroup(body, i);
    if (!v) {
      bad++;
      continue;
    }
    re.lastIndex = v.end;
    const flag = v.body.trim();
    let value: boolean | null;
    if (/^[dD1]$/.test(flag)) value = true;
    else if (/^[sS0]$/.test(flag)) value = false;
    else if (flag === "?") value = null;
    else {
      issues.push({ severity: "error", message: `Cờ "${flag}" không hợp lệ, dùng d hoặc s` });
      value = null;
    }
    items.push({ text: t.body.trim(), value });
  }
  if (bad) issues.push({ severity: "error", message: `${bad} lệnh \\y không đúng mẫu \\y{nội dung}{d|s}` });
  if (items.length !== 4) issues.push({ severity: "error", message: `\\cauDS cần đúng 4 ý \\y, có ${items.length}` });
  return items;
}

export const hasErrors = (q: { issues: Issue[] }) => q.issues.some((i) => i.severity === "error");

/** Câu đã đủ đáp án để xuất mà không sai đáp án. */
export function isAnswerComplete(q: Pick<ParsedQuestion, "kind" | "correctIndex" | "items" | "answer">) {
  if (q.kind === "TN") return q.correctIndex !== null;
  if (q.kind === "DS") return q.items.length === 4 && q.items.every((i) => i.value !== null);
  return q.answer !== null && q.answer !== "";
}

export interface SerializeInput {
  kind: QKind;
  id?: string | null;
  level?: string | null;
  stem: string;
  options?: string[];
  correctIndex?: number | null;
  items?: { text: string; value: boolean | null }[];
  answer?: string | null;
  solution?: string | null;
  cot?: string | null;
  sourceNumber?: string | null;
  hasFigure?: boolean;
}

const brace = (s: string) => `{${s}}`;

/**
 * Sinh mã một câu.
 *  - style "bank": đúng chuẩn file của giáo viên, chỉ dùng khóa của gói; phương án đúng đặt ĐẦU TIÊN.
 *  - style "extract": giữ thứ tự gốc, đáp án qua dung=, kèm cau=/hinh= (dùng để sửa trong ứng dụng).
 * Câu chưa đủ đáp án KHÔNG được xuất ở style "bank" (gói sẽ hiểu sai đáp án) – trả về null.
 */
export function serializeQuestion(q: SerializeInput, style: "bank" | "extract"): string | null {
  const keys: string[] = [];
  if (q.id) keys.push(`id=${q.id}`);
  if (q.level) keys.push(`muc=${q.level}`);
  if (style === "extract") {
    if (q.sourceNumber) keys.push(`cau=${q.sourceNumber}`);
    if (q.hasFigure) keys.push("hinh=co");
  }
  if (q.cot && q.cot !== "auto") keys.push(`cot=${q.cot}`);
  let body = "";
  if (q.kind === "TN") {
    const opts = q.options ?? [];
    if (opts.length !== 4) return null;
    let ordered = opts;
    if (style === "bank") {
      if (q.correctIndex == null) return null;
      ordered = [opts[q.correctIndex], ...opts.filter((_, j) => j !== q.correctIndex)];
    } else if (q.correctIndex != null) keys.push(`dung=${"ABCD"[q.correctIndex]}`);
    body = `${brace(q.stem)}\n  ${ordered.map(brace).join("\n  ")}`;
  } else if (q.kind === "DS") {
    const items = q.items ?? [];
    if (style === "bank" && (items.length !== 4 || items.some((i) => i.value === null))) return null;
    const ys = items.map((it) => `  \\y${brace(it.text)}{${it.value === null ? "?" : it.value ? "d" : "s"}}`).join("\n");
    body = `${brace(q.stem)}{%\n${ys}\n}`;
  } else {
    if (style === "bank" && !q.answer) return null;
    body = `${brace(q.stem)}${brace(q.answer || "?")}`;
  }
  if (q.solution) keys.push(`loigiai=${brace(q.solution)}`);
  return `\\cau${q.kind}${keys.length ? `[${keys.join(",")}]` : ""}${body}`;
}

/** Chuyển kết quả đọc sang dữ liệu để sinh lại mã. */
export const toSerializeInput = (q: ParsedQuestion): SerializeInput => ({
  kind: q.kind, id: q.keys.id ?? null, level: q.level, stem: q.stem, options: q.options, correctIndex: q.correctIndex,
  items: q.items, answer: q.answer, solution: q.solution, cot: q.keys.cot ?? null, sourceNumber: q.sourceNumber, hasFigure: q.hasFigure,
});
