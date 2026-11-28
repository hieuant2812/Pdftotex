"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { QuestionPreview } from "./question-preview";
import { MathText } from "./math-text";
import { PageHeader } from "./ui";

interface BankRow {
  id: string;
  public_id: string;
  code: string | null;
  kind: "TN" | "DS" | "TLN";
  grade: number | null;
  difficulty: string | null;
  latex_source: string | null;
  correct_answer: string | null;
  teacher_review_status: string;
  review_note: string | null;
  math_validation_status: string;
  has_figure: boolean;
  tikz_validation_status: string;
  duplicate_of: string | null;
  duplicate_code: string | null;
  exam_id: string | null;
  exam_title: string | null;
  source_question_number: string | null;
  dkey: string | null;
  type_name: string | null;
  tags: string[];
  score: number | null;
}
interface Collection { id: string; name: string; description: string | null; count: number }
interface Pair { a_id: string; a_code: string; a_content: string; a_exam: string | null; b_id: string; b_code: string; b_content: string; b_exam: string | null; score: number }

export const REVIEW: Record<string, { label: string; cls: string }> = {
  pending: { label: "Chờ duyệt", cls: "bg-amber-50 text-amber-800" },
  approved: { label: "Đã duyệt", cls: "bg-emerald-50 text-emerald-700" },
  rejected: { label: "Từ chối", cls: "bg-red-50 text-red-700" },
  changes_requested: { label: "Cần sửa", cls: "bg-orange-50 text-orange-800" },
};
const KIND = { TN: "Trắc nghiệm", DS: "Đúng/sai", TLN: "Trả lời ngắn" };

export function QuestionBank() {
  const router = useRouter();
  const [tab, setTab] = useState<"search" | "duplicates">("search");
  const [f, setF] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const [items, setItems] = useState<BankRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [collections, setCollections] = useState<Collection[]>([]);
  const [tags, setTags] = useState<{ tag: string; count: number }[]>([]);
  const [templates, setTemplates] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async (off = 0) => {
    setBusy(true);
    setErr(null);
    try {
      const params = new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), ...(q.trim() ? { q: q.trim() } : {}), limit: "30", offset: String(off) });
      const r = await api<{ items: BankRow[]; total: number }>(`/api/questions?${params}`);
      setItems(r.items);
      setTotal(r.total);
      setOffset(off);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [f, q]);

  const loadSide = useCallback(async () => {
    const [c, t, tp] = await Promise.all([
      api<{ collections: Collection[] }>("/api/collections"),
      api<{ tags: { tag: string; count: number }[] }>("/api/questions/tags"),
      api<{ templates: { id: string; name: string; kind: string }[] }>("/api/latex/templates"),
    ]);
    setCollections(c.collections);
    setTags(t.tags);
    setTemplates(tp.templates);
  }, []);

  useEffect(() => { load(0); }, [f]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadSide().catch(() => undefined); }, [loadSide]);

  const setFilter = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ids = [...sel];

  const addToCollection = async (cid: string) => {
    setErr(null);
    try {
      let id = cid;
      if (cid === "__new") {
        const name = window.prompt("Tên bộ sưu tập mới");
        if (!name) return;
        id = (await api<{ id: string }>("/api/collections", { method: "POST", json: { name } })).id;
      }
      await api(`/api/collections/${id}/items`, { method: "POST", json: { ids } });
      setNote(`Đã thêm ${ids.length} câu vào bộ sưu tập.`);
      await loadSide();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const makeDoc = async () => {
    setErr(null);
    const t = templates.find((x) => x.kind === "builtin") ?? templates[0];
    if (!t) return;
    try {
      const r = await api<{ document: { id: string } }>("/api/latex/documents", {
        method: "POST",
        json: { kind: "exam", title: `Tuyển tập ${ids.length} câu`, templateId: t.id, questionIds: ids, mode: "bank", header: { title: "TUYỂN TẬP CÂU HỎI" } },
      });
      router.push(`/latex-editor?doc=${r.document.id}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const removeFromCollection = async () => {
    if (!f.collection) return;
    await api(`/api/collections/${f.collection}/items`, { method: "DELETE", json: { ids } });
    setSel(new Set());
    await Promise.all([load(offset), loadSide()]);
  };

  return (
    <div>
      <PageHeader
        title="Ngân hàng câu hỏi"
        description="Tìm theo mã, nội dung (gõ không dấu cũng được), lớp, dạng, mức; duyệt câu; gom vào bộ sưu tập; phát hiện câu trùng."
        actions={
          <div className="flex gap-1">
            <button className={tab === "search" ? "btn-primary" : "btn-secondary"} onClick={() => setTab("search")}>Tìm kiếm</button>
            <button className={tab === "duplicates" ? "btn-primary" : "btn-secondary"} onClick={() => setTab("duplicates")} data-testid="bank-tab-duplicates">Câu trùng</button>
          </div>
        }
      />
      {err && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-700" role="alert">{err}</p>}
      {note && <p className="mb-3 rounded bg-emerald-50 p-2 text-sm text-emerald-800" data-testid="bank-note">{note}</p>}
      {tab === "duplicates" ? <Duplicates /> : (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <aside className="space-y-3">
            <div className="card space-y-2 p-3 text-sm">
              <div className="font-medium text-slate-700">Bộ lọc</div>
              <select className="input" value={f.grade ?? ""} onChange={(e) => setFilter("grade", e.target.value)} aria-label="Lớp">
                <option value="">Mọi lớp</option>{[6, 7, 8, 9, 10, 11, 12].map((g) => <option key={g} value={g}>Lớp {g}</option>)}
              </select>
              <select className="input" value={f.kind ?? ""} onChange={(e) => setFilter("kind", e.target.value)} aria-label="Loại câu">
                <option value="">Mọi loại câu</option><option value="TN">Trắc nghiệm</option><option value="DS">Đúng/sai</option><option value="TLN">Trả lời ngắn</option>
              </select>
              <select className="input" value={f.level ?? ""} onChange={(e) => setFilter("level", e.target.value)} aria-label="Mức">
                <option value="">Mọi mức</option><option value="NB">Nhận biết</option><option value="TH">Thông hiểu</option><option value="VD">Vận dụng</option><option value="none">Chưa chốt mức</option>
              </select>
              <input className="input" placeholder="Mã dạng, ví dụ C1-B2" value={f.type ?? ""} onChange={(e) => setFilter("type", e.target.value)} aria-label="Dạng" />
              <select className="input" value={f.review ?? ""} onChange={(e) => setFilter("review", e.target.value)} aria-label="Duyệt" data-testid="bank-filter-review">
                <option value="">Mọi trạng thái duyệt</option>{Object.entries(REVIEW).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              <select className="input" value={f.answer ?? ""} onChange={(e) => setFilter("answer", e.target.value)} aria-label="Đáp án">
                <option value="">Có/không đáp án</option><option value="missing">Chưa có đáp án</option><option value="has">Đã có đáp án</option>
              </select>
              <select className="input" value={f.figure ?? ""} onChange={(e) => setFilter("figure", e.target.value)} aria-label="Hình">
                <option value="">Có/không hình</option><option value="yes">Có hình</option><option value="no">Không hình</option>
              </select>
              <select className="input" value={f.duplicates ?? ""} onChange={(e) => setFilter("duplicates", e.target.value)} aria-label="Trùng">
                <option value="">Kể cả câu trùng</option><option value="hide">Ẩn câu trùng</option><option value="only">Chỉ câu trùng</option>
              </select>
              {tags.length > 0 && (
                <select className="input" value={f.tag ?? ""} onChange={(e) => setFilter("tag", e.target.value)} aria-label="Thẻ">
                  <option value="">Mọi thẻ</option>{tags.map((t) => <option key={t.tag} value={t.tag}>{t.tag} ({t.count})</option>)}
                </select>
              )}
              <button className="btn-ghost w-full" onClick={() => { setF({}); setQ(""); }}>Xóa bộ lọc</button>
            </div>
            <Collections collections={collections} active={f.collection ?? ""} onPick={(id) => setFilter("collection", id)} reload={loadSide} />
          </aside>
          <div className="space-y-3">
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); load(0); }}>
              <input className="input" placeholder="Mã câu (T12-C1-…) hoặc nội dung, ví dụ: cuc tri tham so m" value={q} onChange={(e) => setQ(e.target.value)} data-testid="bank-search" />
              <button className="btn-primary" disabled={busy}>Tìm</button>
            </form>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-slate-600" data-testid="bank-total">{total} câu</span>
              {sel.size > 0 && (
                <>
                  <span className="badge bg-brand-50 text-brand-700">Đã chọn {sel.size}</span>
                  <select className="input w-56" value="" onChange={(e) => e.target.value && addToCollection(e.target.value)} data-testid="bank-add-collection">
                    <option value="">Thêm vào bộ sưu tập…</option>
                    {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    <option value="__new">+ Bộ sưu tập mới…</option>
                  </select>
                  {f.collection && <button className="btn-secondary" onClick={removeFromCollection}>Bỏ khỏi bộ sưu tập</button>}
                  <button className="btn-secondary" onClick={makeDoc} data-testid="bank-make-doc">Tạo tài liệu LaTeX</button>
                  <Link className="btn-secondary" href={`/question-bank/review?ids=${ids.join(",")}`} data-testid="bank-review-selected">Duyệt các câu đã chọn</Link>
                  <button className="btn-ghost" onClick={() => setSel(new Set())}>Bỏ chọn</button>
                </>
              )}
              {sel.size === 0 && items.length > 0 && <button className="btn-ghost" onClick={() => setSel(new Set(items.map((i) => i.id)))}>Chọn cả trang</button>}
              {f.collection && <Link className="btn-ghost" href={`/question-bank/review?collection=${f.collection}`}>Duyệt cả bộ sưu tập</Link>}
            </div>
            {items.length === 0 && !busy && <div className="card p-6 text-center text-sm text-slate-500">Không có câu nào khớp.</div>}
            <ul className="space-y-2" data-testid="bank-list">
              {items.map((it) => (
                <li key={it.id} className="card p-3" data-testid="bank-item">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <input type="checkbox" checked={sel.has(it.id)} onChange={() => toggle(it.id)} aria-label="Chọn câu" />
                    <span className="font-mono font-semibold text-slate-800">{it.code ?? it.public_id}</span>
                    <span className="badge bg-slate-100 text-slate-700">{KIND[it.kind]}</span>
                    {it.grade && <span>Lớp {it.grade}</span>}
                    {it.difficulty && <span className="badge bg-brand-50 text-brand-700">{it.difficulty}</span>}
                    <span className={`badge ${REVIEW[it.teacher_review_status]?.cls}`}>{REVIEW[it.teacher_review_status]?.label}</span>
                    {it.correct_answer === null && <span className="badge bg-amber-50 text-amber-800">Chưa có đáp án</span>}
                    {it.math_validation_status === "passed" && <span className="badge bg-emerald-50 text-emerald-700">SymPy khớp</span>}
                    {it.math_validation_status === "failed" && <span className="badge bg-red-50 text-red-700">SymPy không khớp</span>}
                    {it.has_figure && <span className="badge bg-violet-50 text-violet-700">{it.tikz_validation_status === "passed" ? "Hình đã duyệt" : "Có hình"}</span>}
                    {it.duplicate_of && <span className="badge bg-slate-200 text-slate-700">Trùng với {it.duplicate_code ?? "câu khác"}</span>}
                    {it.tags.map((t) => <span key={t} className="badge bg-sky-50 text-sky-700">#{t}</span>)}
                    {it.score !== null && <span title="Độ giống với từ khóa">~{Math.round(it.score * 100)}%</span>}
                    <span className="ml-auto flex gap-1">
                      <button className="btn-ghost px-2 py-0.5" onClick={() => setExpanded(expanded === it.id ? null : it.id)}>{expanded === it.id ? "Thu gọn" : "Xem đủ"}</button>
                      <Link className="btn-ghost px-2 py-0.5" href={`/question-bank/review?ids=${it.id}`}>Duyệt/sửa</Link>
                    </span>
                  </div>
                  {it.dkey && <div className="mb-1 text-xs text-slate-500">Dạng {it.dkey}: {it.type_name}{it.exam_title ? ` · ${it.exam_title}${it.source_question_number ? `, câu ${it.source_question_number}` : ""}` : ""}</div>}
                  <QuestionPreview latex={it.latex_source} compact={expanded !== it.id} showSolution={expanded === it.id} />
                  {it.review_note && <p className="mt-1 text-xs text-orange-800">Ghi chú duyệt: {it.review_note}</p>}
                </li>
              ))}
            </ul>
            {total > 30 && (
              <div className="flex items-center justify-center gap-2 text-sm">
                <button className="btn-secondary" disabled={offset === 0} onClick={() => load(Math.max(0, offset - 30))}>Trước</button>
                <span>{offset + 1}–{Math.min(total, offset + 30)} / {total}</span>
                <button className="btn-secondary" disabled={offset + 30 >= total} onClick={() => load(offset + 30)}>Sau</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Collections({ collections, active, onPick, reload }: { collections: Collection[]; active: string; onPick: (id: string) => void; reload: () => Promise<void> }) {
  const [name, setName] = useState("");
  const create = async () => {
    if (!name.trim()) return;
    await api("/api/collections", { method: "POST", json: { name } });
    setName("");
    await reload();
  };
  const remove = async (id: string) => {
    await api(`/api/collections/${id}`, { method: "DELETE" });
    if (active === id) onPick("");
    await reload();
  };
  return (
    <div className="card space-y-2 p-3 text-sm" data-testid="bank-collections">
      <div className="font-medium text-slate-700">Bộ sưu tập</div>
      <ul className="space-y-0.5">
        <li><button className={`w-full rounded px-2 py-1 text-left ${!active ? "bg-brand-50 text-brand-700" : "hover:bg-slate-50"}`} onClick={() => onPick("")}>Tất cả câu hỏi</button></li>
        {collections.map((c) => (
          <li key={c.id} className="group flex items-center">
            <button className={`flex-1 rounded px-2 py-1 text-left ${active === c.id ? "bg-brand-50 text-brand-700" : "hover:bg-slate-50"}`} onClick={() => onPick(c.id)}>{c.name} <span className="text-xs text-slate-400">({c.count})</span></button>
            <button className="px-1 text-xs text-red-600 opacity-0 group-hover:opacity-100" onClick={() => remove(c.id)} aria-label={`Xóa ${c.name}`}>×</button>
          </li>
        ))}
      </ul>
      <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); create(); }}>
        <input className="input" placeholder="Tên bộ sưu tập mới" value={name} onChange={(e) => setName(e.target.value)} data-testid="bank-new-collection" />
        <button className="btn-secondary px-2">+</button>
      </form>
    </div>
  );
}

function Duplicates() {
  const [threshold, setThreshold] = useState(0.7);
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const scan = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      setPairs((await api<{ pairs: Pair[] }>(`/api/questions/duplicates?threshold=${threshold}`)).pairs);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [threshold]);
  useEffect(() => { scan(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const mark = async (dup: string, of: string) => {
    try {
      await api(`/api/questions/${dup}/duplicate`, { method: "POST", json: { of } });
      await scan();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center gap-3 p-3 text-sm">
        <span>So khớp nội dung (bỏ dấu, theo cụm ký tự). Đây không phải tìm kiếm ngữ nghĩa bằng AI.</span>
        <label className="flex items-center gap-1">Độ giống tối thiểu
          <select className="input w-24" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>
            {[0.5, 0.6, 0.7, 0.8, 0.9].map((t) => <option key={t} value={t}>{t * 100}%</option>)}
          </select>
        </label>
        <button className="btn-primary" onClick={scan} disabled={busy} data-testid="bank-scan">{busy ? "Đang quét…" : "Quét lại"}</button>
      </div>
      {err && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      {pairs && pairs.length === 0 && <div className="card p-6 text-center text-sm text-slate-500" data-testid="bank-no-dup">Không thấy cặp câu nào giống từ {threshold * 100}% trở lên.</div>}
      <ul className="space-y-2" data-testid="bank-dup-list">
        {pairs?.map((p) => (
          <li key={`${p.a_id}-${p.b_id}`} className="card p-3 text-sm">
            <div className="mb-2 text-xs text-slate-500">Giống {Math.round(p.score * 100)}%</div>
            <div className="grid gap-3 md:grid-cols-2">
              {[{ id: p.a_id, code: p.a_code, content: p.a_content, exam: p.a_exam, other: p.b_id }, { id: p.b_id, code: p.b_code, content: p.b_content, exam: p.b_exam, other: p.a_id }].map((x) => (
                <div key={x.id} className="rounded border border-slate-200 p-2">
                  <div className="mb-1 flex items-center gap-2 text-xs"><span className="font-mono font-semibold">{x.code}</span><span className="text-slate-500">{x.exam}</span></div>
                  <MathText text={x.content} />
                  <button className="btn-secondary mt-2 px-2 py-0.5 text-xs" onClick={() => mark(x.id, x.other)}>Câu này là bản trùng</button>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
