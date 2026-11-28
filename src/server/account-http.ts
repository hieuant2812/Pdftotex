import { cookies } from "next/headers";
import { SESSION_COOKIE } from "./auth/session";
import { HttpError } from "./http";
import { AccountError } from "./repos/account";

export async function accountCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AccountError) throw new HttpError(e.status, e.message, "account");
    throw e;
  }
}

export async function currentToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}
