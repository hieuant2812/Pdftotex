"use client";

import { useMemo } from "react";
import { parseTrondethi } from "@/lib/trondethi";
import { MathText } from "./math-text";

/** Hiển thị một câu (mã trondethi) bằng KaTeX: đề, phương án, ý đúng/sai, đáp án, lời giải. */
export function QuestionPreview({ latex, showSolution = false, compact = false }: { latex: string | null; showSolution?: boolean; compact?: boolean }) {
  const q = useMemo(() => (latex ? parseTrondethi(latex, "extract").questions[0] : undefined), [latex]);
  if (!q) return <p className="text-sm text-slate-400">Chưa có mã câu hỏi đọc được.</p>;
  return (
    <div className={`space-y-2 text-sm leading-relaxed text-slate-800 ${compact ? "line-clamp-4" : ""}`}>
      <MathText text={q.stem} />
      {q.kind === "TN" && (
        <div className="grid gap-1 sm:grid-cols-2">
          {q.options.map((o, j) => (
            <div key={j} className={q.correctIndex === j ? "rounded bg-emerald-50 px-1 font-medium text-emerald-800" : "px-1"}>
              <b>{"ABCD"[j]}.</b> <MathText text={o} />
            </div>
          ))}
        </div>
      )}
      {q.kind === "DS" && (
        <div className="space-y-1">
          {q.items.map((it, j) => (
            <div key={j} className="flex gap-2">
              <b>{"abcd"[j]})</b> <MathText text={it.text} />
              <span className={`ml-auto shrink-0 text-xs ${it.value === null ? "text-amber-700" : it.value ? "text-emerald-700" : "text-slate-500"}`}>
                {it.value === null ? "?" : it.value ? "Đúng" : "Sai"}
              </span>
            </div>
          ))}
        </div>
      )}
      {q.kind === "TLN" && <div>Đáp án: <b>{q.answer ?? "?"}</b></div>}
      {showSolution && q.solution && (
        <div className="rounded bg-slate-50 p-2 text-slate-700"><span className="text-xs font-medium text-slate-500">Lời giải. </span><MathText text={q.solution} /></div>
      )}
      {q.issues.filter((i) => i.severity === "error").length > 0 && (
        <ul className="text-xs text-red-700">{q.issues.filter((i) => i.severity === "error").map((i, k) => <li key={k}>{i.message}</li>)}</ul>
      )}
    </div>
  );
}
