/**
 * Tiến trình worker nền: `npm run worker`. Chạy tách biệt với web server để
 * tác vụ nặng (tách trang, OCR, sinh TikZ, biên dịch LaTeX) không chặn giao diện.
 */
import { config } from "../server/config";
import { closePool } from "../server/db";
import { runWorkerLoop, workerId } from "../server/jobs/worker";

const controller = new AbortController();
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    console.log(`[worker] nhận ${sig}, dừng sau job hiện tại...`);
    controller.abort();
  });
}

console.log(`[worker] ${workerId()} khởi động`);
runWorkerLoop({ pollMs: config().WORKER_POLL_MS, signal: controller.signal })
  .then(() => closePool())
  .then(() => process.exit(0));
