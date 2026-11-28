/**
 * Tiến trình worker nền: `npm run worker`. Chạy tách biệt với web server để
 * tác vụ nặng (tách trang, OCR, sinh TikZ, biên dịch LaTeX) không chặn giao diện.
 */
import { config } from "../server/config";
import { closePool } from "../server/db";
import { runWorkerLoop, workerId } from "../server/jobs/worker";
import { cleanup } from "../server/repos/account";

const controller = new AbortController();
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    console.log(`[worker] nhận ${sig}, dừng sau job hiện tại...`);
    controller.abort();
  });
}

console.log(`[worker] ${workerId()} khởi động`);

// Dọn dữ liệu tạm định kỳ (phiên hết hạn, log job cũ, file xuất cũ): 1 phút sau khi khởi động, rồi mỗi 6 giờ.
const runCleanup = () =>
  cleanup()
    .then((r) => console.log(`[worker] dọn dẹp: ${r.sessions} phiên, ${r.jobLogs} log, ${r.blockedExports} bản xuất bị chặn, ${r.exportFiles} file xuất cũ`))
    .catch((e) => console.error("[worker] dọn dẹp lỗi", (e as Error).message));
const first = setTimeout(runCleanup, 60_000);
const every = setInterval(runCleanup, 6 * 3600_000);
controller.signal.addEventListener("abort", () => {
  clearTimeout(first);
  clearInterval(every);
});
runWorkerLoop({ pollMs: config().WORKER_POLL_MS, signal: controller.signal })
  .then(() => closePool())
  .then(() => process.exit(0));
