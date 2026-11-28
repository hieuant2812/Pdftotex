import { describe, expect, it } from "vitest";
import { auditTikzEdges } from "@/lib/tikz/figure";
import { type GeometryResult, type GeometrySpec, computeGeometry } from "@/lib/tikz/geometry";
import { box, circleTangents, cube, prism, pyramid, triangleWith } from "@/lib/tikz/presets";
import { chartToTikz, validateChart } from "@/lib/tikz/plots";
import { type FunctionAnalysis, tableToTikz, texNumber, validateTable, variationFromAnalysis } from "@/lib/tikz/tables";

/** Cạnh → "thấy" | "khuất" | "một phần" */
const vis = (r: GeometryResult) =>
  Object.fromEntries(r.edges.map((e) => [[e.from, e.to].sort().join(""), e.visible === "mixed" ? "một phần" : e.visible ? "thấy" : "khuất"]));
const hiddenSet = (r: GeometryResult) => Object.entries(vis(r)).filter(([, v]) => v !== "thấy").map(([k]) => k).sort();
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] ?? 0) - (b[2] ?? 0));
const dot = (a: number[], b: number[], c: number[]) => (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) + (a[2] - b[2]) * (c[2] - b[2]);

describe("14 trường hợp bắt buộc: hình phẳng", () => {
  it("1. tam giác có đường cao: H là chân đường vuông góc, ký hiệu góc vuông đúng", () => {
    const r = computeGeometry(triangleWith("altitude", { A: [1, 3], B: [0, 0], C: [4, 0] }));
    expect(r.ok).toBe(true);
    expect(r.points.H).toEqual([1, 0, 0]);
    expect(Math.abs(dot(r.points.A, r.points.H, r.points.C))).toBeLessThan(1e-9);
    expect(r.tikz).toContain("\\coordinate (H) at (1,0);");
    expect(r.edges.map((e) => `${e.from}${e.to}`)).toEqual(["AB", "BC", "CA", "AH"]);
  });
  it("2. tam giác có trung tuyến: M là trung điểm BC", () => {
    const r = computeGeometry(triangleWith("median", { A: [1, 3], B: [0, 0], C: [4, 0] }));
    expect(r.points.M).toEqual([2, 0, 0]);
    expect(r.edges.some((e) => e.from === "A" && e.to === "M" && e.visible === true)).toBe(true);
  });
  it("3. đường tròn có tiếp tuyến: OA ⊥ MA, OA = r", () => {
    const r = computeGeometry(circleTangents(1.5, 4));
    expect(r.ok).toBe(true);
    for (const T of ["A", "B"]) {
      expect(dist(r.points.O, r.points[T])).toBeCloseTo(1.5, 9);
      expect(Math.abs(dot(r.points.O, r.points[T], r.points.M))).toBeLessThan(1e-9);
    }
    expect(r.points.A[1]).toBeGreaterThan(0);
    expect(r.points.B[1]).toBeLessThan(0);
    expect(r.tikz).toContain("circle (1.5)");
  });
  it("điểm nằm trong đường tròn: báo lỗi, không vẽ tiếp tuyến sai", () => {
    const r = computeGeometry(circleTangents(2, 1));
    expect(r.ok).toBe(false);
    expect(r.issues[0].message).toMatch(/không nằm ngoài đường tròn/);
  });
});

describe("14 trường hợp bắt buộc: hình không gian (nét liền/nét đứt từng cạnh)", () => {
  it("4. chóp tam giác S.ABC, SA ⊥ (ABC)", () => {
    const r = computeGeometry(pyramid({ base: "triangle", a: 4, h: 4, apex: "A" }));
    expect(vis(r)).toEqual({ BC: "thấy", AB: "thấy", AC: "khuất", AS: "thấy", BS: "thấy", CS: "thấy" });
    expect(r.needsTeacher).toBe(false);
  });
  it("5. chóp tứ giác đều S.ABCD: AD, DC, SD và đường cao SO khuất", () => {
    const r = computeGeometry(pyramid({ base: "square", a: 4, h: 4, apex: "center" }));
    expect(vis(r)).toEqual({ CD: "khuất", BC: "thấy", AB: "thấy", AD: "khuất", AS: "thấy", BS: "thấy", CS: "thấy", DS: "khuất", OS: "khuất" });
    expect(r.tikz).toMatch(/\\draw\[dashed[^\]]*\] \(D\)--\(S\);/);
    expect(r.tikz).toMatch(/\\draw\[line width=\.7pt\] \(S\)--\(A\);/);
  });
  it("6. lăng trụ tam giác đứng: AC, BC, CC' khuất", () => {
    const r = computeGeometry(prism({ base: "triangle", a: 4, h: 3 }));
    expect(hiddenSet(r)).toEqual(["AC", "BC", "CC'"]);
    expect(Object.keys(vis(r))).toHaveLength(9);
  });
  it("7. hình hộp chữ nhật: AD, DC, DD' khuất", () => {
    const r = computeGeometry(box(4, 3, 2.5));
    expect(hiddenSet(r)).toEqual(["AD", "CD", "DD'"]);
    expect(Object.keys(vis(r))).toHaveLength(12);
  });
  it("8. nhiều cạnh khuất: lập phương có đường chéo đáy và đường chéo không gian", () => {
    const spec: GeometrySpec = { ...cube(4), segments: [{ from: "A", to: "C" }, { from: "B", to: "D" }, { from: "A", to: "C'" }, { from: "B", to: "D'" }, { from: "A'", to: "C'" }] };
    const r = computeGeometry(spec);
    const v = vis(r);
    expect(v).toMatchObject({ AC: "khuất", BD: "khuất", "AC'": "khuất", "BD'": "khuất", "A'C'": "thấy", AD: "khuất", CD: "khuất", "DD'": "khuất" });
    expect(hiddenSet(r)).toHaveLength(7);
  });
  it("9. thiết diện (A'BD) của lập phương: A'B thấy, BD và A'D khuất", () => {
    const spec: GeometrySpec = { ...cube(4), sections: [{ points: ["A'", "B", "D"] }] };
    const r = computeGeometry(spec);
    const sec = r.edges.filter((e) => e.role === "section");
    expect(Object.fromEntries(sec.map((e) => [`${e.from}${e.to}`, e.visible]))).toEqual({ "A'B": true, BD: false, "DA'": false });
    expect(r.tikz).toContain("\\fill[gray!20] (Ap)--(B)--(D)--cycle;");
  });
  it("10. giao tuyến (SAC) ∩ (SBD) = SO với O = AC ∩ BD", () => {
    const base = pyramid({ base: "square", a: 4, h: 4, apex: "center", showHeight: false });
    const spec: GeometrySpec = {
      ...base,
      points: { ...base.points, O: { intersect: { line: ["A", "C"], line2: ["B", "D"] } } },
      segments: [{ from: "A", to: "C" }, { from: "B", to: "D" }, { from: "S", to: "O" }],
    };
    const r = computeGeometry(spec);
    expect(r.points.O).toEqual([2, 2, 0]);
    expect(vis(r)).toMatchObject({ AC: "khuất", BD: "khuất", OS: "khuất" });
  });
  it("đoạn vừa thấy vừa khuất được chia tại giao điểm hình chiếu", () => {
    // đoạn từ đỉnh S tới điểm nằm ngoài khối phía trước: phần trong khối khuất, phần ngoài thấy
    const base = pyramid({ base: "square", a: 4, h: 4, apex: "center", showHeight: false });
    const spec: GeometrySpec = { ...base, points: { ...base.points, P: [2, -3, 0] }, segments: [{ from: "D", to: "P" }] };
    const r = computeGeometry(spec);
    const e = r.edges.find((x) => x.from === "D" && x.to === "P")!;
    expect(e.visible).toBe("mixed");
    expect(e.pieces[0].visible).toBe(false);
    expect(e.pieces[e.pieces.length - 1].visible).toBe(true);
  });
  it("mặt song song hướng nhìn hoặc không phẳng: cần giáo viên xem", () => {
    const bad = computeGeometry({ kind: "solid", points: { A: [0, 0, 0], B: [1, 0, 0], C: [1, 1, 0], D: [0, 1, 1] }, faces: [["A", "B", "C", "D"]] });
    expect(bad.issues.some((i) => /không phẳng/.test(i.message))).toBe(true);
    expect(bad.needsTeacher).toBe(true);
  });
  it("định nghĩa điểm sai: điểm chưa có, vòng lặp, hai đường chéo nhau", () => {
    expect(computeGeometry({ kind: "solid", points: { A: { mid: ["B", "C"] } } }).issues[0].message).toMatch(/chưa được định nghĩa/);
    expect(computeGeometry({ kind: "solid", points: { A: { mid: ["B", "B"] }, B: { mid: ["A", "A"] } } }).issues[0].message).toMatch(/vòng lặp/);
    const skew = computeGeometry({ kind: "solid", points: { A: [0, 0, 0], B: [1, 0, 0], C: [0, 1, 1], D: [0, 2, 1], X: { intersect: { line: ["A", "B"], line2: ["C", "D"] } } } });
    expect(skew.issues[0].message).toMatch(/chéo nhau|song song/);
  });
  it("đối chiếu mã sửa tay với mô hình: phát hiện thiếu cạnh và sai nét", () => {
    const r = computeGeometry(pyramid({ base: "square", a: 4, h: 4, apex: "center" }));
    expect(auditTikzEdges(r.tikz, r.edges).every((c) => c.status === "passed")).toBe(true);
    const edited = r.tikz.replace("\\draw[dashed,line width=.5pt] (D)--(S);", "\\draw[line width=.7pt] (D)--(S);").replace(/\s*\\draw\[line width=\.7pt\] \(B\)--\(A\);[^\n]*/, "");
    const checks = auditTikzEdges(edited, r.edges);
    expect(checks.find((c) => c.id === "edges_present")).toMatchObject({ status: "failed", message: "Thiếu: BA" });
    expect(checks.find((c) => c.id === "edges_style")).toMatchObject({ status: "failed", message: "DS phải là nét đứt" });
  });
});

const BBT2: FunctionAnalysis = {
  expr: "\\frac{2x+1}{x-1}", derivative: "-\\frac{3}{(x-1)^2}", domain: "",
  cols: [
    { x: "-\\infty", xn: -1e308, kind: "end", value: "2" },
    { x: "1", xn: 1, kind: "bar", left: "-\\infty", right: "+\\infty" },
    { x: "+\\infty", xn: 1e308, kind: "end", value: "2" },
  ],
  signs: ["-", "-"],
  asymptotes: { vertical: ["1"], verticaln: [1], horizontal: [{ y: "2", yn: 2 }], oblique: [] },
  pgf: "((2*(\\x)+1)/((\\x)-1))", special: [],
};

describe("14 trường hợp bắt buộc: bảng, đồ thị, biểu đồ", () => {
  it("12. bảng biến thiên hàm phân thức: '||' tại x = 1, dấu khớp chiều mũi tên", () => {
    const t = variationFromAnalysis(BBT2);
    expect(t.marks).toEqual(["", "||", ""]);
    expect(validateTable(t)).toEqual([]);
    const code = tableToTikz(t);
    expect(code).toContain("{$-\\infty$}");
    expect((code.match(/\\draw\[->/g) ?? []).length).toBe(2);
  });
  it("bảng biến thiên sửa tay sai: mũi tên ngược dấu đạo hàm bị phát hiện", () => {
    const t = { ...variationFromAnalysis(BBT2), signs: ["+", "-"] as ("+" | "-")[] };
    expect(validateTable(t).some((i) => i.severity === "error" && /dấu \+ nhưng giá trị đi từ 2 đến −∞/.test(i.message))).toBe(true);
    const noBar = { ...variationFromAnalysis(BBT2), marks: ["", "0", ""] as ("" | "0" | "||")[] };
    expect(validateTable(noBar).some((i) => /không có "\|\|"/.test(i.message))).toBe(true);
  });
  it("13. bảng xét dấu: hàng cuối khớp tích dấu các thừa số", () => {
    const t = {
      kind: "sign" as const, xs: ["-\\infty", "-2", "1", "3", "+\\infty"],
      rows: [
        { label: "x-1", at: ["", "", "0", "", ""] as ("" | "0" | "||")[], between: ["-", "-", "+", "+"] as ("+" | "-")[] },
        { label: "x+2", at: ["", "0", "", "", ""] as ("" | "0" | "||")[], between: ["-", "+", "+", "+"] as ("+" | "-")[] },
        { label: "x-3", at: ["", "", "", "||", ""] as ("" | "0" | "||")[], between: ["-", "-", "-", "+"] as ("+" | "-")[] },
        { label: "f(x)", at: ["", "0", "0", "||", ""] as ("" | "0" | "||")[], between: ["-", "+", "-", "+"] as ("+" | "-")[] },
      ],
    };
    expect(validateTable(t)).toEqual([]);
    const wrong = { ...t, rows: [...t.rows.slice(0, 3), { ...t.rows[3], between: ["+", "+", "-", "+"] as ("+" | "-")[] }] };
    expect(validateTable(wrong)[0].message).toMatch(/Khoảng thứ 1/);
    expect(validateTable({ ...t, xs: ["-\\infty", "1", "-2", "3", "+\\infty"] })[0].message).toMatch(/chưa tăng dần/);
  });
  it("14. biểu đồ: tần số ghép nhóm cần n+1 biên tăng dần", () => {
    expect(validateChart({ kind: "histogram", labels: ["40", "50", "60"], values: [3, 8, 12] })[0]).toMatch(/cần 4 biên/);
    expect(validateChart({ kind: "bar", labels: ["Toán", "Văn,Sử"], values: [8, 6] })[0]).toMatch(/dấu phẩy/);
    const code = chartToTikz({ kind: "bar", labels: ["Toán", "Văn", "Anh"], values: [8, 6.5, 7] });
    expect(code).toContain("symbolic x coords={Toán,Văn,Anh}");
  });
  it("đọc giá trị trong bảng", () => {
    expect([texNumber("+\\infty"), texNumber("-\\infty"), texNumber("\\dfrac{-3}{4}"), texNumber("-\\frac{1}{2}"), texNumber("2,5"), texNumber("e^{-1}")])
      .toEqual([Infinity, -Infinity, -0.75, -0.5, 2.5, null]);
  });
});
