"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { extractionPrompt } from "@/lib/extraction-prompt";
import { codePrefix } from "@/lib/question-code";
import { api } from "@/lib/client-api";
import { type Issue, type ParsedQuestion, parseTrondethi } from "@/lib/trondethi";
import { MathText } from "./math-text";

interface ProblemType {
  id: string;
  grade: number;
  chapter_no: number;
  lesson_no: number;
  type_no: number;
  dkey: string;
  name: string;
  is_custom: boolean;
}
interface QuestionView {
  id: string;
  public_id: string;
  code: string | null;
  code_aliases: string[];
  problem_type_id: string | null;
  problem_type_dkey: string | null;
  problem_type_name: string | null;
  grade: number | null;
  kind: "TN" | "DS" | "TLN";
  page_id: string | null;
  page_number: number | null;
  source_question_number: string | null;
  content: string;
  latex_source: string | null;
  difficulty: string | null;
  difficulty_ai: string | null;
  correct_answer: string | null;
  has_figure: boolean;
  issues: Issue[];
  current_version: number;
  extraction_source: string | null;
}
interface PageView {
  id: string;
  page_number: number;
  is_selected: boolean;
  extraction_status: "not_started" | "queued" | "done" | "needs_manual" | "failed";
  extraction_message: string | null;
  last_extraction: { source: string; model: string | null; question_count: number; error_count: number; report: { issues?: Issue[] } } | null;
}
interface Data {
  questions: QuestionView[];
  pages: PageView[];
  job: { id: string; status: string; progress: number; progress_label: string | null; last_error: string | null; result: Record<string, number> | null } | null;
  aiConfigured: boolean;
  grade: number | null;
}

const PAGE_STATUS: Record<PageView["extraction_status"], { label: string; cls: string }> = {
  not_started: { label: "Chưa đọc", cls: "bg-slate-100 text-slate-600" },
  queued: { label: "Đang chờ AI", cls: "bg-blue-50 text-blue-700" },
  done: { label: "Đã đọc", cls: "bg-emerald-50 text-emerald-700" },
  needs_manual: { label: "Cần chép-dán", cls: "bg-amber-50 text-amber-800" },
  failed: { label: "Lỗi", cls: "bg-red-50 text-red-700" },
};
const KIND_LABEL = { TN: "Trắc nghiệm", DS: "Đúng/sai", TLN: "Trả lời ngắn" };
const SEV_CLS = { error: "text-red-700", warning: "text-amber-700", info: "text-slate-500" };

export function QuestionsStudio({ examId, title, totalPages }: { examId: string; title: string; totalPages: number }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [manualPage, setManualPage] = useState<string | null>(null);
  const [types, setTypes] = useState<ProblemType[]>([]);
  const loadTypes = useCallback(async (grade: number | null) => {
    if (!grade) return;
    try {
      setTypes((await api<{ types: ProblemType[] }>(`/api/problem-types?grade=${grade}`)).types);
    } catch {
      /* danh mục không tải được: vẫn dùng được phần khác */
    }
  }, []);
  useEffect(() => {
    loadTypes(data?.grade ?? null);
  }, [data?.grade, loadTypes]);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/exams/${examId}/questions`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [examId]);
  useEffect(() => {
    load();
  }, [load]);
  const running = data?.job && (data.job.status === "queued" || data.job.status === "running");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [running, load]);

  const startAi = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/exams/${examId}/extract`, { method: "POST", json: {} });
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className="card p-6 text-sm text-slate-500">{err ?? "Đang tải..."}</div>;
  const selected = data.pages.filter((p) => p.is_selected);
  const needsManual = selected.filter((p) => p.extraction_status === "needs_manual" || p.extraction_status === "failed");
  const complete = data.questions.filter((q) => q.correct_answer !== null).length;
  const withErrors = data.questions.filter((q) => q.issues.some((i) => i.severity === "error")).length;

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/exams/${examId}`} className="text-xs text-brand-600 hover:underline">← {title}</Link>
          <h1 className="mt-1 text-lg font-semibold text-slate-900">Tách câu hỏi</h1>
          <p className="mt-1 text-xs text-slate-500">
            {data.questions.length} câu · {complete} câu có đáp án · {withErrors} câu còn lỗi cấu trúc · {selected.length}/{totalPages} trang được chọn
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.aiConfigured ? (
            <button className="btn-primary" disabled={busy || !!running || !selected.length} onClick={startAi} data-testid="extract-ai">
              Đọc bằng AI ({selected.length} trang)
            </button>
          ) : (
            <Link href="/settings" className="btn-secondary" title="Thêm key Gemini miễn phí và chọn model cho tác vụ OCR">Cài key AI để đọc tự động</Link>
          )}
          <a className={`btn-secondary ${data.questions.length ? "" : "pointer-events-none opacity-50"}`} href={`/api/exams/${examId}/export`} data-testid="export-tex">
            Tải file trondethi (.tex)
          </a>
        </div>
      </div>
      {err && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      {data.job && (
        <JobCard job={data.job} />
      )}

      {!data.aiConfigured && (
        <div className="card mb-4 px-4 py-3 text-sm text-slate-700">
          Chưa có key AI nên dùng <b>chế độ chép-dán</b>: bấm “Chép-dán” ở từng trang, gửi ảnh và lời nhắc vào Gemini hoặc ChatGPT bản miễn phí,
          rồi dán kết quả về. Muốn đọc tự động, tạo key Gemini miễn phí tại aistudio.google.com rồi thêm ở <Link href="/settings" className="text-brand-600 underline">Cài đặt</Link>.
        </div>
      )}
      {data.aiConfigured && needsManual.length > 0 && !running && (
        <div className="card mb-4 border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {needsManual.length} trang chưa đọc tự động được (lý do ghi ở từng trang). Thầy/Cô dùng “Chép-dán” cho các trang này hoặc bấm đọc lại sau.
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {data.pages.map((p) => (
          <div key={p.id} className={`card overflow-hidden ${p.is_selected ? "" : "opacity-50"}`} data-testid={`page-card-${p.page_number}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/exams/${examId}/pages/${p.id}/image?variant=thumb`} alt={`Trang ${p.page_number}`} className="h-28 w-full bg-slate-50 object-contain" />
            <div className="space-y-1 p-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium">Trang {p.page_number}</span>
                <span className={`badge ${PAGE_STATUS[p.extraction_status].cls}`}>{PAGE_STATUS[p.extraction_status].label}</span>
              </div>
              {p.last_extraction && (
                <div className="text-slate-500">
                  {p.last_extraction.question_count} câu · {p.last_extraction.source === "ai" ? p.last_extraction.model : "chép-dán"}
                </div>
              )}
              {p.extraction_message && <div className="text-amber-700">{p.extraction_message}</div>}
              <button className="btn-ghost w-full px-2 py-1 text-xs" onClick={() => setManualPage(p.id)} disabled={!p.is_selected}>Chép-dán</button>
            </div>
          </div>
        ))}
      </div>

      {manualPage && (
        <ManualPanel
          examId={examId}
          page={data.pages.find((p) => p.id === manualPage)!}
          totalPages={totalPages}
          grade={data.grade}
          onClose={() => setManualPage(null)}
          onSaved={async () => {
            await load();
          }}
        />
      )}

      <QuestionList questions={data.questions} onChanged={load} types={types} grade={data.grade} onTypesChanged={() => loadTypes(data.grade)} />
    </div>
  );
}

function JobCard({ job }: { job: NonNullable<Data["job"]> }) {
  const active = job.status === "queued" || job.status === "running";
  if (!active && job.status !== "failed") {
    const r = job.result;
    if (!r) return null;
    return (
      <div className="card mb-4 px-4 py-2 text-sm text-slate-700">
        Lần đọc AI gần nhất: {r.done ?? 0} trang xong, {r.questions ?? 0} câu
        {r.needsManual ? `, ${r.needsManual} trang chuyển sang chép-dán` : ""}{r.failed ? `, ${r.failed} trang lỗi` : ""}.
      </div>
    );
  }
  return (
    <div className="card mb-4 px-4 py-3" data-testid="extract-job">
      <div className="flex items-center justify-between text-sm">
        <span className="text-slate-700">{job.status === "failed" ? `Đọc AI thất bại: ${job.last_error ?? ""}` : job.progress_label ?? "Đang chờ worker..."}</span>
        {active && <span className="text-slate-500">{Math.round(job.progress * 100)}%</span>}
      </div>
      {active && (
        <div className="mt-2 h-1.5 overflow-hidden rounded bg-slate-100">
          <div className="h-full bg-brand-600 transition-all" style={{ width: `${Math.max(3, job.progress * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

async function copyPageImage(url: string) {
  const blob = await (await fetch(url, { credentials: "same-origin" })).blob();
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0);
  const png = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Không tạo được ảnh"))), "image/png"));
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

function ManualPanel(props: { examId: string; page: PageView; totalPages: number; grade: number | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { examId, page } = props;
  const prompt = useMemo(() => extractionPrompt({ pageNumber: page.page_number, totalPages: props.totalPages, grade: props.grade }), [page.page_number, props.totalPages, props.grade]);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const imageUrl = `/api/exams/${examId}/pages/${page.id}/image?variant=oriented`;
  const preview = useMemo(() => (text.trim() ? parseTrondethi(text.replace(/```(?:latex|tex)?/g, ""), "extract") : null), [text]);

  const copy = async (what: "prompt" | "image") => {
    try {
      if (what === "prompt") await navigator.clipboard.writeText(prompt);
      else await copyPageImage(imageUrl);
      setMsg(what === "prompt" ? "Đã chép lời nhắc." : "Đã chép ảnh trang, dán (Ctrl+V) vào khung chat.");
    } catch {
      setMsg(what === "prompt" ? "Trình duyệt chặn chép tự động: bôi đen lời nhắc bên dưới rồi chép." : "Không chép được ảnh: dùng nút Tải ảnh trang rồi đính kèm vào chat.");
    }
  };
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const r = await api<{ questionCount: number; errorCount: number; replacedCount: number; keptEditedCount: number }>(
        `/api/exams/${examId}/pages/${page.id}/extraction`, { method: "POST", json: { rawOutput: text } },
      );
      setMsg(`Đã lưu ${r.questionCount} câu${r.errorCount ? `, ${r.errorCount} câu cần sửa lỗi` : ""}${r.replacedCount ? `, thay ${r.replacedCount} câu cũ chưa sửa` : ""}${r.keptEditedCount ? `, giữ ${r.keptEditedCount} câu đã sửa` : ""}.`);
      setText("");
      await props.onSaved();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card mb-4 p-4" data-testid="manual-panel">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold text-slate-900">Chép-dán trang {page.page_number}</h2>
        <button className="btn-ghost px-2 py-1 text-xs" onClick={props.onClose}>Đóng</button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt={`Trang ${page.page_number}`} className="max-h-[70vh] w-full rounded border border-slate-200 object-contain" />
        </div>
        <div className="space-y-3 text-sm">
          <ol className="list-decimal space-y-1 pl-5 text-slate-700">
            <li>Mở <a className="text-brand-600 underline" href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer">Gemini</a> hoặc <a className="text-brand-600 underline" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">ChatGPT</a> (bản miễn phí).</li>
            <li>Gửi ảnh trang và lời nhắc vào cùng một tin nhắn.</li>
            <li>Chép toàn bộ câu trả lời của AI, dán vào ô dưới rồi bấm Lưu.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => copy("image")}>Chép ảnh trang</button>
            <a className="btn-secondary" href={imageUrl} download={`trang-${page.page_number}.webp`}>Tải ảnh trang</a>
            <button className="btn-secondary" onClick={() => copy("prompt")} data-testid="copy-prompt">Chép lời nhắc</button>
          </div>
          <details>
            <summary className="cursor-pointer text-xs text-slate-500">Xem lời nhắc</summary>
            <textarea readOnly className="input mt-1 h-40 font-mono text-xs" value={prompt} data-testid="prompt-text" />
          </details>
          <textarea
            className="input h-48 font-mono text-xs"
            placeholder="Dán kết quả của AI vào đây (các lệnh \cauTN, \cauDS, \cauTLN)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            data-testid="paste-box"
          />
          {preview && <PastePreview result={preview} />}
          {msg && <div className="text-xs text-slate-700" data-testid="manual-msg">{msg}</div>}
          <button className="btn-primary" disabled={saving || !preview?.questions.length} onClick={save} data-testid="save-paste">Lưu kết quả</button>
        </div>
      </div>
    </div>
  );
}

function PastePreview({ result }: { result: { questions: ParsedQuestion[]; issues: Issue[] } }) {
  const n = (k: string) => result.questions.filter((q) => q.kind === k).length;
  const errs = result.questions.filter((q) => q.issues.some((i) => i.severity === "error"));
  return (
    <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs" data-testid="paste-preview">
      <div>Đọc được {result.questions.length} câu: {n("TN")} trắc nghiệm, {n("DS")} đúng/sai, {n("TLN")} trả lời ngắn.</div>
      {result.issues.map((i, k) => <div key={k} className={SEV_CLS[i.severity]}>{i.message}</div>)}
      {errs.map((q) => (
        <div key={q.line} className="text-red-700">Dòng {q.line}{q.sourceNumber ? ` (câu ${q.sourceNumber})` : ""}: {q.issues.filter((i) => i.severity === "error").map((i) => i.message).join("; ")}</div>
      ))}
    </div>
  );
}

interface TypeProps {
  types: ProblemType[];
  grade: number | null;
  onTypesChanged: () => Promise<void> | void;
}

function QuestionList({ questions, onChanged, ...tp }: { questions: QuestionView[]; onChanged: () => Promise<void> } & TypeProps) {
  if (!questions.length) {
    return <div className="card p-6 text-center text-sm text-slate-500">Chưa có câu hỏi nào. Đọc bằng AI hoặc chép-dán từng trang để bắt đầu.</div>;
  }
  return (
    <div className="space-y-3" data-testid="question-list">
      {questions.map((q) => <QuestionCard key={q.id} q={q} onChanged={onChanged} {...tp} />)}
    </div>
  );
}

function QuestionCard({ q, onChanged, ...tp }: { q: QuestionView; onChanged: () => Promise<void> } & TypeProps) {
  const [editing, setEditing] = useState(false);
  const [coding, setCoding] = useState(false);
  const [latex, setLatex] = useState(q.latex_source ?? "");
  const [level, setLevel] = useState<string>(q.difficulty ?? "");
  const [err, setErr] = useState<string | null>(null);
  const parsed = useMemo(() => (q.latex_source ? parseTrondethi(q.latex_source, "extract").questions[0] : null), [q.latex_source]);

  const save = async () => {
    setErr(null);
    try {
      await api(`/api/questions/${q.id}`, { method: "PATCH", json: { latex, difficulty: level || null } });
      setEditing(false);
      await onChanged();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const remove = async () => {
    try {
      await api(`/api/questions/${q.id}`, { method: "DELETE" });
      await onChanged();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="card p-4" data-testid="question-card">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span className="font-semibold text-slate-800">{q.source_question_number ? `Câu ${q.source_question_number}` : "Câu"}</span>
        <span className="badge bg-slate-100 text-slate-700">{KIND_LABEL[q.kind]}</span>
        {q.page_number && <span>trang {q.page_number}</span>}
        {q.code ? (
          <span className="font-mono font-semibold text-slate-800" data-testid="question-code" title={q.code_aliases.length ? `Mã cũ: ${q.code_aliases.join(", ")}` : undefined}>
            {q.code}
          </span>
        ) : (
          <span className="font-mono" title="Mã nội bộ; chọn dạng để cấp mã theo quy ước">{q.public_id}</span>
        )}
        {q.code_aliases.length > 0 && <span title={q.code_aliases.join(", ")}>(mã cũ: {q.code_aliases.length})</span>}
        {q.difficulty ? <span className="badge bg-brand-50 text-brand-700">Mức {q.difficulty}</span> : q.difficulty_ai && <span className="badge bg-slate-100 text-slate-600" title="Mức do AI đề xuất, chưa được giáo viên chốt">AI đề xuất {q.difficulty_ai}</span>}
        {q.has_figure && <span className="badge bg-violet-50 text-violet-700">Có hình</span>}
        {q.correct_answer === null && <span className="badge bg-amber-50 text-amber-800">Chưa có đáp án</span>}
        {q.current_version > 1 && <span>đã sửa (v{q.current_version})</span>}
        <span className="ml-auto flex gap-1">
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setCoding((v) => !v)} data-testid="open-code">{q.code ? "Đổi dạng/mức" : "Chọn dạng"}</button>
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setEditing((v) => !v)}>{editing ? "Thôi" : "Sửa"}</button>
          <button className="btn-ghost px-2 py-1 text-xs text-red-600" onClick={remove}>Xóa</button>
        </span>
      </div>
      {q.problem_type_name && !coding && (
        <div className="mb-1 text-xs text-slate-500">Dạng {q.problem_type_dkey}: {q.problem_type_name}</div>
      )}
      {coding && <CodePicker q={q} {...tp} onDone={async () => { setCoding(false); await onChanged(); }} />}
      {!editing && parsed && (
        <div className="space-y-2 text-sm leading-relaxed text-slate-800">
          <MathText text={parsed.stem} />
          {parsed.kind === "TN" && (
            <div className="grid gap-1 sm:grid-cols-2">
              {parsed.options.map((o, j) => (
                <div key={j} className={parsed.correctIndex === j ? "rounded bg-emerald-50 px-1 font-medium text-emerald-800" : "px-1"}>
                  <b>{"ABCD"[j]}.</b> <MathText text={o} />
                </div>
              ))}
            </div>
          )}
          {parsed.kind === "DS" && (
            <div className="space-y-1">
              {parsed.items.map((it, j) => (
                <div key={j} className="flex gap-2">
                  <b>{"abcd"[j]})</b> <MathText text={it.text} />
                  <span className={`ml-auto shrink-0 text-xs ${it.value === null ? "text-amber-700" : it.value ? "text-emerald-700" : "text-slate-500"}`}>
                    {it.value === null ? "?" : it.value ? "Đúng" : "Sai"}
                  </span>
                </div>
              ))}
            </div>
          )}
          {parsed.kind === "TLN" && <div>Đáp án: <b>{parsed.answer ?? "?"}</b></div>}
          {parsed.solution && <details className="text-xs text-slate-600"><summary className="cursor-pointer">Lời giải</summary><MathText text={parsed.solution} /></details>}
        </div>
      )}
      {editing && (
        <div className="space-y-2">
          <textarea className="input h-48 font-mono text-xs" value={latex} onChange={(e) => setLatex(e.target.value)} data-testid="edit-latex" />
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label>Mức (giáo viên chốt):</label>
            <select className="input w-auto py-1 text-xs" value={level} onChange={(e) => setLevel(e.target.value)} data-testid="edit-level">
              <option value="">Chưa chốt</option>
              <option value="NB">NB</option>
              <option value="TH">TH</option>
              <option value="VD">VD</option>
            </select>
            <span className="text-slate-500">Đáp án TN: thêm dung=A..D; ý đúng/sai: d hoặc s; TLN: thay ? bằng số.</span>
            <button className="btn-primary ml-auto px-3 py-1 text-xs" onClick={save} data-testid="edit-save">Lưu</button>
          </div>
        </div>
      )}
      {q.issues.length > 0 && !editing && (
        <ul className="mt-2 space-y-0.5 text-xs">
          {q.issues.map((i, k) => <li key={k} className={SEV_CLS[i.severity]}>• {i.message}</li>)}
        </ul>
      )}
      {err && <div className="mt-2 text-xs text-red-600">{err}</div>}
    </div>
  );
}

function CodePicker({ q, types, grade, onTypesChanged, onDone }: { q: QuestionView; onDone: () => Promise<void> } & TypeProps) {
  const [filter, setFilter] = useState("");
  const [typeId, setTypeId] = useState(q.problem_type_id ?? "");
  const [level, setLevel] = useState(q.difficulty ?? q.difficulty_ai ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [nt, setNt] = useState({ chapter: "", lesson: "", name: "" });
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? types.filter((t) => t.name.toLowerCase().includes(f) || t.dkey.toLowerCase().includes(f)) : types;
  }, [types, filter]);
  const groups = useMemo(() => {
    const m = new Map<string, ProblemType[]>();
    for (const t of shown) {
      const k = `Chương ${t.chapter_no} – Bài ${t.lesson_no}`;
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    return [...m];
  }, [shown]);
  const sel = types.find((t) => t.id === typeId);
  const preview = sel && level ? `${codePrefix({ grade: sel.grade, chapter: sel.chapter_no, lesson: sel.lesson_no, typeNo: sel.type_no })}-${level}-${q.problem_type_id === sel.id && q.code ? q.code.slice(-3) : "…"}` : null;

  const assign = async () => {
    setErr(null);
    try {
      await api(`/api/questions/${q.id}/code`, { method: "PUT", json: { problemTypeId: typeId, level } });
      await onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const addType = async () => {
    setErr(null);
    try {
      const t = await api<ProblemType>("/api/problem-types", { method: "POST", json: { grade, chapter: Number(nt.chapter), lesson: Number(nt.lesson), name: nt.name } });
      await onTypesChanged();
      setTypeId(t.id);
      setAdding(false);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  if (!grade) return <div className="mb-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">Đề chưa có lớp. Thầy/Cô nhập lớp ở thông tin đề để chọn dạng.</div>;
  return (
    <div className="mb-3 space-y-2 rounded border border-slate-200 bg-slate-50 p-3 text-xs" data-testid="code-picker">
      <div className="flex flex-wrap gap-2">
        <input className="input w-56 py-1 text-xs" placeholder="Lọc dạng: giao, D124, đạo hàm..." value={filter} onChange={(e) => setFilter(e.target.value)} data-testid="type-filter" />
        <select className="input min-w-0 flex-1 py-1 text-xs" value={typeId} onChange={(e) => setTypeId(e.target.value)} data-testid="type-select">
          <option value="">— Chọn dạng ({shown.length}) —</option>
          {groups.map(([g, ts]) => (
            <optgroup key={g} label={g}>
              {ts.map((t) => <option key={t.id} value={t.id}>D{String(t.type_no).padStart(3, "0")} · {t.name}{t.is_custom ? " (tự thêm)" : ""}</option>)}
            </optgroup>
          ))}
        </select>
        <select className="input w-auto py-1 text-xs" value={level} onChange={(e) => setLevel(e.target.value)} data-testid="code-level">
          <option value="">Mức</option>
          <option value="NB">NB</option>
          <option value="TH">TH</option>
          <option value="VD">VD</option>
        </select>
        <button className="btn-primary px-3 py-1 text-xs" disabled={!typeId || !level} onClick={assign} data-testid="assign-code">Cấp mã</button>
      </div>
      {preview && <div>Mã sẽ là: <span className="font-mono font-semibold">{preview}</span>{q.code && !preview.endsWith("…") ? "" : q.code ? " (đổi dạng: số thứ tự mới, mã cũ giữ làm mã phụ)" : ""}</div>}
      {!adding ? (
        <button className="text-brand-600 underline" onClick={() => setAdding(true)}>Không có dạng phù hợp? Thêm dạng mới (số từ D901)</button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <input className="input w-20 py-1 text-xs" placeholder="Chương" value={nt.chapter} onChange={(e) => setNt({ ...nt, chapter: e.target.value })} />
          <input className="input w-20 py-1 text-xs" placeholder="Bài" value={nt.lesson} onChange={(e) => setNt({ ...nt, lesson: e.target.value })} />
          <input className="input min-w-0 flex-1 py-1 text-xs" placeholder="Tên dạng mới" value={nt.name} onChange={(e) => setNt({ ...nt, name: e.target.value })} />
          <button className="btn-secondary px-3 py-1 text-xs" onClick={addType} disabled={!/^\d+$/.test(nt.chapter) || !/^\d+$/.test(nt.lesson) || nt.name.trim().length < 3}>Thêm</button>
        </div>
      )}
      {err && <div className="text-red-600">{err}</div>}
    </div>
  );
}
