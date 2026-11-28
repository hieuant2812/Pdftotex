/** Dọn dữ liệu tạm một lần (worker cũng tự chạy mỗi 6 giờ): npm run cleanup */
import { closePool } from "../src/server/db";
import { cleanup } from "../src/server/repos/account";

cleanup()
  .then((r) => console.log(`Đã dọn: ${r.sessions} phiên, ${r.jobLogs} dòng log job, ${r.blockedExports} bản xuất bị chặn, ${r.exportFiles} file xuất cũ.`))
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => closePool());
