/**
 * Sinh tài liệu LaTeX hoàn chỉnh cho đề thi / ngân hàng câu hỏi.
 *  - Mẫu "builtin": không cần gói riêng, chỉ dùng gói có sẵn trong TeX Live. Ứng dụng tự trộn đề nên biết chắc đáp án từng mã đề.
 *  - Mẫu "trondethi": dùng gói trondethi.sty của giáo viên (tải lên ở Quản lý mẫu); gói tự trộn và in đáp án.
 */
import { LETTERS } from "../exam/shuffle";
import { serializeQuestion } from "../trondethi";

export type QKind = "TN" | "DS" | "TLN";
export interface DocQuestion {
  /** Mã câu (T12-...) hoặc mã nội bộ. */
  id: string;
  kind: QKind;
  level: string | null;
  stem: string;
  options: string[];
  correctIndex: number | null;
  items: { text: string; value: boolean | null }[];
  answer: string | null;
  solution: string;
  /** Mã TikZ đã duyệt, thay cho dòng mô tả [Hình: ...]. */
  figure?: string | null;
  /** Thông tin cho bảng đặc tả. */
  typeKey?: string | null;
  typeName?: string | null;
}

export interface ExamHeader {
  school?: string;
  department?: string;
  title: string;
  subject?: string;
  grade?: string;
  duration?: string;
  note?: string;
}

export interface ScoreRule {
  tn: number;
  /** Điểm Phần II theo số ý đúng 1..4. */
  ds: [number, number, number, number];
  tln: number;
}
export const DEFAULT_SCORE: ScoreRule = { tn: 0.25, ds: [0.1, 0.25, 0.5, 1], tln: 0.5 };

export interface VersionDoc {
  code: string;
  questions: DocQuestion[];
}

export interface BuiltinOptions {
  header: ExamHeader;
  versions: VersionDoc[];
  showAnswers?: boolean;
  showSolutions?: boolean;
  /** In bảng đáp án các mã đề ở cuối tài liệu. */
  answerKeys?: boolean;
  /** In hướng dẫn chấm (thang điểm + lời giải) cho mã đề đầu tiên. */
  markingGuide?: boolean;
  /** In bảng đặc tả (theo dạng toán và mức độ). */
  specification?: boolean;
  score?: ScoreRule;
}

export const BUILTIN_PREAMBLE = String.raw`\documentclass[12pt,a4paper]{article}
\usepackage[a4paper,top=1.5cm,bottom=1.8cm,left=1.8cm,right=1.5cm]{geometry}
\usepackage{fontspec}
\usepackage{amsmath,amssymb,mathtools}
\usepackage{array,tabularx,longtable,enumitem}
\usepackage{tikz}
\usetikzlibrary{calc,arrows.meta,patterns,angles,quotes,intersections}
\usepackage{pgfplots}
\pgfplotsset{compat=1.18}
\usepackage{fancyhdr}
\setlength{\parindent}{0pt}
\setlength{\parskip}{2pt}
\newcommand{\meMa}{}\newcommand{\meNhan}{}
\newcommand{\meSetMa}[2]{\gdef\meMa{#1}\gdef\meNhan{#2}}
\pagestyle{fancy}\fancyhf{}\renewcommand{\headrulewidth}{0pt}
\fancyfoot[C]{\small\itshape Trang \thepage/\pageref{me-end-\meMa}\ifx\meNhan\empty\else{} -- \meNhan\fi}
\newcommand{\mePhan}[2]{\par\medskip\noindent{\bfseries PHẦN #1.} {\bfseries #2}\par\smallskip}
\newcommand{\meCau}[1]{\par\smallskip\noindent\textbf{Câu #1.}\ }
\newcommand{\meLoiGiai}[1]{\par\smallskip\noindent{\itshape Lời giải.} #1\par}
\newcommand{\meDapAn}[1]{\par\noindent{\itshape Đáp án:} \textbf{#1}\par}
\newcolumntype{Y}{>{\raggedright\arraybackslash}X}`;

const VERSION_END = (code: string) => `\\label{me-end-${code || "x"}}`;

/** Độ dài "nhìn thấy" của một phương án (bỏ lệnh LaTeX) để chọn số cột. */
export function visibleLength(s: string) {
  return s
    .replace(/\\(frac|dfrac|tfrac)\{([^{}]*)\}\{([^{}]*)\}/g, "$2/$3")
    .replace(/\\[a-zA-Z]+\*?/g, "x")
    .replace(/[{}$^_\s]/g, "").length;
}

export function optionColumns(options: string[]): 1 | 2 | 4 {
  if (options.some((o) => /tikzpicture|\\includegraphics|\\\\/.test(o))) return 1;
  const m = Math.max(...options.map(visibleLength));
  if (m <= 18) return 4;
  if (m <= 42) return 2;
  return 1;
}

/** Đặt hình TikZ đã duyệt vào chỗ dòng mô tả hình (hoặc cuối đề bài). */
export function stemWithFigure(q: DocQuestion): string {
  if (!q.figure) return q.stem;
  const fig = `\n\\begin{center}\n${q.figure}\n\\end{center}\n`;
  const re = /\\textit\{\[Hình:[^\]]*\]\}/;
  return re.test(q.stem) ? q.stem.replace(re, () => fig) : `${q.stem}${fig}`;
}

function renderOptions(opts: string[]): string {
  const cols = optionColumns(opts);
  const cell = (k: number) => `\\textbf{${LETTERS[k]}.} ${opts[k]}`;
  if (cols === 4) return `\\par\\noindent\\begin{tabularx}{\\linewidth}{@{}YYYY@{}}${cell(0)} & ${cell(1)} & ${cell(2)} & ${cell(3)}\\end{tabularx}`;
  if (cols === 2) return `\\par\\noindent\\begin{tabularx}{\\linewidth}{@{}YY@{}}${cell(0)} & ${cell(1)}\\\\[2pt] ${cell(2)} & ${cell(3)}\\end{tabularx}`;
  return opts.map((_, k) => `\\par\\noindent\\hspace*{1em}${cell(k)}`).join("\n");
}

export function answerText(q: DocQuestion): string {
  if (q.kind === "TN") return q.correctIndex === null ? "?" : LETTERS[q.correctIndex];
  if (q.kind === "DS") return q.items.map((it, j) => `${"abcd"[j]}) ${it.value === null ? "?" : it.value ? "Đúng" : "Sai"}`).join("; ");
  return q.answer ?? "?";
}

const PART_TITLE: Record<QKind, [string, string, string]> = {
  TN: ["I", "Câu trắc nghiệm nhiều phương án lựa chọn.", "Mỗi câu hỏi thí sinh chỉ chọn một phương án."],
  DS: ["II", "Câu trắc nghiệm đúng sai.", "Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai."],
  TLN: ["III", "Câu trắc nghiệm trả lời ngắn.", ""],
};

export function splitParts(qs: DocQuestion[]) {
  return { TN: qs.filter((q) => q.kind === "TN"), DS: qs.filter((q) => q.kind === "DS"), TLN: qs.filter((q) => q.kind === "TLN") };
}

function renderQuestion(q: DocQuestion, n: number, opts: { showAnswers?: boolean; showSolutions?: boolean }): string {
  const out = [`\\meCau{${n}}${stemWithFigure(q)}`];
  if (q.kind === "TN") out.push(renderOptions(q.options));
  if (q.kind === "DS") out.push(q.items.map((it, j) => `\\par\\noindent\\hspace*{1em}${"abcd"[j]}) ${it.text}`).join("\n"));
  if (opts.showAnswers) out.push(`\\meDapAn{${answerText(q)}}`);
  if (opts.showSolutions && q.solution) out.push(`\\meLoiGiai{${q.solution}}`);
  return out.join("\n");
}

/** Thoát ký tự đặc biệt trong văn bản thường (tên trường, tiêu đề...). */
export function escapeText(s: string | undefined): string {
  const map: Record<string, string> = { "\\": "\\textbackslash{}", "&": "\\&", "%": "\\%", "#": "\\#", _: "\\_", $: "\\$", "{": "\\{", "}": "\\}", "^": "\\^{}", "~": "\\~{}" };
  return (s ?? "").replace(/[\\&%#_${}^~]/g, (c) => map[c]);
}
function escHeader(h: ExamHeader): ExamHeader {
  return { school: escapeText(h.school), department: escapeText(h.department), title: escapeText(h.title), subject: escapeText(h.subject), grade: escapeText(h.grade), duration: escapeText(h.duration), note: escapeText(h.note) };
}

function renderHeader(raw: ExamHeader, code: string): string {
  const h = escHeader(raw);
  const left = [h.school, h.department].filter(Boolean).map((s) => `\\textbf{${s}}`).join("\\newline ");
  const right = [
    `\\textbf{${h.title}}`,
    h.subject ? `\\textbf{Môn: ${h.subject}${h.grade ? ` -- Lớp ${h.grade}` : ""}}` : "",
    h.duration ? `\\textit{Thời gian làm bài: ${h.duration}}` : "",
  ].filter(Boolean).join("\\newline ");
  return [
    "\\noindent\\begin{tabularx}{\\linewidth}{@{}>{\\centering\\arraybackslash}p{0.38\\linewidth}>{\\centering\\arraybackslash}X@{}}",
    `${left || " "} & ${right}\\\\`,
    "\\end{tabularx}",
    "\\par\\medskip",
    `\\noindent Họ và tên: \\dotfill\\ Số báo danh: \\makebox[3cm]{\\dotfill}${code ? `\\hfill\\fbox{\\textbf{Mã đề ${code}}}` : ""}`,
    h.note ? `\\par\\smallskip\\noindent\\textit{${h.note}}` : "",
    "\\par\\medskip",
  ].filter(Boolean).join("\n");
}

export function renderVersionBody(v: VersionDoc, h: ExamHeader, opts: { showAnswers?: boolean; showSolutions?: boolean }): string {
  const parts = splitParts(v.questions);
  const out = [`\\clearpage\\setcounter{page}{1}\\meSetMa{${v.code}}{Mã đề ${v.code}}`, renderHeader(h, v.code)];
  for (const kind of ["TN", "DS", "TLN"] as QKind[]) {
    const qs = parts[kind];
    if (!qs.length) continue;
    const [roman, title, guide] = PART_TITLE[kind];
    out.push(`\\mePhan{${roman}}{${title}} Thí sinh trả lời từ câu 1 đến câu ${qs.length}. ${guide}`);
    qs.forEach((q, i) => out.push(renderQuestion(q, i + 1, opts)));
  }
  out.push("\\par\\bigskip\\centerline{\\textbf{--- HẾT ---}}", VERSION_END(v.code));
  return out.join("\n\n");
}

/** Bảng đáp án một mã đề (Phần I theo hàng 12 câu, Phần II theo câu × ý, Phần III theo hàng). */
export function renderAnswerKey(v: VersionDoc): string {
  const parts = splitParts(v.questions);
  const out = [`\\par\\medskip\\noindent\\textbf{ĐÁP ÁN MÃ ĐỀ ${v.code}}\\par\\smallskip`];
  const rowTable = (label: string, qs: DocQuestion[], cell: (q: DocQuestion) => string) => {
    for (let s = 0; s < qs.length; s += 12) {
      const chunk = qs.slice(s, s + 12);
      out.push(
        `\\noindent\\textit{${label}}\\par\\noindent\\begin{tabular}{|l|${"c|".repeat(chunk.length)}}\\hline`,
        `Câu & ${chunk.map((_, i) => s + i + 1).join(" & ")}\\\\\\hline`,
        `Đáp án & ${chunk.map(cell).join(" & ")}\\\\\\hline\\end{tabular}\\par\\smallskip`,
      );
    }
  };
  if (parts.TN.length) rowTable("Phần I", parts.TN, (q) => (q.correctIndex === null ? "?" : LETTERS[q.correctIndex]));
  if (parts.DS.length) {
    out.push("\\noindent\\textit{Phần II}\\par\\noindent\\begin{tabular}{|c|c|c|c|c|}\\hline Câu & a) & b) & c) & d)\\\\\\hline");
    parts.DS.forEach((q, i) => out.push(`${i + 1} & ${q.items.map((it) => (it.value === null ? "?" : it.value ? "Đ" : "S")).join(" & ")}\\\\\\hline`));
    out.push("\\end{tabular}\\par\\smallskip");
  }
  if (parts.TLN.length) rowTable("Phần III", parts.TLN, (q) => q.answer ?? "?");
  return out.join("\n");
}

const fmt = (x: number) => String(Math.round(x * 100) / 100).replace(".", ",");

export function totalScore(qs: DocQuestion[], score: ScoreRule = DEFAULT_SCORE) {
  const p = splitParts(qs);
  return p.TN.length * score.tn + p.DS.length * score.ds[3] + p.TLN.length * score.tln;
}

export function renderMarkingGuide(v: VersionDoc, score: ScoreRule = DEFAULT_SCORE): string {
  const parts = splitParts(v.questions);
  const out = [
    `\\clearpage\\setcounter{page}{1}\\meSetMa{HDC-${v.code}}{Hướng dẫn chấm mã đề ${v.code}}`,
    `\\begin{center}\\textbf{HƯỚNG DẪN CHẤM -- MÃ ĐỀ ${v.code}}\\end{center}`,
    `\\noindent Tổng điểm: ${fmt(totalScore(v.questions, score))}.`,
    parts.TN.length ? `\\par\\noindent\\textbf{Phần I.} Mỗi câu trả lời đúng được ${fmt(score.tn)} điểm.` : "",
    parts.DS.length
      ? `\\par\\noindent\\textbf{Phần II.} Trong mỗi câu: đúng 1 ý được ${fmt(score.ds[0])} điểm; đúng 2 ý được ${fmt(score.ds[1])} điểm; đúng 3 ý được ${fmt(score.ds[2])} điểm; đúng cả 4 ý được ${fmt(score.ds[3])} điểm.`
      : "",
    parts.TLN.length ? `\\par\\noindent\\textbf{Phần III.} Mỗi câu trả lời đúng được ${fmt(score.tln)} điểm.` : "",
    renderAnswerKey(v),
    "\\par\\medskip\\noindent\\textbf{LỜI GIẢI CHI TIẾT}",
  ];
  for (const kind of ["TN", "DS", "TLN"] as QKind[]) {
    parts[kind].forEach((q, i) => {
      out.push(`\\par\\smallskip\\noindent\\textbf{Phần ${PART_TITLE[kind][0]} -- Câu ${i + 1}} (${q.id}${q.level ? `, ${q.level}` : ""}). Đáp án: ${answerText(q)}.`);
      out.push(q.solution ? `\\par ${q.solution}` : "\\par\\textit{(Chưa có lời giải.)}");
    });
  }
  out.push(VERSION_END(`HDC-${v.code}`));
  return out.filter(Boolean).join("\n");
}

/** Bảng đặc tả: số câu theo dạng toán × mức độ × loại câu. */
export function specificationRows(qs: DocQuestion[]) {
  const rows = new Map<string, { key: string; name: string; cells: Record<string, number> }>();
  for (const q of qs) {
    const key = q.typeKey ?? "(chưa phân dạng)";
    const r = rows.get(key) ?? { key, name: q.typeName ?? "", cells: {} };
    const c = `${q.kind}-${q.level ?? "?"}`;
    r.cells[c] = (r.cells[c] ?? 0) + 1;
    rows.set(key, r);
  }
  return [...rows.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export function renderSpecification(qs: DocQuestion[]): string {
  const rows = specificationRows(qs);
  const cols = ["TN", "DS", "TLN"].flatMap((k) => ["NB", "TH", "VD"].map((l) => `${k}-${l}`));
  const total = (c: string) => rows.reduce((s, r) => s + (r.cells[c] ?? 0), 0);
  const esc = escapeText;
  return [
    "\\clearpage\\setcounter{page}{1}\\meSetMa{DT}{Bảng đặc tả}",
    "\\begin{center}\\textbf{BẢNG ĐẶC TẢ ĐỀ KIỂM TRA}\\end{center}",
    "{\\footnotesize\\begin{longtable}{|p{1.6cm}|p{5.2cm}|*{9}{c|}c|}\\hline",
    "\\multirow{2}{*}{} Mã dạng & Dạng toán & \\multicolumn{3}{c|}{Phần I} & \\multicolumn{3}{c|}{Phần II} & \\multicolumn{3}{c|}{Phần III} & Tổng\\\\",
    " & & NB & TH & VD & NB & TH & VD & NB & TH & VD & \\\\\\hline\\endhead",
    ...rows.map((r) => `${esc(r.key)} & ${esc(r.name)} & ${cols.map((c) => r.cells[c] ?? "").join(" & ")} & ${Object.values(r.cells).reduce((a, b) => a + b, 0)}\\\\\\hline`),
    `\\multicolumn{2}{|r|}{\\textbf{Tổng}} & ${cols.map((c) => total(c) || "").join(" & ")} & ${qs.length}\\\\\\hline`,
    "\\end{longtable}}",
    VERSION_END("DT"),
  ].join("\n").replace("\\multirow{2}{*}{} ", "");
}

/** Đề thi đầy đủ theo mẫu dựng sẵn: mỗi mã đề một phần, sau đó (tùy chọn) đáp án, hướng dẫn chấm, đặc tả. */
export function renderBuiltinExam(o: BuiltinOptions): string {
  const body: string[] = [];
  for (const v of o.versions) body.push(renderVersionBody(v, o.header, { showAnswers: o.showAnswers, showSolutions: o.showSolutions }));
  if (o.answerKeys && o.versions.length) {
    body.push(`\\clearpage\\setcounter{page}{1}\\meSetMa{DA}{Đáp án}\n\\begin{center}\\textbf{ĐÁP ÁN CÁC MÃ ĐỀ}\\end{center}`);
    for (const v of o.versions) body.push(renderAnswerKey(v));
    body.push(VERSION_END("DA"));
  }
  if (o.markingGuide && o.versions[0]) body.push(renderMarkingGuide(o.versions[0], o.score));
  if (o.specification && o.versions[0]) body.push(renderSpecification(o.versions[0].questions));
  return `${BUILTIN_PREAMBLE}\n\\begin{document}\n${body.join("\n\n")}\n\\end{document}\n`;
}

// ---------------------------------------------------------------------------------- mẫu trondethi
export interface TrondethiOptions {
  header: ExamHeader;
  questions: DocQuestion[];
  /** Mã đề cần in; rỗng = in ngân hàng (giữ thứ tự, kèm đáp án/lời giải). */
  versionCodes: string[];
  seed?: number;
  showAnswers?: boolean;
  showSolutions?: boolean;
  answerKeys?: boolean;
  shuffleItems?: boolean;
}

/** Câu theo cú pháp gói trondethi (phương án đúng đặt đầu). Trả về null nếu chưa đủ đáp án. */
export function trondethiQuestion(q: DocQuestion): string | null {
  return serializeQuestion({ kind: q.kind, id: q.id, level: q.level, stem: stemWithFigure(q), options: q.options, correctIndex: q.correctIndex, items: q.items, answer: q.answer, solution: q.solution }, "bank");
}

export function renderTrondethiExam(o: TrondethiOptions): { tex: string; skipped: string[] } {
  const skipped: string[] = [];
  const qs: string[] = [];
  for (const q of o.questions) {
    const s = trondethiQuestion(q);
    if (s) qs.push(s);
    else skipped.push(q.id);
  }
  const h = escHeader(o.header);
  const keys = [
    `seed=${o.seed ?? 2026}`,
    `hien-dapan=${o.showAnswers ? "true" : "false"}`,
    `hien-loigiai=${o.showSolutions ? "true" : "false"}`,
    `tron-y=${o.shuffleItems ? "true" : "false"}`,
  ];
  const header = String.raw`\tieudede{\noindent\begin{tabularx}{\linewidth}{@{}>{\centering\arraybackslash}p{0.38\linewidth}>{\centering\arraybackslash}X@{}}
\textbf{${h.school ?? ""}}${h.department ? `\\newline \\textbf{${h.department}}` : ""} & \textbf{${h.title}}${h.subject ? `\\newline \\textbf{Môn: ${h.subject}${h.grade ? ` -- Lớp ${h.grade}` : ""}}` : ""}${h.duration ? `\\newline \\textit{Thời gian làm bài: ${h.duration}}` : ""}\\
\end{tabularx}\par\medskip\noindent Họ và tên: \dotfill\ Số báo danh: \makebox[3cm]{\dotfill}\hfill\fbox{\textbf{Mã đề \madeHienTai}}\par\medskip}`;
  const body = o.versionCodes.length
    ? [...o.versionCodes.map((c) => `\\dethi{${c}}`), ...(o.answerKeys ? ["\\tatcadapan"] : [])]
    : ["\\inngoaichuong"];
  const tex = [
    "\\documentclass[12pt,a4paper]{article}",
    "\\usepackage[a4paper,top=1.5cm,bottom=1.8cm,left=1.8cm,right=1.5cm]{geometry}",
    "\\usepackage{fontspec}",
    "\\usepackage{amsmath,amssymb,mathtools,tabularx}",
    "\\usepackage{tikz}",
    "\\usetikzlibrary{calc,arrows.meta,patterns,angles,quotes,intersections}",
    "\\usepackage{pgfplots}",
    "\\pgfplotsset{compat=1.18}",
    "\\usepackage{trondethi}",
    "\\setlength{\\parindent}{0pt}",
    `\\cauhinhtron{${keys.join(", ")}}`,
    header,
    "\\begin{document}",
    "",
    qs.join("\n\n"),
    "",
    ...body,
    "\\end{document}",
    "",
  ].join("\n");
  return { tex, skipped };
}
