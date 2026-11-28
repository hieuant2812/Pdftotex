import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Biên dịch mã TikZ/PGFPlots trong "hộp cát":
 *  - thư mục tạm riêng cho mỗi lần, xóa ngay sau khi xong;
 *  - XeLaTeX không shell-escape, openin_any/openout_any = p (không đọc/ghi ngoài thư mục, không đường dẫn tuyệt đối);
 *  - chặn trước các lệnh đọc/ghi file, lệnh hệ thống, \csname (để không ghép tên lệnh bị chặn);
 *  - giới hạn thời gian, giới hạn số lần biên dịch đồng thời, giới hạn kích thước mã.
 * Kết quả: PDF → PNG xem trước (pdftocairo) + kích thước hình thật (cm) + lỗi trích từ log.
 */

export const TIKZ_PREAMBLE = String.raw`\documentclass[border=4pt]{standalone}
\usepackage{fontspec}
\usepackage{amsmath,amssymb}
\usepackage{tikz}
\usetikzlibrary{calc,arrows.meta,patterns,angles,quotes,intersections}
\usepackage{pgfplots}
\pgfplotsset{compat=1.18}`;

const FORBIDDEN = [
  "\\input", "\\include", "\\openin", "\\openout", "\\read", "\\write", "\\immediate", "\\special", "\\catcode", "\\csname",
  "\\directlua", "\\luaexec", "\\usepackage", "\\documentclass", "\\RequirePackage", "\\endinput", "\\begin{document}",
  "\\end{document}", "\\scantokens", "\\pdffilesize", "\\filesize", "\\pdfshellescape", "\\shellescape", "\\ShellEscape",
  "\\lowercase", "\\uppercase", "\\pgfplotstableread", "\\addplot table", "\\addplot3 table", "\\includegraphics", "\\verbatiminput",
  "\\loop", "\\newread", "\\newwrite", "\\outer", "\\afterassignment", "\\errmessage",
];
const MAX_CODE = 60_000;
const TIMEOUT_MS = 40_000;
let running = 0;
const waiters: (() => void)[] = [];
const MAX_PARALLEL = 2;

export interface CompileResult {
  ok: boolean;
  errors: string[];
  log: string;
  png: Buffer | null;
  widthCm: number | null;
  heightCm: number | null;
  ms: number;
}

/** Kiểm tra mã trước khi biên dịch. Trả về lỗi (nếu có) để báo cho giáo viên. */
export function screenTikz(code: string): string[] {
  const errs: string[] = [];
  if (code.length > MAX_CODE) errs.push(`Mã quá dài (${code.length} ký tự, tối đa ${MAX_CODE})`);
  if (!/\\begin\{tikzpicture\}/.test(code)) errs.push("Mã cần có \\begin{tikzpicture} ... \\end{tikzpicture}");
  const noComments = code.replace(/(^|[^\\])%.*$/gm, "$1");
  for (const f of FORBIDDEN) {
    const re = new RegExp(f.replace(/[\\{}[\]()*+?.^$|]/g, "\\$&") + (/[a-zA-Z]$/.test(f) ? "(?![a-zA-Z])" : ""));
    if (re.test(noComments)) errs.push(`Không cho phép lệnh ${f} trong mã hình (lý do an toàn)`);
  }
  if (/\^\^/.test(noComments)) errs.push("Không cho phép ký hiệu ^^ (mã hóa ký tự) trong mã hình");
  return errs;
}

async function acquire() {
  if (running < MAX_PARALLEL) {
    running++;
    return;
  }
  await new Promise<void>((r) => waiters.push(r));
  running++;
}
function release() {
  running--;
  waiters.shift()?.();
}

function run(cmd: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number | null; out: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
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
      resolve({ code, out, timedOut });
    });
  });
}

/** Lấy các dòng lỗi "! ..." kèm số dòng trong phần mã của giáo viên. */
export function extractErrors(log: string, preambleLines: number): string[] {
  const lines = log.split("\n");
  const errs: string[] = [];
  for (let i = 0; i < lines.length && errs.length < 8; i++) {
    if (!lines[i].startsWith("!")) continue;
    let msg = lines[i].slice(1).trim();
    const ctx = lines.slice(i + 1, i + 6).find((l) => /^l\.\d+/.test(l));
    if (ctx) {
      const n = Number(/^l\.(\d+)/.exec(ctx)![1]) - preambleLines - 1;
      msg += n > 0 ? ` (dòng ${n} của mã hình: ${ctx.replace(/^l\.\d+\s*/, "").slice(0, 80)})` : "";
    }
    errs.push(msg);
  }
  return errs;
}

export async function compileTikz(code: string, opts: { dpi?: number; timeoutMs?: number } = {}): Promise<CompileResult> {
  const started = Date.now();
  const screen = screenTikz(code);
  if (screen.length) return { ok: false, errors: screen, log: "", png: null, widthCm: null, heightCm: null, ms: 0 };
  await acquire();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tikz-"));
  try {
    const doc = `${TIKZ_PREAMBLE}\n\\begin{document}\n${code}\n\\end{document}\n`;
    await fs.writeFile(path.join(dir, "hinh.tex"), doc, "utf8");
    const r = await run("xelatex", ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "hinh.tex"], dir, opts.timeoutMs ?? TIMEOUT_MS);
    const log = await fs.readFile(path.join(dir, "hinh.log"), "utf8").catch(() => r.out);
    const preambleLines = TIKZ_PREAMBLE.split("\n").length + 1;
    if (r.timedOut) return { ok: false, errors: ["Biên dịch quá thời gian (có thể mã bị lặp vô hạn hoặc quá nhiều điểm)"], log: tail(log), png: null, widthCm: null, heightCm: null, ms: Date.now() - started };
    if (r.code === -1) return { ok: false, errors: ["Máy chủ chưa cài XeLaTeX (xem docs/DEPLOYMENT.md)"], log: r.out, png: null, widthCm: null, heightCm: null, ms: Date.now() - started };
    const pdf = path.join(dir, "hinh.pdf");
    const hasPdf = await fs.stat(pdf).then((s) => s.size > 0).catch(() => false);
    if (r.code !== 0 || !hasPdf) {
      const errors = extractErrors(log, preambleLines);
      return { ok: false, errors: errors.length ? errors : ["Biên dịch lỗi (xem nhật ký)"], log: tail(log), png: null, widthCm: null, heightCm: null, ms: Date.now() - started };
    }
    const info = await run("pdfinfo", ["hinh.pdf"], dir, 10_000);
    const m = /Page size:\s+([\d.]+) x ([\d.]+) pts/.exec(info.out);
    const widthCm = m ? (Number(m[1]) / 72) * 2.54 : null;
    const heightCm = m ? (Number(m[2]) / 72) * 2.54 : null;
    await run("pdftocairo", ["-png", "-r", String(opts.dpi ?? 150), "-singlefile", "hinh.pdf", "hinh"], dir, 20_000);
    const png = await fs.readFile(path.join(dir, "hinh.png")).catch(() => null);
    const warnings = log.split("\n").filter((l) => /Overfull|Missing character|undefined/i.test(l)).slice(0, 5);
    return { ok: true, errors: warnings.map((w) => `Cảnh báo: ${w.trim()}`), log: tail(log), png, widthCm, heightCm, ms: Date.now() - started };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    release();
  }
}

const tail = (s: string) => s.split("\n").slice(-60).join("\n");
