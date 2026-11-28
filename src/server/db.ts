import pg from "pg";
import { config } from "./config";

export type Role = "teacher" | "admin" | "system";
export interface DbContext {
  userId: string | null;
  role: Role;
}

declare global {
  // eslint-disable-next-line no-var
  var __mathexamPool: pg.Pool | undefined;
}

export function pool(): pg.Pool {
  if (!globalThis.__mathexamPool) {
    globalThis.__mathexamPool = new pg.Pool({
      connectionString: config().DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
  }
  return globalThis.__mathexamPool;
}

export async function closePool() {
  if (globalThis.__mathexamPool) {
    await globalThis.__mathexamPool.end();
    globalThis.__mathexamPool = undefined;
  }
}

export type Tx = pg.PoolClient;

/**
 * Chạy fn trong một transaction có ngữ cảnh RLS (app.user_id, app.user_role).
 * Mọi truy vấn dữ liệu của ứng dụng phải đi qua hàm này.
 */
export async function withContext<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.user_id', $1, true), set_config('app.user_role', $2, true)", [
      ctx.userId ?? "",
      ctx.role,
    ]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export const withUser = <T>(user: { id: string; role: "teacher" | "admin" }, fn: (tx: Tx) => Promise<T>) =>
  withContext({ userId: user.id, role: user.role }, fn);

export const withSystem = <T>(fn: (tx: Tx) => Promise<T>) => withContext({ userId: null, role: "system" }, fn);
