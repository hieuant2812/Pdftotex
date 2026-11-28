import { HttpError } from "./http";
import { BankError } from "./repos/bank";

export async function bankCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof BankError) throw new HttpError(e.status, e.message, "bank");
    throw e;
  }
}
