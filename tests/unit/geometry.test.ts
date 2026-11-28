import { describe, expect, it } from "vitest";
import { isValidBBox, normalizeBBox, rotatePoint, toDisplayBBox, toOriginalBBox, type Rotation } from "@/lib/geometry";

describe("bbox ↔ góc xoay trang", () => {
  const box = { x: 0.1, y: 0.2, w: 0.3, h: 0.1 };

  it("xoay 90° theo chiều kim đồng hồ: góc trên-trái → góc trên-phải", () => {
    expect(rotatePoint(0, 0, 90)).toEqual([1, 0]);
    expect(toDisplayBBox(box, 90)).toEqual({ x: 0.7, y: 0.1, w: 0.1, h: 0.3 });
  });

  it("xoay 180° và 270°", () => {
    expect(toDisplayBBox(box, 180)).toEqual({ x: 0.6, y: 0.7, w: 0.3, h: 0.1 });
    expect(toDisplayBBox(box, 270)).toEqual({ x: 0.2, y: 0.6, w: 0.1, h: 0.3 });
  });

  it.each([0, 90, 180, 270] as Rotation[])("toOriginal(toDisplay(b)) = b với góc %i", (r) => {
    const back = toOriginalBBox(toDisplayBBox(box, r), r);
    for (const k of ["x", "y", "w", "h"] as const) expect(back[k]).toBeCloseTo(box[k], 6);
  });

  it("chuẩn hóa không cho vùng vượt khỏi trang", () => {
    expect(normalizeBBox({ x: 0.9, y: -0.1, w: 0.5, h: 0.2 })).toEqual({ x: 0.9, y: 0, w: 0.1, h: 0.2 });
  });

  it("kiểm tra bbox hợp lệ", () => {
    expect(isValidBBox(box)).toBe(true);
    expect(isValidBBox({ x: 0.8, y: 0, w: 0.5, h: 0.1 })).toBe(false);
    expect(isValidBBox({ x: 0, y: 0, w: 0, h: 0.1 })).toBe(false);
    expect(isValidBBox({ x: "0", y: 0, w: 0.1, h: 0.1 })).toBe(false);
  });
});
