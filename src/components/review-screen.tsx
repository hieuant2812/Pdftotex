"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client-api";
import { parseTrondethi } from "@/lib/trondethi";
import { MathText } from "./math-text";
import { REVIEW } from "./question-bank";
import { QuestionPreview } from "./question-preview";
import { formatDateTime } from "./ui";

interface ReviewItem {
  id: string;
  public_id: string;
  code: string | null;
  kind: "TN" | "DS" | "TLN";
  latex_source: string | null;
  difficulty: string | null;
  teacher_review_status: string;
  review_note: string | null;
  math_validation_status: string;
  answer_source: string | null;
  tikz_validation_status: string;
  has_figure: boolean;
  exam_id: string | null;
  exam_title: string | null;
  page_id: string | null;
  page_number: number | null;
  source_bbox: { x: number; y: number; w: number; h: number } | null;
  source_question_number: string | null;
  dkey: string | null;
  type_name: string | null;
  current_version: number;
  draft: { latex: string; savedAt: string } | null;
  tags: string[];
  versions: { version: number; origin: string; created_at: string; latex: string | null }[];
}
interface Similar { id: string; code: string | null; public_id: string; content: string; score: number; exam_title: string | null }

/**
 * Màn hình duyệt 3 khu vực: ảnh trang gốc | câu hỏi hiển thị | mã LaTeX.
 * Sửa mã được tự lưu nháp; bấm Lưu mới tạo phiên bản. Phím tắt: Ctrl+S lưu, Alt+→ / Alt+← chuyển câu, Alt+A duyệt.
 */
export function ReviewScreen({ query }: { query: string }) {
  const [queue, setQueue] = useState<{ id: string; teacher_review_status: string }[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [item, setItem] = useState<ReviewItem | null>(null);
  const [latex, setLatex] = useState("");
  const [level, setLevel] = useState("");
  const [note, setNote] = useState("");
  const [tags, setTags] = useState("");
  const [draftAt, setDraftAt] = useState<string | null>(null);
  const [similar, setSimilar] = useState<Similar[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  const base = useRef("");

  useEffect(() => {
    api<{ items: { id: string; teacher_review_status: string }[] }>(`/api/questions/review-queue?${query}`)
      .then((r) => setQueue(r.items))
      .catch((e) => setErr((e as Error).message));
  }, [query]);

  const loadItem = useCallback(async (id: string) => {
    setErr(null);
    setMsg(null);
    const [q, s] = await Promise.all([api<ReviewItem>(`/api/questions/${id}`), api<{ items: Similar[] }>(`/api/questions/${id}/similar`)]);
    setItem(q);
    base.current = q.latex_source ?? "";
    setLatex(q.draft?.latex ?? q.latex_source ?? "");
    setDraftAt(q.draft ? q.draft.savedAt : null);
    setLevel(q.difficulty ?? "");
    setNote(q.review_note ?? "");
    setSimilar(s.items);
    setTags(q.tags.join(", "));
  }, []);

  const currentId = queue?.[idx]?.id;
  useEffect(() => {
    if (currentId) loadItem(currentId).catch((e) => setErr((e as Error).message));
  }, [currentId, loadItem]);

  // Tự lưu nháp 2 giây sau lần gõ cuối.
  useEffect(() => {
    if (!item || latex === (item.draft?.latex ?? base.current)) return;
    const t = setTimeout(async () => {
      try {
        if (latex === base.current) await api(`/api/questions/${item.id}/draft`, { method: "DELETE" });
        else await api(`/api/questions/${item.id}/draft`, { method: "PUT", json: { latex } });
        setDraftAt(latex === base.current ? null : new Date().toISOString());
        setItem((it) => (it ? { ...it, draft: latex === base.current ? null : { latex, savedAt: new Date().toISOString() } } : it));
      } catch (e) {
        setErr(`Tự lưu nháp lỗi: ${(e as Error).message}`);
      }
    }, 2000);
    return () => clearTimeout(t);
  }, [latex, item]);

  const dirty = item !== null && (latex !== base.current || level !== (item.difficulty ?? ""));
  const parsed = useMemo(() => parseTrondethi(latex, "extract"), [latex]);

  const save = useCallback(async () => {
    if (!item) return;
    setBusy("save");
    setErr(null);
    try {
      const r = await api<{ version: number }>(`/api/questions/${item.id}`, { method: "PATCH", json: { latex, difficulty: level || null } });
      await loadItem(item.id);
      setMsg(`Đã lưu phiên bản ${r.version}.`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }, [item, latex, level, loadItem]);

  const review = useCallback(async (status: "approved" | "rejected" | "changes_requested" | "pending") => {
    if (!item) return;
    setBusy(status);
    setErr(null);
    try {
      if (dirty) {
        await api(`/api/questions/${item.id}`, { method: "PATCH", json: { latex, difficulty: level || null } });
      }
      const q = await api<ReviewItem>(`/api/questions/${item.id}/review`, { method: "POST", json: { status, note: note || undefined } });
      setQueue((qq) => qq?.map((x) => (x.id === item.id ? { ...x, teacher_review_status: q.teacher_review_status } : x)) ?? null);
      await loadItem(item.id);
      setMsg(status === "approved" ? "Đã duyệt." : status === "pending" ? "Đã chuyển về chờ duyệt." : "Đã ghi nhận.");
      if (status === "approved" && queue && idx < queue.length - 1) setIdx(idx + 1);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }, [item, dirty, latex, level, note, loadItem, queue, idx]);

  const saveTags = async () => {
    if (!item) return;
    try {
      const r = await api<{ tags: string[] }>(`/api/questions/${item.id}/tags`, { method: "PUT", json: { tags: tags.split(",").map((t) => t.trim()).filter(Boolean) } });
      setTags(r.tags.join(", "));
      setMsg("Đã lưu thẻ.");
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const markDup = async (of: string) => {
    if (!item) return;
    try {
      await api(`/api/questions/${item.id}/duplicate`, { method: "POST", json: { of } });
      setMsg("Đã đánh dấu câu này là bản trùng.");
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        save();
      } else if (e.altKey && e.key === "ArrowRight" && queue) setIdx((i) => Math.min(queue.length - 1, i + 1));
      else if (e.altKey && e.key === "ArrowLeft") setIdx((i) => Math.max(0, i - 1));
      else if (e.altKey && (e.key === "a" || e.key === "å")) {
        e.preventDefault();
        review("approved");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, review, queue]);

  if (err && !queue) return <p className="rounded bg-red-50 p-3 text-sm text-red-700">{err}</p>;
  if (!queue) return <p className="text-sm text-slate-500">Đang tải…</p>;
  if (!queue.length) return <div className="card p-6 text-center text-sm text-slate-500">Không có câu nào cần duyệt. <Link className="text-brand-600 underline" href="/question-bank">Về ngân hàng</Link></div>;
  const done = queue.filter((x) => x.teacher_review_status === "approved").length;

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center gap-2 p-3 text-sm">
        <Link href="/question-bank" className="btn-ghost">← Ngân hàng</Link>
        <button className="btn-secondary px-2" onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0} title="Alt + ←">‹</button>
        <span data-testid="review-position">Câu {idx + 1}/{queue.length}</span>
        <button className="btn-secondary px-2" onClick={() => setIdx(Math.min(queue.length - 1, idx + 1))} disabled={idx >= queue.length - 1} title="Alt + →" data-testid="review-next">›</button>
        <span className="text-xs text-slate-500">Đã duyệt {done}/{queue.length}</span>
        <div className="h-1.5 w-40 overflow-hidden rounded bg-slate-100"><div className="h-full bg-emerald-500" style={{ width: `${(done / queue.length) * 100}%` }} /></div>
        {item && <span className="font-mono font-semibold">{item.code ?? item.public_id}</span>}
        {item && <span className={`badge ${REVIEW[item.teacher_review_status]?.cls}`} data-testid="review-status">{REVIEW[item.teacher_review_status]?.label}</span>}
        <span className="ml-auto text-xs text-slate-400">Ctrl+S lưu · Alt+A duyệt · Alt+←/→ chuyển câu</span>
      </div>
      {err && <p className="rounded bg-red-50 p-2 text-sm text-red-700" role="alert" data-testid="review-error">{err}</p>}
      {msg && <p className="rounded bg-emerald-50 p-2 text-sm text-emerald-800" data-testid="review-msg">{msg}</p>}
      {item && (
        <div className="grid gap-3 xl:grid-cols-3">
          <section className="card p-3" aria-label="Nguồn">
            <div className="mb-2 flex items-center gap-2 text-sm">
              <span className="font-medium text-slate-700">Nguồn</span>
              {item.exam_id ? <Link className="text-xs text-brand-600 hover:underline" href={`/exams/${item.exam_id}/questions`}>{item.exam_title}</Link> : <span className="text-xs text-slate-500">không có đề gốc</span>}
              {item.page_number && <span className="text-xs text-slate-500">trang {item.page_number}{item.source_question_number ? `, câu ${item.source_question_number}` : ""}</span>}
              {item.page_id && <button className="btn-ghost ml-auto px-2 py-0.5 text-xs" onClick={() => setZoom((z) => !z)}>{zoom ? "Thu nhỏ" : "Phóng to"}</button>}
            </div>
            {item.page_id && item.exam_id ? (
              <div className={`relative overflow-auto rounded border border-slate-200 ${zoom ? "max-h-[75vh]" : "max-h-[60vh]"}`}>
                <div className="relative" style={{ width: zoom ? "200%" : "100%" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/exams/${item.exam_id}/pages/${item.page_id}/image?variant=original`} alt="Trang đề gốc" className="block w-full" data-testid="review-source" />
                  {item.source_bbox && (
                    <div className="pointer-events-none absolute border-2 border-brand-500 bg-brand-500/10"
                      style={{ left: `${item.source_bbox.x * 100}%`, top: `${item.source_bbox.y * 100}%`, width: `${item.source_bbox.w * 100}%`, height: `${item.source_bbox.h * 100}%` }} />
                  )}
                </div>
              </div>
            ) : <p className="text-sm text-slate-400">Câu không gắn với trang đề.</p>}
          </section>

          <section className="card space-y-3 p-3" aria-label="Hiển thị">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-sm font-medium text-slate-700">Hiển thị</span>
              {dirty && <span className="badge bg-amber-50 text-amber-800">Theo mã đang sửa</span>}
              {item.math_validation_status === "passed" && <span className="badge bg-emerald-50 text-emerald-700">SymPy khớp</span>}
              {item.math_validation_status === "failed" && <span className="badge bg-red-50 text-red-700">SymPy không khớp</span>}
              {item.answer_source === "ai" && <span className="badge bg-slate-100 text-slate-700">Đáp án do AI giải</span>}
              {item.has_figure && <Link className="badge bg-violet-50 text-violet-700" href={`/tikz-studio?questionId=${item.id}`}>{item.tikz_validation_status === "passed" ? "Hình đã duyệt" : "Vẽ hình"}</Link>}
            </div>
            {item.dkey && <div className="text-xs text-slate-500">Dạng {item.dkey}: {item.type_name}</div>}
            <div data-testid="review-preview"><QuestionPreview latex={latex} showSolution /></div>
            {parsed.questions.length !== 1 && <p className="text-xs text-red-700">Mã cần đúng một lệnh \cauTN/\cauDS/\cauTLN (đọc được {parsed.questions.length}).</p>}
            {similar.length > 0 && (
              <details className="text-xs" data-testid="review-similar">
                <summary className="cursor-pointer text-slate-700">{similar.length} câu gần giống trong ngân hàng</summary>
                <ul className="mt-1 space-y-1">
                  {similar.map((s) => (
                    <li key={s.id} className="rounded border border-slate-200 p-1.5">
                      <div className="flex items-center gap-2"><span className="font-mono">{s.code ?? s.public_id}</span><span className="text-slate-500">{Math.round(s.score * 100)}%</span><span className="text-slate-400">{s.exam_title}</span>
                        <button className="btn-ghost ml-auto px-1.5 py-0 text-xs" onClick={() => markDup(s.id)}>Câu đang duyệt là bản trùng của câu này</button></div>
                      <MathText text={s.content} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <details className="text-xs">
              <summary className="cursor-pointer text-slate-700">Lịch sử phiên bản ({item.versions.length})</summary>
              <ul className="mt-1 divide-y divide-slate-100">
                {item.versions.map((v) => (
                  <li key={v.version} className="flex items-center gap-2 py-1">
                    <span className="font-mono">v{v.version}</span><span className="text-slate-500">{v.origin}</span><span className="text-slate-400">{formatDateTime(v.created_at)}</span>
                    {v.latex && v.version !== item.current_version && <button className="btn-ghost ml-auto px-1.5 py-0 text-xs" onClick={() => setLatex(v.latex!)}>Nạp vào ô sửa</button>}
                  </li>
                ))}
              </ul>
            </details>
          </section>

          <section className="card space-y-2 p-3" aria-label="Mã LaTeX">
            <div className="flex items-center gap-2 text-sm">
              <span className="font-medium text-slate-700">Mã LaTeX</span>
              <span className="text-xs text-slate-500" data-testid="review-draft">{draftAt ? `Nháp tự lưu ${new Date(draftAt).toLocaleTimeString("vi-VN")}` : dirty ? "Đang sửa" : `Phiên bản ${item.current_version}`}</span>
            </div>
            <textarea className="input h-72 font-mono text-xs" spellCheck={false} value={latex} onChange={(e) => setLatex(e.target.value)} data-testid="review-latex" />
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm">Mức
                <select className="input ml-1 inline-block w-28" value={level} onChange={(e) => setLevel(e.target.value)} data-testid="review-level">
                  <option value="">Chưa chốt</option><option value="NB">NB</option><option value="TH">TH</option><option value="VD">VD</option>
                </select>
              </label>
              <button className="btn-secondary" onClick={save} disabled={!dirty || busy !== null} data-testid="review-save">Lưu phiên bản</button>
              {item.draft && <button className="btn-ghost text-xs" onClick={() => setLatex(base.current)}>Bỏ nháp</button>}
            </div>
            <div className="flex gap-1">
              <input className="input" placeholder="Thẻ, cách nhau bởi dấu phẩy" value={tags} onChange={(e) => setTags(e.target.value)} data-testid="review-tags" />
              <button className="btn-secondary" onClick={saveTags}>Lưu thẻ</button>
            </div>
            <textarea className="input h-16 text-sm" placeholder="Ghi chú duyệt (bắt buộc khi từ chối hoặc yêu cầu sửa)" value={note} onChange={(e) => setNote(e.target.value)} data-testid="review-note" />
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={() => review("approved")} disabled={busy !== null} data-testid="review-approve">{busy === "approved" ? "Đang duyệt…" : "Duyệt"}</button>
              <button className="btn-secondary" onClick={() => review("changes_requested")} disabled={busy !== null} data-testid="review-changes">Yêu cầu sửa</button>
              <button className="btn-danger" onClick={() => review("rejected")} disabled={busy !== null}>Từ chối</button>
              {item.teacher_review_status !== "pending" && <button className="btn-ghost" onClick={() => review("pending")} disabled={busy !== null}>Về chờ duyệt</button>}
            </div>
            <p className="text-xs text-slate-500">Duyệt được khi câu đúng cấu trúc, đủ đáp án, đã chốt mức và đáp án AI (nếu có) không bị SymPy bác. Sửa câu đã duyệt thì câu quay về chờ duyệt.</p>
          </section>
        </div>
      )}
    </div>
  );
}
