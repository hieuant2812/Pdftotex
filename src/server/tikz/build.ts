import { type FigureCheck, type FigureSpec, auditTikzEdges, geometryChecks } from "@/lib/tikz/figure";
import { type GeometryResult, type GeometrySpec, computeGeometry } from "@/lib/tikz/geometry";
import { chartToTikz, graphToTikz, validateChart } from "@/lib/tikz/plots";
import {
  type FunctionAnalysis, type SignAnalysis, type TableSpec, signFromAnalysis, tableToTikz, validateTable, variationFromAnalysis,
} from "@/lib/tikz/tables";
import { revolutionToTikz } from "@/lib/tikz/revolution";
import { runAnalysis } from "../math/check";
import { type CompileResult, compileTikz } from "./compile";

export interface BuildResult {
  ok: boolean;
  figureKind: string;
  tikz: string;
  checks: FigureCheck[];
  geometry?: Pick<GeometryResult, "edges" | "issues" | "needsTeacher" | "points">;
  table?: TableSpec;
  analysis?: FunctionAnalysis | SignAnalysis;
}

const fail = (figureKind: string, message: string): BuildResult => ({
  ok: false, figureKind, tikz: "", checks: [{ id: "build", label: "Dựng hình", status: "failed", message }],
});

/** Dựng mã TikZ từ dữ liệu đầu vào. Số liệu bảng/đồ thị do SymPy tính; nét thấy/khuất do bộ máy hình học tính. */
export async function buildFigure(spec: FigureSpec): Promise<BuildResult> {
  switch (spec.type) {
    case "geometry": {
      const model = spec.model as unknown as GeometrySpec;
      const r = computeGeometry(model);
      const kind = model.kind === "plane" ? "plane_geometry" : "solid_geometry";
      if (!r.tikz) return { ...fail(kind, r.issues.map((i) => i.message).join("; ")), checks: geometryChecks(r) };
      return { ok: r.ok, figureKind: kind, tikz: r.tikz, checks: geometryChecks(r), geometry: { edges: r.edges, issues: r.issues, needsTeacher: r.needsTeacher, points: r.points } };
    }
    case "variation": {
      const a = await runAnalysis<FunctionAnalysis>({ task: "function", expr: spec.expr, xmin: spec.xmin, xmax: spec.xmax });
      if (!a.ok) return fail("variation_table", a.message);
      const t = variationFromAnalysis(a.result, { deriv: spec.derivLabel || "y'", func: spec.funcLabel || "y" });
      return tableResult("variation_table", t, a.result, `SymPy: $y'=${a.result.derivative}$, tập xác định $${a.result.domain}$`);
    }
    case "revolution": {
      const r = revolutionToTikz(spec.solid);
      if (!r.ok) return fail("solid_geometry", r.issues.join("; "));
      const name = { cone: "Hình nón", cylinder: "Hình trụ", frustum: "Hình nón cụt", sphere: "Mặt cầu" }[spec.solid.solid];
      return {
        ok: true, figureKind: "solid_geometry", tikz: r.tikz,
        checks: [
          { id: "revolution", label: "Nét thấy/khuất của đáy", status: "passed", message: r.tangency ? `${name}: đường sinh biên tiếp xúc elip đáy tại (±${Math.abs(r.tangency[0].x).toFixed(3)}; ${r.tangency[0].y.toFixed(3)}), cung sau nét đứt` : `${name}: nửa elip sau nét đứt, nửa trước nét liền` },
          ...r.issues.map((m) => ({ id: "note", label: "Lưu ý", status: "warning" as const, message: m })),
        ],
      };
    }
    case "variation_manual":
      return tableResult("variation_table", spec.table, undefined, "Bảng nhập tay: đã kiểm tra dấu và chiều biến thiên");
    case "sign": {
      const a = await runAnalysis<SignAnalysis>({ task: "sign", expr: spec.expr, factors: spec.factors });
      if (!a.ok) return fail("sign_table", a.message);
      return tableResult("sign_table", signFromAnalysis(a.result, spec.label || "f(x)"), a.result, `SymPy: nghiệm và điểm không xác định của $${a.result.expr}$`);
    }
    case "sign_manual":
      return tableResult("sign_table", spec.table, undefined, "Bảng nhập tay");
    case "graph": {
      const a = await runAnalysis<FunctionAnalysis>({
        task: "function", expr: spec.expr,
        xmin: spec.xmin !== undefined ? String(spec.xmin) : undefined, xmax: spec.xmax !== undefined ? String(spec.xmax) : undefined,
      });
      if (!a.ok) return fail("function_graph", a.message);
      const tikz = graphToTikz(a.result, spec);
      const as = a.result.asymptotes;
      return {
        ok: true, figureKind: "function_graph", tikz, analysis: a.result,
        checks: [
          { id: "math", label: "Điểm đặc biệt, tiệm cận do SymPy tính", status: "passed",
            message: [
              `${a.result.special.filter((s) => s.kind === "cuc_tri").length} điểm cực trị`,
              as.vertical.length ? `tiệm cận đứng x = ${as.vertical.join(", ")}` : "",
              as.horizontal.length ? `tiệm cận ngang y = ${as.horizontal.map((h) => h.y).join(", ")}` : "",
              as.oblique.length ? `tiệm cận xiên y = ${as.oblique.map((o) => o.latex).join(", ")}` : "",
            ].filter(Boolean).join("; ") },
        ],
      };
    }
    case "chart": {
      const errs = validateChart(spec.chart);
      if (errs.length) return fail("chart", errs.join("; "));
      return { ok: true, figureKind: "chart", tikz: chartToTikz(spec.chart), checks: [{ id: "data", label: "Số liệu hợp lệ", status: "passed", message: `${spec.chart.values.length} giá trị` }] };
    }
  }
}

function tableResult(kind: string, t: TableSpec, analysis: FunctionAnalysis | SignAnalysis | undefined, note: string): BuildResult {
  const issues = validateTable(t);
  const errs = issues.filter((i) => i.severity === "error");
  const checks: FigureCheck[] = [
    errs.length
      ? { id: "table", label: t.kind === "variation" ? "Dấu đạo hàm khớp chiều mũi tên, giá trị" : "Dấu các hàng hợp lệ", status: "failed", message: errs.map((e) => e.message).join("; ") }
      : { id: "table", label: t.kind === "variation" ? "Dấu đạo hàm khớp chiều mũi tên, giá trị" : "Dấu các hàng hợp lệ", status: "passed", message: note },
    ...issues.filter((i) => i.severity === "warning").map((i) => ({ id: "table_note", label: "Ghi chú", status: "warning" as const, message: i.message })),
  ];
  if (errs.length) return { ok: false, figureKind: kind, tikz: "", checks, table: t, analysis };
  return { ok: true, figureKind: kind, tikz: tableToTikz(t), checks, table: t, analysis };
}

export interface FullCheck {
  checks: FigureCheck[];
  compile: CompileResult;
  status: "compiled" | "compile_failed" | "needs_teacher";
}

/** Biên dịch + kiểm tra mã cuối cùng (có thể đã sửa tay) so với mô hình. Không bao giờ tự duyệt. */
export async function checkFigure(tikz: string, spec: FigureSpec | null): Promise<FullCheck> {
  const compile = await compileTikz(tikz);
  const checks: FigureCheck[] = [];
  checks.push(compile.ok
    ? { id: "compile", label: "Biên dịch được (XeLaTeX)", status: "passed", message: `${compile.ms} ms` }
    : { id: "compile", label: "Biên dịch được (XeLaTeX)", status: "failed", message: compile.errors.join("; ") });
  for (const w of compile.ok ? compile.errors : []) checks.push({ id: "compile_warn", label: "Cảnh báo biên dịch", status: "warning", message: w });
  if (compile.ok && compile.widthCm !== null && compile.heightCm !== null) {
    const big = compile.widthCm > 17 || compile.heightCm > 24;
    checks.push({ id: "frame_pdf", label: "Kích thước hình thật", status: big ? "warning" : "passed", message: `${compile.widthCm.toFixed(1)} × ${compile.heightCm.toFixed(1)} cm${big ? ": vượt khổ A4, giảm scale" : ""}` });
  }
  let needsTeacher = false;
  if (spec) {
    const b = await buildFigure(spec);
    for (const c of b.checks) if (!checks.some((x) => x.id === c.id && c.id !== "note")) checks.push(c);
    if (spec.type === "geometry" && b.geometry) {
      checks.push(...auditTikzEdges(tikz, b.geometry.edges));
      needsTeacher = b.geometry.needsTeacher;
    }
  }
  const failed = checks.some((c) => c.status === "failed");
  return { checks, compile, status: !compile.ok ? "compile_failed" : failed || needsTeacher ? "needs_teacher" : "compiled" };
}
