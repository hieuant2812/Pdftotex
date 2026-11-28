import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/server/auth/cookies";
import { SESSION_COOKIE, findSessionUser, revokeSession } from "@/server/auth/session";
import { withSystem } from "@/server/db";
import { clientIp, route } from "@/server/http";
import { writeAudit } from "@/server/repos/audit";

export const POST = route(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) {
    const ip = await clientIp();
    await withSystem(async (tx) => {
      const user = await findSessionUser(tx, token);
      await revokeSession(tx, token);
      if (user) await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "auth.logout", entityType: "user", entityId: user.id, ip });
    });
  }
  return clearSessionCookie(NextResponse.json({ ok: true }));
});
