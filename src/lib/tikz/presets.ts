/**
 * Mẫu hình thường gặp trong đề THPT, sinh ra mô hình hình học (GeometrySpec) để bộ máy tính nét thấy/khuất.
 * Giáo viên chọn mẫu + nhập kích thước, sau đó có thể thêm điểm/đoạn trong mô hình JSON.
 */
import type { GeometrySpec, PointDef, SegmentDef } from "./geometry";

export type BaseShape = "triangle" | "right_triangle" | "square" | "rectangle" | "regular";

export interface PyramidParams {
  base: BaseShape;
  /** Số cạnh đáy khi base = regular (3–8). */
  n?: number;
  a: number;
  b?: number;
  h: number;
  /** Chân đường cao: tâm đáy (chóp đều) hoặc đỉnh A của đáy (cạnh bên SA vuông góc đáy). */
  apex: "center" | "A";
  showHeight?: boolean;
}
export interface PrismParams {
  base: BaseShape;
  n?: number;
  a: number;
  b?: number;
  h: number;
}

const BASE_NAMES = ["A", "B", "C", "D", "E", "F", "G", "H"];

/** Đáy trong mặt phẳng z = 0, cạnh đầu AB nằm phía trước (y nhỏ). */
export function basePolygon(shape: BaseShape, a: number, b = a, n = 4): [number, number][] {
  switch (shape) {
    case "triangle": // tam giác đều cạnh a
      return [[0, 0], [a, 0], [a / 2, (a * Math.sqrt(3)) / 2]];
    case "right_triangle": // vuông tại B: AB = a, BC = b
      return [[0, 0], [a, 0], [a, b]];
    case "square":
      return [[0, 0], [a, 0], [a, a], [0, a]];
    case "rectangle":
      return [[0, 0], [a, 0], [a, b], [0, b]];
    case "regular": {
      const k = Math.min(8, Math.max(3, Math.round(n)));
      const R = a / (2 * Math.sin(Math.PI / k));
      // cạnh đầu nằm ngang phía trước
      const start = -Math.PI / 2 - Math.PI / k;
      return Array.from({ length: k }, (_, i) => {
        const t = start + (2 * Math.PI * i) / k;
        return [R * Math.cos(t) + a / 2, R * Math.sin(t) + R * Math.cos(Math.PI / k)] as [number, number];
      });
    }
  }
}

const r3 = (x: number) => Math.round(x * 1e6) / 1e6;

export function pyramid(p: PyramidParams): GeometrySpec {
  const base = basePolygon(p.base, p.a, p.b, p.n);
  const names = BASE_NAMES.slice(0, base.length);
  const points: Record<string, PointDef> = {};
  base.forEach(([x, y], i) => (points[names[i]] = [r3(x), r3(y), 0]));
  let foot: [number, number];
  if (p.apex === "A") foot = base[0];
  else foot = [base.reduce((s, q) => s + q[0], 0) / base.length, base.reduce((s, q) => s + q[1], 0) / base.length];
  if (p.base === "triangle" || p.base === "right_triangle") {
    // tâm đường tròn ngoại tiếp với tam giác vuông là trung điểm cạnh huyền; tam giác đều: trọng tâm
    if (p.base === "right_triangle" && p.apex === "center") foot = [(base[0][0] + base[2][0]) / 2, (base[0][1] + base[2][1]) / 2];
  }
  points.S = [r3(foot[0]), r3(foot[1]), p.h];
  const faces = [names.slice().reverse(), ...names.map((n, i) => ["S", n, names[(i + 1) % names.length]])];
  const segments: SegmentDef[] = [];
  const rightAngles: [string, string, string][] = [];
  if (p.apex === "center" && p.showHeight !== false) {
    points.O = [r3(foot[0]), r3(foot[1]), 0];
    segments.push({ from: "S", to: "O", style: "aux" });
    rightAngles.push(["S", "O", names[0]]);
  }
  if (p.apex === "A") rightAngles.push(["S", "A", "B"]);
  return { kind: "solid", points, faces, segments, rightAngles };
}

export function prism(p: PrismParams): GeometrySpec {
  const base = basePolygon(p.base, p.a, p.b, p.n);
  const names = BASE_NAMES.slice(0, base.length);
  const top = names.map((n) => `${n}'`);
  const points: Record<string, PointDef> = {};
  base.forEach(([x, y], i) => {
    points[names[i]] = [r3(x), r3(y), 0];
    points[top[i]] = [r3(x), r3(y), p.h];
  });
  const faces = [names.slice().reverse(), top, ...names.map((n, i) => [n, names[(i + 1) % names.length], top[(i + 1) % names.length], top[i]])];
  return { kind: "solid", points, faces };
}

export const box = (a: number, b: number, c: number): GeometrySpec => prism({ base: "rectangle", a, b, h: c });
export const cube = (a: number): GeometrySpec => prism({ base: "square", a, h: a });

/** Tứ diện ABCD (đáy BCD, đỉnh A). Đều nếu không cho chiều cao. */
export function tetrahedron(a: number): GeometrySpec {
  const h = a * Math.sqrt(2 / 3);
  return {
    kind: "solid",
    points: { B: [0, 0, 0], C: [a, 0, 0], D: [a / 2, r3((a * Math.sqrt(3)) / 2), 0], A: [a / 2, r3((a * Math.sqrt(3)) / 6), r3(h)] },
    faces: [["B", "D", "C"], ["A", "B", "C"], ["A", "C", "D"], ["A", "D", "B"]],
  };
}

// ------------------------------------------------------------------------- hình phẳng
export function triangleWith(kind: "altitude" | "median" | "bisector" | "circumcircle", pts: { A: [number, number]; B: [number, number]; C: [number, number] }): GeometrySpec {
  const spec: GeometrySpec = { kind: "plane", points: { A: pts.A, B: pts.B, C: pts.C }, polygons: [["A", "B", "C"]], segments: [], rightAngles: [] };
  if (kind === "altitude") {
    spec.points.H = { foot: { from: "A", line: ["B", "C"] } };
    spec.segments!.push({ from: "A", to: "H" });
    spec.rightAngles!.push(["A", "H", "C"]);
  } else if (kind === "median") {
    spec.points.M = { mid: ["B", "C"] };
    spec.segments!.push({ from: "A", to: "M" });
  } else if (kind === "bisector") {
    spec.points.I = { incenter: ["A", "B", "C"] };
    spec.points.D = { intersect: { line: ["A", "I"], line2: ["B", "C"] } };
    spec.segments!.push({ from: "A", to: "D" });
    spec.hidden = ["I"];
  } else {
    spec.points.O = { circumcenter: ["A", "B", "C"] };
    spec.circles = [{ center: "O", through: "A" }];
  }
  return spec;
}

/** Đường tròn tâm O bán kính r, hai tiếp tuyến từ điểm M nằm ngoài. */
export function circleTangents(r: number, d: number): GeometrySpec {
  return {
    kind: "plane",
    points: { O: [0, 0], M: [d, 0], A: { tangent: { from: "M", center: "O", radius: r, which: 1 } }, B: { tangent: { from: "M", center: "O", radius: r, which: 2 } } },
    circles: [{ center: "O", radius: r }],
    segments: [{ from: "M", to: "A", style: "object" }, { from: "M", to: "B", style: "object" }, { from: "O", to: "A" }, { from: "O", to: "B" }],
    rightAngles: [["O", "A", "M"], ["O", "B", "M"]],
    labels: { O: "left", M: "right" },
  };
}
