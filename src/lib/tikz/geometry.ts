/**
 * Bộ máy hình học cho TikZ Studio (Phase 4). Thuần TypeScript, chạy được cả trên server và trình duyệt.
 *
 * - Điểm được định nghĩa bằng tọa độ hoặc dựng hình (trung điểm, chia đoạn, trọng tâm, chân đường vuông góc,
 *   giao điểm, tiếp điểm...), tính ra tọa độ thật rồi mới sinh mã.
 * - Hình không gian: chiếu xiên kiểu sách giáo khoa Việt Nam (trục x sang phải, trục y vào trong giấy
 *   vẽ xiên góc α với hệ số rút gọn k, trục z thẳng đứng). Nét thấy/khuất được TÍNH:
 *     cạnh của khối lồi thấy ⇔ thuộc ít nhất một mặt quay về phía người nhìn (pháp tuyến ngoài · hướng nhìn < 0);
 *     đoạn phụ (đường cao, đường chéo, giao tuyến, cạnh thiết diện) được chia tại giao điểm hình chiếu với các cạnh,
 *     mỗi đoạn con kiểm tra bằng tia từ trung điểm về phía người nhìn có cắt mặt nào nằm trước hay không.
 *   Trường hợp suy biến (mặt song song hướng nhìn, khối không lồi, mặt không phẳng) được đánh dấu cần giáo viên xem.
 */

export type Vec = [number, number, number];
export type PointDef =
  | number[] // [x, y] hoặc [x, y, z]
  | { mid: [string, string] }
  | { ratio: [string, string, number] } // A + t(B − A)
  | { centroid: string[] }
  | { foot: { from: string; line?: [string, string]; plane?: [string, string, string] } }
  | { intersect: { line: [string, string]; line2?: [string, string]; plane?: [string, string, string] } }
  | { translate: { point: string; by: [string, string] } } // point + (B − A)
  | { onCircle: { center: string; radius: number; angle: number } } // độ, trong mặt phẳng Oxy
  | { tangent: { from: string; center: string; radius: number; which: 1 | 2 } }
  | { circumcenter: [string, string, string] }
  | { incenter: [string, string, string] };

export interface SegmentDef {
  from: string;
  to: string;
  /** object: cạnh vẽ đậm như cạnh hình; aux: đường phụ (nét mảnh). */
  style?: "object" | "aux";
  /** Hình phẳng: ép nét đứt (ví dụ đường gióng). Hình không gian: bỏ qua, nét do tính toán. */
  dashed?: boolean;
  label?: string;
}

export interface GeometrySpec {
  kind: "solid" | "plane";
  points: Record<string, PointDef>;
  /** Hình không gian: các mặt của khối (đa giác, tên đỉnh theo thứ tự vòng quanh). */
  faces?: string[][];
  /** Hình phẳng: đa giác vẽ bằng nét liền. */
  polygons?: string[][];
  segments?: SegmentDef[];
  /** Thiết diện: đa giác được tô nhạt, cạnh tính thấy/khuất. */
  sections?: { points: string[]; fill?: boolean }[];
  circles?: { center: string; radius?: number; through?: string }[];
  rightAngles?: [string, string, string][]; // góc vuông tại điểm giữa
  /** Ẩn nhãn hoặc ép vị trí nhãn: "below left", false = không ghi nhãn. */
  labels?: Record<string, string | false>;
  /** Điểm không vẽ chấm/nhãn (điểm phụ dùng để dựng). */
  hidden?: string[];
  projection?: { angle?: number; ratio?: number };
  scale?: number;
}

export interface EdgePiece {
  t0: number;
  t1: number;
  visible: boolean;
}
export interface EdgeResult {
  from: string;
  to: string;
  role: "object" | "aux" | "section" | "plane";
  visible: boolean | "mixed";
  pieces: EdgePiece[];
  /** Cách xác định: theo mặt của khối, theo tia nhìn, hoặc nét do giáo viên ép (hình phẳng). */
  method: "faces" | "ray" | "plane";
  degenerate?: boolean;
}
export interface GeometryIssue {
  severity: "error" | "warning" | "info";
  message: string;
}
export interface GeometryResult {
  ok: boolean;
  needsTeacher: boolean;
  points: Record<string, Vec>;
  projected: Record<string, [number, number]>;
  edges: EdgeResult[];
  issues: GeometryIssue[];
  tikz: string;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

export const POINT_NAME_RE = /^[A-Z][A-Za-z0-9_']{0,5}$/;
const EPS = 1e-9;

// ----------------------------------------------------------------------------- vectơ
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec) => Math.sqrt(dot(a, a));
const unit = (a: Vec): Vec => {
  const n = norm(a);
  return n < EPS ? [0, 0, 0] : mul(a, 1 / n);
};
const lerp = (a: Vec, b: Vec, t: number): Vec => add(a, mul(sub(b, a), t));

class GeoError extends Error {}

// ----------------------------------------------------------------------------- dựng điểm
function resolvePoints(spec: GeometrySpec, issues: GeometryIssue[]): Record<string, Vec> {
  const out: Record<string, Vec> = {};
  const visiting = new Set<string>();
  const get = (name: string): Vec => {
    if (out[name]) return out[name];
    const def = spec.points[name];
    if (def === undefined) throw new GeoError(`Điểm ${name} chưa được định nghĩa`);
    if (visiting.has(name)) throw new GeoError(`Định nghĩa điểm ${name} bị vòng lặp`);
    visiting.add(name);
    const v = build(name, def);
    visiting.delete(name);
    if (!v.every(Number.isFinite)) throw new GeoError(`Tọa độ điểm ${name} không xác định (chia cho 0 hoặc dữ kiện suy biến)`);
    out[name] = v;
    return v;
  };
  const build = (name: string, d: PointDef): Vec => {
    if (Array.isArray(d)) {
      if (d.length < 2 || d.length > 3 || !d.every((x) => typeof x === "number" && Number.isFinite(x))) throw new GeoError(`Tọa độ điểm ${name} không hợp lệ`);
      return [d[0], d[1], d[2] ?? 0];
    }
    if ("mid" in d) return lerp(get(d.mid[0]), get(d.mid[1]), 0.5);
    if ("ratio" in d) return lerp(get(d.ratio[0]), get(d.ratio[1]), d.ratio[2]);
    if ("centroid" in d) {
      if (!d.centroid.length) throw new GeoError(`Trọng tâm ${name} cần ít nhất một điểm`);
      return mul(d.centroid.map(get).reduce(add), 1 / d.centroid.length);
    }
    if ("translate" in d) return add(get(d.translate.point), sub(get(d.translate.by[1]), get(d.translate.by[0])));
    if ("foot" in d) {
      const p = get(d.foot.from);
      if (d.foot.line) {
        const a = get(d.foot.line[0]);
        const u = sub(get(d.foot.line[1]), a);
        if (norm(u) < EPS) throw new GeoError(`Đường thẳng dựng ${name} suy biến`);
        return add(a, mul(u, dot(sub(p, a), u) / dot(u, u)));
      }
      if (d.foot.plane) {
        const [a, b, c] = d.foot.plane.map(get);
        const n = cross(sub(b, a), sub(c, a));
        if (norm(n) < EPS) throw new GeoError(`Mặt phẳng dựng ${name} suy biến`);
        return sub(p, mul(n, dot(sub(p, a), n) / dot(n, n)));
      }
      throw new GeoError(`Chân đường vuông góc ${name} cần line hoặc plane`);
    }
    if ("intersect" in d) {
      const a = get(d.intersect.line[0]);
      const u = sub(get(d.intersect.line[1]), a);
      if (d.intersect.plane) {
        const [p, q, r] = d.intersect.plane.map(get);
        const n = cross(sub(q, p), sub(r, p));
        const den = dot(n, u);
        if (Math.abs(den) < EPS * Math.max(1, norm(n) * norm(u))) throw new GeoError(`Đường thẳng song song mặt phẳng khi dựng ${name}`);
        return add(a, mul(u, dot(n, sub(p, a)) / den));
      }
      if (d.intersect.line2) {
        const c = get(d.intersect.line2[0]);
        const w = sub(get(d.intersect.line2[1]), c);
        // a + s u = c + t w  (bình phương tối thiểu), kiểm tra hai đường có cắt nhau thật
        const uu = dot(u, u), uw = dot(u, w), ww = dot(w, w);
        const r = sub(c, a);
        const den = uu * ww - uw * uw;
        if (Math.abs(den) < EPS * Math.max(1, uu * ww)) throw new GeoError(`Hai đường thẳng song song khi dựng ${name}`);
        const s = (dot(r, u) * ww - dot(r, w) * uw) / den;
        const t = (dot(r, u) * uw - dot(r, w) * uu) / den;
        const p1 = add(a, mul(u, s));
        const p2 = add(c, mul(w, t));
        if (norm(sub(p1, p2)) > 1e-6 * Math.max(1, norm(u), norm(w))) throw new GeoError(`Hai đường thẳng dựng ${name} chéo nhau, không cắt nhau`);
        return p1;
      }
      throw new GeoError(`Giao điểm ${name} cần line2 hoặc plane`);
    }
    if ("onCircle" in d) {
      const c = get(d.onCircle.center);
      const a = (d.onCircle.angle * Math.PI) / 180;
      return [c[0] + d.onCircle.radius * Math.cos(a), c[1] + d.onCircle.radius * Math.sin(a), c[2]];
    }
    if ("tangent" in d) {
      const p = get(d.tangent.from);
      const o = get(d.tangent.center);
      const r = d.tangent.radius;
      const v = sub(p, o);
      const dist = Math.hypot(v[0], v[1]);
      if (dist <= r + 1e-9) throw new GeoError(`Điểm ${d.tangent.from} không nằm ngoài đường tròn nên không có tiếp tuyến (${name})`);
      const base = Math.atan2(v[1], v[0]);
      const delta = Math.acos(r / dist) * (d.tangent.which === 2 ? -1 : 1);
      return [o[0] + r * Math.cos(base + delta), o[1] + r * Math.sin(base + delta), o[2]];
    }
    if ("circumcenter" in d || "incenter" in d) {
      const names = "circumcenter" in d ? d.circumcenter : d.incenter;
      const [a, b, c] = names.map(get);
      const ab = sub(b, a), ac = sub(c, a);
      const n = cross(ab, ac);
      if (norm(n) < EPS) throw new GeoError(`Ba điểm dựng ${name} thẳng hàng`);
      if ("incenter" in d) {
        const la = norm(sub(c, b)), lb = norm(ac), lc = norm(ab);
        return mul(add(add(mul(a, la), mul(b, lb)), mul(c, lc)), 1 / (la + lb + lc));
      }
      const t = add(mul(cross(n, ab), dot(ac, ac)), mul(cross(ac, n), dot(ab, ab)));
      return add(a, mul(t, 1 / (2 * dot(n, n))));
    }
    throw new GeoError(`Không hiểu định nghĩa điểm ${name}`);
  };
  for (const name of Object.keys(spec.points)) {
    if (!POINT_NAME_RE.test(name)) issues.push({ severity: "error", message: `Tên điểm "${name}" không hợp lệ (chữ in hoa đầu, tối đa 6 ký tự)` });
    get(name);
  }
  return out;
}

// ----------------------------------------------------------------------------- phép chiếu
export function viewDirection(projection: GeometrySpec["projection"]): Vec {
  const a = ((projection?.angle ?? 40) * Math.PI) / 180;
  const k = projection?.ratio ?? 0.5;
  // P(x,y,z) = (x + k y cos a, z + k y sin a); các điểm khác nhau theo v có cùng hình chiếu; +v đi ra xa người nhìn.
  return unit([-k * Math.cos(a), 1, -k * Math.sin(a)]);
}
function project(p: Vec, projection: GeometrySpec["projection"], kind: GeometrySpec["kind"]): [number, number] {
  if (kind === "plane") return [p[0], p[1]];
  const a = ((projection?.angle ?? 40) * Math.PI) / 180;
  const k = projection?.ratio ?? 0.5;
  return [p[0] + k * p[1] * Math.cos(a), p[2] + k * p[1] * Math.sin(a)];
}

/** Điểm có nằm trong đa giác phẳng (3D) không, kể cả biên. */
function pointInPolygon3(p: Vec, poly: Vec[], n: Vec): boolean {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
  const [i, j] = az >= ax && az >= ay ? [0, 1] : ay >= ax ? [0, 2] : [1, 2];
  let inside = false;
  for (let k = 0, l = poly.length - 1; k < poly.length; l = k++) {
    const xi = poly[k][i], yi = poly[k][j], xj = poly[l][i], yj = poly[l][j];
    // trên cạnh → coi là trong
    const cr = (xj - xi) * (p[j] - yi) - (yj - yi) * (p[i] - xi);
    if (Math.abs(cr) < 1e-9 && p[i] >= Math.min(xi, xj) - 1e-9 && p[i] <= Math.max(xi, xj) + 1e-9 && p[j] >= Math.min(yi, yj) - 1e-9 && p[j] <= Math.max(yi, yj) + 1e-9) return true;
    if (yi > p[j] !== yj > p[j] && p[i] < ((xj - xi) * (p[j] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Tham số t ∈ (0,1) trên đoạn PQ (2D) tại giao điểm với đoạn RS. */
function crossParams(p: [number, number], q: [number, number], r: [number, number], s: [number, number]): number | null {
  const d1x = q[0] - p[0], d1y = q[1] - p[1], d2x = s[0] - r[0], d2y = s[1] - r[1];
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((r[0] - p[0]) * d2y - (r[1] - p[1]) * d2x) / den;
  const u = ((r[0] - p[0]) * d1y - (r[1] - p[1]) * d1x) / den;
  if (t > 1e-6 && t < 1 - 1e-6 && u > -1e-9 && u < 1 + 1e-9) return t;
  return null;
}

interface Face {
  names: string[];
  pts: Vec[];
  n: Vec; // pháp tuyến ngoài (đơn vị)
  visible: boolean;
  edgeOn: boolean;
}

// ----------------------------------------------------------------------------- tính toán chính
export function computeGeometry(spec: GeometrySpec): GeometryResult {
  const issues: GeometryIssue[] = [];
  let points: Record<string, Vec> = {};
  const empty = (msg: string): GeometryResult => ({
    ok: false, needsTeacher: true, points: {}, projected: {}, edges: [], issues: [...issues, { severity: "error", message: msg }], tikz: "",
    bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
  });
  if (!spec || (spec.kind !== "solid" && spec.kind !== "plane")) return empty("Mô hình cần kind = solid hoặc plane");
  if (!spec.points || !Object.keys(spec.points).length) return empty("Mô hình chưa có điểm nào");
  if (Object.keys(spec.points).length > 80) return empty("Quá nhiều điểm (tối đa 80)");
  try {
    points = resolvePoints(spec, issues);
  } catch (e) {
    if (e instanceof GeoError) return empty(e.message);
    throw e;
  }
  const need = (n: string) => {
    if (!points[n]) throw new GeoError(`Điểm ${n} chưa được định nghĩa`);
    return points[n];
  };
  const projected: Record<string, [number, number]> = {};
  for (const [k, v] of Object.entries(points)) projected[k] = project(v, spec.projection, spec.kind);

  // Điểm trùng nhau
  const names = Object.keys(points);
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      if (norm(sub(points[names[i]], points[names[j]])) < 1e-6) issues.push({ severity: "warning", message: `Điểm ${names[i]} và ${names[j]} trùng nhau` });
      else if (spec.kind === "solid" && Math.hypot(projected[names[i]][0] - projected[names[j]][0], projected[names[i]][1] - projected[names[j]][1]) < 1e-3) {
        issues.push({ severity: "warning", message: `Hình chiếu của ${names[i]} và ${names[j]} trùng nhau: nên đổi góc nhìn` });
      }
    }
  }

  const edges: EdgeResult[] = [];
  let needsTeacher = false;
  try {
    if (spec.kind === "solid") needsTeacher = solidEdges(spec, points, projected, need, edges, issues);
    else planeEdges(spec, need, edges);
  } catch (e) {
    if (e instanceof GeoError) return empty(e.message);
    throw e;
  }

  const xs = Object.values(projected).map((p) => p[0]);
  const ys = Object.values(projected).map((p) => p[1]);
  const bbox = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  const scale = spec.scale ?? 1;
  const w = (bbox.maxX - bbox.minX) * scale, h = (bbox.maxY - bbox.minY) * scale;
  if (w > 16 || h > 20) issues.push({ severity: "warning", message: `Hình rộng ${w.toFixed(1)} × ${h.toFixed(1)} cm, vượt khổ trang: giảm scale` });
  if (w < 1 && h < 1) issues.push({ severity: "warning", message: "Hình quá nhỏ (dưới 1 cm): tăng scale" });
  for (const r of spec.rightAngles ?? []) {
    const [a, b, c] = r.map(need);
    const cos = dot(unit(sub(a, b)), unit(sub(c, b)));
    if (Math.abs(cos) > 1e-6) issues.push({ severity: "error", message: `Góc ${r.join("")} không vuông theo tọa độ (cos = ${cos.toFixed(3)}): kiểm tra dữ kiện` });
  }
  const tikz = toTikz(spec, points, projected, edges);
  const ok = !issues.some((i) => i.severity === "error");
  return { ok, needsTeacher: needsTeacher || !ok, points, projected, edges, issues, tikz, bbox };
}

function solidEdges(
  spec: GeometrySpec, _points: Record<string, Vec>, projected: Record<string, [number, number]>, need: (n: string) => Vec,
  edges: EdgeResult[], issues: GeometryIssue[],
): boolean {
  let needsTeacher = false;
  const v = viewDirection(spec.projection);
  const facesDef = spec.faces ?? [];
  if (!facesDef.length) issues.push({ severity: "warning", message: "Chưa khai báo mặt của khối: mọi đoạn được xét bằng tia nhìn, không có mặt nào che" });
  const solidPts = [...new Set(facesDef.flat())].map(need);
  const center = solidPts.length ? mul(solidPts.reduce(add), 1 / solidPts.length) : ([0, 0, 0] as Vec);
  const faces: Face[] = [];
  let convex = true;
  for (const f of facesDef) {
    if (f.length < 3) throw new GeoError(`Mặt ${f.join("")} cần ít nhất 3 đỉnh`);
    const pts = f.map(need);
    // pháp tuyến Newell (ổn định với đa giác nhiều đỉnh)
    let n: Vec = [0, 0, 0];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      n = add(n, [(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])]);
    }
    if (norm(n) < EPS) throw new GeoError(`Mặt ${f.join("")} suy biến (các đỉnh thẳng hàng)`);
    n = unit(n);
    const size = Math.max(...pts.map((p) => norm(sub(p, pts[0]))), 1);
    for (const p of pts) {
      if (Math.abs(dot(sub(p, pts[0]), n)) > 1e-6 * size) {
        issues.push({ severity: "error", message: `Mặt ${f.join("")} không phẳng` });
        break;
      }
    }
    if (dot(n, sub(center, pts[0])) > 0) n = mul(n, -1);
    // khối lồi: mọi đỉnh của khối nằm cùng phía mặt
    for (const p of solidPts) if (dot(sub(p, pts[0]), n) > 1e-6 * size) convex = false;
    const nv = dot(n, v);
    faces.push({ names: f, pts, n, visible: nv < -1e-9, edgeOn: Math.abs(nv) <= 1e-9 });
  }
  if (!convex) {
    needsTeacher = true;
    issues.push({ severity: "warning", message: "Khối không lồi: nét thấy/khuất được xét bằng tia nhìn từng đoạn, giáo viên nên kiểm tra lại" });
  }
  const edgeOnFaces = faces.filter((f) => f.edgeOn);
  if (edgeOnFaces.length) {
    needsTeacher = true;
    issues.push({ severity: "warning", message: `Mặt ${edgeOnFaces.map((f) => f.names.join("")).join(", ")} song song hướng nhìn (suy biến): nên đổi góc chiếu` });
  }

  // Cạnh của khối
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const objEdges = new Map<string, { a: string; b: string; faces: Face[] }>();
  for (const f of faces) {
    for (let i = 0; i < f.names.length; i++) {
      const a = f.names[i], b = f.names[(i + 1) % f.names.length];
      const k = key(a, b);
      if (!objEdges.has(k)) objEdges.set(k, { a, b, faces: [] });
      objEdges.get(k)!.faces.push(f);
    }
  }
  for (const e of objEdges.values()) {
    if (e.faces.length !== 2 && facesDef.length > 1) {
      issues.push({ severity: "warning", message: `Cạnh ${e.a}${e.b} thuộc ${e.faces.length} mặt (khối kín cần đúng 2): kiểm tra danh sách mặt` });
      needsTeacher = true;
    }
  }

  const occluded = (m: Vec, scale: number) => {
    const dir = mul(v, -1);
    for (const f of faces) {
      const den = dot(f.n, dir);
      if (Math.abs(den) < 1e-12) continue;
      const t = dot(f.n, sub(f.pts[0], m)) / den;
      if (t <= 1e-6 * scale) continue;
      if (pointInPolygon3(add(m, mul(dir, t)), f.pts, f.n)) return true;
    }
    return false;
  };
  const allProjSegs: [[number, number], [number, number]][] = [];
  for (const e of objEdges.values()) allProjSegs.push([projected[e.a], projected[e.b]]);
  const extra: { from: string; to: string; role: "aux" | "section" | "object" }[] = [];
  for (const s of spec.segments ?? []) extra.push({ from: s.from, to: s.to, role: s.style === "object" ? "object" : "aux" });
  for (const sec of spec.sections ?? []) {
    for (let i = 0; i < sec.points.length; i++) extra.push({ from: sec.points[i], to: sec.points[(i + 1) % sec.points.length], role: "section" });
  }
  for (const s of extra) {
    need(s.from);
    need(s.to);
    allProjSegs.push([projected[s.from], projected[s.to]]);
  }
  const scaleOf = Math.max(1, ...solidPts.map((p) => norm(sub(p, center))));

  const rayEdge = (from: string, to: string): EdgePiece[] => {
    const P = need(from), Q = need(to);
    const p = projected[from], q = projected[to];
    const ts = [0, 1];
    for (const [r, s] of allProjSegs) {
      const t = crossParams(p, q, r, s);
      if (t !== null) ts.push(t);
    }
    ts.sort((x, y) => x - y);
    const pieces: EdgePiece[] = [];
    for (let i = 0; i + 1 < ts.length; i++) {
      if (ts[i + 1] - ts[i] < 1e-6) continue;
      const vis = !occluded(lerp(P, Q, (ts[i] + ts[i + 1]) / 2), scaleOf);
      const last = pieces[pieces.length - 1];
      if (last && last.visible === vis) last.t1 = ts[i + 1];
      else pieces.push({ t0: ts[i], t1: ts[i + 1], visible: vis });
    }
    return pieces;
  };
  const summarize = (pieces: EdgePiece[]): boolean | "mixed" =>
    pieces.every((x) => x.visible) ? true : pieces.every((x) => !x.visible) ? false : "mixed";

  for (const e of objEdges.values()) {
    if (convex && !e.faces.every((f) => f.edgeOn)) {
      const visible = e.faces.some((f) => f.visible) || (e.faces.some((f) => f.edgeOn) && e.faces.length < 2);
      // cạnh giữa một mặt suy biến và một mặt khuất nằm trên đường viền: thấy
      const sil = !visible && e.faces.some((f) => f.edgeOn);
      edges.push({ from: e.a, to: e.b, role: "object", visible: visible || sil, pieces: [{ t0: 0, t1: 1, visible: visible || sil }], method: "faces", degenerate: sil || undefined });
    } else {
      const pieces = rayEdge(e.a, e.b);
      edges.push({ from: e.a, to: e.b, role: "object", visible: summarize(pieces), pieces, method: "ray", degenerate: true });
    }
  }
  const seen = new Set(objEdges.keys());
  for (const s of extra) {
    const k = key(s.from, s.to);
    if (seen.has(k) && s.role !== "section") continue; // trùng cạnh khối
    seen.add(k);
    const pieces = rayEdge(s.from, s.to);
    edges.push({ from: s.from, to: s.to, role: s.role, visible: summarize(pieces), pieces, method: "ray" });
  }
  return needsTeacher;
}

function planeEdges(spec: GeometrySpec, need: (n: string) => Vec, edges: EdgeResult[]) {
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const seen = new Set<string>();
  for (const poly of spec.polygons ?? []) {
    if (poly.length < 2) throw new GeoError("Đa giác cần ít nhất 2 đỉnh");
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      if (poly.length === 2 && i === 1) break;
      need(a);
      need(b);
      if (seen.has(key(a, b))) continue;
      seen.add(key(a, b));
      edges.push({ from: a, to: b, role: "object", visible: true, pieces: [{ t0: 0, t1: 1, visible: true }], method: "plane" });
    }
  }
  for (const s of spec.segments ?? []) {
    need(s.from);
    need(s.to);
    if (seen.has(key(s.from, s.to))) continue;
    seen.add(key(s.from, s.to));
    const vis = !s.dashed;
    edges.push({ from: s.from, to: s.to, role: s.style === "object" ? "object" : "aux", visible: vis, pieces: [{ t0: 0, t1: 1, visible: vis }], method: "plane" });
  }
}

// ----------------------------------------------------------------------------- sinh mã TikZ
const f3 = (x: number) => {
  const r = Math.round(x * 1000) / 1000;
  return Object.is(r, -0) ? "0" : String(r);
};
/** Tên tọa độ TikZ an toàn: A' → Ap, A_1 → A1. */
export const coordName = (n: string) => n.replace(/'/g, "p").replace(/_/g, "");
/** Nhãn LaTeX: A_1 → A_{1}, A' giữ nguyên. */
export const labelTex = (n: string) => n.replace(/_(\w+)/, "_{$1}");

const ANCHORS = ["right", "above right", "above", "above left", "left", "below left", "below", "below right"];
function autoAnchor(p: [number, number], c: [number, number]) {
  const ang = Math.atan2(p[1] - c[1], p[0] - c[0]);
  const idx = Math.round(((ang + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 4)) % 8;
  return ANCHORS[idx];
}

function toTikz(spec: GeometrySpec, points: Record<string, Vec>, pr: Record<string, [number, number]>, edges: EdgeResult[]): string {
  const lines: string[] = [];
  lines.push(`\\begin{tikzpicture}[scale=${f3(spec.scale ?? 1)},font=\\footnotesize,line join=round,line cap=round,>=stealth]`);
  const names = Object.keys(points);
  for (const n of names) lines.push(`  \\coordinate (${coordName(n)}) at (${f3(pr[n][0])},${f3(pr[n][1])});`);
  for (const sec of spec.sections ?? []) {
    if (sec.fill !== false) lines.push(`  \\fill[gray!20] ${sec.points.map((p) => `(${coordName(p)})`).join("--")}--cycle;`);
  }
  for (const c of spec.circles ?? []) {
    const o = points[c.center];
    const r = c.radius ?? (c.through ? norm(sub(points[c.through], o)) : 1);
    lines.push(`  \\draw[line width=.7pt] (${coordName(c.center)}) circle (${f3(r)});`);
  }
  const P = (n: string) => pr[n];
  const at = (a: string, b: string, t: number): string => {
    if (t <= 1e-9) return `(${coordName(a)})`;
    if (t >= 1 - 1e-9) return `(${coordName(b)})`;
    return `(${f3(P(a)[0] + (P(b)[0] - P(a)[0]) * t)},${f3(P(a)[1] + (P(b)[1] - P(a)[1]) * t)})`;
  };
  for (const e of edges) {
    const visStyle = e.role === "object" || e.role === "section" ? "line width=.7pt" : "line width=.5pt";
    for (const p of e.pieces) {
      const style = p.visible ? visStyle : "dashed,line width=.5pt";
      lines.push(`  \\draw[${style}] ${at(e.from, e.to, p.t0)}--${at(e.from, e.to, p.t1)};${p === e.pieces[0] ? ` % ${e.from}${e.to}: ${e.visible === "mixed" ? "một phần khuất" : e.visible ? "thấy" : "khuất"}` : ""}`);
    }
  }
  for (const s of spec.segments ?? []) {
    if (s.label) lines.push(`  \\path (${coordName(s.from)})--(${coordName(s.to)}) node[midway,auto,swap]{${s.label}};`);
  }
  for (const [a, b, c] of spec.rightAngles ?? []) {
    const B = P(b);
    const len = 0.22;
    const ua = unit([P(a)[0] - B[0], P(a)[1] - B[1], 0]);
    const uc = unit([P(c)[0] - B[0], P(c)[1] - B[1], 0]);
    const p1 = [B[0] + ua[0] * len, B[1] + ua[1] * len], p3 = [B[0] + uc[0] * len, B[1] + uc[1] * len];
    const p2 = [p1[0] + uc[0] * len, p1[1] + uc[1] * len];
    lines.push(`  \\draw[line width=.4pt] (${f3(p1[0])},${f3(p1[1])})--(${f3(p2[0])},${f3(p2[1])})--(${f3(p3[0])},${f3(p3[1])});`);
  }
  const hidden = new Set(spec.hidden ?? []);
  const shown = names.filter((n) => !hidden.has(n));
  const c2: [number, number] = shown.length
    ? [shown.reduce((s, n) => s + P(n)[0], 0) / shown.length, shown.reduce((s, n) => s + P(n)[1], 0) / shown.length]
    : [0, 0];
  for (const n of shown) {
    const lab = spec.labels?.[n];
    if (lab === false) continue;
    const pos = typeof lab === "string" && ANCHORS.includes(lab) ? lab : autoAnchor(P(n), c2);
    lines.push(`  \\fill (${coordName(n)}) circle (.045) node[${pos}]{$${labelTex(n)}$};`);
  }
  lines.push("\\end{tikzpicture}");
  return lines.join("\n");
}
