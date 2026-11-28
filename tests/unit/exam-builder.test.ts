import { describe, expect, it } from "vitest";
import { answerCsv, cellsFromRatio, distribute, levelShare, makeVersion, selectByCells } from "@/lib/exam/builder";
import type { DocQuestion } from "@/lib/latex/exam-doc";

describe("chia số câu theo tỉ lệ", () => {
  it("tổng luôn đúng, 4:3:3 cho cấu trúc THPT 2025", () => {
    expect(distribute(12, { NB: 40, TH: 30, VD: 30 })).toEqual({ NB: 5, TH: 4, VD: 3 });
    expect(distribute(4, { NB: 40, TH: 30, VD: 30 })).toEqual({ NB: 2, TH: 1, VD: 1 });
    expect(distribute(6, { NB: 40, TH: 30, VD: 30 })).toEqual({ NB: 2, TH: 2, VD: 2 });
    expect(distribute(7, { NB: 0, TH: 0, VD: 0 })).toEqual({ NB: 7, TH: 0, VD: 0 });
    for (let n = 0; n < 40; n++) {
      const d = distribute(n, { NB: 40, TH: 30, VD: 30 });
      expect(d.NB + d.TH + d.VD).toBe(n);
    }
  });

  it("tỉ lệ điểm thực tế gần 4:3:3", () => {
    const cells = cellsFromRatio({ TN: 12, DS: 4, TLN: 6 }, { NB: 40, TH: 30, VD: 30 });
    const s = levelShare(cells);
    expect(s.NB + s.TH + s.VD).toBeCloseTo(100, 0);
    expect(Math.abs(s.NB - 40)).toBeLessThan(6);
  });
});

const q = (id: string, kind: "TN" | "DS" | "TLN", correctIndex: number | null = 0): DocQuestion => ({
  id, kind, level: "NB", stem: id, options: kind === "TN" ? ["a", "b", "c", "d"].map((x) => `${id}${x}`) : [], correctIndex,
  items: kind === "DS" ? [true, false, true, false].map((v, i) => ({ text: `${id}${i}`, value: v })) : [], answer: kind === "TLN" ? "12" : null, solution: "",
});

describe("chọn câu và trộn mã đề", () => {
  it("xoay vòng dạng toán; ghim; báo thiếu", () => {
    const pool = ["a1", "a2", "a3", "b1"].map((id) => ({ questionId: id, kind: "TN" as const, level: "NB", typeKey: id[0] }));
    const cells = cellsFromRatio({ TN: 0, DS: 0, TLN: 0 }, { NB: 1, TH: 0, VD: 0 });
    cells.TN.NB = 2;
    const r = selectByCells(pool, cells, 1);
    expect(r.picked.TN.map((p) => p.typeKey).sort()).toEqual(["a", "b"]);
    const pinned = selectByCells(pool, cells, 1, new Set(["a3"]));
    expect(pinned.picked.TN.map((p) => p.questionId)).toContain("a3");
    cells.TN.NB = 6;
    expect(selectByCells(pool, cells, 1).shortages).toEqual([{ kind: "TN", level: "NB", need: 6, have: 4 }]);
  });

  it("đáp án theo phương án đã trộn; cùng seed cho cùng kết quả; CSV", () => {
    const base = [q("x", "TN", 2), q("y", "TN", 0), q("z", "DS"), q("w", "TLN")];
    const o = { shuffleQuestions: true, shuffleOptions: true, shuffleItems: true };
    const v = makeVersion(base, "101", 5, o);
    expect(makeVersion(base, "101", 5, o)).toEqual(v);
    v.questions.filter((x) => x.kind === "TN").forEach((x, i) => {
      const orig = base.find((b) => b.id === x.id)!;
      expect(x.options["ABCD".indexOf(v.key.TN[i])]).toBe(orig.options[orig.correctIndex!]);
    });
    expect(v.key.DS[0].split("").sort().join("")).toBe("SSĐĐ");
    expect(v.questions.map((x) => x.kind)).toEqual(["TN", "TN", "DS", "TLN"]);
    const csv = answerCsv([{ code: "101", key: v.key }]);
    expect(csv.split("\n")[0]).toBe("Mã đề,I.1,I.2,II.1,III.1");
    expect(csv.split("\n")[1].startsWith("101,")).toBe(true);
  });
});
