import { accountCall } from "@/server/account-http";
import { json, requireUser, route } from "@/server/http";
import { assertAdmin, cleanup } from "@/server/repos/account";
import { withSystem } from "@/server/db";
import { writeAudit } from "@/server/repos/audit";

/** Chạy dọn dẹp ngay (worker cũng tự chạy mỗi 6 giờ). */
export const POST = route(async () => {
  const user = await requireUser();
  await accountCall(async () => assertAdmin(user));
  const report = await cleanup();
  await withSystem((tx) => writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "system.cleanup", entityType: "system", details: { ...report } }));
  return json({ report });
});
