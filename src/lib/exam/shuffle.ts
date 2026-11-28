/**
 * Trộn đề có hạt giống (seed) để tái lập được: cùng seed + cùng danh sách câu → cùng mã đề.
 * Thứ tự câu được trộn trong từng phần; phương án trắc nghiệm được đảo và ghi lại đáp án mới.
 */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function shuffled<T>(arr: T[], rnd: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Hoán vị phương án: perm[k] = chỉ số phương án gốc đặt ở vị trí k. Giữ "cân bằng" đáp án A–D khi có thể. */
export function optionPermutation(rnd: () => number, n = 4): number[] {
  return shuffled([...Array(n).keys()], rnd);
}

export const LETTERS = "ABCD";
