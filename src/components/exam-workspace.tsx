"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toDisplayBBox, toOriginalBBox, type BBox, type Rotation } from "@/lib/geometry";
import { api } from "@/lib/client-api";
import { AutoRefresh } from "./auto-refresh";
import { ExamMetadataFields, metaToPayload, type ExamMetaForm } from "./exam-metadata-fields";
import { Icon } from "./icons";
import { JOB_STATUS, StatusBadge, formatBytes } from "./ui";

interface Page {
  id: string;
  page_number: number;
  width_px: number;
  height_px: number;
  render_dpi: number | null;
  rotation: Rotation;
  skew_correction: number;
  is_selected: boolean;
  quality: { blurScore?: number; isBlurry?: boolean; contrast?: number; lowContrast?: boolean; skewAngle?: number; skewConfidence?: number; isSkewed?: boolean };
}
interface Region {
  id: string;
  page_id: string;
  page_number: number;
  region_type: "question" | "figure" | "ocr_area";
  figure_kind: string | null;
  label: string | null;
  bbox: BBox;
}
interface Exam {
  id: string; title: string; subject: string; school_level: string | null; grade: number | null; academic_year: string | null;
  semester: string | null; exam_type: string | null; school_name: string | null; duration_minutes: number | null;
  author_name: string | null; notes: string | null; status: string; status_message: string | null; page_count: number;
}
interface Job { id: string; status: string; progress: number; progress_label: string | null; last_error: string | null; attempts: number; max_attempts: number }
interface Data {
  exam: Exam;
  pages: Page[];
  files: { id: string; original_filename: string; mime_type: string; size_bytes: string; page_count: number | null }[];
  regions: Region[];
  jobs: Job[];
  warnings: { page_id: string; message: string }[];
}

type Tool = "pan" | "question" | "figure" | "ocr_area";

const FIGURE_KINDS: { id: string; label: string }[] = [
  { id: "plane_geometry", label: "Hình học phẳng" },
  { id: "solid_geometry", label: "Hình học không gian" },
  { id: "function_graph", label: "Đồ thị hàm số" },
  { id: "variation_table", label: "Bảng biến thiên" },
  { id: "sign_table", label: "Bảng xét dấu" },
  { id: "data_table", label: "Bảng số liệu" },
  { id: "chart", label: "Biểu đồ" },
  { id: "flowchart", label: "Sơ đồ quy trình" },
  { id: "math_illustration", label: "Hình minh họa toán học" },
  { id: "real_world_simulation", label: "Hình mô phỏng thực tế" },
  { id: "photo", label: "Ảnh chụp thực tế (ngoại lệ, cần xác nhận)" },
];
const FIGURE_LABEL = Object.fromEntries(FIGURE_KINDS.map((f) => [f.id, f.label]));
const REGION_STYLE: Record<Region["region_type"], { stroke: string; fill: string; name: string }> = {
  question: { stroke: "#2f80e4", fill: "rgba(47,128,228,0.08)", name: "Câu hỏi" },
  figure: { stroke: "#d97706", fill: "rgba(217,119,6,0.08)", name: "Hình vẽ" },
  ocr_area: { stroke: "#059669", fill: "rgba(5,150,105,0.08)", name: "Vùng OCR" },
};

export function ExamWorkspace({ initial }: { initial: Data }) {
  const router = useRouter();
  const [data, setData] = useState<Data>(initial);
  useEffect(() => setData(initial), [initial]);
  const { exam, pages, regions } = data;

  const [current, setCurrent] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState<Tool>("pan");
  const [figureKind, setFigureKind] = useState("plane_geometry");
  const [enhanced, setEnhanced] = useState(false);
  const [showRegions, setShowRegions] = useState(true);
  const [panel, setPanel] = useState<"regions" | "info" | "quality">("regions");
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const page = pages[current];
  const job = data.jobs[0];
  const processing = exam.status === "uploaded" || exam.status === "processing" || job?.status === "queued" || job?.status === "running";

  const reload = useCallback(async () => {
    const d = await api<Data>(`/api/exams/${exam.id}`);
    setData(d);
  }, [exam.id]);

  const patchPage = async (p: Page, patch: Partial<{ rotation: Rotation; skewCorrection: number; isSelected: boolean }>) => {
    setError(null);
    // Cập nhật lạc quan để checkbox/xoay phản hồi ngay; hoàn tác nếu API lỗi.
    const before = p;
    setData((d) => ({
      ...d,
      pages: d.pages.map((x) => (x.id === p.id ? { ...x, ...(patch.isSelected !== undefined ? { is_selected: patch.isSelected } : {}) } : x)),
    }));
    try {
      const { page: updated } = await api<{ page: Page }>(`/api/exams/${exam.id}/pages/${p.id}`, { method: "PATCH", json: patch });
      setData((d) => ({ ...d, pages: d.pages.map((x) => (x.id === p.id ? updated : x)) }));
    } catch (e) {
      setData((d) => ({ ...d, pages: d.pages.map((x) => (x.id === before.id ? before : x)) }));
      setError((e as Error).message);
    }
  };

  const selectedCount = pages.filter((p) => p.is_selected).length;

  return (
    <div className="mx-auto max-w-[1600px]">
      <AutoRefresh active={processing} />
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/exams" className="text-xs text-brand-600 hover:underline">← Exam Studio</Link>
          <h1 className="mt-1 truncate text-lg font-semibold text-slate-900">{exam.title}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <StatusBadge status={exam.status} />
            <span>{exam.page_count} trang</span>
            {exam.grade && <span>· Lớp {exam.grade}</span>}
            {exam.academic_year && <span>· {exam.academic_year}</span>}
            {exam.status_message && <span>· {exam.status_message}</span>}
          </div>
        </div>
        <ExamActions exam={exam} job={job} onChanged={() => router.refresh()} />
      </div>

      {processing && (
        <div className="card mb-4 px-4 py-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-700">{job?.progress_label ?? "Đang chờ worker xử lý..."}</span>
            <span className="text-slate-500">{Math.round((job?.progress ?? 0) * 100)}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded bg-slate-100">
            <div className="h-full bg-brand-500 transition-all" style={{ width: `${Math.round((job?.progress ?? 0) * 100)}%` }} />
          </div>
        </div>
      )}
      {exam.status === "failed" && job && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Xử lý thất bại sau {job.attempts}/{job.max_attempts} lần: {job.last_error ?? exam.status_message}
        </div>
      )}
      {error && <div role="alert" className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      {pages.length === 0 ? (
        !processing && <div className="card p-10 text-center text-sm text-slate-500">Đề chưa có trang nào.</div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[150px_minmax(0,1fr)] xl:grid-cols-[150px_minmax(0,1fr)_340px]">
          {/* Thumbnail */}
          <aside className="card flex gap-2 overflow-x-auto p-2 lg:max-h-[calc(100vh-170px)] lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden">
            <div className="hidden px-1 pb-1 text-[11px] text-slate-500 lg:block">
              Chọn {selectedCount}/{pages.length} trang để xử lý
              <div className="mt-1 flex gap-2">
                <button className="text-brand-600 hover:underline" onClick={async () => { await api(`/api/exams/${exam.id}/pages`, { method: "POST", json: { selectAll: true } }); reload(); }}>Tất cả</button>
                <button className="text-brand-600 hover:underline" onClick={async () => { await api(`/api/exams/${exam.id}/pages`, { method: "POST", json: { selectAll: false } }); reload(); }}>Bỏ chọn</button>
              </div>
            </div>
            {pages.map((p, i) => {
              const warn = p.quality.isBlurry || p.quality.lowContrast || p.quality.isSkewed;
              return (
                <div key={p.id} className={`relative shrink-0 rounded-lg border-2 p-1 ${i === current ? "border-brand-500" : "border-transparent hover:border-slate-200"}`}>
                  <button onClick={() => setCurrent(i)} className="block w-24 lg:w-full" aria-label={`Trang ${p.page_number}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/exams/${exam.id}/pages/${p.id}/image?variant=thumb`}
                      alt={`Trang ${p.page_number}`}
                      className={`w-full rounded border border-slate-200 bg-white ${p.is_selected ? "" : "opacity-40"}`}
                      style={{ transform: `rotate(${p.rotation}deg)` }}
                      loading="lazy"
                    />
                  </button>
                  <div className="mt-1 flex items-center justify-between px-0.5 text-[11px] text-slate-600">
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={p.is_selected} onChange={(e) => patchPage(p, { isSelected: e.target.checked })} aria-label={`Chọn trang ${p.page_number}`} />
                      {p.page_number}
                    </label>
                    {warn && <Icon name="warning" className="h-3.5 w-3.5 text-amber-500" />}
                  </div>
                </div>
              );
            })}
          </aside>

          {/* Viewer */}
          <section className="card flex min-w-0 flex-col">
            <Toolbar
              zoom={zoom}
              setZoom={setZoom}
              tool={tool}
              setTool={setTool}
              figureKind={figureKind}
              setFigureKind={setFigureKind}
              enhanced={enhanced}
              setEnhanced={setEnhanced}
              showRegions={showRegions}
              setShowRegions={setShowRegions}
              onRotate={(d) => page && patchPage(page, { rotation: (((page.rotation + d) % 360) + 360) % 360 as Rotation })}
              pageLabel={page ? `${page.page_number}/${pages.length}` : ""}
              onPrev={() => setCurrent((c) => Math.max(0, c - 1))}
              onNext={() => setCurrent((c) => Math.min(pages.length - 1, c + 1))}
            />
            {page && (
              <PageCanvas
                key={page.id}
                examId={exam.id}
                page={page}
                zoom={zoom}
                setZoom={setZoom}
                tool={tool}
                enhanced={enhanced}
                regions={showRegions ? regions.filter((r) => r.page_id === page.id) : []}
                highlight={highlight}
                onCreate={async (bbox) => {
                  setError(null);
                  try {
                    const count = regions.filter((r) => r.region_type === tool).length + 1;
                    await api(`/api/exams/${exam.id}/regions`, {
                      method: "POST",
                      json: {
                        pageId: page.id,
                        regionType: tool,
                        figureKind: tool === "figure" ? figureKind : null,
                        label: tool === "question" ? `Câu ${count}` : tool === "figure" ? `Hình ${count}` : `Vùng ${count}`,
                        bbox: toOriginalBBox(bbox, page.rotation),
                      },
                    });
                    await reload();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              />
            )}
          </section>

          {/* Panel phải */}
          <aside className="card min-w-0 lg:col-span-2 xl:col-span-1 xl:max-h-[calc(100vh-170px)] xl:overflow-y-auto">
            <div className="flex border-b border-slate-200 text-sm">
              {([["regions", `Vùng (${regions.length})`], ["quality", "Chất lượng"], ["info", "Thông tin đề"]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setPanel(k)} className={`flex-1 px-3 py-2.5 ${panel === k ? "border-b-2 border-brand-500 font-medium text-brand-700" : "text-slate-500 hover:text-slate-700"}`}>{l}</button>
              ))}
            </div>
            <div className="p-4">
              {panel === "regions" && (
                <RegionList
                  regions={regions}
                  onSelect={(r) => {
                    const idx = pages.findIndex((p) => p.id === r.page_id);
                    if (idx >= 0) setCurrent(idx);
                    setShowRegions(true);
                    setHighlight(r.id);
                    setTimeout(() => setHighlight((h) => (h === r.id ? null : h)), 2500);
                  }}
                  onDelete={async (r) => {
                    await api(`/api/exams/${exam.id}/regions/${r.id}`, { method: "DELETE" });
                    await reload();
                  }}
                />
              )}
              {panel === "quality" && page && <QualityPanel page={page} pages={pages} warnings={data.warnings} onApplySkew={(v) => patchPage(page, { skewCorrection: v })} />}
              {panel === "info" && <InfoPanel exam={exam} files={data.files} onSaved={() => router.refresh()} />}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

function Toolbar(props: {
  zoom: number; setZoom: (f: (z: number) => number) => void; tool: Tool; setTool: (t: Tool) => void;
  figureKind: string; setFigureKind: (v: string) => void; enhanced: boolean; setEnhanced: (v: boolean) => void;
  showRegions: boolean; setShowRegions: (v: boolean) => void; onRotate: (d: number) => void; pageLabel: string;
  onPrev: () => void; onNext: () => void;
}) {
  const tools: { id: Tool; label: string }[] = [
    { id: "pan", label: "Di chuyển" },
    { id: "question", label: "Vùng câu hỏi" },
    { id: "figure", label: "Vùng hình vẽ" },
    { id: "ocr_area", label: "Vùng OCR" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 px-3 py-2 text-sm">
      <button className="btn-ghost px-2 py-1" onClick={props.onPrev} aria-label="Trang trước">‹</button>
      <span className="w-14 text-center text-xs text-slate-600" data-testid="page-indicator">{props.pageLabel}</span>
      <button className="btn-ghost px-2 py-1" onClick={props.onNext} aria-label="Trang sau">›</button>
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <button className="btn-ghost px-2 py-1" onClick={() => props.setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))} aria-label="Thu nhỏ"><Icon name="zoomOut" className="h-4 w-4" /></button>
      <span className="w-12 text-center text-xs text-slate-600">{Math.round(props.zoom * 100)}%</span>
      <button className="btn-ghost px-2 py-1" onClick={() => props.setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))} aria-label="Phóng to"><Icon name="zoomIn" className="h-4 w-4" /></button>
      <button className="btn-ghost px-2 py-1 text-xs" onClick={() => props.setZoom(() => 1)} title="Vừa chiều rộng"><Icon name="fit" className="h-4 w-4" /></button>
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <button className="btn-ghost px-2 py-1" onClick={() => props.onRotate(-90)} title="Xoay trái" aria-label="Xoay trái"><Icon name="rotate" className="h-4 w-4" /></button>
      <button className="btn-ghost px-2 py-1" onClick={() => props.onRotate(90)} title="Xoay phải" aria-label="Xoay phải"><Icon name="rotate" className="h-4 w-4 -scale-x-100" /></button>
      <button className={`btn-ghost px-2 py-1 ${props.enhanced ? "bg-slate-100 text-brand-700" : ""}`} onClick={() => props.setEnhanced(!props.enhanced)} title="Tăng tương phản"><Icon name="contrast" className="h-4 w-4" /></button>
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <div className="flex rounded-lg border border-slate-200 p-0.5">
        {tools.map((t) => (
          <button key={t.id} onClick={() => props.setTool(t.id)} className={`rounded-md px-2 py-1 text-xs ${props.tool === t.id ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{t.label}</button>
        ))}
      </div>
      {props.tool === "figure" && (
        <select className="input py-1 text-xs" style={{ width: "auto" }} value={props.figureKind} onChange={(e) => props.setFigureKind(e.target.value)} aria-label="Loại hình">
          {FIGURE_KINDS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      )}
      <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-600">
        <input type="checkbox" checked={props.showRegions} onChange={(e) => props.setShowRegions(e.target.checked)} /> Hiện vùng
      </label>
    </div>
  );
}

function PageCanvas({
  examId, page, zoom, setZoom, tool, enhanced, regions, highlight, onCreate,
}: {
  examId: string; page: Page; zoom: number; setZoom: (f: (z: number) => number) => void; tool: Tool; enhanced: boolean;
  regions: Region[]; highlight: string | null; onCreate: (bbox: BBox) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<SVGSVGElement>(null);
  const [baseWidth, setBaseWidth] = useState(800);
  const [draft, setDraft] = useState<BBox | null>(null);
  const dragRef = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [loaded, setLoaded] = useState(false);

  const swapped = page.rotation === 90 || page.rotation === 270;
  const aspect = swapped ? page.width_px / page.height_px : page.height_px / page.width_px;
  const width = baseWidth * zoom;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBaseWidth(Math.max(300, el.clientWidth - 32)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Ctrl/⌘ + cuộn để zoom
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => Math.min(4, Math.max(0.25, +(z * (e.deltaY < 0 ? 1.1 : 0.9)).toFixed(2))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setZoom]);

  // Cuộn tới vùng được chọn trong danh sách
  useEffect(() => {
    if (!highlight) return;
    const r = regions.find((x) => x.id === highlight);
    const el = scrollRef.current;
    if (!r || !el) return;
    const d = toDisplayBBox(r.bbox, page.rotation);
    const h = width * aspect;
    el.scrollTo({ left: Math.max(0, (d.x + d.w / 2) * width - el.clientWidth / 2 + 16), top: Math.max(0, (d.y + d.h / 2) * h - el.clientHeight / 2 + 16), behavior: "smooth" });
  }, [highlight, regions, page.rotation, width, aspect]);

  const norm = (e: React.PointerEvent) => {
    const rect = overlayRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)) };
  };

  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (tool === "pan") {
      const el = scrollRef.current!;
      dragRef.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
    } else {
      startRef.current = norm(e);
      setDraft({ ...startRef.current, w: 0, h: 0 });
    }
  };
  const onMove = (e: React.PointerEvent) => {
    if (tool === "pan" && dragRef.current) {
      const el = scrollRef.current!;
      el.scrollLeft = dragRef.current.sl - (e.clientX - dragRef.current.x);
      el.scrollTop = dragRef.current.st - (e.clientY - dragRef.current.y);
    } else if (startRef.current) {
      const p = norm(e);
      const s = startRef.current;
      setDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
    }
  };
  const onUp = () => {
    dragRef.current = null;
    if (startRef.current && draft && draft.w > 0.01 && draft.h > 0.005) onCreate(draft);
    startRef.current = null;
    setDraft(null);
  };

  const variant = enhanced ? "enhanced" : "oriented";
  const src = `/api/exams/${examId}/pages/${page.id}/image?variant=${variant}&r=${page.rotation}`;
  useEffect(() => setLoaded(false), [src]);

  return (
    <div ref={scrollRef} className="relative h-[calc(100vh-230px)] min-h-[420px] overflow-auto bg-slate-100 p-4" data-testid="page-canvas">
      <div className="relative mx-auto bg-white shadow-sm" style={{ width, height: width * aspect }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={`Trang ${page.page_number}`} className="absolute inset-0 h-full w-full select-none" draggable={false} onLoad={() => setLoaded(true)} />
        {!loaded && <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">Đang tải trang...</div>}
        <svg
          ref={overlayRef}
          className={`absolute inset-0 h-full w-full ${tool === "pan" ? "cursor-grab active:cursor-grabbing" : "cursor-crosshair"}`}
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          data-testid="region-overlay"
        >
          {regions.map((r) => {
            const d = toDisplayBBox(r.bbox, page.rotation);
            const st = REGION_STYLE[r.region_type];
            const hl = r.id === highlight;
            return (
              <g key={r.id}>
                <rect x={d.x} y={d.y} width={d.w} height={d.h} fill={hl ? "rgba(250,204,21,0.25)" : st.fill} stroke={st.stroke} strokeWidth={hl ? 3 : 1.5} vectorEffect="non-scaling-stroke" />
                <title>{`${r.label ?? st.name}${r.figure_kind ? ` · ${FIGURE_LABEL[r.figure_kind]}` : ""}`}</title>
              </g>
            );
          })}
          {draft && <rect x={draft.x} y={draft.y} width={draft.w} height={draft.h} fill="rgba(47,128,228,0.12)" stroke="#2f80e4" strokeDasharray="4 3" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
        </svg>
        {regions.map((r) => {
          const d = toDisplayBBox(r.bbox, page.rotation);
          return (
            <span key={r.id} className="pointer-events-none absolute -translate-y-full rounded-t px-1 text-[10px] font-medium text-white" style={{ left: `${d.x * 100}%`, top: `${d.y * 100}%`, background: REGION_STYLE[r.region_type].stroke }}>
              {r.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function RegionList({ regions, onSelect, onDelete }: { regions: Region[]; onSelect: (r: Region) => void; onDelete: (r: Region) => void }) {
  if (!regions.length) {
    return (
      <p className="text-sm text-slate-500">
        Chưa có vùng nào. Chọn công cụ <b>Vùng câu hỏi</b>, <b>Vùng hình vẽ</b> hoặc <b>Vùng OCR</b> rồi kéo chuột trên trang để đánh dấu.
        Ở Phase 2, OCR sẽ tự phát hiện vùng và giáo viên xác nhận.
      </p>
    );
  }
  return (
    <ul className="space-y-1.5" data-testid="region-list">
      {regions.map((r) => {
        const st = REGION_STYLE[r.region_type];
        return (
          <li key={r.id} className="group flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-sm hover:border-brand-300">
            <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: st.stroke }} />
            <button className="min-w-0 flex-1 text-left" onClick={() => onSelect(r)}>
              <span className="block truncate font-medium text-slate-700">{r.label ?? st.name}</span>
              <span className="block text-xs text-slate-500">
                Trang {r.page_number} · {st.name}{r.figure_kind ? ` · ${FIGURE_LABEL[r.figure_kind]}` : ""}
              </span>
            </button>
            <button className="btn-ghost px-1.5 py-1 opacity-60 group-hover:opacity-100" onClick={() => onDelete(r)} aria-label="Xóa vùng">
              <Icon name="trash" className="h-4 w-4" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function QualityPanel({ page, pages, warnings, onApplySkew }: { page: Page; pages: Page[]; warnings: { page_id: string; message: string }[]; onApplySkew: (v: number) => void }) {
  const q = page.quality;
  const pageWarnings = warnings.filter((w) => w.page_id === page.id);
  const totalWarn = pages.filter((p) => p.quality.isBlurry || p.quality.lowContrast || p.quality.isSkewed).length;
  const row = (label: string, value: React.ReactNode, bad?: boolean) => (
    <div className="flex justify-between py-1.5 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className={bad ? "font-medium text-amber-700" : "text-slate-800"}>{value}</span>
    </div>
  );
  return (
    <div>
      <p className="mb-3 text-xs text-slate-500">
        Kết quả kiểm tra bằng thuật toán xử lý ảnh (không phải AI), dùng để cảnh báo trước khi OCR. {totalWarn} / {pages.length} trang có cảnh báo.
      </p>
      <h3 className="text-sm font-semibold text-slate-800">Trang {page.page_number}</h3>
      <div className="mt-1 divide-y divide-slate-100">
        {row("Kích thước ảnh", `${page.width_px} × ${page.height_px}px${page.render_dpi ? ` · ${page.render_dpi} dpi` : ""}`)}
        {q.blurScore !== undefined ? (
          <>
            {row("Độ nét (Laplacian)", `${q.blurScore}${q.isBlurry ? " · có thể mờ" : ""}`, q.isBlurry)}
            {row("Độ tương phản", `${q.contrast}${q.lowContrast ? " · thấp" : ""}`, q.lowContrast)}
            {row("Độ nghiêng ước lượng", `${q.skewAngle}° (tin cậy ${Math.round((q.skewConfidence ?? 0) * 100)}%)`, q.isSkewed)}
            {row("Chỉnh nghiêng đã lưu", `${page.skew_correction}°`)}
          </>
        ) : (
          <p className="py-2 text-sm text-slate-500">Chưa có dữ liệu phân tích.</p>
        )}
      </div>
      {pageWarnings.map((w, i) => <p key={i} className="mt-2 rounded bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">{w.message}</p>)}
      {q.isSkewed && q.skewAngle !== undefined && (
        <button className="btn-secondary mt-3 w-full" onClick={() => onApplySkew(-(q.skewAngle ?? 0))}>
          Lưu chỉnh nghiêng {-(q.skewAngle ?? 0)}° cho bước OCR
        </button>
      )}
      {page.skew_correction !== 0 && <button className="btn-ghost mt-2 w-full text-xs" onClick={() => onApplySkew(0)}>Bỏ chỉnh nghiêng</button>}
      <p className="mt-3 text-xs text-slate-500">Nút tăng tương phản trên thanh công cụ tạo bản xem đã chuẩn hóa độ sáng (CLAHE), giúp đọc ảnh chụp mờ nhạt. Ảnh gốc luôn được giữ nguyên.</p>
    </div>
  );
}

function InfoPanel({ exam, files, onSaved }: { exam: Exam; files: Data["files"]; onSaved: () => void }) {
  const initial = useMemo<ExamMetaForm>(() => ({
    title: exam.title, subject: exam.subject, schoolLevel: (exam.school_level ?? "") as ExamMetaForm["schoolLevel"], grade: exam.grade ? String(exam.grade) : "",
    academicYear: exam.academic_year ?? "", semester: (exam.semester ?? "") as ExamMetaForm["semester"], examType: exam.exam_type ?? "",
    schoolName: exam.school_name ?? "", durationMinutes: exam.duration_minutes ? String(exam.duration_minutes) : "", authorName: exam.author_name ?? "", notes: exam.notes ?? "",
  }), [exam]);
  const [m, setM] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <ExamMetadataFields value={m} onChange={setM} />
      {msg && <p className={`mt-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      <button
        className="btn-primary mt-3 w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          try {
            await api(`/api/exams/${exam.id}`, { method: "PATCH", json: metaToPayload(m) });
            setMsg({ ok: true, text: "Đã lưu thông tin đề." });
            onSaved();
          } catch (e) {
            setMsg({ ok: false, text: (e as Error).message });
          } finally {
            setBusy(false);
          }
        }}
      >
        Lưu thông tin
      </button>
      <h3 className="mt-5 text-sm font-semibold text-slate-800">File nguồn</h3>
      <ul className="mt-2 space-y-1 text-xs text-slate-600">
        {files.map((f) => (
          <li key={f.id} className="flex justify-between gap-2">
            <span className="truncate">{f.original_filename}</span>
            <span className="shrink-0 text-slate-400">{f.page_count ?? "?"} trang · {formatBytes(Number(f.size_bytes))}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ExamActions({ exam, job, onChanged }: { exam: Exam; job?: Job; onChanged: () => void }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {err && <span className="text-xs text-red-600">{err}</span>}
      {job && (job.status === "queued" || job.status === "running") && (
        <button className="btn-secondary" disabled={busy} onClick={() => run(() => api(`/api/jobs/${job.id}/cancel`, { method: "POST" }))}>Hủy xử lý</button>
      )}
      {job && (job.status === "failed" || job.status === "cancelled") && (
        <button className="btn-secondary" disabled={busy} onClick={() => run(() => api(`/api/jobs/${job.id}/retry`, { method: "POST" }))}>Thử lại</button>
      )}
      {job && <span className={`badge ${JOB_STATUS[job.status]?.cls}`}>Tác vụ: {JOB_STATUS[job.status]?.label}</span>}
      {exam.status === "pages_ready" && (
        <Link href={`/exams/${exam.id}/questions`} className="btn-primary" data-testid="open-questions">Tách câu hỏi →</Link>
      )}
      {!confirm ? (
        <button className="btn-danger" onClick={() => setConfirm(true)}>Xóa đề</button>
      ) : (
        <span className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700">
          Xóa đề và toàn bộ ảnh trang?
          <button className="btn-danger px-2 py-1 text-xs" disabled={busy} onClick={() => run(async () => { await api(`/api/exams/${exam.id}`, { method: "DELETE" }); router.push("/exams"); })}>Xóa</button>
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setConfirm(false)}>Thôi</button>
        </span>
      )}
    </div>
  );
}
