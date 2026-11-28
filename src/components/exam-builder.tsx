"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client-api";
import { PageHeader, formatDateTime } from "./ui";

type Kind = "TN" | "DS" | "TLN";
type Level = "NB" | "TH" | "VD";
type Cells = Record<Kind, Record<Level, number>>;
const KINDS: Kind[] = ["TN", "DS", "TLN"];
const LEVELS: Level[] = ["NB", "TH", "VD"];
const KIND_LABEL: Record<Kind, string> = { TN: "Phần I · Trắc nghiệm", DS: "Phần II · Đúng/Sai", TLN: "Phần III · Trả lời ngắn" };

interface Config {
  header: { school?: string; department?: string; title: string; subject?: string; grade?: string; duration?: string; note?: string };
  filters: { grade?: number; type?: string; collectionId?: string; approvedOnly: boolean; avoidUsed: boolean };
  parts: Record<Kind, number>;
  ratios: Record<Level, number>;
  cells?: Cells;
  versions: number;
  codes?: string[];
  seed: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  shuffleItems: boolean;
  pinned: string[];
  templateId?: string | null;
  answerKeys: boolean;
  markingGuide: boolean;
  specification: boolean;
}
interface Plan { cells: Cells; available: Cells; shortages: { kind: Kind; level: Level; need: number; have: number }[]; share: Record<Level, number>; incomplete: number; total: number }
interface SetRow { id: string; name: string; status: "draft" | "generated"; updated_at: string; version_count: number; config: Config }
interface Detail extends SetRow {
  selection: string[];
  shortages: Plan["shortages"];
  document_id: string | null;
  generated_at: string | null;
  questions: { questionId: string; code: string; kind: Kind; level: string | null; typeKey: string | null; typeName: string | null; stem: string; reviewStatus: string; pinned: boolean }[];
  versions: { code: string; key: { TN: string[]; DS: string[]; TLN: string[] } | null }[];
  document: { id: string; compile_status: string; page_count: number | null; current_version: number } | null;
}
interface GenResult { documentId: string; codes: string[]; questions: number; shortages: Plan["shortages"]; issues: { severity: string; questionId: string | null; message: string }[]; balance: { code: string; A: number; B: number; C: number; D: number }[] }

const DEFAULT: Config = {
  header: { title: "ĐỀ KIỂM TRA", subject: "Toán", duration: "90 phút" },
  filters: { approvedOnly: true, avoidUsed: false },
  parts: { TN: 12, DS: 4, TLN: 6 },
  ratios: { NB: 40, TH: 30, VD: 30 },
  versions: 4,
  seed: 2026,
  shuffleQuestions: true,
  shuffleOptions: true,
  shuffleItems: false,
  pinned: [],
  templateId: null,
  answerKeys: true,
  markingGuide: true,
  specification: true,
};

/** Chia số câu theo tỉ lệ (giống máy chủ) để hiển thị ngay khi gõ. */
function distribute(n: number, r: Record<Level, number>): Record<Level, number> {
  const sum = LEVELS.reduce((s, l) => s + (r[l] || 0), 0);
  if (sum <= 0) return { NB: n, TH: 0, VD: 0 };
  const raw = LEVELS.map((l) => (n * (r[l] || 0)) / sum);
  const base = raw.map(Math.floor);
  let left = n - base.reduce((a, b) => a + b, 0);
  for (const o of raw.map((x, i) => ({ i, f: x - Math.floor(x) })).sort((a, b) => b.f - a.f || a.i - b.i)) {
    if (left-- <= 0) break;
    base[o.i]++;
  }
  return { NB: base[0], TH: base[1], VD: base[2] };
}
const cellsOf = (c: Config): Cells => c.cells ?? { TN: distribute(c.parts.TN, c.ratios), DS: distribute(c.parts.DS, c.ratios), TLN: distribute(c.parts.TLN, c.ratios) };

export function ExamBuilder({ initialId }: { initialId: string | null }) {
  const [sets, setSets] = useState<SetRow[]>([]);
  const [openId, setOpenId] = useState<string | null | "new">(initialId);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => setSets((await api<{ examSets: SetRow[] }>("/api/exam-sets")).examSets), []);
  useEffect(() => {
    load().catch((e) => setErr((e as Error).message));
  }, [load]);

  return (
    <div>
      <PageHeader
        title="Exam Builder"
        description="Tạo đề từ ngân hàng câu hỏi theo ma trận loại câu × mức độ (mặc định 4:3:3), nhiều mã đề có trộn, kèm đáp án, hướng dẫn chấm và bảng đặc tả."
        actions={openId ? <button className="btn-secondary" onClick={() => { setOpenId(null); load(); }}>← Danh sách đề</button> : <button className="btn-primary" onClick={() => setOpenId("new")} data-testid="eb-new">+ Đề mới</button>}
      />
      {err && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-700" role="alert">{err}</p>}
      {openId ? (
        <Editor key={openId} id={openId === "new" ? null : openId} onSaved={(id) => { setOpenId(id); load(); }} onDeleted={() => { setOpenId(null); load(); }} />
      ) : (
        <div className="card p-4">
          {sets.length === 0 ? (
            <p className="text-sm text-slate-500">Chưa có đề nào. Bấm “Đề mới” để chọn câu từ ngân hàng theo ma trận.</p>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="eb-list">
              {sets.map((s) => (
                <li key={s.id}>
                  <button className="flex w-full flex-wrap items-center gap-2 py-2 text-left text-sm hover:bg-slate-50" onClick={() => setOpenId(s.id)}>
                    <span className="font-medium text-slate-800">{s.name}</span>
                    <span className="text-xs text-slate-500">{s.config.header.title}</span>
                    <span className={`badge ml-auto ${s.status === "generated" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                      {s.status === "generated" ? `Đã sinh ${s.version_count} mã đề` : "Bản nháp"}
                    </span>
                    <span className="text-xs text-slate-400">{formatDateTime(s.updated_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function Num({ value, onChange, min = 0, max = 100, testId, className = "w-16" }: { value: number; onChange: (n: number) => void; min?: number; max?: number; testId?: string; className?: string }) {
  return <input type="number" className={`input ${className} px-2 py-1 text-right`} min={min} max={max} value={value} data-testid={testId} onChange={(e) => onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))))} />;
}

function Editor({ id, onSaved, onDeleted }: { id: string | null; onSaved: (id: string) => void; onDeleted: () => void }) {
  const [name, setName] = useState("Đề mới");
  const [cfg, setCfg] = useState<Config>(DEFAULT);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [templates, setTemplates] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [collections, setCollections] = useState<{ id: string; name: string }[]>([]);
  const [codesText, setCodesText] = useState("");
  const [allowShortage, setAllowShortage] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<GenResult | null>(null);

  const reload = useCallback(async (sid: string) => {
    const d = (await api<{ examSet: Detail }>(`/api/exam-sets/${sid}`)).examSet;
    setDetail(d);
    setName(d.name);
    setCfg({ ...DEFAULT, ...d.config });
    setCodesText(d.config.codes?.join(", ") ?? "");
  }, []);

  useEffect(() => {
    api<{ templates: { id: string; name: string; kind: string }[] }>("/api/latex/templates").then((r) => setTemplates(r.templates.filter((t) => t.kind !== "custom"))).catch(() => undefined);
    api<{ collections: { id: string; name: string }[] }>("/api/collections").then((r) => setCollections(r.collections)).catch(() => undefined);
    if (id) reload(id).catch((e) => setErr((e as Error).message));
  }, [id, reload]);

  const config = useMemo<Config>(() => {
    const codes = codesText.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    return { ...cfg, codes: codes.length ? codes : undefined };
  }, [cfg, codesText]);
  const cells = cellsOf(config);

  // Xem trước ma trận với ngân hàng (debounce).
  useEffect(() => {
    const t = setTimeout(() => {
      api<{ plan: Plan }>("/api/exam-sets/plan", { method: "POST", json: { config, examSetId: id } }).then((r) => setPlan(r.plan)).catch((e) => setErr((e as Error).message));
    }, 400);
    return () => clearTimeout(t);
  }, [config, id]);

  const set = <K extends keyof Config>(k: K, v: Config[K]) => setCfg((c) => ({ ...c, [k]: v }));
  const setHeader = (k: keyof Config["header"], v: string) => setCfg((c) => ({ ...c, header: { ...c.header, [k]: v || undefined, ...(k === "title" ? { title: v } : {}) } }));
  const setFilter = <K extends keyof Config["filters"]>(k: K, v: Config["filters"][K]) => setCfg((c) => ({ ...c, filters: { ...c.filters, [k]: v } }));

  const save = async (): Promise<string> => {
    const body = { name: name.trim() || "Đề mới", config };
    if (id) {
      await api(`/api/exam-sets/${id}`, { method: "PATCH", json: body });
      return id;
    }
    return (await api<{ id: string }>("/api/exam-sets", { method: "POST", json: body })).id;
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setErr(null);
    setMsg(null);
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const generate = (keepSelection: boolean) => run("gen", async () => {
    const sid = await save();
    const r = (await api<{ result: GenResult }>(`/api/exam-sets/${sid}/generate`, { method: "POST", json: { keepSelection, allowShortage } })).result;
    setResult(r);
    setMsg(`Đã sinh ${r.codes.length} mã đề (${r.codes.join(", ")}), ${r.questions} câu.${r.shortages.length ? " Đề còn thiếu câu ở một số ô." : ""}`);
    if (!id) onSaved(sid);
    else await reload(sid);
  });

  const swap = (qid: string) => run(`swap-${qid}`, async () => {
    const r = (await api<{ result: GenResult & { replaced: { code: string } } }>(`/api/exam-sets/${id}/swap`, { method: "POST", json: { from: qid } })).result;
    setResult(r);
    setMsg(`Đã đổi sang câu ${r.replaced.code} và sinh lại các mã đề.`);
    await reload(id!);
  });

  const togglePin = (qid: string) => run(`pin-${qid}`, async () => {
    const pinned = cfg.pinned.includes(qid) ? cfg.pinned.filter((p) => p !== qid) : [...cfg.pinned, qid];
    await api(`/api/exam-sets/${id}`, { method: "PATCH", json: { name, config: { ...config, pinned } } });
    await reload(id!);
  });

  const shortageOf = (k: Kind, l: Level) => plan?.shortages.find((s) => s.kind === k && s.level === l);
  const total = KINDS.reduce((s, k) => s + LEVELS.reduce((t, l) => t + cells[k][l], 0), 0);

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <section className="card space-y-3 p-4">
          <div className="text-sm font-semibold text-slate-700">Thông tin đề</div>
          <label className="block text-sm">Tên (để Thầy/Cô tìm lại)
            <input className="input mt-1 w-full" value={name} onChange={(e) => setName(e.target.value)} data-testid="eb-name" />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">Trường / Sở<input className="input mt-1 w-full" value={cfg.header.school ?? ""} onChange={(e) => setHeader("school", e.target.value)} /></label>
            <label className="text-sm">Tổ / đơn vị<input className="input mt-1 w-full" value={cfg.header.department ?? ""} onChange={(e) => setHeader("department", e.target.value)} /></label>
            <label className="text-sm">Tiêu đề đề<input className="input mt-1 w-full" value={cfg.header.title} onChange={(e) => setHeader("title", e.target.value)} data-testid="eb-title" /></label>
            <label className="text-sm">Thời gian<input className="input mt-1 w-full" value={cfg.header.duration ?? ""} onChange={(e) => setHeader("duration", e.target.value)} /></label>
            <label className="text-sm">Môn<input className="input mt-1 w-full" value={cfg.header.subject ?? ""} onChange={(e) => setHeader("subject", e.target.value)} /></label>
            <label className="text-sm">Lớp (in trên đề)<input className="input mt-1 w-full" value={cfg.header.grade ?? ""} onChange={(e) => setHeader("grade", e.target.value)} /></label>
          </div>
        </section>

        <section className="card space-y-3 p-4">
          <div className="text-sm font-semibold text-slate-700">Lấy câu từ đâu</div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-sm">Lớp
              <select className="input mt-1 w-full" value={cfg.filters.grade ?? ""} onChange={(e) => setFilter("grade", e.target.value ? Number(e.target.value) : undefined)} data-testid="eb-grade">
                <option value="">Tất cả</option>
                {[10, 11, 12, 6, 7, 8, 9].map((g) => <option key={g} value={g}>Lớp {g}</option>)}
              </select>
            </label>
            <label className="text-sm">Chương/bài (mã dạng)
              <input className="input mt-1 w-full" placeholder="vd. C1 hoặc C1-B2" value={cfg.filters.type ?? ""} onChange={(e) => setFilter("type", e.target.value.trim() || undefined)} />
            </label>
            <label className="text-sm">Bộ sưu tập
              <select className="input mt-1 w-full" value={cfg.filters.collectionId ?? ""} onChange={(e) => setFilter("collectionId", e.target.value || undefined)}>
                <option value="">Cả ngân hàng</option>
                {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-1"><input type="checkbox" checked={cfg.filters.approvedOnly} onChange={(e) => setFilter("approvedOnly", e.target.checked)} data-testid="eb-approved" /> Chỉ câu đã duyệt</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={cfg.filters.avoidUsed} onChange={(e) => setFilter("avoidUsed", e.target.checked)} /> Tránh câu đã dùng ở đề khác</label>
          </div>
          <p className="text-xs text-slate-500">Câu bị đánh dấu trùng và câu chưa đủ đáp án không được chọn.</p>
        </section>

        <section className="card space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-700">
            Ma trận
            <label className="ml-auto flex items-center gap-1 text-xs font-normal">
              <input type="checkbox" checked={!!cfg.cells} onChange={(e) => set("cells", e.target.checked ? cellsOf(cfg) : undefined)} data-testid="eb-manual-cells" /> Tự chỉnh từng ô
            </label>
          </div>
          {!cfg.cells && (
            <div className="flex flex-wrap items-end gap-3 text-sm">
              {KINDS.map((k) => <label key={k} className="text-xs text-slate-600">{k}<br /><Num value={cfg.parts[k]} max={k === "TN" ? 40 : k === "DS" ? 10 : 12} onChange={(n) => set("parts", { ...cfg.parts, [k]: n })} testId={`eb-part-${k}`} /></label>)}
              <span className="text-slate-400">|</span>
              {LEVELS.map((l) => <label key={l} className="text-xs text-slate-600">{l} (%)<br /><Num value={cfg.ratios[l]} onChange={(n) => set("ratios", { ...cfg.ratios, [l]: n })} /></label>)}
            </div>
          )}
          <table className="w-full text-sm" data-testid="eb-matrix">
            <thead><tr className="text-xs text-slate-500"><th className="text-left font-medium">Phần</th>{LEVELS.map((l) => <th key={l} className="font-medium">{l}</th>)}<th className="font-medium">Cộng</th></tr></thead>
            <tbody>
              {KINDS.map((k) => (
                <tr key={k} className="border-t border-slate-100">
                  <td className="py-1 text-xs">{KIND_LABEL[k]}</td>
                  {LEVELS.map((l) => {
                    const sh = shortageOf(k, l);
                    return (
                      <td key={l} className={`py-1 text-center ${sh ? "bg-red-50" : ""}`}>
                        {cfg.cells ? <Num value={cfg.cells[k][l]} max={40} className="w-14" onChange={(n) => set("cells", { ...cfg.cells!, [k]: { ...cfg.cells![k], [l]: n } })} testId={`eb-cell-${k}-${l}`} /> : <span className="font-medium">{cells[k][l]}</span>}
                        <div className={`text-[11px] ${sh ? "font-medium text-red-700" : "text-slate-400"}`}>có {plan ? plan.available[k][l] : "…"}</div>
                      </td>
                    );
                  })}
                  <td className="text-center font-medium">{LEVELS.reduce((s, l) => s + cells[k][l], 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-3 text-xs text-slate-600" data-testid="eb-plan">
            <span>Tổng {total} câu.</span>
            {plan && <span>Tỉ lệ điểm: NB {plan.share.NB}% · TH {plan.share.TH}% · VD {plan.share.VD}%</span>}
            {plan && plan.incomplete > 0 && <span className="text-amber-700">{plan.incomplete} câu thỏa bộ lọc nhưng thiếu đáp án hoặc mức độ, không được chọn.</span>}
            {plan && plan.shortages.length > 0 && <span className="font-medium text-red-700" data-testid="eb-shortage">Thiếu câu ở {plan.shortages.length} ô (tô đỏ).</span>}
          </div>
        </section>

        <section className="card space-y-3 p-4">
          <div className="text-sm font-semibold text-slate-700">Mã đề và bản in</div>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="text-xs text-slate-600">Số mã đề<br /><Num value={cfg.versions} min={1} max={24} onChange={(n) => set("versions", n)} testId="eb-versions" /></label>
            <label className="text-xs text-slate-600">Mã đề tự đặt (bỏ trống = 101, 102, …)<br /><input className="input w-56 px-2 py-1" placeholder="vd. 132, 209, 357, 485" value={codesText} onChange={(e) => setCodesText(e.target.value)} /></label>
            <label className="text-xs text-slate-600">Seed trộn<br /><Num value={cfg.seed} max={2147483647} className="w-28" onChange={(n) => set("seed", n)} /></label>
            <button className="btn-secondary px-2 py-1 text-xs" onClick={() => set("seed", Math.floor(Math.random() * 1_000_000))}>Seed mới</button>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-1"><input type="checkbox" checked={cfg.shuffleQuestions} onChange={(e) => set("shuffleQuestions", e.target.checked)} /> Trộn thứ tự câu trong từng phần</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={cfg.shuffleOptions} onChange={(e) => set("shuffleOptions", e.target.checked)} /> Trộn phương án A–D</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={cfg.shuffleItems} onChange={(e) => set("shuffleItems", e.target.checked)} /> Trộn ý a–d (Đúng/Sai)</label>
          </div>
          <div className="flex flex-wrap items-end gap-4 text-sm">
            <label className="text-xs text-slate-600">Mẫu LaTeX<br />
              <select className="input mt-1" value={cfg.templateId ?? ""} onChange={(e) => set("templateId", e.target.value || null)}>
                <option value="">Dựng sẵn của hệ thống</option>
                {templates.filter((t) => t.kind === "trondethi").map((t) => <option key={t.id} value={t.id}>{t.name} (gói trondethi)</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={cfg.answerKeys} onChange={(e) => set("answerKeys", e.target.checked)} /> Bảng đáp án</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={cfg.markingGuide} disabled={!!cfg.templateId} onChange={(e) => set("markingGuide", e.target.checked)} /> Hướng dẫn chấm</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={cfg.specification} disabled={!!cfg.templateId} onChange={(e) => set("specification", e.target.checked)} /> Bảng đặc tả</label>
          </div>
          {cfg.templateId && <p className="text-xs text-slate-500">Với gói trondethi, việc trộn và in đáp án do gói thực hiện khi biên dịch (theo seed), hướng dẫn chấm và đặc tả chưa có trong gói.</p>}
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-secondary" disabled={!!busy} onClick={() => run("save", async () => { const sid = await save(); setMsg("Đã lưu."); if (!id) onSaved(sid); })} data-testid="eb-save">Lưu</button>
          <button className="btn-primary" disabled={!!busy || total === 0} onClick={() => generate(false)} data-testid="eb-generate">{busy === "gen" ? "Đang chọn câu…" : detail?.status === "generated" ? "Chọn lại câu và sinh đề" : "Chọn câu và sinh đề"}</button>
          {detail?.status === "generated" && <button className="btn-secondary" disabled={!!busy} onClick={() => generate(true)} data-testid="eb-reshuffle">Giữ câu, trộn lại theo seed</button>}
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={allowShortage} onChange={(e) => setAllowShortage(e.target.checked)} data-testid="eb-allow-shortage" /> Vẫn sinh khi thiếu câu</label>
          {id && <button className="btn-secondary ml-auto text-red-700" disabled={!!busy} onClick={() => { if (window.confirm("Xóa đề này? Tài liệu LaTeX đã sinh vẫn được giữ trong LaTeX Studio.")) run("del", async () => { await api(`/api/exam-sets/${id}`, { method: "DELETE" }); onDeleted(); }); }}>Xóa</button>}
        </div>
        {msg && <p className="rounded bg-emerald-50 p-2 text-sm text-emerald-800" data-testid="eb-msg">{msg}</p>}
        {err && <p className="rounded bg-red-50 p-2 text-sm text-red-700" role="alert" data-testid="eb-error">{err}</p>}
      </div>

      <div className="space-y-4">
        {detail?.status === "generated" ? (
          <>
            <section className="card space-y-2 p-4" data-testid="eb-result">
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-sm font-semibold text-slate-700">Đề đã sinh · {detail.versions.length} mã đề · {detail.questions.length} câu</div>
                {detail.document && <a className="btn-primary ml-auto px-3 py-1 text-sm" href={`/latex-editor?doc=${detail.document.id}`} data-testid="eb-open-doc">Mở trong LaTeX Studio để biên dịch, xuất PDF/zip</a>}
                {detail.versions.some((v) => v.key) && <a className="btn-secondary px-3 py-1 text-sm" href={`/api/exam-sets/${detail.id}/answers`} data-testid="eb-csv">Đáp án .csv</a>}
              </div>
              {detail.generated_at && <p className="text-xs text-slate-500">Sinh lúc {formatDateTime(detail.generated_at)}. Mỗi mã đề lưu bản chụp câu hỏi tại thời điểm sinh; sửa câu trong ngân hàng sau đó không làm đổi đề này cho tới khi sinh lại.</p>}
              {detail.shortages.length > 0 && (
                <p className="rounded bg-amber-50 p-2 text-xs text-amber-800">Đề đang thiếu: {detail.shortages.map((s) => `${s.kind} ${s.level} (${s.have}/${s.need})`).join(", ")}.</p>
              )}
              {result && result.issues.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-amber-700">{result.issues.length} lưu ý kiểm tra câu hỏi</summary>
                  <ul className="mt-1 list-disc pl-5">{result.issues.map((i, n) => <li key={n} className={i.severity === "error" ? "text-red-700" : "text-amber-700"}>{i.questionId}: {i.message}</li>)}</ul>
                </details>
              )}
            </section>

            <section className="card overflow-x-auto p-4">
              <div className="mb-2 text-sm font-semibold text-slate-700">Đáp án các mã đề</div>
              <table className="text-xs" data-testid="eb-key">
                <tbody>
                  {detail.versions.map((v) => (
                    <tr key={v.code} className="border-t border-slate-100 align-top">
                      <td className="pr-3 font-semibold">{v.code}</td>
                      {v.key ? (
                        <td className="font-mono">
                          <div>I: {v.key.TN.map((a, i) => `${i + 1}${a}`).join(" ")}</div>
                          {v.key.DS.length > 0 && <div>II: {v.key.DS.map((a, i) => `${i + 1}.${a}`).join(" ")}</div>}
                          {v.key.TLN.length > 0 && <div>III: {v.key.TLN.map((a, i) => `${i + 1}) ${a}`).join("  ")}</div>}
                          {(() => { const b = result?.balance.find((x) => x.code === v.code); return b ? <div className="text-slate-400">A {b.A} · B {b.B} · C {b.C} · D {b.D}</div> : null; })()}
                        </td>
                      ) : <td className="text-slate-500">Gói trondethi in đáp án khi biên dịch (\tatcadapan).</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="card p-4">
              <div className="mb-2 text-sm font-semibold text-slate-700">Câu trong đề gốc</div>
              <ol className="space-y-2" data-testid="eb-questions">
                {detail.questions.map((q, i) => (
                  <li key={q.questionId} className="rounded border border-slate-100 p-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold">{i + 1}.</span>
                      <span className="badge bg-slate-100 text-slate-700">{q.kind} · {q.level}</span>
                      <span className="font-mono text-slate-600">{q.code}</span>
                      {q.typeName && <span className="text-slate-500">{q.typeName}</span>}
                      {q.reviewStatus !== "approved" && <span className="badge bg-amber-50 text-amber-700">chưa duyệt</span>}
                      <span className="ml-auto flex gap-1">
                        <button className={`px-2 py-0.5 text-xs ${q.pinned ? "btn-primary" : "btn-secondary"}`} disabled={!!busy} onClick={() => togglePin(q.questionId)} title="Câu ghim luôn được giữ khi chọn lại">{q.pinned ? "Đã ghim" : "Ghim"}</button>
                        <button className="btn-secondary px-2 py-0.5 text-xs" disabled={!!busy} onClick={() => swap(q.questionId)} data-testid="eb-swap">{busy === `swap-${q.questionId}` ? "…" : "Đổi câu"}</button>
                        <a className="btn-secondary px-2 py-0.5 text-xs" href={`/question-bank/review?ids=${q.questionId}`}>Sửa</a>
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-slate-700">{q.stem}</p>
                  </li>
                ))}
              </ol>
            </section>
          </>
        ) : (
          <section className="card p-4 text-sm text-slate-600">
            <p className="font-medium text-slate-700">Cách dùng</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>Chọn nguồn câu (lớp, chương/bài, bộ sưu tập). Mặc định chỉ lấy câu đã duyệt.</li>
              <li>Đặt số câu từng phần và tỉ lệ mức độ (mặc định 4:3:3), hoặc tự chỉnh từng ô. Ô tô đỏ là ô ngân hàng chưa đủ câu.</li>
              <li>Bấm “Chọn câu và sinh đề”: máy chọn câu xoay vòng theo dạng toán, trộn mã đề theo seed và tạo tài liệu LaTeX có đáp án, hướng dẫn chấm, bảng đặc tả.</li>
              <li>Đổi từng câu không ưng, ghim câu muốn giữ, rồi mở LaTeX Studio để biên dịch và xuất PDF/zip.</li>
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}
