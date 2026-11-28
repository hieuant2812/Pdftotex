/**
 * Thống kê mẫu số liệu (Toán 10, chương Thống kê): số trung bình, trung vị, tứ phân vị, mốt, khoảng biến thiên,
 * khoảng tứ phân vị, phương sai và độ lệch chuẩn (công thức SGK: chia cho n), giá trị ngoại lệ.
 * Tứ phân vị theo SGK: Q2 là trung vị; Q1, Q3 là trung vị của nửa dưới / nửa trên (không tính Q2 khi n lẻ).
 */
export interface StatsResult {
  n: number;
  sorted: number[];
  mean: number;
  median: number;
  q1: number;
  q3: number;
  modes: number[];
  range: number;
  iqr: number;
  variance: number;
  std: number;
  outliers: number[];
  frequency: { value: number; count: number }[];
}

/**
 * Đọc dãy số. Ngăn cách bằng khoảng trắng, dấu ; hoặc dấu phẩy. Dấu phẩy thập phân kiểu Việt Nam (2,5) được hiểu là số
 * thập phân khi các số đã ngăn cách bằng khoảng trắng/dấu ; (ví dụ "2,5 3 4,5").
 */
export function parseData(text: string): { values: number[]; bad: string[] } {
  const tokens = text.split(/[\s;]+/).filter(Boolean);
  const commaSeparated = tokens.length <= 1 || tokens.some((t) => (t.match(/,/g) ?? []).length > 1) || tokens.some((t) => t.endsWith(","));
  const parts = commaSeparated ? tokens.flatMap((t) => t.split(",")).filter(Boolean) : tokens;
  const values: number[] = [];
  const bad: string[] = [];
  for (const t of parts) {
    if (/^-?\d+([.,]\d+)?$/.test(t)) values.push(Number(t.replace(",", ".")));
    else bad.push(t);
  }
  return { values, bad };
}

/** Dữ liệu dạng "giá trị:tần số" (ví dụ 5:3 6:7 7:10) → danh sách giá trị. */
export function expandFrequency(text: string): { values: number[]; bad: string[] } {
  const values: number[] = [];
  const bad: string[] = [];
  for (const tok of text.split(/[\s;]+/).filter(Boolean)) {
    const m = /^(-?\d+(?:[.,]\d+)?)[:x*](\d+)$/.exec(tok);
    if (!m || Number(m[2]) > 100_000) {
      bad.push(tok);
      continue;
    }
    const v = Number(m[1].replace(",", "."));
    for (let i = 0; i < Number(m[2]); i++) values.push(v);
  }
  return { values, bad };
}

const medianOf = (a: number[]) => {
  const n = a.length;
  if (!n) return NaN;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
};

const round = (x: number) => Math.round(x * 1e10) / 1e10;

export function describe(values: number[]): StatsResult | null {
  const n = values.length;
  if (!n) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((s, v) => s + v, 0) / n;
  const median = medianOf(sorted);
  const lower = sorted.slice(0, Math.floor(n / 2));
  const upper = sorted.slice(Math.ceil(n / 2));
  const q1 = n > 1 ? medianOf(lower) : sorted[0];
  const q3 = n > 1 ? medianOf(upper) : sorted[0];
  const counts = new Map<number, number>();
  for (const v of sorted) counts.set(v, (counts.get(v) ?? 0) + 1);
  const max = Math.max(...counts.values());
  const frequency = [...counts.entries()].map(([value, count]) => ({ value, count }));
  // Mọi giá trị xuất hiện như nhau thì mẫu không có mốt.
  const modes = max > 1 || counts.size === 1 ? frequency.filter((f) => f.count === max).map((f) => f.value) : [];
  const variance = sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const iqr = q3 - q1;
  const outliers = sorted.filter((v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr);
  return {
    n, sorted, mean: round(mean), median: round(median), q1: round(q1), q3: round(q3), modes, range: round(sorted[n - 1] - sorted[0]),
    iqr: round(iqr), variance: round(variance), std: round(Math.sqrt(variance)), outliers, frequency,
  };
}
