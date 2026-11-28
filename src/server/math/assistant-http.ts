import { HttpError } from "../http";
import { AssistantError } from "./assistant";

export async function assistantCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AssistantError) throw new HttpError(e.status, e.message, "assistant");
    throw e;
  }
}
