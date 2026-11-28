import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { listRoutes, routeSaveSchema, saveRoute } from "@/server/repos/ai-settings";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ routes: await withUser(user, (tx) => listRoutes(tx)) });
});

export const PUT = route(async (req) => {
  const user = await requireUser();
  const input = routeSaveSchema.parse(await req.json());
  try {
    return json({ id: await withUser(user, (tx) => saveRoute(tx, user, input)) });
  } catch (e) {
    if ((e as Error).message.startsWith("Không tìm thấy")) throw new HttpError(404, (e as Error).message, "not_found");
    throw e;
  }
});
