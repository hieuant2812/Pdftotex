import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { createProviderConfig, listProviderConfigs, providerCreateSchema } from "@/server/repos/ai-settings";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ providers: await withUser(user, (tx) => listProviderConfigs(tx)) });
});

export const POST = route(async (req) => {
  const user = await requireUser();
  const input = providerCreateSchema.parse(await req.json());
  try {
    const id = await withUser(user, (tx) => createProviderConfig(tx, user, input));
    return json({ id }, { status: 201 });
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.includes("APP_ENCRYPTION_KEY")) throw new HttpError(500, "Máy chủ chưa cấu hình APP_ENCRYPTION_KEY nên không thể lưu API key an toàn.", "no_encryption_key");
    if (msg.startsWith("Base URL") || msg.startsWith("Không cho phép")) throw new HttpError(422, msg, "bad_base_url");
    throw e;
  }
});
