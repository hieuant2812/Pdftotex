"use client";

import { useMemo, useState } from "react";
import { api } from "@/lib/client-api";
import { describe, expandFrequency, parseData } from "@/lib/stats";
import { MathText } from "./math-text";
import { PageHeader } from "./ui";

type Op = "solve" | "diff" | "integrate" | "limit" | "simplify" | "evaluate";
interface Result { op: Op; input: string; result: string; approx: string | null; domain?: string | null }

const TABS: { id: Op | "stats"; label: string }[] = [
  { id: "solve", label: "Giải PT / BPT" },
  { id: "diff", label: "Đạo hàm" },
  { id: "integrate", label: "Nguyên hàm / Tích phân" },
  { id: "limit", label: "Giới hạn" },
  { id: "simplify", label: "Rút gọn, phân tích" },
  { id: "evaluate", label: "Tính giá trị, tổ hợp" },
  { id: "stats", label: "Thống kê" },
];

const EXAMPLES: Record<Op, string> = {
  solve: "x^2-5*x+6=0   hoặc   log(2,x-1)<3",
  diff: "x^3-3*x^2+2",
  integrate: "x*exp(x)",
  limit: "(x^2-1)/(x-1)",
  simplify: "x^4-1",
  evaluate: "binom(10,3)*perm(5,2)/fact(4) + sin(pi/6)",
};

export function MathToolkit() {
  const [tab, setTab] = useState<Op | "stats">("solve");
  return (
    <div>
      <PageHeader
        title="Math Toolkit"
        description="Tính toán chính xác bằng SymPy trên máy chủ: giải phương trình, bất phương trình, đạo hàm, nguyên hàm, tích phân, giới hạn, rút gọn, thống kê. Kết quả kèm mã LaTeX để chép vào đề."
      />
      <div className="mb-3 flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "btn-primary" : "btn-secondary"} onClick={() => setTab(t.id)} data-testid={`tk-tab-${t.id}`}>{t.label}</button>
        ))}
        <a className="btn-secondary" href="/tikz-studio">Bảng biến thiên, xét dấu, đồ thị → TikZ Studio</a>
      </div>
      {tab === "stats" ? <Stats /> : <Calculator key={tab} op={tab} />}
      <p className="mt-4 text-xs text-slate-500">
        Cách viết: phép nhân ghi rõ 2*x; lũy thừa x^2; căn sqrt(x), căn bậc ba sqrt(x,3); ln(x); log(x) là log cơ số 10, log(a,x) là log cơ số a; sin, cos, tan, cot, abs, exp; hằng pi, e, oo (vô cực); tổ hợp binom(n,k), chỉnh hợp perm(n,k), giai thừa fact(n).
        Biến là một chữ cái. SymPy không giải được thì báo rõ, không đoán kết quả.
      </p>
    </div>
  );
}

function Calculator({ op }: { op: Op }) {
  const [expr, setExpr] = useState("");
  const [v, setV] = useState("x");
  const [order, setOrder] = useState(1);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [at, setAt] = useState("");
  const [side, setSide] = useState<"+-" | "+" | "-">("+-");
  const [mode, setMode] = useState<"simplify" | "factor" | "expand" | "together" | "apart" | "trig">("simplify");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setErr(null);
    setRes(null);
    try {
      const body: Record<string, unknown> = { op, expr, var: v };
      if (op === "diff") body.order = order;
      if (op === "integrate" && a.trim() && b.trim()) Object.assign(body, { a, b });
      if (op === "limit") Object.assign(body, { at, side });
      if (op === "simplify") body.mode = mode;
      setRes((await api<{ result: Result }>("/api/math/toolkit", { method: "POST", json: body })).result);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const tex = !res ? "" : op === "solve" ? `${res.input} \\Leftrightarrow ${res.result}` : op === "diff" ? `y = ${res.input} \\Rightarrow ${res.result}` : `${res.input} = ${res.result}`;

  return (
    <div className="card space-y-3 p-4">
      <label className="block text-sm">
        {op === "solve" ? "Phương trình / bất phương trình" : op === "evaluate" ? "Biểu thức số" : "Biểu thức f"}
        <input className="input mt-1 w-full font-mono" placeholder={EXAMPLES[op]} value={expr} onChange={(e) => setExpr(e.target.value)} onKeyDown={(e) => e.key === "Enter" && expr.trim() && run()} data-testid="tk-expr" />
      </label>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        {op !== "evaluate" && <label className="text-xs text-slate-600">Biến<br /><input className="input w-14 px-2 py-1" maxLength={1} value={v} onChange={(e) => setV(e.target.value.toLowerCase().replace(/[^a-z]/g, "") || "x")} /></label>}
        {op === "diff" && <label className="text-xs text-slate-600">Cấp<br /><select className="input px-2 py-1" value={order} onChange={(e) => setOrder(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></label>}
        {op === "integrate" && (
          <>
            <label className="text-xs text-slate-600">Cận dưới (bỏ trống = nguyên hàm)<br /><input className="input w-28 px-2 py-1 font-mono" value={a} onChange={(e) => setA(e.target.value)} data-testid="tk-a" /></label>
            <label className="text-xs text-slate-600">Cận trên<br /><input className="input w-28 px-2 py-1 font-mono" value={b} onChange={(e) => setB(e.target.value)} data-testid="tk-b" /></label>
          </>
        )}
        {op === "limit" && (
          <>
            <label className="text-xs text-slate-600">{v} dần tới (số, oo, -oo)<br /><input className="input w-28 px-2 py-1 font-mono" value={at} onChange={(e) => setAt(e.target.value)} data-testid="tk-at" /></label>
            <label className="text-xs text-slate-600">Phía<br /><select className="input px-2 py-1" value={side} onChange={(e) => setSide(e.target.value as typeof side)}><option value="+-">hai phía</option><option value="+">bên phải</option><option value="-">bên trái</option></select></label>
          </>
        )}
        {op === "simplify" && (
          <label className="text-xs text-slate-600">Kiểu<br />
            <select className="input px-2 py-1" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="simplify">Rút gọn</option><option value="factor">Phân tích thành nhân tử</option><option value="expand">Khai triển</option>
              <option value="together">Quy đồng</option><option value="apart">Tách phân thức</option><option value="trig">Rút gọn lượng giác</option>
            </select>
          </label>
        )}
        <button className="btn-primary" disabled={busy || !expr.trim()} onClick={run} data-testid="tk-run">{busy ? "Đang tính…" : "Tính"}</button>
      </div>
      {err && <p className="rounded bg-red-50 p-2 text-sm text-red-700" role="alert" data-testid="tk-error">{err}</p>}
      {res && (
        <div className="space-y-2 rounded border border-slate-100 bg-slate-50 p-3" data-testid="tk-result">
          <MathText className="text-base" text={`$$${tex}$$`} />
          {res.domain && <p className="text-xs text-slate-600">Điều kiện xác định: <MathText text={`$D = ${res.domain}$`} /></p>}
          {res.approx && <p className="text-xs text-slate-600">Giá trị gần đúng: {res.approx}</p>}
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded bg-white p-2 text-xs">${tex}$</code>
            <button className="btn-secondary px-2 py-1 text-xs" onClick={() => navigator.clipboard?.writeText(`$${tex}$`)}>Chép LaTeX</button>
          </div>
        </div>
      )}
    </div>
  );
}

const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")).replace(".", ",");

function Stats() {
  const [text, setText] = useState("");
  const [freq, setFreq] = useState(false);
  const parsed = useMemo(() => (freq ? expandFrequency(text) : parseData(text)), [text, freq]);
  const r = useMemo(() => describe(parsed.values), [parsed]);
  const rows: [string, string][] = r ? [
    ["Cỡ mẫu n", String(r.n)],
    ["Số trung bình", fmt(r.mean)],
    ["Trung vị Q₂", fmt(r.median)],
    ["Tứ phân vị Q₁ ; Q₃", `${fmt(r.q1)} ; ${fmt(r.q3)}`],
    ["Mốt", r.modes.length ? r.modes.map(fmt).join(" ; ") : "không có (các giá trị xuất hiện như nhau)"],
    ["Khoảng biến thiên R", fmt(r.range)],
    ["Khoảng tứ phân vị Δ_Q", fmt(r.iqr)],
    ["Phương sai S²", fmt(r.variance)],
    ["Độ lệch chuẩn S", fmt(r.std)],
    ["Giá trị ngoại lệ", r.outliers.length ? r.outliers.map(fmt).join(" ; ") : "không có"],
  ] : [];
  return (
    <div className="card grid gap-4 p-4 lg:grid-cols-2">
      <div className="space-y-2">
        <label className="block text-sm">Mẫu số liệu
          <textarea className="input mt-1 h-40 w-full font-mono text-sm" placeholder={freq ? "5:2 6:7 7:10 8:6 (giá trị:tần số)" : "7 8 6,5 9 7 8 10 (cách nhau bởi dấu cách hoặc ;)"} value={text} onChange={(e) => setText(e.target.value)} data-testid="tk-stats-data" />
        </label>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={freq} onChange={(e) => setFreq(e.target.checked)} /> Nhập theo bảng tần số (giá trị:tần số)</label>
        {parsed.bad.length > 0 && <p className="text-xs text-red-700">Bỏ qua phần không đọc được: {parsed.bad.slice(0, 10).join(" ")}</p>}
        <p className="text-xs text-slate-500">Theo SGK Toán 10: phương sai chia cho n; Q₁, Q₃ là trung vị nửa dưới, nửa trên (n lẻ thì không tính Q₂ vào hai nửa); ngoại lệ là giá trị ngoài [Q₁ − 1,5Δ_Q ; Q₃ + 1,5Δ_Q]. Tính ngay trên trình duyệt.</p>
      </div>
      <div>
        {r ? (
          <table className="w-full text-sm" data-testid="tk-stats-result">
            <tbody>{rows.map(([k, val]) => <tr key={k} className="border-t border-slate-100"><td className="py-1 pr-3 text-slate-600">{k}</td><td className="py-1 font-medium">{val}</td></tr>)}</tbody>
          </table>
        ) : <p className="text-sm text-slate-400">Nhập số liệu để xem kết quả.</p>}
        {r && r.frequency.length <= 30 && (
          <div className="mt-3 overflow-x-auto">
            <table className="text-xs">
              <tbody>
                <tr><td className="pr-2 text-slate-500">Giá trị</td>{r.frequency.map((f) => <td key={f.value} className="border px-2 text-center">{fmt(f.value)}</td>)}</tr>
                <tr><td className="pr-2 text-slate-500">Tần số</td>{r.frequency.map((f) => <td key={f.value} className="border px-2 text-center">{f.count}</td>)}</tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
