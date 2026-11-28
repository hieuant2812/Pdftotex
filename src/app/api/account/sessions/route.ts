import { z } from "zod";
import { currentToken } from "@/server/account-http";
import { json, requireUser, route } from "@/server/http";
import { listMySessions, revokeMySession } from "@/server/repos/account";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ sessions: await listMySessions(user, await currentToken()) });
});

export const DELETE = route(async (req) => {
  const user = await requireUser();
  const id = z.string().uuid().parse(new URL(req.url).searchParams.get("id"));
  await revokeMySession(user, id);
  return json({ ok: true });
});
