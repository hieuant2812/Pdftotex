/**
 * Bảng biến thiên và bảng xét dấu: dữ liệu có cấu trúc → mã TikZ thuần (không cần gói tkz-tab),
 * kèm bộ kiểm tra: dấu đạo hàm khớp chiều mũi tên, giá trị tăng/giảm đúng, "||" khớp điểm không xác định.
 * Số liệu do SymPy tính (tools/mathcheck/check.py, task function/sign); giáo viên có thể sửa tay rồi kiểm tra lại.
 */

export type Mark = "" | "0" | "||";
export type Sign = "+" | "-";
export type VarCell =
  | { kind: "end" | "point"; value: string }
  | { kind: "bar"; left?: string; right?: string };

export interface VariationTable {
  kind: "variation";
  xs: string[];
  derivLabel: string;
  marks: Mark[];
  signs: Sign[];
  funcLabel: string;
  cells: VarCell[];
}
export interface SignTable {
  kind: "sign";
  xs: string[];
  rows: { label: string; at: Mark[]; between: Sign[] }[];
}
export type TableSpec = VariationTable | SignTable;

export interface TableIssue {
  severity: "error" | "warning";
  message: string;
}

/** Giá trị số của nhãn LaTeX đơn giản (−∞, +∞, số nguyên/thập phân, phân số \frac{a}{b}); null nếu không đọc được. */
export function texNumber(s: string | undefined): number | null {
  if (s == null) return null;
  const t = s.replace(/\s|\$/g, "").replace(/\\dfrac|\\tfrac/g, "\\frac").replace(/\\left|\\right/g, "");
  if (/^\+?\\infty$/.test(t)) return Infinity;
  if (t === "-\\infty") return -Infinity;
  const fr = /^(-?)\\frac\{(-?\d+(?:[.,]\d+)?)\}\{(\d+(?:[.,]\d+)?)\}$/.exec(t);
  if (fr) return (fr[1] ? -1 : 1) * (Number(fr[2].replace(",", ".")) / Number(fr[3].replace(",", ".")));
  const m = /^-?\d+(?:[.,]\d+)?$/.exec(t);
  return m ? Number(t.replace(",", ".")) : null;
}

type Pos = "top" | "bottom" | "mid";
/** Vị trí giá trị ở hai phía của mỗi cột, suy ra từ dấu đạo hàm. */
function positions(t: VariationTable): { left: Pos | null; right: Pos | null }[] {
  return t.xs.map((_, i) => {
    const before = i > 0 ? t.signs[i - 1] : null; // khoảng kết thúc tại cột i
    const after = i < t.signs.length ? t.signs[i] : null; // khoảng bắt đầu tại cột i
    const left: Pos | null = before === "+" ? "top" : before === "-" ? "bottom" : null;
    const right: Pos | null = after === "+" ? "bottom" : after === "-" ? "top" : null;
    return { left, right };
  });
}

export function validateTable(t: TableSpec): TableIssue[] {
  const issues: TableIssue[] = [];
  const n = t.xs.length;
  if (n < 2) return [{ severity: "error", message: "Bảng cần ít nhất 2 giá trị x" }];
  if (n > 13) issues.push({ severity: "error", message: "Bảng quá rộng (trên 13 cột)" });
  const xn = t.xs.map(texNumber);
  for (let i = 0; i + 1 < n; i++) {
    if (xn[i] !== null && xn[i + 1] !== null && !(xn[i]! < xn[i + 1]!)) issues.push({ severity: "error", message: `Giá trị x chưa tăng dần: ${t.xs[i]} rồi ${t.xs[i + 1]}` });
  }
  const checkRow = (label: string, at: Mark[], between: Sign[]) => {
    if (at.length !== n) issues.push({ severity: "error", message: `Hàng ${label}: cần ${n} ô tại các giá trị x, có ${at.length}` });
    if (between.length !== n - 1) issues.push({ severity: "error", message: `Hàng ${label}: cần ${n - 1} dấu giữa các cột, có ${between.length}` });
    for (const s of between) if (s !== "+" && s !== "-") issues.push({ severity: "error", message: `Hàng ${label}: dấu "${s}" không hợp lệ` });
  };
  if (t.kind === "sign") {
    if (!t.rows.length) issues.push({ severity: "error", message: "Bảng xét dấu chưa có hàng nào" });
    for (const r of t.rows) checkRow(r.label, r.at, r.between);
    if (t.rows.length > 1) {
      // hàng cuối là tích/thương các hàng trên: dấu phải khớp quy tắc nhân dấu
      const last = t.rows[t.rows.length - 1];
      for (let j = 0; j < n - 1; j++) {
        const neg = t.rows.slice(0, -1).filter((r) => r.between[j] === "-").length;
        const expect: Sign = neg % 2 ? "-" : "+";
        if (last.between[j] && last.between[j] !== expect) {
          issues.push({ severity: "warning", message: `Khoảng thứ ${j + 1}: dấu hàng cuối (${last.between[j]}) khác tích dấu các hàng trên (${expect}); kiểm tra hệ số âm` });
        }
      }
    }
    return issues;
  }
  checkRow(t.derivLabel, t.marks, t.signs);
  if (t.cells.length !== n) issues.push({ severity: "error", message: `Hàng ${t.funcLabel}: cần ${n} ô, có ${t.cells.length}` });
  if (issues.some((i) => i.severity === "error")) return issues;
  const pos = positions(t);
  for (let i = 0; i < n; i++) {
    const c = t.cells[i];
    if (c.kind === "bar" && t.marks[i] !== "||") issues.push({ severity: "error", message: `Tại x = ${t.xs[i]} hàm không xác định nhưng hàng ${t.derivLabel} không có "||"` });
    if (c.kind === "point" && t.marks[i] === "0" && pos[i].left && pos[i].right && pos[i].left !== pos[i].right) {
      issues.push({ severity: "warning", message: `Tại x = ${t.xs[i]} đạo hàm bằng 0 nhưng không đổi dấu: không phải cực trị` });
    }
  }
  // Giá trị phải tăng khi dấu +, giảm khi dấu −
  const sideValue = (i: number, side: "left" | "right"): number | null => {
    const c = t.cells[i];
    if (c.kind === "bar") return texNumber(side === "left" ? c.left : c.right);
    return texNumber(c.value);
  };
  for (let j = 0; j < n - 1; j++) {
    const a = sideValue(j, "right"), b = sideValue(j + 1, "left");
    if (a === null || b === null) continue;
    const ok = t.signs[j] === "+" ? a < b : a > b;
    if (!ok) issues.push({ severity: "error", message: `Trên khoảng (${t.xs[j]}; ${t.xs[j + 1]}) đạo hàm mang dấu ${t.signs[j]} nhưng giá trị đi từ ${fmt(a)} đến ${fmt(b)}` });
  }
  for (let i = 0; i < n; i++) {
    const c = t.cells[i];
    if (c.kind === "bar") {
      if (i > 0 && c.left === undefined) issues.push({ severity: "warning", message: `Tại x = ${t.xs[i]} thiếu giới hạn bên trái` });
      if (i < n - 1 && c.right === undefined) issues.push({ severity: "warning", message: `Tại x = ${t.xs[i]} thiếu giới hạn bên phải` });
    }
  }
  return issues;
}
const fmt = (x: number) => (x === Infinity ? "+∞" : x === -Infinity ? "−∞" : String(x));

const r2 = (x: number) => String(Math.round(x * 100) / 100);

export function tableToTikz(t: TableSpec): string {
  const n = t.xs.length;
  const Lw = 2;
  const step = Math.max(1.8, Math.min(2.6, 11 / Math.max(1, n - 1)));
  const W = Lw + 1.2 + step * (n - 1);
  const X = (i: number) => Lw + 0.6 + step * i;
  const rowH = 0.8;
  const rows: { label: string; h: number }[] = [{ label: "x", h: rowH }];
  if (t.kind === "sign") for (const r of t.rows) rows.push({ label: r.label, h: rowH });
  else {
    rows.push({ label: t.derivLabel, h: rowH });
    rows.push({ label: t.funcLabel, h: 2.4 });
  }
  const H = rows.reduce((s, r) => s + r.h, 0);
  const L: string[] = [];
  L.push("\\begin{tikzpicture}[>=stealth,font=\\small,line join=round]");
  L.push(`  \\draw (0,0) rectangle (${r2(W)},${r2(-H)});`);
  L.push(`  \\draw (${Lw},0)--(${Lw},${r2(-H)});`);
  let y = 0;
  const tops: number[] = [];
  rows.forEach((r, k) => {
    tops.push(y);
    L.push(`  \\node at (${Lw / 2},${r2(y - r.h / 2)}) {$${r.label}$};`);
    y -= r.h;
    if (k < rows.length - 1) L.push(`  \\draw (0,${r2(y)})--(${r2(W)},${r2(y)});`);
  });
  t.xs.forEach((x, i) => L.push(`  \\node at (${r2(X(i))},${r2(-rowH / 2)}) {$${x}$};`));
  const dbl = (i: number, y0: number, y1: number) => {
    L.push(`  \\draw (${r2(X(i) - 0.04)},${r2(y0)})--(${r2(X(i) - 0.04)},${r2(y1)}) (${r2(X(i) + 0.04)},${r2(y0)})--(${r2(X(i) + 0.04)},${r2(y1)});`);
  };
  const signRow = (k: number, at: Mark[], between: Sign[]) => {
    const top = tops[k], mid = top - rowH / 2;
    at.forEach((m, i) => {
      if (m === "0") L.push(`  \\node at (${r2(X(i))},${r2(mid)}) {$0$};`);
      else if (m === "||") dbl(i, top, top - rowH);
    });
    between.forEach((s, j) => L.push(`  \\node at (${r2((X(j) + X(j + 1)) / 2)},${r2(mid)}) {$${s}$};`));
  };
  if (t.kind === "sign") {
    t.rows.forEach((r, k) => signRow(k + 1, r.at, r.between));
  } else {
    signRow(1, t.marks, t.signs);
    const top = tops[2], vh = rows[2].h;
    const Y = { top: top - 0.35, bottom: top - vh + 0.35, mid: top - vh / 2 };
    const pos = positions(t);
    const leftName: string[] = [], rightName: string[] = [];
    t.cells.forEach((c, i) => {
      const lp = pos[i].left ?? pos[i].right ?? "mid";
      const rp = pos[i].right ?? pos[i].left ?? "mid";
      if (c.kind === "bar") {
        dbl(i, top, top - vh);
        if (c.left !== undefined && i > 0) {
          L.push(`  \\node[anchor=east,inner sep=2pt] (L${i}) at (${r2(X(i) - 0.06)},${r2(Y[lp])}) {$${c.left}$};`);
          leftName[i] = `L${i}`;
        }
        if (c.right !== undefined && i < n - 1) {
          L.push(`  \\node[anchor=west,inner sep=2pt] (R${i}) at (${r2(X(i) + 0.06)},${r2(Y[rp])}) {$${c.right}$};`);
          rightName[i] = `R${i}`;
        }
      } else {
        const p = lp === rp ? lp : "mid";
        L.push(`  \\node (V${i}) at (${r2(X(i))},${r2(Y[p])}) {$${c.value}$};`);
        leftName[i] = rightName[i] = `V${i}`;
      }
    });
    for (let j = 0; j < n - 1; j++) {
      if (rightName[j] && leftName[j + 1]) L.push(`  \\draw[->,shorten >=2pt,shorten <=2pt] (${rightName[j]})--(${leftName[j + 1]});`);
    }
  }
  L.push("\\end{tikzpicture}");
  return L.join("\n");
}

// --------------------------------------------------------------------- từ kết quả phân tích SymPy
export interface FunctionAnalysis {
  expr: string;
  derivative: string;
  domain: string;
  cols: { x: string; xn: number; kind: "end" | "point" | "bar"; value?: string; dmark?: Mark; left?: string; right?: string }[];
  signs: Sign[];
  asymptotes: { vertical: string[]; verticaln: number[]; horizontal: { y: string; yn: number }[]; oblique: { k: string; b: string; kn: number; bn: number; latex: string }[] };
  pgf: string;
  special: { x: string; y: string; xn: number; yn: number; kind: "cuc_tri" | "giao_Oy" | "giao_Ox" }[];
}
export interface SignAnalysis {
  expr: string;
  cols: { x: string; xn: number }[];
  rows: { label: string; at: Mark[]; between: Sign[] }[];
}

export function variationFromAnalysis(a: FunctionAnalysis, labels = { deriv: "y'", func: "y" }): VariationTable {
  return {
    kind: "variation",
    xs: a.cols.map((c) => c.x),
    derivLabel: labels.deriv,
    funcLabel: labels.func,
    marks: a.cols.map((c) => (c.kind === "bar" ? "||" : c.kind === "point" ? (c.dmark ?? "") : "")),
    signs: a.signs,
    cells: a.cols.map((c) => (c.kind === "bar" ? { kind: "bar" as const, left: c.left, right: c.right } : { kind: c.kind, value: c.value ?? "" })),
  };
}
export function signFromAnalysis(a: SignAnalysis, label = "f(x)"): SignTable {
  return { kind: "sign", xs: a.cols.map((c) => c.x), rows: a.rows.map((r, i) => (i === a.rows.length - 1 ? { ...r, label } : r)) };
}
