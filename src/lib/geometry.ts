/**
 * Bounding box chuẩn hóa [0,1]. Luôn lưu trong DB theo hướng ẢNH GỐC (chưa xoay),
 * để vùng không bị lệch khi giáo viên đổi góc xoay trang.
 */
export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Rotation = 0 | 90 | 180 | 270;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Xoay một điểm chuẩn hóa theo chiều kim đồng hồ. */
export function rotatePoint(x: number, y: number, rotation: Rotation): [number, number] {
  switch (rotation) {
    case 90:
      return [1 - y, x];
    case 180:
      return [1 - x, 1 - y];
    case 270:
      return [y, 1 - x];
    default:
      return [x, y];
  }
}

const inverse = (r: Rotation): Rotation => ((360 - r) % 360) as Rotation;

function transform(b: BBox, r: Rotation): BBox {
  const [x1, y1] = rotatePoint(b.x, b.y, r);
  const [x2, y2] = rotatePoint(b.x + b.w, b.y + b.h, r);
  return normalizeBBox({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) });
}

/** Ảnh gốc → toạ độ hiển thị (trang đã xoay). */
export const toDisplayBBox = (b: BBox, rotation: Rotation) => transform(b, rotation);
/** Toạ độ hiển thị → ảnh gốc. */
export const toOriginalBBox = (b: BBox, rotation: Rotation) => transform(b, inverse(rotation));

export function normalizeBBox(b: BBox): BBox {
  const x = clamp01(b.x);
  const y = clamp01(b.y);
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  return { x: round(x), y: round(y), w: round(clamp01(Math.min(b.w, 1 - x))), h: round(clamp01(Math.min(b.h, 1 - y))) };
}

export function isValidBBox(b: unknown): b is BBox {
  if (!b || typeof b !== "object") return false;
  const o = b as Record<string, unknown>;
  return (["x", "y", "w", "h"] as const).every((k) => typeof o[k] === "number" && Number.isFinite(o[k] as number)) &&
    (o.w as number) > 0 && (o.h as number) > 0 && (o.x as number) >= 0 && (o.y as number) >= 0 &&
    (o.x as number) + (o.w as number) <= 1.000001 && (o.y as number) + (o.h as number) <= 1.000001;
}
