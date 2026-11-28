"use client";

import { useState } from "react";
import { api } from "@/lib/client-api";
import { MathText } from "./math-text";
import { PageHeader } from "./ui";

type Kind = "TN" | "DS" | "TLN";
interface Result {
  answer: string | null;
  answerLabel: string;
  level: string | null;
  dkey: string | null;
  newType: string | null;
  solution: string;
  verdict: { status: "passed" | "failed" | "inconclusive"; messages: string[]; checks: { item: string; spec: string; status: string; computed: string; expected: string; message: string }[] };
  issues: string[];
  latex: string | null;
  source: "ai" | "paste";
  model?: string;
}

const VERDICT = {
  passed: { label: "SymPy xác nhận đáp án", cls: "bg-emerald-50 text-emerald-800" },
  failed: { label: "SymPy tính ra KHÁC đáp án AI", cls: "bg-red-50 text-red-800" },
  inconclusive: { label: "Chưa kiểm được bằng SymPy", cls: "bg-amber-50 text-amber-800" },
} as const;

export function MathAssistant() {
  const [kind, setKind] = useState<Kind>("TN");
  const [grade, setGrade] = useState<number | "">(12);
  const [stem, setStem] = useState("");
  const [options, setOptions] = useState(["", "", "", ""]);
  const [items, setItems] = useState(["", "", "", ""]);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [output, setOutput] = useState("");
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const question = () => ({ kind, stem, grade: grade === "" ? null : grade, options: kind === "TN" ? options : [], items: kind === "DS" ? items : [] });
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const makePrompt = () => run("prompt", async () => {
    const p = (await api<{ prompt: string }>("/api/math/assistant/prompt", { method: "POST", json: { question: question() } })).prompt;
    setPrompt(p);
    try {
      await navigator.clipboard.writeText(p);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  });
  const check = () => run("check", async () => setRes((await api<{ result: Result }>("/api/math/assistant/check", { method: "POST", json: { question: question(), output } })).result));
  const solve = () => run("ai", async () => setRes((await api<{ result: Result }>("/api/math/assistant/solve", { method: "POST", json: { question: question() } })).result));

  return (
    <div>
      <PageHeader
        title="AI Math Assistant"
        description="Nhập một câu hỏi, lấy lời giải từ AI (model miễn phí đã cấu hình, hoặc chép prompt sang công cụ AI bất kỳ), rồi kiểm tra lại đáp án bằng SymPy. Lời giải chỉ để tham khảo, giáo viên quyết định."
      />
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="card space-y-3 p-4">
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="text-xs text-slate-600">Loại câu<br />
              <select className="input px-2 py-1" value={kind} onChange={(e) => setKind(e.target.value as Kind)} data-testid="as-kind">
                <option value="TN">Trắc nghiệm 4 phương án</option><option value="DS">Đúng/Sai 4 ý</option><option value="TLN">Trả lời ngắn</option>
              </select>
            </label>
            <label className="text-xs text-slate-600">Lớp<br />
              <select className="input px-2 py-1" value={grade} onChange={(e) => setGrade(e.target.value ? Number(e.target.value) : "")}>
                <option value="">Không rõ</option>{[6, 7, 8, 9, 10, 11, 12].map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-sm">Đề bài (LaTeX trong $...$)
            <textarea className="input mt-1 h-28 w-full font-mono text-sm" value={stem} onChange={(e) => setStem(e.target.value)} placeholder="Tập nghiệm của bất phương trình $\log_2(x-1)<3$ là" data-testid="as-stem" />
          </label>
          {kind === "TN" && options.map((o, i) => (
            <label key={i} className="flex items-center gap-2 text-sm"><span className="w-5 font-semibold">{"ABCD"[i]}.</span>
              <input className="input flex-1 font-mono" value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} data-testid={`as-opt-${i}`} />
            </label>
          ))}
          {kind === "DS" && items.map((o, i) => (
            <label key={i} className="flex items-center gap-2 text-sm"><span className="w-5 font-semibold">{"abcd"[i]})</span>
              <input className="input flex-1 font-mono" value={o} onChange={(e) => setItems(items.map((x, j) => (j === i ? e.target.value : x)))} />
            </label>
          ))}
          {stem.trim() && <div className="rounded border border-slate-100 bg-slate-50 p-2 text-sm"><MathText text={stem} /></div>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={!!busy || stem.trim().length < 3} onClick={solve} data-testid="as-solve">{busy === "ai" ? "Đang giải…" : "Giải bằng AI đã cấu hình"}</button>
            <button className="btn-secondary" disabled={!!busy || stem.trim().length < 3} onClick={makePrompt} data-testid="as-prompt">Chép prompt (dùng AI miễn phí bên ngoài)</button>
          </div>
          {prompt && (
            <details className="text-xs" open={!copied}>
              <summary className="cursor-pointer text-slate-600">{copied ? "Đã chép prompt vào bộ nhớ tạm. Dán vào Gemini/ChatGPT… rồi dán kết quả bên dưới." : "Prompt (chép thủ công):"}</summary>
              <textarea readOnly className="input mt-1 h-40 w-full font-mono text-xs" value={prompt} data-testid="as-prompt-text" />
            </details>
          )}
          <label className="block text-sm">Kết quả AI (dán lệnh \giai[...]{"{...}"})
            <textarea className="input mt-1 h-28 w-full font-mono text-xs" value={output} onChange={(e) => setOutput(e.target.value)} data-testid="as-output" />
          </label>
          <button className="btn-secondary" disabled={!!busy || !output.trim()} onClick={check} data-testid="as-check">{busy === "check" ? "Đang kiểm tra…" : "Đọc và kiểm tra bằng SymPy"}</button>
          {err && <p className="rounded bg-red-50 p-2 text-sm text-red-700" role="alert" data-testid="as-error">{err}</p>}
        </section>

        <section className="space-y-3">
          {res ? (
            <div className="card space-y-3 p-4" data-testid="as-result">
              <div className={`rounded p-2 text-sm font-medium ${VERDICT[res.verdict.status].cls}`} data-testid="as-verdict">
                {VERDICT[res.verdict.status].label}
                <ul className="mt-1 list-disc pl-5 text-xs font-normal">{res.verdict.messages.map((m, i) => <li key={i}>{m}</li>)}</ul>
              </div>
              <div className="flex flex-wrap gap-3 text-sm">
                <span>Đáp án AI: <b data-testid="as-answer">{res.answerLabel}</b></span>
                {res.level && <span>Mức: <b>{res.level}</b></span>}
                {res.dkey && <span>Dạng: <b className="font-mono">{res.dkey}</b></span>}
                {res.newType && <span>Dạng đề xuất: {res.newType}</span>}
                <span className="text-xs text-slate-500">{res.source === "ai" ? `Nguồn: ${res.model}` : "Nguồn: kết quả dán"}</span>
              </div>
              {res.solution && <div className="rounded border border-slate-100 p-3 text-sm"><MathText text={res.solution} /></div>}
              {res.verdict.checks.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-slate-600">Chi tiết kiểm tra SymPy</summary>
                  <ul className="mt-1 space-y-1">{res.verdict.checks.map((c, i) => <li key={i} className="font-mono">{c.item ? `ý ${c.item}: ` : ""}{c.spec} → {c.status}{c.computed ? ` (tính được ${c.computed})` : ""}{c.message ? ` · ${c.message}` : ""}</li>)}</ul>
                </details>
              )}
              {res.issues.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-700">{res.issues.map((m, i) => <li key={i}>{m}</li>)}</ul>}
              {res.latex && (
                <div>
                  <div className="mb-1 flex items-center gap-2 text-xs text-slate-600">Câu theo cú pháp trondethi (kèm đáp án, lời giải)
                    <button className="btn-secondary ml-auto px-2 py-0.5 text-xs" onClick={() => navigator.clipboard?.writeText(res.latex!)}>Chép</button>
                  </div>
                  <pre className="max-h-60 overflow-auto rounded bg-slate-50 p-2 text-xs" data-testid="as-latex">{res.latex}</pre>
                </div>
              )}
            </div>
          ) : (
            <div className="card p-4 text-sm text-slate-600">
              <p className="font-medium text-slate-700">Không có API key trả phí vẫn dùng được</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Nếu đã thêm khóa Gemini miễn phí trong Cài đặt AI: bấm “Giải bằng AI đã cấu hình”.</li>
                <li>Nếu chưa: bấm “Chép prompt”, dán vào Gemini, ChatGPT hoặc công cụ AI bất kỳ, chép câu trả lời dán vào ô “Kết quả AI”.</li>
                <li>Máy đọc đáp án, mức độ, dạng toán, rồi kiểm tra lại bằng SymPy khi AI đưa được đặc tả tính toán. Câu hình học, lập luận thì báo “chưa kiểm được”, không tự cho là đúng.</li>
              </ol>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
