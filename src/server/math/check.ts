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

/**
 * Chạy bộ kiểm tra SymPy (tiến trình Python riêng, -I, không shell, có thời gian chờ).
 * Không chạy được Python/SymPy thì mọi câu là "inconclusive" kèm lý do: không bao giờ báo đạt khi chưa kiểm.
 */
export async function runMathChecks(items: { id: string; spec: string }[], opts: { timeoutMs?: number; python?: string } = {}): Promise<MathCheckResult[]> {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  if (!items.length) return [];
  const fail = (message: string) => items.map((it) => ({ id: it.id, status: "inconclusive" as const, computed: "", expected: "", message }));
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let settled = false;
    const done = (r: MathCheckResult[]) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    const py = opts.python ?? config().MATHCHECK_PYTHON;
    const child = spawn(path.isAbsolute(py) ? py : path.join(process.cwd(), py), ["-I", SCRIPT], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: process.env.PATH ?? "" } as unknown as NodeJS.ProcessEnv });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done(fail("Bộ kiểm tra SymPy quá thời gian"));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      done(fail(`Không chạy được bộ kiểm tra SymPy (${e.message}). Kiểm tra MATHCHECK_PYTHON.`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return done(fail(`Bộ kiểm tra SymPy lỗi: ${err.split("\n").filter(Boolean).pop()?.slice(0, 200) ?? code}`));
      try {
        done(JSON.parse(out) as MathCheckResult[]);
      } catch {
        done(fail("Kết quả bộ kiểm tra SymPy không đọc được"));
      }
    });
    child.stdin.end(JSON.stringify(items));
  });
}
