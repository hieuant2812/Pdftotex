/**
 * Đồ thị hàm số (PGFPlots) từ kết quả phân tích SymPy và biểu đồ thống kê từ bảng số liệu.
 * Không vẽ đường cong trang trí: biểu thức vẽ là đúng hàm đã phân tích, tiệm cận và điểm đặc biệt do SymPy tính.
 */
import type { FunctionAnalysis } from "./tables";

export interface GraphOptions {
  xmin?: number;
  xmax?: number;
  ymin?: number;
  ymax?: number;
  showAsymptotes?: boolean;
  showSpecial?: boolean;
  label?: string;
}

const r3 = (x: number) => String(Math.round(x * 1000) / 1000);
const FINITE = (x: number) => Math.abs(x) < 1e300;

export function suggestWindow(a: FunctionAnalysis): Required<Pick<GraphOptions, "xmin" | "xmax" | "ymin" | "ymax">> {
  const vx = a.asymptotes.verticaln.filter(FINITE);
  const hy = a.asymptotes.horizontal.map((h) => h.yn).filter(FINITE);
  const xsF = [...a.cols.map((c) => c.xn), ...a.special.map((s) => s.xn)].filter(FINITE);
  const ysF = a.special.map((s) => s.yn).filter((y) => Number.isFinite(y) && FINITE(y));
  const first = a.cols[0], last = a.cols[a.cols.length - 1];
  // khung chứa mọi điểm đặc biệt, rộng thêm 2 đơn vị; tiệm cận đứng/ngang có thêm 4 đơn vị mỗi phía để thấy rõ hai nhánh
  let xmin = Math.min(...xsF, ...vx.map((v) => v - 4), 0) - 2;
  let xmax = Math.max(...xsF, ...vx.map((v) => v + 4), 0) + 2;
  if (first.kind !== "end") xmin = first.xn - 1;
  if (last.kind !== "end") xmax = last.xn + 1;
  let ymin = Math.min(...ysF, ...hy.map((h) => h - 4), 0) - 2;
  let ymax = Math.max(...ysF, ...hy.map((h) => h + 4), 0) + 2;
  xmin = Math.max(-12, Math.floor(xmin));
  xmax = Math.min(12, Math.ceil(xmax));
  ymin = Math.max(-12, Math.floor(ymin));
  ymax = Math.min(12, Math.ceil(ymax));
  return { xmin, xmax, ymin, ymax };
}

/** Các khoảng vẽ: tách tại tiệm cận đứng và biên miền xác định để không nối qua chỗ gián đoạn. */
function pieces(a: FunctionAnalysis, xmin: number, xmax: number): [number, number][] {
  const cuts = a.cols.filter((c) => c.kind === "bar" && FINITE(c.xn)).map((c) => c.xn);
  const first = a.cols[0], last = a.cols[a.cols.length - 1];
  const lo = first.kind === "end" ? xmin : Math.max(xmin, first.xn);
  const hi = last.kind === "end" ? xmax : Math.min(xmax, last.xn);
  const bounds = [lo, ...cuts.filter((c) => c > lo && c < hi), hi];
  const out: [number, number][] = [];
  const gap = (xmax - xmin) / 2000;
  for (let i = 0; i + 1 < bounds.length; i++) {
    const a0 = bounds[i] + (cuts.includes(bounds[i]) || (i === 0 && first.kind === "bar") ? gap : 0);
    const b0 = bounds[i + 1] - (cuts.includes(bounds[i + 1]) || (i + 1 === bounds.length - 1 && last.kind === "bar") ? gap : 0);
    if (b0 > a0) out.push([a0, b0]);
  }
  return out;
}

export function graphToTikz(a: FunctionAnalysis, opts: GraphOptions = {}): string {
  const w = { ...suggestWindow(a), ...Object.fromEntries(Object.entries(opts).filter(([k, v]) => ["xmin", "xmax", "ymin", "ymax"].includes(k) && typeof v === "number")) } as Required<Pick<GraphOptions, "xmin" | "xmax" | "ymin" | "ymax">>;
  const expr = a.pgf.replace(/\(\\x\)/g, "(x)");
  const L: string[] = [];
  const pad = (w.ymax - w.ymin) * 0.5;
  L.push("\\begin{tikzpicture}[>=stealth,font=\\footnotesize]");
  L.push("\\begin{axis}[");
  L.push("  axis lines=middle, axis line style={->}, xlabel={$x$}, ylabel={$y$},");
  L.push("  xlabel style={anchor=north west}, ylabel style={anchor=south east},");
  L.push(`  xmin=${r3(w.xmin)}, xmax=${r3(w.xmax)}, ymin=${r3(w.ymin)}, ymax=${r3(w.ymax)},`);
  L.push("  width=8cm, height=7cm, axis equal image=false, clip=true,");
  L.push(`  samples=301, trig format plots=rad, restrict y to domain=${r3(w.ymin - pad)}:${r3(w.ymax + pad)}, unbounded coords=jump,`);
  L.push("  xtick=\\empty, ytick=\\empty");
  L.push("]");
  L.push("\\node[below left] at (axis cs:0,0) {$O$};");
  for (const [p, q] of pieces(a, w.xmin, w.xmax)) L.push(`\\addplot[line width=.9pt,domain=${r3(p)}:${r3(q)}] {${expr}};`);
  if (opts.showAsymptotes !== false) {
    for (const v of a.asymptotes.verticaln.filter(FINITE)) L.push(`\\draw[dashed] (axis cs:${r3(v)},${r3(w.ymin)})--(axis cs:${r3(v)},${r3(w.ymax)});`);
    for (const h of a.asymptotes.horizontal) L.push(`\\draw[dashed] (axis cs:${r3(w.xmin)},${r3(h.yn)})--(axis cs:${r3(w.xmax)},${r3(h.yn)});`);
    for (const o of a.asymptotes.oblique) L.push(`\\addplot[dashed,domain=${r3(w.xmin)}:${r3(w.xmax)}] {${r3(o.kn)}*x+(${r3(o.bn)})};`);
  }
  if (opts.showSpecial !== false) {
    const pts = a.special.filter((s) => FINITE(s.xn) && FINITE(s.yn) && s.xn >= w.xmin && s.xn <= w.xmax && s.yn >= w.ymin && s.yn <= w.ymax);
    const seen = new Set<string>();
    for (const s of pts) {
      const k = `${r3(s.xn)},${r3(s.yn)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      L.push(`\\fill (axis cs:${r3(s.xn)},${r3(s.yn)}) circle (1.3pt);`);
      if (s.kind === "cuc_tri") {
        if (Math.abs(s.xn) > 1e-9) {
          L.push(`\\draw[dotted] (axis cs:${r3(s.xn)},0)--(axis cs:${r3(s.xn)},${r3(s.yn)})--(axis cs:0,${r3(s.yn)});`);
          L.push(`\\node[${s.yn >= 0 ? "below" : "above"}] at (axis cs:${r3(s.xn)},0) {$${s.x}$};`);
        }
        if (Math.abs(s.yn) > 1e-9) L.push(`\\node[${s.xn >= 0 ? "left" : "right"}] at (axis cs:0,${r3(s.yn)}) {$${s.y}$};`);
      }
    }
  }
  if (opts.label) L.push(`\\node[above right] at (axis cs:${r3(w.xmax * 0.55)},${r3(w.ymax * 0.8)}) {${opts.label}};`);
  L.push("\\end{axis}");
  L.push("\\end{tikzpicture}");
  return L.join("\n");
}

// --------------------------------------------------------------------- biểu đồ thống kê
export interface ChartSpec {
  kind: "bar" | "histogram" | "line";
  /** bar/line: nhãn từng cột; histogram: biên các nhóm [a0; a1), [a1; a2)... (n+1 số). */
  labels: string[];
  values: number[];
  xlabel?: string;
  ylabel?: string;
}

export function validateChart(c: ChartSpec): string[] {
  const errs: string[] = [];
  if (!c.values.length) errs.push("Chưa có số liệu");
  if (c.values.some((v) => !Number.isFinite(v))) errs.push("Số liệu phải là số");
  if (c.kind === "histogram") {
    const b = c.labels.map(Number);
    if (b.length !== c.values.length + 1) errs.push(`Biểu đồ tần số ghép nhóm cần ${c.values.length + 1} biên nhóm, có ${b.length}`);
    if (b.some((x) => !Number.isFinite(x))) errs.push("Biên nhóm phải là số");
    for (let i = 0; i + 1 < b.length; i++) if (!(b[i] < b[i + 1])) errs.push(`Biên nhóm chưa tăng dần tại ${b[i]}`);
  } else if (c.labels.length !== c.values.length) errs.push(`Có ${c.labels.length} nhãn nhưng ${c.values.length} số liệu`);
  if (c.labels.some((l) => /[{}\\%#&$,]/.test(l))) errs.push("Nhãn không được chứa dấu phẩy hoặc ký tự đặc biệt { } \\ % # & $");
  return errs;
}

export function chartToTikz(c: ChartSpec): string {
  const ymax = Math.max(...c.values, 1);
  const top = Math.ceil(ymax * 1.15);
  const L: string[] = [];
  L.push("\\begin{tikzpicture}[font=\\footnotesize]");
  L.push("\\begin{axis}[");
  L.push(`  width=9cm, height=6cm, ymin=0, ymax=${top}, axis lines*=left, ymajorgrids, grid style={dotted},`);
  if (c.xlabel) L.push(`  xlabel={${c.xlabel}},`);
  if (c.ylabel) L.push(`  ylabel={${c.ylabel}},`);
  if (c.kind === "histogram") {
    L.push(`  ybar interval, xtick={${c.labels.join(",")}}, xticklabel={$\\pgfmathprintnumber{\\tick}$}, nodes near coords={},`);
    L.push("]");
    // ybar interval cần thêm một điểm cuối
    const pts = c.values.map((v, i) => `(${c.labels[i]},${v})`).join(" ") + ` (${c.labels[c.labels.length - 1]},0)`;
    L.push(`\\addplot[fill=gray!30,draw=black] coordinates {${pts}};`);
    L.push(...c.values.map((v, i) => `\\node[above] at (axis cs:${(Number(c.labels[i]) + Number(c.labels[i + 1])) / 2},${v}) {${v}};`));
  } else {
    L.push(`  symbolic x coords={${c.labels.join(",")}}, xtick=data,${c.kind === "bar" ? " ybar, bar width=16pt, enlarge x limits=0.15," : " enlarge x limits=0.1,"} nodes near coords,`);
    L.push("]");
    const pts = c.values.map((v, i) => `(${c.labels[i]},${v})`).join(" ");
    L.push(c.kind === "bar" ? `\\addplot[fill=gray!30,draw=black] coordinates {${pts}};` : `\\addplot[mark=*,thick] coordinates {${pts}};`);
  }
  L.push("\\end{axis}");
  L.push("\\end{tikzpicture}");
  return L.join("\n");
}
