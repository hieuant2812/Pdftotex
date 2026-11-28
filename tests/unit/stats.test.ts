import { describe as group, expect, it } from "vitest";
import { describe, expandFrequency, parseData } from "@/lib/stats";

group("thống kê mẫu số liệu", () => {
  it("đọc dãy số với các kiểu ngăn cách", () => {
    expect(parseData("1, 2, 3").values).toEqual([1, 2, 3]);
    expect(parseData("1,2,3").values).toEqual([1, 2, 3]);
    expect(parseData("2,5 3 4,5").values).toEqual([2.5, 3, 4.5]);
    expect(parseData("1; 2; x").bad).toEqual(["x"]);
    expect(expandFrequency("5:2 6:3").values).toEqual([5, 5, 6, 6, 6]);
  });

  it("tứ phân vị theo SGK Toán 10, phương sai chia n, giá trị ngoại lệ", () => {
    // Ví dụ: 1 3 4 5 7 8 9 (n lẻ) → Q2 = 5, Q1 = 3, Q3 = 8
    const a = describe([7, 1, 9, 3, 5, 4, 8])!;
    expect([a.q1, a.median, a.q3]).toEqual([3, 5, 8]);
    // n chẵn: 1 2 3 4 5 6 7 8 → Q1 = 2.5, Q2 = 4.5, Q3 = 6.5
    const b = describe([1, 2, 3, 4, 5, 6, 7, 8])!;
    expect([b.q1, b.median, b.q3]).toEqual([2.5, 4.5, 6.5]);
    expect(b.mean).toBe(4.5);
    expect(b.variance).toBe(5.25);
    expect(b.modes).toEqual([]);
    const c = describe([2, 3, 3, 4, 5, 6, 30])!;
    expect(c.modes).toEqual([3]);
    expect(c.outliers).toEqual([30]);
    expect(describe([])).toBeNull();
  });
});
