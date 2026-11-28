/**
 * Logic thuần (không DB) của Exam Builder: chia số câu theo tỉ lệ mức độ, chọn câu theo ma trận,
 * trộn mã đề có seed, sinh đáp án. Dùng chung cho server và kiểm thử.
 */
import type { DocQuestion, QKind, ScoreRule } from "../latex/exam-doc";
import { DEFAULT_SCORE } from "../latex/exam-doc";
import { LETTERS, hashSeed, mulberry32, shuffled } from "./shuffle";

export const LEVELS3 = ["NB", "TH", "VD"] as const;
export type Level3 = (typeof LEVELS3)[number];
export const KINDS: QKind[] = ["TN", "DS", "TLN"];

/** Bảng số câu: kind → level → số câu. */
export type CellCounts = Record<QKind, Record<Level3, number>>;

export const emptyCells = (): CellCounts => ({ TN: { NB: 0, TH: 0, VD: 0 }, DS: { NB: 0, TH: 0, VD: 0 }, TLN: { NB: 0, TH: 0, VD: 0 } });

/** Chia n câu theo tỉ lệ (phần trăm) bằng phương pháp phần dư lớn nhất; tổng luôn đúng n. */
export function distribute(n: number, ratios: Record<Level3, number>): Record<Level3, number> {
  const sum = LEVELS3.reduce((s, l) => s + (ratios[l] ?? 0), 0);
  if (sum <= 0) return { NB: n, TH: 0, VD: 0 };
  const raw = LEVELS3.map((l) => (n * (ratios[l] ?? 0)) / sum);
  const base = raw.map(Math.floor);
  let left = n - base.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const o of order) {
    if (left <= 0) break;
    base[o.i]++;
    left--;
  }
  return { NB: base[0], TH: base[1], VD: base[2] };
}

/**
 * Bảng số câu từ cấu trúc đề và tỉ lệ. Tỉ lệ được áp theo ĐIỂM của cả đề (như quy định 4:3:3):
 * mỗi phần chia theo tỉ lệ, rồi kiểm tra tỉ lệ điểm thực tế bằng `levelShare`.
 */
export function cellsFromRatio(parts: Record<QKind, number>, ratios: Record<Level3, number>): CellCounts {
  const c = emptyCells();
  for (const k of KINDS) c[k] = distribute(parts[k] ?? 0, ratios);
  return c;
}

export function pointsOf(kind: QKind, score: ScoreRule = DEFAULT_SCORE) {
  return kind === "TN" ? score.tn : kind === "DS" ? score.ds[3] : score.tln;
}

/** Tỉ lệ điểm thực tế theo mức (phần trăm, làm tròn 1 chữ số). */
export function levelShare(cells: CellCounts, score: ScoreRule = DEFAULT_SCORE): Record<Level3, number> {
  const pts: Record<Level3, number> = { NB: 0, TH: 0, VD: 0 };
  for (const k of KINDS) for (const l of LEVELS3) pts[l] += cells[k][l] * pointsOf(k, score);
  const total = LEVELS3.reduce((s, l) => s + pts[l], 0) || 1;
  return { NB: Math.round((pts.NB / total) * 1000) / 10, TH: Math.round((pts.TH / total) * 1000) / 10, VD: Math.round((pts.VD / total) * 1000) / 10 };
}

export interface PoolQuestion {
  questionId: string;
  kind: QKind;
  level: string | null;
  typeKey: string | null;
}

export interface Shortage {
  kind: QKind;
  level: Level3;
  need: number;
  have: number;
}

/**
 * Chọn câu cho từng ô (loại × mức). Trong mỗi ô, xoay vòng theo dạng toán để đề phủ nhiều dạng,
 * thứ tự trong mỗi dạng ngẫu nhiên theo seed. Thiếu câu thì báo thiếu, không lấy câu ô khác bù vào.
 */
export function selectByCells(pool: PoolQuestion[], cells: CellCounts, seed: number, pinned: ReadonlySet<string> = new Set()) {
  const rnd = mulberry32(seed);
  const picked: Record<QKind, PoolQuestion[]> = { TN: [], DS: [], TLN: [] };
  const shortages: Shortage[] = [];
  for (const k of KINDS) {
    for (const l of LEVELS3) {
      const need = cells[k][l];
      if (!need) continue;
      const cand = pool.filter((q) => q.kind === k && q.level === l);
      const groups = new Map<string, PoolQuestion[]>();
      for (const q of shuffled(cand, rnd)) {
        const g = q.typeKey ?? "?";
        groups.set(g, [...(groups.get(g) ?? []), q]);
      }
      const keys = shuffled([...groups.keys()].sort(), rnd);
      // Câu giáo viên ghim luôn được chọn trước.
      const out: PoolQuestion[] = cand.filter((q) => pinned.has(q.questionId)).slice(0, need);
      for (const arr of groups.values()) for (let i = arr.length - 1; i >= 0; i--) if (pinned.has(arr[i].questionId)) arr.splice(i, 1);
      while (out.length < need && keys.some((g) => groups.get(g)!.length)) {
        for (const g of keys) {
          const arr = groups.get(g)!;
          if (arr.length && out.length < need) out.push(arr.shift()!);
        }
      }
      if (out.length < need) shortages.push({ kind: k, level: l, need, have: out.length });
      picked[k].push(...out);
    }
  }
  // Trong mỗi phần: sắp theo mức NB → TH → VD rồi theo dạng (đề gốc dễ trước khó sau).
  const rank = (q: PoolQuestion) => LEVELS3.indexOf((q.level ?? "VD") as Level3);
  for (const k of KINDS) picked[k].sort((a, b) => rank(a) - rank(b) || (a.typeKey ?? "").localeCompare(b.typeKey ?? ""));
  return { picked, shortages };
}

export interface VersionOptions {
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  shuffleItems: boolean;
}

export interface AnswerKey {
  TN: string[];
  DS: string[];
  TLN: string[];
}

/** Một mã đề: trộn thứ tự câu trong từng phần và phương án theo seed riêng của mã đề; trả về câu đã trộn + đáp án. */
export function makeVersion(base: DocQuestion[], code: string, seed: number, o: VersionOptions): { questions: DocQuestion[]; key: AnswerKey } {
  const rnd = mulberry32(hashSeed(seed, code));
  const out: DocQuestion[] = [];
  for (const k of KINDS) {
    let part = base.filter((q) => q.kind === k);
    if (o.shuffleQuestions) part = shuffled(part, rnd);
    for (const q of part) {
      if (k === "TN" && o.shuffleOptions && q.correctIndex !== null) {
        const perm = shuffled([0, 1, 2, 3], rnd);
        out.push({ ...q, options: perm.map((i) => q.options[i]), correctIndex: perm.indexOf(q.correctIndex) });
      } else if (k === "DS" && o.shuffleItems) {
        const perm = shuffled([0, 1, 2, 3].slice(0, q.items.length), rnd);
        out.push({ ...q, items: perm.map((i) => q.items[i]) });
      } else out.push(q);
    }
  }
  return { questions: out, key: answerKey(out) };
}

export function answerKey(qs: DocQuestion[]): AnswerKey {
  return {
    TN: qs.filter((q) => q.kind === "TN").map((q) => (q.correctIndex === null ? "?" : LETTERS[q.correctIndex])),
    DS: qs.filter((q) => q.kind === "DS").map((q) => q.items.map((i) => (i.value === null ? "?" : i.value ? "Đ" : "S")).join("")),
    TLN: qs.filter((q) => q.kind === "TLN").map((q) => q.answer ?? "?"),
  };
}

/** Mã đề: 101, 102, ... hoặc theo danh sách giáo viên nhập. */
export function versionCodes(n: number, start = 101): string[] {
  return Array.from({ length: n }, (_, i) => String(start + i));
}

/** Số lần mỗi chữ cái là đáp án đúng ở Phần I (để giáo viên xem đáp án có cân đối không). */
export function letterBalance(key: AnswerKey) {
  const c: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
  for (const a of key.TN) if (a in c) c[a]++;
  return c;
}

/** Bảng đáp án dạng CSV (mỗi dòng một mã đề) để nhập vào phần mềm chấm. */
export function answerCsv(versions: { code: string; key: AnswerKey }[]): string {
  const v0 = versions[0]?.key ?? { TN: [], DS: [], TLN: [] };
  const head = ["Mã đề", ...v0.TN.map((_, i) => `I.${i + 1}`), ...v0.DS.map((_, i) => `II.${i + 1}`), ...v0.TLN.map((_, i) => `III.${i + 1}`)];
  const esc = (s: string) => (/[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [head, ...versions.map((v) => [v.code, ...v.key.TN, ...v.key.DS, ...v.key.TLN])].map((r) => r.map(esc).join(",")).join("\n") + "\n";
}
