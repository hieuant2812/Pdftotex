"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client-api";
import { PageHeader, formatBytes, formatDateTime } from "./ui";

interface TemplateRow {
  id: string;
  owner_id: string | null;
  name: string;
  description: string | null;
  kind: "builtin" | "trondethi" | "custom";
  engine: string;
  preamble: string;
  detected: { packages?: string[]; commands?: string[]; environments?: string[]; tikzStyles?: string[]; questionStyle?: string; documentClass?: string | null; providesPackage?: string | null };
  files: { id: string; filename: string; size_bytes: number }[];
}
interface DocError { file: string | null; line: number | null; message: string; context?: string }
interface DocRow {
  id: string;
  title: string;
  template_id: string | null;
  template_name: string | null;
  exam_id: string | null;
  exam_title: string | null;
  source?: string;
  engine: string;
  compile_status: "not_compiled" | "compiled" | "failed";
  compiled_version: number | null;
  errors: DocError[];
  warnings: string[];
  page_count: number | null;
  current_version: number;
  updated_at: string;
  pdf_key: string | null;
}
interface Version { version: number; origin: string; created_at: string; updated_at: string; size: number }
interface Issue { severity: "error" | "warning"; questionId: string | null; message: string }
interface ExportRow { id: string; format: string; filename: string | null; size_bytes: number | null; status: string; verified: boolean; created_at: string; checks: { blockers?: string[] } }
interface ExamItem { id: string; title: string; grade: number | null }

const KIND_LABEL = { builtin: "Dựng sẵn", trondethi: "Gói trondethi", custom: "Mẫu riêng" } as const;
const ORIGIN_LABEL: Record<string, string> = { generate: "sinh từ đề", edit: "lưu", autosave: "tự lưu", restore: "khôi phục" };

export function LatexStudio({ initialDocId }: { initialDocId: string | null }) {
  const [tab, setTab] = useState<"docs" | "templates">("docs");
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [current, setCurrent] = useState<DocRow | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => setTemplates((await api<{ templates: TemplateRow[] }>("/api/latex/templates")).templates), []);
  const loadDocs = useCallback(async () => setDocs((await api<{ documents: DocRow[] }>("/api/latex/documents")).documents), []);
  const open = useCallback(async (id: string) => {
    setErr(null);
    setCurrent(await api<DocRow>(`/api/latex/documents/${id}`));
  }, []);

  useEffect(() => {
    Promise.all([loadTemplates(), loadDocs()]).catch((e) => setErr((e as Error).message));
    if (initialDocId) open(initialDocId).catch((e) => setErr((e as Error).message));
  }, [loadTemplates, loadDocs, open, initialDocId]);

  return (
    <div>
      <PageHeader
        title="LaTeX Studio"
        description="Soạn tài liệu LaTeX theo mẫu của Thầy/Cô, biên dịch thật trong hộp cát, xem lỗi theo dòng, xuất .tex/.zip/.json/PDF."
        actions={
          <div className="flex gap-1">
            <button className={tab === "docs" ? "btn-primary" : "btn-secondary"} onClick={() => setTab("docs")} data-testid="latex-tab-docs">Tài liệu</button>
            <button className={tab === "templates" ? "btn-primary" : "btn-secondary"} onClick={() => setTab("templates")} data-testid="latex-tab-templates">Quản lý mẫu</button>
          </div>
        }
      />
      {err && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-700" role="alert">{err}</p>}
      {tab === "templates" ? (
        <TemplateManager templates={templates} reload={loadTemplates} />
      ) : current ? (
        <DocumentEditor key={current.id} doc={current} templates={templates} onClose={() => { setCurrent(null); loadDocs(); }} onChanged={(d) => setCurrent(d)} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <div className="card p-4">
            <div className="mb-2 text-sm font-medium text-slate-700">Tài liệu của tôi ({docs.length})</div>
            {docs.length === 0 ? <p className="text-sm text-slate-400">Chưa có tài liệu.</p> : (
              <ul className="divide-y divide-slate-100" data-testid="latex-doc-list">
                {docs.map((d) => (
                  <li key={d.id}>
                    <button className="flex w-full flex-wrap items-center gap-2 py-2 text-left text-sm hover:bg-slate-50" onClick={() => open(d.id).catch((e) => setErr((e as Error).message))}>
                      <span className="font-medium text-slate-800">{d.title}</span>
                      <span className="text-xs text-slate-500">{d.template_name ?? "không mẫu"}{d.exam_title ? ` · ${d.exam_title}` : ""}</span>
                      <span className={`badge ml-auto ${d.compile_status === "compiled" ? "bg-emerald-50 text-emerald-700" : d.compile_status === "failed" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600"}`}>
                        {d.compile_status === "compiled" ? `Biên dịch được${d.page_count ? ` · ${d.page_count} trang` : ""}` : d.compile_status === "failed" ? "Lỗi biên dịch" : "Chưa biên dịch"}
                      </span>
                      <span className="text-xs text-slate-400">{formatDateTime(d.updated_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <NewDocument templates={templates} onCreated={async (d, issues, skipped) => { await loadDocs(); setCurrent(d); if (issues.length || skipped.length) setErr(null); }} />
        </div>
      )}
    </div>
  );
}

function NewDocument({ templates, onCreated }: { templates: TemplateRow[]; onCreated: (d: DocRow, issues: Issue[], skipped: string[]) => void }) {
  const [kind, setKind] = useState<"exam" | "blank">("exam");
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [examId, setExamId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"bank" | "exam">("bank");
  const [school, setSchool] = useState("");
  const [examTitle, setExamTitle] = useState("ĐỀ KIỂM TRA");
  const [duration, setDuration] = useState("90 phút");
  const [approvedOnly, setApprovedOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [report, setReport] = useState<{ issues: Issue[]; skipped: string[] } | null>(null);

  useEffect(() => {
    api<{ items: ExamItem[] }>("/api/exams?limit=100").then((r) => setExams(r.items)).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!templateId && templates.length) setTemplateId(templates.find((t) => t.kind === "builtin")?.id ?? templates[0].id);
  }, [templates, templateId]);

  const create = async () => {
    setErr(null);
    setBusy(true);
    try {
      const exam = exams.find((e) => e.id === examId);
      const body = kind === "blank"
        ? { kind, title: title || "Tài liệu mới", templateId: templateId || null }
        : { kind, title: title || `${exam?.title ?? "Đề"} (${mode === "bank" ? "ngân hàng" : "đề"})`, templateId, examId, mode, approvedOnly,
            header: { school: school || undefined, title: examTitle, subject: "Toán", grade: exam?.grade ? String(exam.grade) : undefined, duration } };
      const r = await api<{ document: DocRow; issues: Issue[]; skipped: string[] }>("/api/latex/documents", { method: "POST", json: body });
      setReport({ issues: r.issues, skipped: r.skipped });
      onCreated(r.document, r.issues, r.skipped);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card space-y-3 p-4" data-testid="latex-new">
      <div className="text-sm font-medium text-slate-700">Tạo tài liệu</div>
      <div className="flex gap-3 text-sm">
        <label className="flex items-center gap-1"><input type="radio" checked={kind === "exam"} onChange={() => setKind("exam")} /> Từ câu hỏi của một đề</label>
        <label className="flex items-center gap-1"><input type="radio" checked={kind === "blank"} onChange={() => setKind("blank")} /> Trống</label>
      </div>
      <label className="block text-sm"><span className="label">Mẫu</span>
        <select className="input" value={templateId} onChange={(e) => setTemplateId(e.target.value)} data-testid="latex-new-template">
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({KIND_LABEL[t.kind]})</option>)}
        </select>
      </label>
      {kind === "exam" && (
        <>
          <label className="block text-sm"><span className="label">Đề</span>
            <select className="input" value={examId} onChange={(e) => setExamId(e.target.value)} data-testid="latex-new-exam">
              <option value="">Chọn đề…</option>
              {exams.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-3 text-sm">
            <label className="flex items-center gap-1"><input type="radio" checked={mode === "bank"} onChange={() => setMode("bank")} /> Ngân hàng (kèm đáp án, lời giải)</label>
            <label className="flex items-center gap-1"><input type="radio" checked={mode === "exam"} onChange={() => setMode("exam")} /> Đề thi (đáp án ở cuối)</label>
          </div>
          <label className="block text-sm"><span className="label">Tên trường</span><input className="input" value={school} onChange={(e) => setSchool(e.target.value)} placeholder="TRƯỜNG THPT ..." /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm"><span className="label">Tiêu đề</span><input className="input" value={examTitle} onChange={(e) => setExamTitle(e.target.value)} /></label>
            <label className="text-sm"><span className="label">Thời gian</span><input className="input" value={duration} onChange={(e) => setDuration(e.target.value)} /></label>
          </div>
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={approvedOnly} onChange={(e) => setApprovedOnly(e.target.checked)} /> Chỉ câu đã duyệt</label>
        </>
      )}
      <label className="block text-sm"><span className="label">Tên tài liệu</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tự đặt nếu để trống" data-testid="latex-new-title" /></label>
      <button className="btn-primary w-full" onClick={create} disabled={busy || (kind === "exam" && !examId) || !templateId} data-testid="latex-create">{busy ? "Đang tạo…" : "Tạo"}</button>
      {err && <p className="rounded bg-red-50 p-2 text-sm text-red-700" role="alert">{err}</p>}
      {report && <IssueList issues={report.issues} skipped={report.skipped} />}
    </div>
  );
}

function IssueList({ issues, skipped = [] }: { issues: Issue[]; skipped?: string[] }) {
  if (!issues.length && !skipped.length) return <p className="text-xs text-emerald-700">Không phát hiện lỗi ở câu hỏi.</p>;
  const errs = issues.filter((i) => i.severity === "error");
  return (
    <details className="text-xs" open={errs.length > 0} data-testid="latex-issues">
      <summary className="cursor-pointer text-slate-700">Kiểm tra câu hỏi: {errs.length} lỗi, {issues.length - errs.length} lưu ý{skipped.length ? `, ${skipped.length} câu chưa đưa vào (thiếu đáp án)` : ""}</summary>
      <ul className="mt-1 max-h-48 space-y-0.5 overflow-auto">
        {issues.map((i, k) => <li key={k} className={i.severity === "error" ? "text-red-700" : "text-amber-700"}><span className="font-mono">{i.questionId}</span>: {i.message}</li>)}
        {skipped.map((s) => <li key={s} className="text-amber-700"><span className="font-mono">{s}</span>: chưa đủ đáp án nên chưa đưa vào tài liệu</li>)}
      </ul>
    </details>
  );
}

function DocumentEditor({ doc, templates, onClose, onChanged }: { doc: DocRow; templates: TemplateRow[]; onClose: () => void; onChanged: (d: DocRow) => void }) {
  const [source, setSource] = useState(doc.source ?? "");
  const [saved, setSaved] = useState(doc.source ?? "");
  const [title, setTitle] = useState(doc.title);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [stamp, setStamp] = useState(Date.now());
  const [versions, setVersions] = useState<Version[]>([]);
  const [exports, setExports] = useState<ExportRow[]>([]);
  const [exportReport, setExportReport] = useState<{ blocked: boolean; blockers: string[]; issues: Issue[]; export: ExportRow } | null>(null);
  const [final, setFinal] = useState(true);
  const ta = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);

  const loadMeta = useCallback(async () => {
    const [v, e] = await Promise.all([
      api<{ versions: Version[] }>(`/api/latex/documents/${doc.id}/versions`),
      api<{ exports: ExportRow[] }>(`/api/latex/documents/${doc.id}/export`),
    ]);
    setVersions(v.versions);
    setExports(e.exports);
  }, [doc.id]);
  useEffect(() => { loadMeta().catch(() => undefined); }, [loadMeta]);

  // Tự lưu 4 giây sau lần gõ cuối (gộp vào một bản "tự lưu").
  useEffect(() => {
    if (source === saved) return;
    const t = setTimeout(async () => {
      try {
        const d = await api<DocRow>(`/api/latex/documents/${doc.id}`, { method: "PATCH", json: { source, origin: "autosave" } });
        setSaved(source);
        setStatus(`Đã tự lưu lúc ${new Date().toLocaleTimeString("vi-VN")}`);
        onChanged({ ...d });
      } catch (e) {
        setStatus(`Tự lưu lỗi: ${(e as Error).message}`);
      }
    }, 4000);
    return () => clearTimeout(t);
  }, [source, saved, doc.id, onChanged]);

  const save = async () => {
    setBusy("save");
    setErr(null);
    try {
      const d = await api<DocRow>(`/api/latex/documents/${doc.id}`, { method: "PATCH", json: { source, title, origin: "edit" } });
      setSaved(source);
      onChanged(d);
      setStatus(`Đã lưu phiên bản ${d.current_version}`);
      await loadMeta();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const compile = async () => {
    setBusy("compile");
    setErr(null);
    try {
      if (source !== saved) {
        await api<DocRow>(`/api/latex/documents/${doc.id}`, { method: "PATCH", json: { source, origin: "autosave" } });
        setSaved(source);
      }
      const r = await api<{ document: DocRow }>(`/api/latex/documents/${doc.id}/compile`, { method: "POST" });
      onChanged(r.document);
      setPage(1);
      setStamp(Date.now());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const doExport = async (format: "tex" | "zip" | "json" | "pdf") => {
    setBusy(`export-${format}`);
    setErr(null);
    try {
      if (source !== saved) {
        await api(`/api/latex/documents/${doc.id}`, { method: "PATCH", json: { source, origin: "edit" } });
        setSaved(source);
      }
      const r = await api<{ blocked: boolean; blockers: string[]; issues: Issue[]; export: ExportRow }>(`/api/latex/documents/${doc.id}/export`, { method: "POST", json: { format, final } });
      setExportReport(r);
      const d = await api<DocRow>(`/api/latex/documents/${doc.id}`);
      onChanged(d);
      setStamp(Date.now());
      await loadMeta();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const restore = async (v: number) => {
    setBusy("restore");
    try {
      const d = await api<DocRow>(`/api/latex/documents/${doc.id}`, { method: "PATCH", json: { restoreVersion: v } });
      setSource(d.source ?? "");
      setSaved(d.source ?? "");
      onChanged(d);
      setStatus(`Đã khôi phục phiên bản ${v} thành phiên bản ${d.current_version}`);
      await loadMeta();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const changeTemplate = async (templateId: string) => {
    try {
      onChanged(await api<DocRow>(`/api/latex/documents/${doc.id}`, { method: "PATCH", json: { templateId: templateId || null } }));
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const goLine = (line: number) => {
    const el = ta.current;
    if (!el) return;
    const lines = source.split("\n");
    const start = lines.slice(0, line - 1).reduce((s, l) => s + l.length + 1, 0);
    el.focus();
    el.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    el.scrollTop = Math.max(0, (line - 5) * 20);
  };

  const lineCount = source.split("\n").length;
  const stale = doc.compiled_version !== null && doc.compiled_version !== doc.current_version;
  const errorLines = new Set(doc.compile_status === "failed" ? doc.errors.filter((e) => e.file === "main.tex" && e.line).map((e) => e.line!) : []);

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <button className="btn-ghost" onClick={onClose}>← Danh sách</button>
        <input className="input w-72" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Tên tài liệu" />
        <select className="input w-64" value={doc.template_id ?? ""} onChange={(e) => changeTemplate(e.target.value)} aria-label="Mẫu">
          <option value="">Không dùng mẫu</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <span className="text-xs text-slate-500">phiên bản {doc.current_version} · {doc.engine}</span>
        <span className="text-xs text-slate-500" data-testid="latex-save-status">{source !== saved ? "Có thay đổi chưa lưu" : status}</span>
        <span className="ml-auto flex gap-2">
          <button className="btn-secondary" onClick={save} disabled={busy !== null} data-testid="latex-save">Lưu phiên bản</button>
          <button className="btn-primary" onClick={compile} disabled={busy !== null} data-testid="latex-compile">{busy === "compile" ? "Đang biên dịch…" : "Biên dịch"}</button>
        </span>
      </div>
      {err && <p className="rounded bg-red-50 p-2 text-sm text-red-700" role="alert" data-testid="latex-error">{err}</p>}
      <div className="grid gap-3 xl:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="flex h-[70vh] font-mono text-xs leading-5">
            <div ref={gutter} className="select-none overflow-hidden bg-slate-50 px-2 py-2 text-right text-slate-400" aria-hidden>
              {Array.from({ length: lineCount }, (_, i) => <div key={i} className={errorLines.has(i + 1) ? "bg-red-100 text-red-700" : ""}>{i + 1}</div>)}
            </div>
            <textarea ref={ta} className="h-full flex-1 resize-none p-2 outline-none" spellCheck={false} value={source} wrap="off"
              onChange={(e) => setSource(e.target.value)} onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }} data-testid="latex-source" />
          </div>
        </div>
        <div className="space-y-3">
          <div className="card p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium text-slate-700">Xem trước</span>
              <span className={`badge ${doc.compile_status === "compiled" ? "bg-emerald-50 text-emerald-700" : doc.compile_status === "failed" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600"}`} data-testid="latex-compile-status">
                {doc.compile_status === "compiled" ? `Biên dịch được · ${doc.page_count ?? "?"} trang` : doc.compile_status === "failed" ? "Lỗi biên dịch" : "Chưa biên dịch"}
              </span>
              {stale && <span className="badge bg-amber-50 text-amber-800">Bản xem trước là phiên bản {doc.compiled_version}</span>}
              {doc.pdf_key && (
                <>
                  <span className="ml-auto flex items-center gap-1">
                    <button className="btn-ghost px-2 py-0.5" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>‹</button>
                    <span className="text-xs">{page}/{doc.page_count ?? "?"}</span>
                    <button className="btn-ghost px-2 py-0.5" onClick={() => setPage((p) => Math.min(doc.page_count ?? p, p + 1))} disabled={page >= (doc.page_count ?? 1)}>›</button>
                  </span>
                  <a className="text-xs text-brand-600 underline" href={`/api/latex/documents/${doc.id}/pdf?t=${stamp}`} target="_blank" rel="noopener noreferrer">Mở PDF</a>
                </>
              )}
            </div>
            {doc.compile_status === "failed" && (
              <ul className="mb-2 space-y-1 text-sm" data-testid="latex-errors">
                {doc.errors.map((e, i) => (
                  <li key={i} className="rounded bg-red-50 px-2 py-1 text-red-800">
                    {e.line && e.file === "main.tex" ? <button className="mr-1 font-mono underline" onClick={() => goLine(e.line!)}>dòng {e.line}</button> : e.file && <span className="mr-1 font-mono">{e.file}{e.line ? `:${e.line}` : ""}</span>}
                    {e.message}{e.context ? <span className="ml-1 font-mono text-xs text-red-600">{e.context}</span> : null}
                  </li>
                ))}
              </ul>
            )}
            {doc.pdf_key ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/latex/documents/${doc.id}/page?n=${page}&t=${stamp}`} alt={`Trang ${page}`} className="w-full rounded border border-slate-200" data-testid="latex-preview" />
            ) : <div className="flex h-64 items-center justify-center text-sm text-slate-400">Chưa có bản PDF</div>}
            {doc.warnings.length > 0 && (
              <details className="mt-2 text-xs text-slate-600"><summary className="cursor-pointer">{doc.warnings.length} cảnh báo</summary>
                <ul className="mt-1 max-h-40 overflow-auto">{doc.warnings.map((w, i) => <li key={i} className="font-mono">{w}</li>)}</ul>
              </details>
            )}
          </div>

          <div className="card space-y-2 p-3" data-testid="latex-export">
            <div className="text-sm font-medium text-slate-700">Xuất bản</div>
            <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={final} onChange={(e) => setFinal(e.target.checked)} data-testid="latex-final" /> Bản cuối (chặn khi còn lỗi biên dịch hoặc lỗi câu hỏi)</label>
            <div className="flex flex-wrap gap-2">
              {(["pdf", "zip", "tex", "json"] as const).map((f) => (
                <button key={f} className="btn-secondary" onClick={() => doExport(f)} disabled={busy !== null} data-testid={`latex-export-${f}`}>
                  {busy === `export-${f}` ? "Đang xuất…" : `.${f}`}
                </button>
              ))}
            </div>
            {exportReport && (
              <div className="text-sm" data-testid="latex-export-result">
                {exportReport.blocked ? (
                  <div className="rounded bg-red-50 p-2 text-red-800">
                    Chưa xuất được:
                    <ul className="ml-4 list-disc">{exportReport.blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>
                  </div>
                ) : (
                  <p className="rounded bg-emerald-50 p-2 text-emerald-800">
                    Đã xuất {exportReport.export.filename} ({formatBytes(exportReport.export.size_bytes ?? 0)}){exportReport.export.format === "zip" ? ", đã mở lại gói và kiểm tra từng file" : ""}.{" "}
                    <a className="underline" href={`/api/exports/${exportReport.export.id}`} data-testid="latex-download">Tải về</a>
                  </p>
                )}
                {exportReport.issues.length > 0 && <IssueList issues={exportReport.issues} />}
              </div>
            )}
            {exports.length > 0 && (
              <details className="text-xs text-slate-600"><summary className="cursor-pointer">Lịch sử xuất bản ({exports.length})</summary>
                <ul className="mt-1 divide-y divide-slate-100">
                  {exports.map((x) => (
                    <li key={x.id} className="flex items-center gap-2 py-1">
                      <span className="font-mono">.{x.format}</span>
                      <span className={x.status === "succeeded" ? "text-emerald-700" : "text-red-700"}>{x.status === "succeeded" ? "thành công" : "bị chặn"}</span>
                      <span>{formatDateTime(x.created_at)}</span>
                      {x.status === "succeeded" && <a className="ml-auto text-brand-600 underline" href={`/api/exports/${x.id}`}>Tải</a>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          <details className="card p-3 text-sm" data-testid="latex-versions">
            <summary className="cursor-pointer text-slate-700">Lịch sử phiên bản ({versions.length})</summary>
            <ul className="mt-1 divide-y divide-slate-100">
              {versions.map((v) => (
                <li key={v.version} className="flex items-center gap-2 py-1 text-xs">
                  <span className="font-mono">v{v.version}</span>
                  <span className="text-slate-500">{ORIGIN_LABEL[v.origin] ?? v.origin}</span>
                  <span className="text-slate-400">{formatDateTime(v.updated_at)}</span>
                  <span className="text-slate-400">{formatBytes(v.size)}</span>
                  {v.version !== doc.current_version && <button className="btn-ghost ml-auto px-2 py-0.5 text-xs" onClick={() => restore(v.version)}>Khôi phục</button>}
                </li>
              ))}
            </ul>
          </details>
          <DeleteDoc id={doc.id} onDeleted={onClose} />
        </div>
      </div>
    </div>
  );
}

function DeleteDoc({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return confirm ? (
    <div className="flex items-center gap-2 text-sm">
      <span>Xóa tài liệu này?</span>
      <button className="btn-danger" onClick={async () => { await api(`/api/latex/documents/${id}`, { method: "DELETE" }); onDeleted(); }}>Xóa</button>
      <button className="btn-ghost" onClick={() => setConfirm(false)}>Thôi</button>
    </div>
  ) : <button className="btn-ghost text-red-600" onClick={() => setConfirm(true)}>Xóa tài liệu</button>;
}

function TemplateManager({ templates, reload }: { templates: TemplateRow[]; reload: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [preamble, setPreamble] = useState("");
  const [engine, setEngine] = useState("xelatex");
  const [files, setFiles] = useState<FileList | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const create = async () => {
    setErr(null);
    setNote(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("name", name);
      fd.set("description", description);
      fd.set("engine", engine);
      fd.set("preamble", preamble);
      for (const f of Array.from(files ?? [])) fd.append("files", f);
      const t = await api<TemplateRow>("/api/latex/templates", { method: "POST", body: fd });
      setNote(`Đã tạo mẫu "${t.name}" (${KIND_LABEL[t.kind]}).`);
      setName(""); setDescription(""); setPreamble(""); setFiles(null);
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_400px]">
      <div className="space-y-3">
        {templates.map((t) => <TemplateCard key={t.id} t={t} reload={reload} />)}
      </div>
      <div className="card space-y-3 p-4" data-testid="latex-template-new">
        <div className="text-sm font-medium text-slate-700">Tạo mẫu mới</div>
        <p className="text-xs text-slate-500">Tải gói của Thầy/Cô (ví dụ trondethi.sty) lên đây. File được lưu riêng cho tài khoản này, không công khai. Máy tự nhận diện gói, lệnh và môi trường trong file.</p>
        <label className="block text-sm"><span className="label">Tên mẫu</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} data-testid="latex-template-name" /></label>
        <label className="block text-sm"><span className="label">Mô tả</span><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <label className="block text-sm"><span className="label">Trình biên dịch</span>
          <select className="input" value={engine} onChange={(e) => setEngine(e.target.value)}><option value="xelatex">XeLaTeX</option><option value="lualatex">LuaLaTeX</option><option value="pdflatex">pdfLaTeX</option></select>
        </label>
        <label className="block text-sm"><span className="label">Preamble thêm (tùy chọn)</span>
          <textarea className="input h-24 font-mono text-xs" value={preamble} onChange={(e) => setPreamble(e.target.value)} placeholder="\usepackage{...}" /></label>
        <label className="block text-sm"><span className="label">File .sty / .cls / ảnh (tối đa 2 MB mỗi file)</span>
          <input type="file" multiple accept=".sty,.cls,.tex,.def,.cfg,.clo,.png,.jpg,.jpeg,.pdf" onChange={(e) => setFiles(e.target.files)} data-testid="latex-template-files" /></label>
        <button className="btn-primary w-full" onClick={create} disabled={busy || !name.trim()} data-testid="latex-template-create">{busy ? "Đang tạo…" : "Tạo mẫu"}</button>
        {err && <p className="rounded bg-red-50 p-2 text-sm text-red-700" role="alert">{err}</p>}
        {note && <p className="rounded bg-emerald-50 p-2 text-sm text-emerald-800" data-testid="latex-template-note">{note}</p>}
      </div>
    </div>
  );
}

function TemplateCard({ t, reload }: { t: TemplateRow; reload: () => Promise<void> }) {
  const [err, setErr] = useState<string | null>(null);
  const d = t.detected ?? {};
  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    const fd = new FormData();
    for (const f of Array.from(list)) fd.append("files", f);
    try {
      await api(`/api/latex/templates/${t.id}/files`, { method: "POST", body: fd });
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const removeFile = async (name: string) => {
    try {
      await api(`/api/latex/templates/${t.id}/files?name=${encodeURIComponent(name)}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const remove = async () => {
    try {
      await api(`/api/latex/templates/${t.id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div className="card p-4 text-sm" data-testid="latex-template-card">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-800">{t.name}</span>
        <span className="badge bg-brand-50 text-brand-700">{KIND_LABEL[t.kind]}</span>
        {!t.owner_id && <span className="badge bg-slate-100 text-slate-600">Hệ thống</span>}
        <span className="text-xs text-slate-500">{t.engine}</span>
        {t.owner_id && <button className="btn-ghost ml-auto px-2 py-0.5 text-xs text-red-600" onClick={remove}>Xóa mẫu</button>}
      </div>
      {t.description && <p className="mb-1 text-slate-600">{t.description}</p>}
      {t.kind === "trondethi" && <p className="text-xs text-emerald-700">Nhận diện được lệnh \cauTN, \cauDS, \cauTLN: sinh đề, trộn mã đề và in đáp án bằng chính gói của Thầy/Cô.</p>}
      {t.owner_id && (
        <div className="mt-2 space-y-1 text-xs text-slate-600">
          {d.providesPackage && <div>Gói: <span className="font-mono">{d.providesPackage}</span></div>}
          {d.packages && d.packages.length > 0 && <div>Dùng gói: <span className="font-mono">{d.packages.join(", ")}</span></div>}
          {d.commands && d.commands.length > 0 && <div>Lệnh ({d.commands.length}): <span className="font-mono">{d.commands.slice(0, 40).map((c) => `\\${c}`).join(" ")}{d.commands.length > 40 ? " …" : ""}</span></div>}
          {d.environments && d.environments.length > 0 && <div>Môi trường: <span className="font-mono">{d.environments.join(", ")}</span></div>}
          <div className="flex flex-wrap items-center gap-1 pt-1">
            {t.files.map((f) => (
              <span key={f.id} className="badge bg-slate-100 text-slate-700">{f.filename} · {formatBytes(f.size_bytes)}
                <button className="ml-1 text-red-600" onClick={() => removeFile(f.filename)} aria-label={`Xóa ${f.filename}`}>×</button>
              </span>
            ))}
            <label className="btn-ghost cursor-pointer px-2 py-0.5 text-xs">+ Thêm file<input type="file" multiple className="hidden" onChange={(e) => add(e.target.files)} /></label>
          </div>
        </div>
      )}
      {err && <p className="mt-1 text-xs text-red-700">{err}</p>}
    </div>
  );
}
