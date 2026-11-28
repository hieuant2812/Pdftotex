"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client-api";
import { extractGeometryJson, geometryPrompt } from "@/lib/tikz/geometry-prompt";
import type { FigureCheck, FigureSpec } from "@/lib/tikz/figure";
import type { EdgeResult, GeometrySpec } from "@/lib/tikz/geometry";
import * as P from "@/lib/tikz/presets";
import type { TableSpec } from "@/lib/tikz/tables";
import { MathText } from "./math-text";
import { PageHeader, formatDateTime } from "./ui";

interface QuestionBrief {
  id: string;
  code: string | null;
  public_id: string;
  source_question_number: string | null;
  content: string;
  source_exam_id: string | null;
  exam_title: string | null;
}
interface Diagram {
  id: string;
  public_id: string;
  title: string;
  figure_kind: string;
  question_id: string | null;
  exam_id: string | null;
  question_code: string | null;
  question_number: string | null;
  spec: FigureSpec | null;
  tikz_source: string;
  checks: FigureCheck[];
  validation_status: "not_checked" | "compiled" | "compile_failed" | "needs_teacher" | "teacher_approved";
  render_key: string | null;
  width_cm: number | null;
  height_cm: number | null;
  current_version: number;
  approved_at: string | null;
  updated_at: string;
}
interface Version { version: number; origin: string; tikz_source: string; spec: FigureSpec | null; created_at: string }
interface BuildResult { ok: boolean; figureKind: string; tikz: string; checks: FigureCheck[]; geometry?: { edges: EdgeResult[]; needsTeacher: boolean }; table?: TableSpec }
interface CheckResult { status: "compiled" | "compile_failed" | "needs_teacher"; checks: FigureCheck[]; log: string; widthCm: number | null; heightCm: number | null; png: string | null }

type Mode = "geometry" | "revolution" | "variation" | "variation_manual" | "sign" | "sign_manual" | "graph" | "chart" | "code";
const MODES: { id: Mode; label: string }[] = [
  { id: "geometry", label: "Hình học" },
  { id: "revolution", label: "Nón, trụ, cầu" },
  { id: "variation", label: "Bảng biến thiên" },
  { id: "sign", label: "Bảng xét dấu" },
  { id: "graph", label: "Đồ thị" },
  { id: "chart", label: "Biểu đồ" },
  { id: "variation_manual", label: "BBT nhập tay" },
  { id: "sign_manual", label: "Xét dấu nhập tay" },
  { id: "code", label: "Mã tự do" },
];

const STATUS: Record<string, { label: string; cls: string }> = {
  not_checked: { label: "Chưa kiểm tra", cls: "bg-slate-100 text-slate-700" },
  compiled: { label: "Biên dịch được, chờ duyệt", cls: "bg-brand-50 text-brand-700" },
  compile_failed: { label: "Lỗi biên dịch", cls: "bg-red-50 text-red-700" },
  needs_teacher: { label: "Cần giáo viên xem lại", cls: "bg-amber-50 text-amber-800" },
  teacher_approved: { label: "Giáo viên đã duyệt", cls: "bg-emerald-50 text-emerald-700" },
};
const CHECK_ICON: Record<FigureCheck["status"], { icon: string; cls: string }> = {
  passed: { icon: "✓", cls: "text-emerald-700" },
  failed: { icon: "✗", cls: "text-red-700" },
  warning: { icon: "!", cls: "text-amber-700" },
  info: { icon: "i", cls: "text-slate-500" },
};
const KIND_LABEL: Record<string, string> = {
  solid_geometry: "Hình không gian", plane_geometry: "Hình phẳng", variation_table: "Bảng biến thiên", sign_table: "Bảng xét dấu",
  function_graph: "Đồ thị", chart: "Biểu đồ", math_illustration: "Hình tự do",
};

// ------------------------------------------------------------------ mẫu hình học
type Preset = "pyramid" | "prism" | "box" | "cube" | "tetra" | "tri_altitude" | "tri_median" | "tri_bisector" | "tri_circum" | "tangents";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "pyramid", label: "Hình chóp" },
  { id: "prism", label: "Hình lăng trụ đứng" },
  { id: "box", label: "Hình hộp chữ nhật" },
  { id: "cube", label: "Hình lập phương" },
  { id: "tetra", label: "Tứ diện đều" },
  { id: "tri_altitude", label: "Tam giác có đường cao" },
  { id: "tri_median", label: "Tam giác có trung tuyến" },
  { id: "tri_bisector", label: "Tam giác có phân giác" },
  { id: "tri_circum", label: "Tam giác nội tiếp đường tròn" },
  { id: "tangents", label: "Đường tròn và hai tiếp tuyến" },
];
const BASES: { id: P.BaseShape; label: string }[] = [
  { id: "triangle", label: "Tam giác đều" },
  { id: "right_triangle", label: "Tam giác vuông tại B" },
  { id: "square", label: "Hình vuông" },
  { id: "rectangle", label: "Hình chữ nhật" },
  { id: "regular", label: "Đa giác đều n cạnh" },
];
interface PresetParams { preset: Preset; base: P.BaseShape; n: number; a: number; b: number; h: number; apex: "center" | "A"; showHeight: boolean }
function presetModel(p: PresetParams): GeometrySpec {
  const tri = { A: [1.2, 3] as [number, number], B: [0, 0] as [number, number], C: [4.5, 0] as [number, number] };
  switch (p.preset) {
    case "pyramid": return P.pyramid({ base: p.base, n: p.n, a: p.a, b: p.b, h: p.h, apex: p.apex, showHeight: p.showHeight });
    case "prism": return P.prism({ base: p.base, n: p.n, a: p.a, b: p.b, h: p.h });
    case "box": return P.box(p.a, p.b, p.h);
    case "cube": return P.cube(p.a);
    case "tetra": return P.tetrahedron(p.a);
    case "tri_altitude": return P.triangleWith("altitude", tri);
    case "tri_median": return P.triangleWith("median", tri);
    case "tri_bisector": return P.triangleWith("bisector", tri);
    case "tri_circum": return P.triangleWith("circumcircle", tri);
    case "tangents": return P.circleTangents(p.a / 2, p.b);
  }
}

const SAMPLE_VARIATION: TableSpec = {
  kind: "variation", xs: ["-\\infty", "-1", "1", "+\\infty"], derivLabel: "y'", marks: ["", "0", "0", ""], signs: ["+", "-", "+"], funcLabel: "y",
  cells: [{ kind: "end", value: "-\\infty" }, { kind: "point", value: "4" }, { kind: "point", value: "0" }, { kind: "end", value: "+\\infty" }],
};
const SAMPLE_SIGN: TableSpec = { kind: "sign", xs: ["-\\infty", "-2", "1", "+\\infty"], rows: [{ label: "f(x)", at: ["", "0", "0", ""], between: ["+", "-", "+"] }] };

export function TikzStudio({ question, openId }: { question: QuestionBrief | null; openId: string | null }) {
  const [mode, setMode] = useState<Mode>("geometry");
  const [pp, setPp] = useState<PresetParams>({ preset: "pyramid", base: "square", n: 5, a: 4, b: 3, h: 4, apex: "center", showHeight: true });
  const [modelText, setModelText] = useState(() => JSON.stringify(presetModel({ preset: "pyramid", base: "square", n: 5, a: 4, b: 3, h: 4, apex: "center", showHeight: true }), null, 2));
  const [expr, setExpr] = useState("x^3-3*x+2");
  const [xmin, setXmin] = useState("");
  const [xmax, setXmax] = useState("");
  const [factors, setFactors] = useState(true);
  const [signLabel, setSignLabel] = useState("f(x)");
  const [tableText, setTableText] = useState(JSON.stringify(SAMPLE_VARIATION, null, 2));
  const [signText, setSignText] = useState(JSON.stringify(SAMPLE_SIGN, null, 2));
  const [chartKind, setChartKind] = useState<"bar" | "histogram" | "line">("bar");
  const [chartLabels, setChartLabels] = useState("Lớp 10A, Lớp 10B, Lớp 10C");
  const [chartValues, setChartValues] = useState("32, 28, 35");
  const [chartX, setChartX] = useState("");
  const [chartY, setChartY] = useState("Số học sinh");
  const [rev, setRev] = useState<{ solid: "cone" | "cylinder" | "frustum" | "sphere"; r: string; h: string; r2: string; mh: string; mr: string; ml: string }>({ solid: "cone", r: "2", h: "4", r2: "1", mh: "h", mr: "r", ml: "" });

  const [spec, setSpec] = useState<FigureSpec | null>(null);
  const [code, setCode] = useState("");
  const [build, setBuild] = useState<BuildResult | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [checkedCode, setCheckedCode] = useState<string | null>(null);
  const [title, setTitle] = useState(question ? `Hình câu ${question.source_question_number ?? question.code ?? ""}`.trim() : "");
  const [current, setCurrent] = useState<Diagram | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [list, setList] = useState<Diagram[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const refreshList = useCallback(async () => {
    const r = await api<{ diagrams: Diagram[] }>(question ? `/api/tikz?questionId=${question.id}` : "/api/tikz");
    setList(r.diagrams);
  }, [question]);

  const openDiagram = useCallback(async (id: string) => {
    setErr(null);
    const d = await api<Diagram>(`/api/tikz/${id}`);
    const v = await api<{ versions: Version[] }>(`/api/tikz/${id}/versions`);
    setCurrent(d);
    setVersions(v.versions);
    setTitle(d.title);
    setCode(d.tikz_source);
    setSpec(d.spec);
    setBuild(null);
    setCheck({ status: d.validation_status === "teacher_approved" ? "compiled" : (d.validation_status as CheckResult["status"]), checks: d.checks, log: "", widthCm: d.width_cm, heightCm: d.height_cm, png: d.render_key ? `/api/tikz/${d.id}/image?v=${d.current_version}` : null });
    setCheckedCode(d.tikz_source);
    if (d.spec) loadSpecIntoForm(d.spec);
    else setMode("code");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    refreshList().catch((e) => setErr((e as Error).message));
    if (openId) openDiagram(openId).catch((e) => setErr((e as Error).message));
  }, [refreshList, openDiagram, openId]);

  function loadSpecIntoForm(s: FigureSpec) {
    setMode(s.type);
    switch (s.type) {
      case "geometry": setModelText(JSON.stringify(s.model, null, 2)); break;
      case "variation": setExpr(s.expr); setXmin(s.xmin ?? ""); setXmax(s.xmax ?? ""); break;
      case "sign": setExpr(s.expr); setFactors(!!s.factors); setSignLabel(s.label ?? "f(x)"); break;
      case "graph": setExpr(s.expr); setXmin(s.xmin !== undefined ? String(s.xmin) : ""); setXmax(s.xmax !== undefined ? String(s.xmax) : ""); break;
      case "variation_manual": setTableText(JSON.stringify(s.table, null, 2)); break;
      case "sign_manual": setSignText(JSON.stringify(s.table, null, 2)); break;
      case "revolution":
        setRev({ solid: s.solid.solid, r: String(s.solid.r), h: s.solid.h !== undefined ? String(s.solid.h) : "", r2: s.solid.r2 !== undefined ? String(s.solid.r2) : "", mh: s.solid.marks?.h ?? "", mr: s.solid.marks?.r ?? "", ml: s.solid.marks?.l ?? "" });
        break;
      case "chart":
        setChartKind(s.chart.kind); setChartLabels(s.chart.labels.join(", ")); setChartValues(s.chart.values.join(", "));
        setChartX(s.chart.xlabel ?? ""); setChartY(s.chart.ylabel ?? ""); break;
    }
  }

  const applyPreset = (next: Partial<PresetParams>) => {
    const p = { ...pp, ...next };
    setPp(p);
    setModelText(JSON.stringify(presetModel(p), null, 2));
  };

  /** Dữ liệu đầu vào của loại hình đang chọn; lỗi nhập liệu ném ra để báo cho giáo viên. */
  function specFromForm(): FigureSpec | null {
    const num = (s: string, name: string) => {
      if (s.trim() === "") return undefined;
      const v = Number(s.replace(",", "."));
      if (!Number.isFinite(v)) throw new Error(`${name} phải là số`);
      return v;
    };
    const parseJson = (t: string, name: string) => {
      try { return JSON.parse(t); } catch (e) { throw new Error(`${name} không phải JSON hợp lệ: ${(e as Error).message}`); }
    };
    switch (mode) {
      case "geometry": return { type: "geometry", model: parseJson(modelText, "Mô hình hình học") };
      case "variation": return { type: "variation", expr, xmin: xmin.trim() || undefined, xmax: xmax.trim() || undefined };
      case "sign": return { type: "sign", expr, factors, label: signLabel || undefined };
      case "graph": return { type: "graph", expr, xmin: num(xmin, "x nhỏ nhất"), xmax: num(xmax, "x lớn nhất") };
      case "variation_manual": return { type: "variation_manual", table: parseJson(tableText, "Bảng") };
      case "sign_manual": return { type: "sign_manual", table: parseJson(signText, "Bảng") };
      case "chart": {
        const values = chartValues.split(/[;,]/).map((x) => x.trim()).filter(Boolean).map((x) => {
          const v = Number(x);
          if (!Number.isFinite(v)) throw new Error(`Số liệu "${x}" không phải số`);
          return v;
        });
        const labels = chartLabels.split(chartKind === "histogram" ? /[;,]/ : /,/).map((x) => x.trim()).filter(Boolean);
        return { type: "chart", chart: { kind: chartKind, labels, values, xlabel: chartX || undefined, ylabel: chartY || undefined } };
      }
      case "revolution": {
        const r = num(rev.r, "Bán kính r");
        if (!r || r <= 0) throw new Error("Bán kính r phải là số dương");
        const h = rev.solid === "sphere" ? undefined : num(rev.h, "Chiều cao h");
        if (rev.solid !== "sphere" && (!h || h <= 0)) throw new Error("Chiều cao h phải là số dương");
        return {
          type: "revolution",
          solid: {
            solid: rev.solid, r, h, r2: rev.solid === "frustum" ? num(rev.r2, "Bán kính đáy trên") : undefined, k: 0.3,
            labels: { center: "O", top: rev.solid === "cone" ? "S" : rev.solid === "sphere" ? "" : "O'", edge: "A" }, showHeight: true, showRadius: true,
            marks: { h: rev.mh || undefined, r: rev.mr || undefined, l: rev.ml || undefined },
          },
        };
      }
      case "code": return null;
    }
  }

  const doBuild = async () => {
    setErr(null); setNote(null);
    let s: FigureSpec | null;
    try { s = specFromForm(); } catch (e) { setErr((e as Error).message); return; }
    if (!s) { setNote("Chế độ mã tự do: viết mã TikZ rồi bấm Biên dịch."); return; }
    setBusy("build");
    try {
      const r = await api<BuildResult>("/api/tikz/build", { method: "POST", json: { spec: s } });
      setBuild(r);
      if (r.ok) {
        setSpec(s);
        setCode(r.tikz);
        setCheck(null);
        setCheckedCode(null);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const doCheck = async () => {
    setErr(null); setNote(null);
    setBusy("check");
    try {
      const r = await api<CheckResult>("/api/tikz/check", { method: "POST", json: { tikz: code, spec: mode === "code" ? null : spec } });
      setCheck(r);
      setCheckedCode(code);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const doSave = async () => {
    const origin = restoring && current ? "restore" : undefined;
    setErr(null); setNote(null);
    setBusy("save");
    try {
      const body = { title, spec: mode === "code" ? null : spec, tikz: code, ...(current ? {} : { questionId: question?.id ?? null }), ...(origin ? { origin } : {}) };
      const d = current
        ? await api<Diagram>(`/api/tikz/${current.id}`, { method: "PATCH", json: body })
        : await api<Diagram>("/api/tikz", { method: "POST", json: body });
      setRestoring(false);
      await openDiagram(d.id);
      await refreshList();
      setNote(`Đã lưu phiên bản ${d.current_version}. ${d.validation_status === "compile_failed" ? "Hình chưa biên dịch được nên chưa duyệt được." : "Hình đang chờ Thầy/Cô duyệt."}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const doApprove = async () => {
    if (!current) return;
    setErr(null); setNote(null);
    setBusy("approve");
    try {
      await api(`/api/tikz/${current.id}/approve`, { method: "POST" });
      await openDiagram(current.id);
      await refreshList();
      setNote(current.question_id ? "Đã duyệt. Khi xuất file .tex của đề, hình này thay cho dòng mô tả hình của câu." : "Đã duyệt.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const doDelete = async () => {
    if (!current) return;
    setBusy("delete");
    try {
      await api(`/api/tikz/${current.id}`, { method: "DELETE" });
      newDiagram();
      await refreshList();
      setNote("Đã xóa hình.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const restore = (v: Version) => {
    setCode(v.tikz_source);
    setSpec(v.spec);
    if (v.spec) loadSpecIntoForm(v.spec);
    else setMode("code");
    setCheck(null);
    setCheckedCode(null);
    setRestoring(true);
    setNote(`Đã nạp phiên bản ${v.version} vào trình soạn thảo. Bấm "Lưu" để khôi phục thành phiên bản mới.`);
  };

  function newDiagram() {
    setRestoring(false);
    setCurrent(null);
    setVersions([]);
    setBuild(null);
    setCheck(null);
    setCheckedCode(null);
    setCode("");
    setSpec(null);
    setErr(null);
    setNote(null);
  }

  const editTableManually = () => {
    if (!build?.table) return;
    if (build.table.kind === "variation") { setTableText(JSON.stringify(build.table, null, 2)); setMode("variation_manual"); }
    else { setSignText(JSON.stringify(build.table, null, 2)); setMode("sign_manual"); }
    setNote("Đã chép bảng do SymPy tính sang chế độ nhập tay. Sửa xong bấm Dựng hình để kiểm tra lại dấu và chiều mũi tên.");
  };

  const download = () => {
    const blob = new Blob([`% ${title || "Hình"}${current ? ` (${current.public_id}, v${current.current_version})` : ""}\n% Cần: \\usepackage{tikz,pgfplots} \\usetikzlibrary{calc,arrows.meta,patterns,angles,quotes,intersections}\n${code}\n`], { type: "text/x-tex" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${current?.public_id ?? "hinh"}.tex`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const stale = check !== null && checkedCode !== code;
  const failedChecks = check?.checks.filter((c) => c.status === "failed") ?? [];
  const savedUnchanged = current !== null && current.tikz_source === code;
  const canApprove = current && savedUnchanged && current.validation_status !== "teacher_approved" && current.validation_status !== "compile_failed"
    && !current.checks.some((c) => c.status === "failed");
  const edges = build?.geometry?.edges ?? [];
  const lines = useMemo(() => code.split("\n").length, [code]);

  return (
    <div>
      <PageHeader
        title="TikZ Studio"
        description="Dựng hình từ dữ liệu, máy tính nét thấy/khuất và số liệu bảng bằng SymPy, biên dịch thật bằng XeLaTeX. Hình chỉ dùng được khi Thầy/Cô duyệt."
        actions={<button className="btn-secondary" onClick={newDiagram} data-testid="tikz-new">Hình mới</button>}
      />

      {question && (
        <div className="card mb-4 p-3 text-sm" data-testid="tikz-question">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Vẽ hình cho câu {question.source_question_number ?? ""}</span>
            <span className="font-mono font-semibold text-slate-700">{question.code ?? question.public_id}</span>
            {question.source_exam_id && <Link className="text-brand-600 hover:underline" href={`/exams/${question.source_exam_id}/questions`}>← {question.exam_title}</Link>}
          </div>
          <div className="line-clamp-3 text-slate-800"><MathText text={question.content} /></div>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {/* ------------------------------------------------------------ cột trái: dữ liệu + mã */}
        <div className="space-y-4">
          <div className="card p-4">
            <div className="mb-3 flex flex-wrap gap-1" role="tablist">
              {MODES.map((m) => (
                <button key={m.id} role="tab" aria-selected={mode === m.id} data-testid={`tikz-mode-${m.id}`}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${mode === m.id ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
                  onClick={() => setMode(m.id)}>{m.label}</button>
              ))}
            </div>

            {mode === "geometry" && (
              <div className="space-y-3">
                <AiGeometry onModel={(m) => setModelText(JSON.stringify(m, null, 2))} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-sm"><span className="label">Mẫu</span>
                    <select className="input" value={pp.preset} onChange={(e) => applyPreset({ preset: e.target.value as Preset })} data-testid="tikz-preset">
                      {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                  </label>
                  {(pp.preset === "pyramid" || pp.preset === "prism") && (
                    <label className="text-sm"><span className="label">Đáy</span>
                      <select className="input" value={pp.base} onChange={(e) => applyPreset({ base: e.target.value as P.BaseShape })}>
                        {BASES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                      </select>
                    </label>
                  )}
                </div>
                {!pp.preset.startsWith("tri_") && (
                  <div className="flex flex-wrap gap-2">
                    <NumField label={pp.preset === "tangents" ? "Đường kính" : "a"} value={pp.a} onChange={(a) => applyPreset({ a })} />
                    {(pp.preset === "box" || pp.preset === "tangents" || ((pp.preset === "pyramid" || pp.preset === "prism") && (pp.base === "rectangle" || pp.base === "right_triangle"))) && (
                      <NumField label={pp.preset === "tangents" ? "OM" : "b"} value={pp.b} onChange={(b) => applyPreset({ b })} />
                    )}
                    {(pp.preset === "pyramid" || pp.preset === "prism" || pp.preset === "box") && <NumField label="Chiều cao" value={pp.h} onChange={(h) => applyPreset({ h })} />}
                    {(pp.preset === "pyramid" || pp.preset === "prism") && pp.base === "regular" && <NumField label="Số cạnh đáy" value={pp.n} onChange={(n) => applyPreset({ n })} />}
                  </div>
                )}
                {pp.preset === "pyramid" && (
                  <div className="flex flex-wrap gap-4 text-sm">
                    <label className="flex items-center gap-1"><input type="radio" checked={pp.apex === "center"} onChange={() => applyPreset({ apex: "center" })} /> Chóp đều (chân đường cao là tâm đáy)</label>
                    <label className="flex items-center gap-1"><input type="radio" checked={pp.apex === "A"} onChange={() => applyPreset({ apex: "A" })} /> SA vuông góc với đáy</label>
                    {pp.apex === "center" && <label className="flex items-center gap-1"><input type="checkbox" checked={pp.showHeight} onChange={(e) => applyPreset({ showHeight: e.target.checked })} /> Vẽ đường cao SO</label>}
                  </div>
                )}
                <details open>
                  <summary className="cursor-pointer text-sm font-medium text-slate-700">Mô hình (JSON): thêm điểm, đoạn, thiết diện</summary>
                  <p className="my-1 text-xs text-slate-500">
                    Điểm: tọa độ <code>[x,y,z]</code>, hoặc <code>{"{\"mid\":[\"S\",\"C\"]}"}</code>, <code>{"{\"ratio\":[\"A\",\"B\",0.25]}"}</code>,
                    <code>{" {\"foot\":{\"from\":\"A\",\"line\":[\"B\",\"C\"]}}"}</code>, <code>{"{\"intersect\":{\"line\":[\"A\",\"C\"],\"line2\":[\"B\",\"D\"]}}"}</code>.
                    Đoạn thêm vào <code>segments</code>, thiết diện vào <code>sections</code>. Nét thấy/khuất do máy tính, không nhập tay.
                  </p>
                  <textarea className="input h-56 font-mono text-xs" spellCheck={false} value={modelText} onChange={(e) => setModelText(e.target.value)} data-testid="tikz-model" />
                </details>
              </div>
            )}

            {(mode === "variation" || mode === "sign" || mode === "graph") && (
              <div className="space-y-2">
                <label className="text-sm"><span className="label">{mode === "sign" ? "Biểu thức f(x)" : "Hàm số y ="}</span>
                  <input className="input font-mono" value={expr} onChange={(e) => setExpr(e.target.value)} data-testid="tikz-expr"
                    placeholder={mode === "sign" ? "(x-1)*(x+2)/(x-3)" : "x^3-3*x+2"} />
                </label>
                <p className="text-xs text-slate-500">Viết như máy tính: <code>x^3-3*x+2</code>, <code>(2*x+1)/(x-1)</code>, <code>sqrt(x)</code>, <code>sin(x)</code>, <code>exp(x)</code>, <code>log(x)</code>. Dùng dấu * cho phép nhân.</p>
                {mode !== "sign" && (
                  <div className="flex flex-wrap gap-2">
                    <label className="text-sm"><span className="label">x từ</span><input className="input w-28 font-mono" value={xmin} onChange={(e) => setXmin(e.target.value)} placeholder={mode === "variation" ? "-oo hoặc 0" : "tự chọn"} /></label>
                    <label className="text-sm"><span className="label">đến</span><input className="input w-28 font-mono" value={xmax} onChange={(e) => setXmax(e.target.value)} placeholder={mode === "variation" ? "2*pi" : "tự chọn"} /></label>
                  </div>
                )}
                {mode === "sign" && (
                  <div className="flex flex-wrap items-end gap-4 text-sm">
                    <label><span className="label">Nhãn hàng cuối</span><input className="input w-32 font-mono" value={signLabel} onChange={(e) => setSignLabel(e.target.value)} /></label>
                    <label className="flex items-center gap-1 pb-2"><input type="checkbox" checked={factors} onChange={(e) => setFactors(e.target.checked)} /> Tách từng thừa số</label>
                  </div>
                )}
              </div>
            )}

            {mode === "variation_manual" && (
              <ManualTable text={tableText} onChange={setTableText} hint="xs: các giá trị x; marks: '' | '0' | '||' tại mỗi x; signs: dấu y' giữa hai x liên tiếp; cells: giá trị y (kind end/point) hoặc kind bar với left/right là giới hạn hai bên." />
            )}
            {mode === "sign_manual" && (
              <ManualTable text={signText} onChange={setSignText} hint="rows: mỗi hàng một biểu thức; at: '' | '0' | '||' tại mỗi x; between: dấu trên từng khoảng. Hàng cuối phải bằng tích các hàng trên." />
            )}

            {mode === "revolution" && (
              <div className="space-y-2 text-sm">
                <label><span className="label">Khối</span>
                  <select className="input w-56" value={rev.solid} onChange={(e) => setRev({ ...rev, solid: e.target.value as typeof rev.solid })} data-testid="tikz-rev-solid">
                    <option value="cone">Hình nón</option><option value="cylinder">Hình trụ</option><option value="frustum">Hình nón cụt</option><option value="sphere">Mặt cầu</option>
                  </select>
                </label>
                <div className="flex flex-wrap gap-2">
                  <label><span className="label">Bán kính r (đơn vị vẽ)</span><input className="input w-28" value={rev.r} onChange={(e) => setRev({ ...rev, r: e.target.value })} /></label>
                  {rev.solid !== "sphere" && <label><span className="label">Chiều cao h</span><input className="input w-28" value={rev.h} onChange={(e) => setRev({ ...rev, h: e.target.value })} /></label>}
                  {rev.solid === "frustum" && <label><span className="label">Bán kính đáy trên</span><input className="input w-28" value={rev.r2} onChange={(e) => setRev({ ...rev, r2: e.target.value })} /></label>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {rev.solid !== "sphere" && <label><span className="label">Ghi trên chiều cao</span><input className="input w-28" value={rev.mh} onChange={(e) => setRev({ ...rev, mh: e.target.value })} /></label>}
                  <label><span className="label">Ghi trên bán kính</span><input className="input w-28" value={rev.mr} onChange={(e) => setRev({ ...rev, mr: e.target.value })} /></label>
                  {rev.solid === "cone" && <label><span className="label">Ghi trên đường sinh</span><input className="input w-28" value={rev.ml} onChange={(e) => setRev({ ...rev, ml: e.target.value })} /></label>}
                </div>
                <p className="text-xs text-slate-500">Đáy vẽ bằng elip; nửa sau nét đứt. Với hình nón, đường sinh biên được nối tới đúng điểm tiếp xúc với elip đáy.</p>
              </div>
            )}

            {mode === "chart" && (
              <div className="space-y-2 text-sm">
                <label><span className="label">Loại</span>
                  <select className="input w-56" value={chartKind} onChange={(e) => setChartKind(e.target.value as typeof chartKind)}>
                    <option value="bar">Biểu đồ cột</option>
                    <option value="histogram">Biểu đồ tần số ghép nhóm</option>
                    <option value="line">Biểu đồ đoạn thẳng</option>
                  </select>
                </label>
                <label><span className="label">{chartKind === "histogram" ? "Biên các nhóm (n + 1 số)" : "Nhãn (cách nhau bởi dấu phẩy)"}</span>
                  <input className="input" value={chartLabels} onChange={(e) => setChartLabels(e.target.value)} data-testid="tikz-chart-labels" /></label>
                <label><span className="label">Số liệu (cách nhau bởi dấu phẩy)</span>
                  <input className="input font-mono" value={chartValues} onChange={(e) => setChartValues(e.target.value)} data-testid="tikz-chart-values" /></label>
                <div className="flex flex-wrap gap-2">
                  <label><span className="label">Tên trục ngang</span><input className="input w-48" value={chartX} onChange={(e) => setChartX(e.target.value)} /></label>
                  <label><span className="label">Tên trục đứng</span><input className="input w-48" value={chartY} onChange={(e) => setChartY(e.target.value)} /></label>
                </div>
              </div>
            )}

            {mode === "code" && <p className="text-sm text-slate-600">Viết hoặc dán mã <code>\begin{"{tikzpicture}"}…\end{"{tikzpicture}"}</code> vào ô mã bên dưới. Hình tự do chỉ được kiểm tra biên dịch và kích thước, không đối chiếu với mô hình.</p>}

            {mode !== "code" && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button className="btn-primary" onClick={doBuild} disabled={busy !== null} data-testid="tikz-build">{busy === "build" ? "Đang dựng…" : "Dựng hình"}</button>
                {build?.table && (mode === "variation" || mode === "sign") && <button className="btn-secondary" onClick={editTableManually}>Sửa bảng tay</button>}
              </div>
            )}
            {build && <ChecksList checks={build.checks} testid="tikz-build-checks" />}
            {edges.length > 0 && (
              <details className="mt-2 text-xs text-slate-600" data-testid="tikz-edges">
                <summary className="cursor-pointer">Danh sách cạnh: {edges.filter((e) => e.visible === true).length} thấy, {edges.filter((e) => e.visible !== true).length} khuất/một phần</summary>
                <div className="mt-1 flex flex-wrap gap-1">
                  {edges.map((e) => (
                    <span key={`${e.from}-${e.to}`} className={`badge ${e.visible === true ? "bg-slate-100 text-slate-700" : e.visible === "mixed" ? "bg-amber-50 text-amber-800" : "border border-dashed border-slate-400 bg-white text-slate-600"}`}
                      title={e.method === "faces" ? "theo mặt của khối" : e.method === "ray" ? "theo tia nhìn" : "hình phẳng"}>
                      {e.from}{e.to}: {e.visible === true ? "thấy" : e.visible === "mixed" ? "một phần" : "khuất"}
                    </span>
                  ))}
                </div>
              </details>
            )}
          </div>

          <div className="card p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Mã TikZ ({lines} dòng)</span>
              {spec && mode !== "code" && <span className="text-xs text-slate-500">Sửa tay được; khi biên dịch, máy đối chiếu lại với mô hình.</span>}
            </div>
            <textarea className="input h-80 font-mono text-xs leading-5" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} data-testid="tikz-code"
              placeholder="\begin{tikzpicture} ... \end{tikzpicture}" />
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn-primary" onClick={doCheck} disabled={!code.trim() || busy !== null} data-testid="tikz-compile">{busy === "check" ? "Đang biên dịch…" : "Biên dịch & kiểm tra"}</button>
              <button className="btn-secondary" onClick={() => navigator.clipboard.writeText(code)} disabled={!code}>Chép mã</button>
              <button className="btn-secondary" onClick={download} disabled={!code}>Tải .tex</button>
            </div>
          </div>
        </div>

        {/* ------------------------------------------------------------ cột phải: xem trước + lưu/duyệt */}
        <div className="space-y-4">
          <div className="card p-4">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-slate-700">Xem trước (XeLaTeX)</span>
              {check && <span className={`badge ${STATUS[check.status].cls}`} data-testid="tikz-check-status">{STATUS[check.status].label}</span>}
              {check?.widthCm != null && <span className="text-xs text-slate-500">{check.widthCm.toFixed(1)} × {check.heightCm?.toFixed(1)} cm</span>}
              {stale && <span className="badge bg-amber-50 text-amber-800">Mã đã đổi, biên dịch lại</span>}
            </div>
            <div className="flex min-h-64 items-center justify-center rounded-lg border border-slate-200 bg-white p-3">
              {check?.png ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={check.png} alt="Hình biên dịch" className={`max-h-[32rem] max-w-full ${stale ? "opacity-50" : ""}`} data-testid="tikz-preview" />
              ) : (
                <span className="text-sm text-slate-400">{check ? "Không có ảnh vì biên dịch lỗi" : "Chưa biên dịch"}</span>
              )}
            </div>
            {check && <ChecksList checks={check.checks} testid="tikz-checks" />}
            {check?.log && (
              <div className="mt-2">
                <button className="text-xs text-slate-500 underline" onClick={() => setShowLog((v) => !v)}>{showLog ? "Ẩn" : "Xem"} nhật ký biên dịch</button>
                {showLog && <pre className="mt-1 max-h-60 overflow-auto rounded bg-slate-50 p-2 text-[11px] text-slate-700">{check.log}</pre>}
              </div>
            )}
          </div>

          <div className="card space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-slate-700">{current ? `Hình ${current.public_id}` : "Lưu hình"}</span>
              {current && <span className={`badge ${STATUS[current.validation_status].cls}`} data-testid="tikz-saved-status">{STATUS[current.validation_status].label}</span>}
              {current && <span className="text-xs text-slate-500">phiên bản {current.current_version}</span>}
            </div>
            <label className="text-sm"><span className="label">Tên hình</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} data-testid="tikz-title" placeholder="Ví dụ: Hình chóp S.ABCD câu 12" /></label>
            {question && !current && <p className="text-xs text-slate-500">Hình sẽ gắn vào câu {question.source_question_number ?? question.code}. Sau khi duyệt, file .tex xuất của đề dùng hình này.</p>}
            {current?.question_id && <p className="text-xs text-slate-500">Gắn với câu {current.question_number ?? ""} {current.question_code ? `(${current.question_code})` : ""}.</p>}
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={doSave} disabled={!code.trim() || busy !== null} data-testid="tikz-save">
                {busy === "save" ? "Đang lưu…" : current ? "Lưu phiên bản mới" : "Lưu"}
              </button>
              {current && (
                <button className="btn-secondary" onClick={doApprove} disabled={!canApprove || busy !== null} data-testid="tikz-approve"
                  title={!savedUnchanged ? "Lưu mã đang sửa trước khi duyệt" : current.validation_status === "compile_failed" ? "Hình chưa biên dịch được" : current.checks.some((c) => c.status === "failed") ? "Còn bước kiểm tra lỗi" : undefined}>
                  {busy === "approve" ? "Đang duyệt…" : current.validation_status === "teacher_approved" ? "Đã duyệt" : "Duyệt hình"}
                </button>
              )}
              {current && <button className="btn-danger" onClick={doDelete} disabled={busy !== null}>Xóa</button>}
            </div>
            {failedChecks.length > 0 && !stale && <p className="text-xs text-red-700">Còn {failedChecks.length} bước kiểm tra lỗi: lưu được để sửa tiếp nhưng chưa duyệt được.</p>}
            <p className="text-xs text-slate-500">Mỗi lần lưu, máy biên dịch lại và tạo phiên bản mới. Hình đã duyệt mà sửa thì phải duyệt lại.</p>
            {versions.length > 0 && (
              <details className="text-sm" data-testid="tikz-versions">
                <summary className="cursor-pointer text-slate-700">Lịch sử phiên bản ({versions.length})</summary>
                <ul className="mt-1 divide-y divide-slate-100">
                  {versions.map((v) => (
                    <li key={v.version} className="flex items-center gap-2 py-1 text-xs">
                      <span className="font-mono">v{v.version}</span>
                      <span className="text-slate-500">{v.origin === "engine" ? "máy dựng" : v.origin === "restore" ? "khôi phục" : "sửa tay"}</span>
                      <span className="text-slate-400">{formatDateTime(v.created_at)}</span>
                      {v.version !== current?.current_version && <button className="btn-ghost ml-auto px-2 py-0.5 text-xs" onClick={() => restore(v)}>Nạp lại</button>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {err && <p className="rounded bg-red-50 p-2 text-sm text-red-700" role="alert" data-testid="tikz-error">{err}</p>}
            {note && <p className="rounded bg-brand-50 p-2 text-sm text-brand-800" data-testid="tikz-note">{note}</p>}
          </div>

          <div className="card p-4">
            <div className="mb-2 text-sm font-medium text-slate-700">{question ? "Hình của câu này" : "Hình đã lưu"} ({list.length})</div>
            {list.length === 0 ? (
              <p className="text-sm text-slate-400">Chưa có hình nào.</p>
            ) : (
              <ul className="divide-y divide-slate-100" data-testid="tikz-list">
                {list.map((d) => (
                  <li key={d.id}>
                    <button className={`flex w-full flex-wrap items-center gap-2 py-2 text-left text-sm hover:bg-slate-50 ${current?.id === d.id ? "bg-brand-50" : ""}`} onClick={() => openDiagram(d.id).catch((e) => setErr((e as Error).message))}>
                      <span className="font-medium text-slate-800">{d.title || d.public_id}</span>
                      <span className="text-xs text-slate-500">{KIND_LABEL[d.figure_kind] ?? d.figure_kind}</span>
                      {d.question_code && <span className="font-mono text-xs text-slate-500">{d.question_code}</span>}
                      <span className={`badge ml-auto ${STATUS[d.validation_status].cls}`}>{STATUS[d.validation_status].label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function NumField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <label className="text-sm"><span className="label">{label}</span>
      <input className="input w-24" inputMode="decimal" value={text} onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value.replace(",", "."));
        if (Number.isFinite(v) && v > 0) onChange(v);
      }} />
    </label>
  );
}

function ManualTable({ text, onChange, hint }: { text: string; onChange: (t: string) => void; hint: string }) {
  return (
    <div>
      <p className="mb-1 text-xs text-slate-500">{hint} Giá trị viết theo LaTeX, ví dụ <code>-\\infty</code>, <code>\\frac{"{1}{2}"}</code>.</p>
      <textarea className="input h-64 font-mono text-xs" spellCheck={false} value={text} onChange={(e) => onChange(e.target.value)} data-testid="tikz-table" />
    </div>
  );
}

function ChecksList({ checks, testid }: { checks: FigureCheck[]; testid: string }) {
  return (
    <ul className="mt-3 space-y-1 text-sm" data-testid={testid}>
      {checks.map((c, i) => (
        <li key={`${c.id}-${i}`} className="flex gap-2">
          <span className={`w-4 shrink-0 text-center font-bold ${CHECK_ICON[c.status].cls}`}>{CHECK_ICON[c.status].icon}</span>
          <span><span className="text-slate-800">{c.label}</span>{c.message && <span className="text-slate-500">: {c.message.includes("$") ? <MathText text={c.message} /> : c.message}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

/** Dựng mô hình từ đề bài bằng AI bên ngoài (chép-dán): AI chỉ mô tả điểm và mặt, nét thấy/khuất do máy tính. */
function AiGeometry({ onModel }: { onModel: (m: Record<string, unknown>) => void }) {
  const [problem, setProblem] = useState("");
  const [answer, setAnswer] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <details className="rounded border border-slate-200 p-2 text-sm">
      <summary className="cursor-pointer text-slate-700">Dựng mô hình từ đề bài bằng AI (chép-dán, miễn phí)</summary>
      <div className="mt-2 space-y-2">
        <textarea className="input h-20 w-full text-sm" placeholder="Dán đề bài: Cho hình chóp S.ABCD có đáy là hình vuông cạnh a, SA vuông góc với đáy, SA = a√2…" value={problem} onChange={(e) => setProblem(e.target.value)} data-testid="tikz-ai-problem" />
        <button className="btn-secondary" disabled={problem.trim().length < 10} onClick={async () => {
          try { await navigator.clipboard.writeText(geometryPrompt(problem)); setMsg({ ok: true, text: "Đã chép prompt. Dán vào Gemini/ChatGPT, rồi dán JSON trả về vào ô dưới." }); }
          catch { setAnswer(geometryPrompt(problem)); setMsg({ ok: false, text: "Trình duyệt không cho chép tự động: prompt đang nằm trong ô dưới, hãy tự chép rồi xóa ô." }); }
        }} data-testid="tikz-ai-prompt">Chép prompt</button>
        <textarea className="input h-28 w-full font-mono text-xs" placeholder="Dán câu trả lời của AI (khối ```json ... ```)" value={answer} onChange={(e) => setAnswer(e.target.value)} data-testid="tikz-ai-answer" />
        <button className="btn-secondary" disabled={!answer.trim()} onClick={() => {
          const r = extractGeometryJson(answer);
          if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
          onModel(r.model);
          setMsg({ ok: true, text: "Đã đưa vào mô hình. Bấm “Dựng hình” để máy tính kiểm tra và tính nét thấy/khuất." });
        }} data-testid="tikz-ai-apply">Đưa vào mô hình</button>
        {msg && <p className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
      </div>
    </details>
  );
}
