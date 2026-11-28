import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { listAudit } from "@/server/repos/audit";

export const GET = route(async (req) => {
  const user = await requireUser();
  const url = new URL(req.url);
  const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 200);
  const offset = Math.max(Number(url.searchParams.get("offset")) || 0, 0);
  return json({ items: await withUser(user, (tx) => listAudit(tx, limit, offset)) });
});
