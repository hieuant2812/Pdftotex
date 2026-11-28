import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * "Hộp cát" biên dịch LaTeX dùng chung cho TikZ Studio và LaTeX Studio:
 *  - mỗi lần một thư mục tạm riêng, xóa ngay sau khi xong;
 *  - không shell-escape; openin_any/openout_any = p (không đọc/ghi đường dẫn tuyệt đối, không "..", không file ẩn);
 *  - giới hạn CPU, bộ nhớ, dung lượng file ghi ra (ulimit), thời gian, số lần chạy song song;
 *  - môi trường tối giản (không biến môi trường bí mật nào của máy chủ được truyền vào).
 * Lưu ý: không cô lập mạng (không dùng container riêng); TeX không có lệnh mạng khi đã tắt shell-escape.
 */

export type Engine = "xelatex" | "lualatex" | "pdflatex";

let running = 0;
const waiters: (() => void)[] = [];
const MAX_PARALLEL = Number(process.env.LATEX_MAX_PARALLEL ?? 2);

export async function acquire() {
  if (running < MAX_PARALLEL) {
    running++;
    return;
  }
  await new Promise<void>((r) => waiters.push(r));
  running++;
}
export function release() {
  running--;
  waiters.shift()?.();
}

export interface RunResult {
  code: number | null;
  out: string;
  timedOut: boolean;
}

/** Chạy một lệnh trong thư mục làm việc với môi trường tối giản và giới hạn tài nguyên. */
export function run(cmd: string, args: string[], cwd: string, timeoutMs: number, limits = { cpuSec: 120, memMb: 3000, fileMb: 200 }): Promise<RunResult> {
  return new Promise((resolve) => {
    const script = `ulimit -t ${limits.cpuSec} -v ${limits.memMb * 1024} -f ${limits.fileMb * 1024} 2>/dev/null; exec "$0" "$@"`;
    const child = spawn("/bin/sh", ["-c", script, cmd, ...args], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: cwd,
        TEXMFOUTPUT: cwd,
        TEXMFVAR: path.join(cwd, ".texmf-var"),
        openin_any: "p",
        openout_any: "p",
        shell_escape: "f",
        LANG: "C.UTF-8",
      } as unknown as NodeJS.ProcessEnv,
    });
    let out = "";
    let timedOut = false;
    const cap = (d: Buffer) => {
      if (out.length < 200_000) out += d.toString("utf8");
    };
    child.stdout.on("data", cap);
    child.stderr.on("data", cap);
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out: `${out}\n${e.message}`, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code === 127 ? -1 : code, out, timedOut });
    });
  });
}

export async function withTempDir<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

// ------------------------------------------------------------------ kiểm tra tài liệu trước khi biên dịch
const DOC_FORBIDDEN: [RegExp, string][] = [
  [/\\write18|\\immediate\s*\\write\s*18/, "\\write18 (chạy lệnh hệ thống)"],
  [/\\(directlua|luaexec|luadirect|latelua)(?![a-zA-Z])/, "lệnh Lua"],
  [/\\(pdfshellescape|ShellEscape|shellescape)(?![a-zA-Z])/, "lệnh shell"],
  [/\\(openout|openin)(?![a-zA-Z])/, "\\openout/\\openin"],
  [/\\usepackage(\[[^\]]*\])?\{[^}]*\b(shellesc|minted|pythontex|sagetex|bashful|write18|catchfile)\b/, "gói cần chạy lệnh hệ thống"],
  [/\\(input|include|InputIfFileExists|includegraphics|lstinputlisting|verbatiminput)\s*(\[[^\]]*\])?\s*\{\s*(\/|~|[A-Za-z]:|[^}]*\.\.)/, "đọc file ngoài thư mục biên dịch"],
  [/\^\^/, "ký hiệu ^^ (mã hóa ký tự)"],
];

/** Kiểm tra mã nguồn của giáo viên (không áp cho file .sty/.cls đã tải lên mẫu). */
export function screenDocument(src: string, maxLen = 2_000_000): string[] {
  const errs: string[] = [];
  if (src.length > maxLen) errs.push(`Tài liệu quá dài (${src.length} ký tự)`);
  const noComments = src.replace(/(^|[^\\])%.*$/gm, "$1");
  for (const [re, label] of DOC_FORBIDDEN) if (re.test(noComments)) errs.push(`Không cho phép ${label} (lý do an toàn)`);
  return errs;
}

/** File mẫu (.sty/.cls) do giáo viên tải lên: chỉ chặn các lệnh nguy hiểm thật sự. */
export function screenTemplateFile(src: string): string[] {
  const errs: string[] = [];
  const noComments = src.replace(/(^|[^\\])%.*$/gm, "$1");
  for (const [re, label] of DOC_FORBIDDEN.slice(0, 3)) if (re.test(noComments)) errs.push(`File mẫu chứa ${label}`);
  return errs;
}

export const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/;

export interface LatexError {
  file: string | null;
  line: number | null;
  message: string;
  context?: string;
}

/** Phân tích log TeX thành danh sách lỗi có tên file và số dòng. */
export function parseLatexLog(log: string, mainFile = "main.tex"): { errors: LatexError[]; warnings: string[] } {
  const lines = log.split("\n");
  const errors: LatexError[] = [];
  const fileStack: string[] = [];
  for (let i = 0; i < lines.length && errors.length < 20; i++) {
    const l = lines[i];
    for (const m of l.matchAll(/\(\.\/([^\s()]+\.(?:tex|sty|cls))/g)) fileStack.push(m[1]);
    if (!l.startsWith("!")) continue;
    const message = l.slice(1).trim();
    const ctxLine = lines.slice(i + 1, i + 8).find((x) => /^l\.\d+/.test(x));
    const line = ctxLine ? Number(/^l\.(\d+)/.exec(ctxLine)![1]) : null;
    errors.push({ file: fileStack.at(-1) ?? mainFile, line, message, context: ctxLine?.replace(/^l\.\d+\s*/, "").slice(0, 120) });
  }
  const warnings = [
    ...new Set(
      lines
        .filter((l) => /^(LaTeX|Package \w+) Warning|^Missing character|^Overfull \\hbox/.test(l))
        .map((l) => l.trim().slice(0, 200)),
    ),
  ].slice(0, 30);
  return { errors, warnings };
}

export interface DocCompileResult {
  ok: boolean;
  pdf: Buffer | null;
  pages: number | null;
  errors: LatexError[];
  warnings: string[];
  log: string;
  ms: number;
  passes: number;
}

/**
 * Biên dịch một tài liệu đầy đủ (\documentclass ... \end{document}) cùng các file phụ (gói .sty của mẫu, hình...).
 * Chạy tối đa 3 lượt khi log yêu cầu chạy lại (tham chiếu, số trang "Trang x/y").
 */
export async function compileDocument(input: {
  source: string;
  files?: { name: string; data: Buffer }[];
  engine?: Engine;
  timeoutMs?: number;
  maxPasses?: number;
}): Promise<DocCompileResult> {
  const started = Date.now();
  const screen = screenDocument(input.source);
  if (screen.length) return { ok: false, pdf: null, pages: null, errors: screen.map((m) => ({ file: "main.tex", line: null, message: m })), warnings: [], log: "", ms: 0, passes: 0 };
  for (const f of input.files ?? []) {
    if (!SAFE_NAME.test(f.name) || f.name === "main.tex") {
      return { ok: false, pdf: null, pages: null, errors: [{ file: f.name, line: null, message: "Tên file mẫu không hợp lệ" }], warnings: [], log: "", ms: 0, passes: 0 };
    }
  }
  const engine = input.engine ?? "xelatex";
  const timeoutMs = input.timeoutMs ?? Number(process.env.LATEX_TIMEOUT_MS ?? 90_000);
  await acquire();
  try {
    return await withTempDir("latex-", async (dir) => {
      await fs.writeFile(path.join(dir, "main.tex"), input.source, "utf8");
      for (const f of input.files ?? []) await fs.writeFile(path.join(dir, f.name), f.data);
      let passes = 0;
      let log = "";
      let last: RunResult | null = null;
      const deadline = Date.now() + timeoutMs;
      while (passes < (input.maxPasses ?? 3)) {
        passes++;
        const left = deadline - Date.now();
        if (left <= 1000) {
          last = { code: null, out: "", timedOut: true };
          break;
        }
        last = await run(engine, ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "main.tex"], dir, left);
        log = await fs.readFile(path.join(dir, "main.log"), "utf8").catch(() => last!.out);
        if (last.code !== 0 || last.timedOut) break;
        if (!/Rerun to get|Label\(s\) may have changed|rerunfilecheck|There were undefined references/.test(log)) break;
      }
      const tailLog = log.split("\n").slice(-400).join("\n");
      if (last?.code === -1) return { ok: false, pdf: null, pages: null, errors: [{ file: null, line: null, message: `Máy chủ chưa cài ${engine} (xem docs/DEPLOYMENT.md)` }], warnings: [], log: last.out, ms: Date.now() - started, passes };
      if (last?.timedOut) return { ok: false, pdf: null, pages: null, errors: [{ file: null, line: null, message: "Biên dịch quá thời gian cho phép" }], warnings: [], log: tailLog, ms: Date.now() - started, passes };
      const parsed = parseLatexLog(log);
      const pdf = await fs.readFile(path.join(dir, "main.pdf")).catch(() => null);
      if (last?.code !== 0 || !pdf?.length) {
        return { ok: false, pdf: null, pages: null, errors: parsed.errors.length ? parsed.errors : [{ file: null, line: null, message: "Biên dịch lỗi (xem nhật ký)" }], warnings: parsed.warnings, log: tailLog, ms: Date.now() - started, passes };
      }
      const info = await run("pdfinfo", ["main.pdf"], dir, 10_000);
      const pages = Number(/Pages:\s+(\d+)/.exec(info.out)?.[1] ?? NaN);
      return { ok: true, pdf, pages: Number.isFinite(pages) ? pages : null, errors: [], warnings: parsed.warnings, log: tailLog, ms: Date.now() - started, passes };
    });
  } finally {
    release();
  }
}

/** Ảnh PNG của một trang PDF (xem trước nhanh). */
export async function renderPdfPage(pdf: Buffer, page: number, dpi = 110): Promise<Buffer | null> {
  return withTempDir("pdfpng-", async (dir) => {
    await fs.writeFile(path.join(dir, "a.pdf"), pdf);
    await run("pdftocairo", ["-png", "-r", String(dpi), "-f", String(page), "-l", String(page), "-singlefile", "a.pdf", "p"], dir, 20_000);
    return fs.readFile(path.join(dir, "p.png")).catch(() => null);
  });
}
