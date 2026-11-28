import { spawn } from "node:child_process";
import path from "node:path";
import { config } from "../config";

export interface MathCheckResult {
  id: string;
  status: "passed" | "failed" | "inconclusive";
  computed: string;
  expected: string;
  message: string;
}

const SCRIPT = path.join(process.cwd(), "tools", "mathcheck", "check.py");

/** Gọi tools/mathcheck/check.py (tiến trình Python riêng, -I, không shell, có thời gian chờ). */
function callPython(input: unknown, timeoutMs: number, python?: string): Promise<{ ok: true; data: unknown } | { ok: false; message: string }> {
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let settled = false;
    const done = (r: { ok: true; data: unknown } | { ok: false; message: string }) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    const py = python ?? config().MATHCHECK_PYTHON;
    const child = spawn(path.isAbsolute(py) ? py : path.join(process.cwd(), py), ["-I", SCRIPT], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { PATH: process.env.PATH ?? "" } as unknown as NodeJS.ProcessEnv,
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done({ ok: false, message: "Bộ kiểm tra SymPy quá thời gian" });
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      done({ ok: false, message: `Không chạy được bộ kiểm tra SymPy (${e.message}). Kiểm tra MATHCHECK_PYTHON.` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return done({ ok: false, message: `Bộ kiểm tra SymPy lỗi: ${err.split("\n").filter(Boolean).pop()?.slice(0, 200) ?? code}` });
      try {
        done({ ok: true, data: JSON.parse(out) });
      } catch {
        done({ ok: false, message: "Kết quả bộ kiểm tra SymPy không đọc được" });
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

/**
 * Kiểm tra đáp án theo đặc tả. Không chạy được Python/SymPy thì mọi câu là "inconclusive" kèm lý do:
 * không bao giờ báo đạt khi chưa kiểm.
 */
export async function runMathChecks(items: { id: string; spec: string }[], opts: { timeoutMs?: number; python?: string } = {}): Promise<MathCheckResult[]> {
  if (!items.length) return [];
  const r = await callPython(items, opts.timeoutMs ?? 60_000, opts.python);
  if (!r.ok) return items.map((it) => ({ id: it.id, status: "inconclusive" as const, computed: "", expected: "", message: r.message }));
  return r.data as MathCheckResult[];
}

export type AnalysisRequest =
  | { task: "function"; expr: string; xmin?: string; xmax?: string }
  | { task: "sign"; expr: string; factors?: boolean }
  | ({ task: "toolkit" } & ToolkitRequest);

export interface ToolkitRequest {
  op: "solve" | "diff" | "integrate" | "limit" | "simplify" | "evaluate";
  expr: string;
  var?: string;
  order?: number;
  a?: string;
  b?: string;
  at?: string;
  side?: "+" | "-" | "+-";
  mode?: "simplify" | "factor" | "expand" | "together" | "apart" | "trig";
}

export interface ToolkitResult {
  op: ToolkitRequest["op"];
  input: string;
  result: string;
  approx: string | null;
  domain?: string | null;
}

/** Phân tích hàm số bằng SymPy cho bảng biến thiên / bảng xét dấu / đồ thị. */
export async function runAnalysis<T>(req: AnalysisRequest, opts: { python?: string } = {}): Promise<{ ok: true; result: T } | { ok: false; message: string }> {
  const r = await callPython([{ id: "a", analyze: req }], 30_000, opts.python);
  if (!r.ok) return r;
  const [item] = r.data as { status: string; result?: T; message: string }[];
  if (item?.status !== "ok" || !item.result) return { ok: false, message: item?.message || "SymPy không phân tích được" };
  return { ok: true, result: item.result };
}
