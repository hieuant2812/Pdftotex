/**
 * Loại hình của TikZ Studio, dữ liệu đầu vào (spec) và các bước kiểm tra hình dùng chung cho server và trình duyệt.
 */
import { z } from "zod";
import { type EdgeResult, type GeometryResult, coordName } from "./geometry";
import { revolutionSchema } from "./revolution";

export const FIGURE_TYPES = ["geometry", "variation", "variation_manual", "sign", "sign_manual", "graph", "chart", "revolution"] as const;
export type FigureType = (typeof FIGURE_TYPES)[number];

const markSchema = z.enum(["", "0", "||"]);
const signSchema = z.enum(["+", "-"]);
const texStr = z.string().max(200);
const exprStr = z.string().trim().min(1, "Chưa nhập biểu thức").max(300);

export const figureSpecSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("geometry"), model: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal("variation"), expr: exprStr, xmin: z.string().max(40).optional(), xmax: z.string().max(40).optional(), derivLabel: texStr.optional(), funcLabel: texStr.optional() }),
  z.object({
    type: z.literal("variation_manual"),
    table: z.object({
      kind: z.literal("variation"), xs: z.array(texStr).min(2).max(13), derivLabel: texStr, funcLabel: texStr, marks: z.array(markSchema), signs: z.array(signSchema),
      cells: z.array(z.union([z.object({ kind: z.enum(["end", "point"]), value: texStr }), z.object({ kind: z.literal("bar"), left: texStr.optional(), right: texStr.optional() })])),
    }),
  }),
  z.object({ type: z.literal("sign"), expr: exprStr, factors: z.boolean().optional(), label: texStr.optional() }),
  z.object({
    type: z.literal("sign_manual"),
    table: z.object({ kind: z.literal("sign"), xs: z.array(texStr).min(2).max(13), rows: z.array(z.object({ label: texStr, at: z.array(markSchema), between: z.array(signSchema) })).min(1).max(6) }),
  }),
  z.object({
    type: z.literal("graph"), expr: exprStr, xmin: z.number().optional(), xmax: z.number().optional(), ymin: z.number().optional(), ymax: z.number().optional(),
    showAsymptotes: z.boolean().optional(), showSpecial: z.boolean().optional(),
  }),
  z.object({ type: z.literal("revolution"), solid: revolutionSchema }),
  z.object({
    type: z.literal("chart"),
    chart: z.object({ kind: z.enum(["bar", "histogram", "line"]), labels: z.array(z.string().max(30)).max(30), values: z.array(z.number()).max(30), xlabel: z.string().max(60).optional(), ylabel: z.string().max(60).optional() }),
  }),
]);
export type FigureSpec = z.infer<typeof figureSpecSchema>;

export const FIGURE_KIND_OF: Record<FigureType, string> = {
  geometry: "solid_geometry", variation: "variation_table", variation_manual: "variation_table", sign: "sign_table", sign_manual: "sign_table",
  graph: "function_graph", chart: "chart", revolution: "solid_geometry",
};

export interface FigureCheck {
  id: string;
  label: string;
  status: "passed" | "failed" | "warning" | "info";
  message: string;
}

/**
 * Đối chiếu mã TikZ (có thể đã được giáo viên sửa tay) với kết quả tính của mô hình:
 * mỗi cạnh tính được phải có lệnh \draw nối đúng hai điểm, nét đứt ⇔ cạnh khuất.
 */
export function auditTikzEdges(code: string, edges: EdgeResult[]): FigureCheck[] {
  const draws: { a: string; b: string; dashed: boolean }[] = [];
  const re = /\\draw(?:\[([^\]]*)\])?\s*((?:\([^()]*\)\s*--\s*)+\([^()]*\))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const dashed = /dash/.test(m[1] ?? "");
    const pts = [...m[2].matchAll(/\(([^()]*)\)/g)].map((x) => x[1].trim());
    for (let i = 0; i + 1 < pts.length; i++) draws.push({ a: pts[i], b: pts[i + 1], dashed });
  }
  const checks: FigureCheck[] = [];
  const missing: string[] = [];
  const wrong: string[] = [];
  for (const e of edges) {
    if (e.pieces.length !== 1) continue; // đoạn bị chia (một phần khuất): vẽ theo tọa độ số, không đối chiếu theo tên
    const a = coordName(e.from), b = coordName(e.to);
    const found = draws.filter((d) => (d.a === a && d.b === b) || (d.a === b && d.b === a));
    if (!found.length) missing.push(`${e.from}${e.to}`);
    else if (found.some((d) => d.dashed === e.pieces[0].visible)) wrong.push(`${e.from}${e.to} phải là ${e.pieces[0].visible ? "nét liền" : "nét đứt"}`);
  }
  checks.push(missing.length
    ? { id: "edges_present", label: "Đủ cạnh so với mô hình", status: "failed", message: `Thiếu: ${missing.join(", ")}` }
    : { id: "edges_present", label: "Đủ cạnh so với mô hình", status: "passed", message: `${edges.filter((e) => e.pieces.length === 1).length} cạnh có trong mã` });
  checks.push(wrong.length
    ? { id: "edges_style", label: "Nét thấy/khuất khớp tính toán", status: "failed", message: wrong.join("; ") }
    : { id: "edges_style", label: "Nét thấy/khuất khớp tính toán", status: "passed", message: `${edges.filter((e) => !e.visible).length} cạnh/đoạn khuất vẽ nét đứt` });
  return checks;
}

/** Các bước kiểm tra từ kết quả mô hình hình học (trước khi biên dịch). */
export function geometryChecks(r: GeometryResult): FigureCheck[] {
  const out: FigureCheck[] = [];
  const errs = r.issues.filter((i) => i.severity === "error");
  out.push(errs.length
    ? { id: "points", label: "Mọi điểm được định nghĩa, tọa độ hữu hạn", status: "failed", message: errs.map((e) => e.message).join("; ") }
    : { id: "points", label: "Mọi điểm được định nghĩa, tọa độ hữu hạn", status: "passed", message: `${Object.keys(r.points).length} điểm` });
  const dup = r.issues.filter((i) => /trùng/.test(i.message));
  out.push(dup.length
    ? { id: "labels", label: "Nhãn không trùng, không chồng nhau", status: "warning", message: dup.map((d) => d.message).join("; ") }
    : { id: "labels", label: "Nhãn không trùng, không chồng nhau", status: "passed", message: "" });
  const size = r.issues.filter((i) => /khổ trang|quá nhỏ/.test(i.message));
  out.push(size.length
    ? { id: "frame", label: "Hình nằm trong khung", status: "warning", message: size.map((d) => d.message).join("; ") }
    : { id: "frame", label: "Hình nằm trong khung", status: "passed", message: `${(r.bbox.maxX - r.bbox.minX).toFixed(1)} × ${(r.bbox.maxY - r.bbox.minY).toFixed(1)} đơn vị` });
  const hidden = r.edges.filter((e) => e.visible !== true);
  out.push({
    id: "visibility", label: "Nét thấy/khuất do tính toán", status: r.needsTeacher ? "warning" : "passed",
    message: (r.needsTeacher ? "Có trường hợp suy biến, giáo viên kiểm tra lại. " : "")
      + (hidden.length ? `Khuất: ${hidden.map((e) => `${e.from}${e.to}${e.visible === "mixed" ? " (một phần)" : ""}`).join(", ")}` : "Không có cạnh khuất"),
  });
  for (const i of r.issues.filter((x) => x.severity !== "error" && !/trùng|khổ trang|quá nhỏ/.test(x.message))) {
    out.push({ id: "note", label: "Ghi chú", status: i.severity === "warning" ? "warning" : "info", message: i.message });
  }
  return out;
}
