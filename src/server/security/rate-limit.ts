/**
 * Giới hạn tần suất dạng cửa sổ trượt, lưu trong bộ nhớ tiến trình.
 * Đủ cho một instance; khi chạy nhiều instance cần chuyển sang Redis/Postgres (xem docs/SECURITY.md).
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Trả về số giây cần chờ nếu bị chặn, hoặc 0 nếu được phép. */
  consume(key: string): number {
    const t = this.now();
    const arr = (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (arr.length >= this.limit) {
      this.hits.set(key, arr);
      return Math.max(1, Math.ceil((this.windowMs - (t - arr[0])) / 1000));
    }
    arr.push(t);
    this.hits.set(key, arr);
    if (this.hits.size > 50_000) this.prune(t);
    return 0;
  }

  private prune(t: number) {
    for (const [k, arr] of this.hits) if (arr.every((x) => t - x >= this.windowMs)) this.hits.delete(k);
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __mathexamLimiters: Record<string, RateLimiter> | undefined;
}

export function limiter(name: string, limit: number, windowMs: number): RateLimiter {
  globalThis.__mathexamLimiters ??= {};
  return (globalThis.__mathexamLimiters[name] ??= new RateLimiter(limit, windowMs));
}
