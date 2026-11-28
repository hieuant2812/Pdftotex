"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { useMemo } from "react";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Lệnh văn bản thường gặp ngoài $...$ trong đề. Lệnh lạ giữ nguyên để giáo viên thấy. */
function textMode(s: string) {
  return esc(s)
    .replace(/\\(?:newline|\\)/g, "<br/>")
    .replace(/\\(?:,|;|quad)/g, " ")
    .replace(/~/g, "&nbsp;");
}

/** Hiển thị văn bản có công thức $...$, $$...$$, \(...\), \[...\] bằng KaTeX (không chạy được mã). */
export function renderMathText(input: string): string {
  const src = markTextCommands(input);
  const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$((?:\\\$|[^$])+?)\$|\\\(([\s\S]+?)\\\)/g;
  let out = "";
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    out += textMode(src.slice(last, m.index));
    const display = m[1] !== undefined || m[2] !== undefined;
    const tex = m[1] ?? m[2] ?? m[3] ?? m[4] ?? "";
    out += katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: "ignore", trust: false, output: "html" });
    last = m.index + m[0].length;
  }
  out += textMode(src.slice(last));
  return out.replace(/\u0001i/g, "<i>").replace(/\u0001b/g, "<b>").replace(/\u0002i/g, "</i>").replace(/\u0002b/g, "</b>");
}

/** \\textit{...} / \\textbf{...} có thể chứa công thức bên trong: thay bằng dấu mở/đóng trước khi tách công thức. */
function markTextCommands(s: string): string {
  const re = /\\text(it|bf)\{/g;
  let m: RegExpExecArray | null;
  let out = s;
  while ((m = re.exec(out))) {
    const tag = m[1] === "it" ? "i" : "b";
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let close = -1;
    for (let j = open; j < out.length; j++) {
      if (out[j] === "\\") { j++; continue; }
      if (out[j] === "{") depth++;
      else if (out[j] === "}" && --depth === 0) { close = j; break; }
    }
    if (close < 0) break;
    out = out.slice(0, m.index) + "\u0001" + tag + out.slice(open + 1, close) + "\u0002" + tag + out.slice(close + 1);
    re.lastIndex = m.index;
  }
  return out;
}

export function MathText({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => renderMathText(text), [text]);
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
