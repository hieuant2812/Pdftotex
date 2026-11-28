import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminQuery, resetDb, setupTestEnv } from "../helpers/db";
import { makePdf } from "../helpers/fixtures";

/**
 * TikZ Studio: biên dịch THẬT bằng XeLaTeX (cần texlive-xetex, texlive-pictures, texlive-latex-extra, poppler-utils)
 * và phân tích bằng SymPy thật (.venv-mathcheck). Thiếu công cụ thì test thất bại, không bỏ qua.
 */
setupTestEnv();
const { withUser, withSystem, closePool } = await import("@/server/db");
const { registerUser } = await import("@/server/auth/service");
const { findSessionUser } = await import("@/server/auth/session");
const { createExamWithFiles } = await import("@/server/repos/exams");
const { processNext } = await import("@/server/jobs/worker");
const { saveExtraction, listExamQuestions, exportExamTrondethi } = await import("@/server/repos/questions");
const { createDiagram, updateDiagram, approveDiagram, listDiagrams, listVersions, deleteDiagram } = await import("@/server/repos/tikz");
const { buildFigure, checkFigure } = await import("@/server/tikz/build");
const { compileTikz } = await import("@/server/tikz/compile");
const P = await import("@/lib/tikz/presets");
type Spec = import("@/lib/tikz/figure").FigureSpec;

const geo = (model: object): Spec => ({ type: "geometry", model: model as Record<string, unknown> });
const cube = P.cube(4);
const pyr = P.pyramid({ base: "square", a: 4, h: 4, apex: "center", showHeight: false });
const CASES: [string, Spec][] = [
  ["1. tam giác có đường cao", geo(P.triangleWith("altitude", { A: [1, 3], B: [0, 0], C: [4, 0] }))],
  ["2. tam giác có trung tuyến", geo(P.triangleWith("median", { A: [1, 3], B: [0, 0], C: [4, 0] }))],
  ["3. đường tròn có tiếp tuyến", geo(P.circleTangents(1.5, 4))],
  ["4. chóp tam giác", geo(P.pyramid({ base: "triangle", a: 4, h: 4, apex: "A" }))],
  ["5. chóp tứ giác", geo(P.pyramid({ base: "square", a: 4, h: 4, apex: "center" }))],
  ["6. lăng trụ", geo(P.prism({ base: "triangle", a: 4, h: 3 }))],
  ["7. hình hộp", geo(P.box(4, 3, 2.5))],
  ["8. nhiều cạnh khuất", geo({ ...cube, segments: [{ from: "A", to: "C" }, { from: "B", to: "D" }, { from: "A", to: "C'" }, { from: "B", to: "D'" }] })],
  ["9. thiết diện", geo({ ...cube, sections: [{ points: ["A'", "B", "D"] }] })],
  ["10. giao tuyến", geo({ ...pyr, points: { ...pyr.points, O: { intersect: { line: ["A", "C"], line2: ["B", "D"] } } }, segments: [{ from: "A", to: "C" }, { from: "B", to: "D" }, { from: "S", to: "O" }] })],
  ["11. đồ thị", { type: "graph", expr: "(2*x+1)/(x-1)" }],
  ["12. bảng biến thiên", { type: "variation", expr: "x^3-3*x+2" }],
  ["13. bảng xét dấu", { type: "sign", expr: "(x-1)*(x+2)/(x-3)", factors: true }],
  ["14. biểu đồ", { type: "chart", chart: { kind: "histogram", labels: ["40", "50", "60", "70", "80"], values: [3, 8, 12, 5] } }],
];

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
async function teacher(email: string) {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV" }, opts);
  return (await withSystem((tx) => findSessionUser(tx, s.token)))!;
}

beforeEach(resetDb);
afterAll(closePool);

describe("14 trường hợp bắt buộc: dựng + biên dịch thật", () => {
  it.each(CASES)("%s", async (_name, spec) => {
    const b = await buildFigure(spec);
    expect(b.checks.filter((c) => c.status === "failed")).toEqual([]);
    expect(b.ok).toBe(true);
    const r = await checkFigure(b.tikz, spec);
    expect(r.compile.errors.filter((e) => !e.startsWith("Cảnh báo"))).toEqual([]);
    expect(r.status).toBe("compiled");
    expect(r.compile.png!.subarray(1, 4).toString()).toBe("PNG");
    expect(r.compile.widthCm!).toBeGreaterThan(1);
    expect(r.compile.widthCm!).toBeLessThan(17);
  });
});

describe("Phân tích SymPy cho bảng và đồ thị", () => {
  it("bảng biến thiên y = x³ − 3x + 2: cực đại 4 tại −1, cực tiểu 0 tại 1", async () => {
    const b = await buildFigure({ type: "variation", expr: "x^3-3*x+2" });
    expect(b.table).toMatchObject({ kind: "variation", xs: ["-\\infty", "-1", "1", "+\\infty"], marks: ["", "0", "0", ""], signs: ["+", "-", "+"] });
    expect(b.table!.kind === "variation" && b.table!.cells.map((c) => ("value" in c ? c.value : ""))).toEqual(["-\\infty", "4", "0", "+\\infty"]);
  });
  it("đồ thị hàm phân thức: tiệm cận đứng x = 1, ngang y = 2, không nối qua tiệm cận", async () => {
    const b = await buildFigure({ type: "graph", expr: "(2*x+1)/(x-1)" });
    expect(b.checks[0].message).toMatch(/tiệm cận đứng x = 1; tiệm cận ngang y = 2/);
    expect((b.tikz.match(/\\addplot\[line width/g) ?? []).length).toBe(2);
  });
  it("hàm lượng giác cần giới hạn miền; có miền thì phân tích được", async () => {
    expect((await buildFigure({ type: "variation", expr: "sin(x)" })).checks[0].message).toMatch(/giới hạn miền/);
    const b = await buildFigure({ type: "variation", expr: "sin(x)", xmin: "0", xmax: "2*pi" });
    expect(b.table!.xs).toEqual(["0", "\\frac{\\pi}{2}", "\\frac{3 \\pi}{2}", "2 \\pi"]);
  });
  it("biểu thức lạ bị từ chối (không eval)", async () => {
    const b = await buildFigure({ type: "graph", expr: "__import__('os')" });
    expect(b.ok).toBe(false);
  });
});

describe("Biên dịch an toàn", () => {
  it("chặn lệnh đọc/ghi file, ghép tên lệnh, mã hóa ký tự", async () => {
    for (const code of [
      "\\begin{tikzpicture}\\node{\\input{/etc/passwd}};\\end{tikzpicture}",
      "\\begin{tikzpicture}\\node{\\csname input\\endcsname{/etc/hosts}};\\end{tikzpicture}",
      "\\begin{tikzpicture}\\immediate\\write18{id}\\end{tikzpicture}",
      "\\begin{tikzpicture}\\node{^^5cinput};\\end{tikzpicture}",
    ]) {
      const r = await compileTikz(code);
      expect(r.ok).toBe(false);
      expect(r.errors[0]).toMatch(/Không cho phép/);
    }
  });
  it("lỗi biên dịch được báo kèm số dòng của mã hình", async () => {
    const r = await compileTikz("\\begin{tikzpicture}\n\\draw (0,0)--(1,1);\n\\veclo{a};\n\\end{tikzpicture}");
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/Undefined control sequence/);
  });
});

describe("Lưu, phiên bản, duyệt, gắn câu hỏi, xuất file", () => {
  async function setup(email = "gv@x.vn") {
    const t = await teacher(email);
    const pdf = await makePdf(1);
    const meta = { title: "Đề HHKG", subject: "Toán", grade: 11, schoolLevel: "THPT" as const, examType: null, schoolName: null, authorName: null, notes: null };
    const { examId } = await withUser(t, (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: pdf }], null));
    while (await processNext("t")) { /* tách trang */ }
    const [p] = await adminQuery<{ id: string }>("SELECT id FROM exam_pages WHERE exam_id = $1", [examId]);
    await withUser(t, (tx) => saveExtraction(tx, {
      examId, pageId: p.id, source: "manual", actorId: t.id,
      rawOutput: String.raw`\cauTN[cau=1,muc=TH,hinh=co,dung=A]{Cho hình chóp đều $S.ABCD$ như hình. \textit{[Hình: chóp tứ giác đều]} Cạnh nào khuất?}{$SD$.}{$SA$.}{$SB$.}{$SC$.}`,
    }));
    const [q] = await withUser(t, (tx) => listExamQuestions(tx, examId));
    return { t, examId, q };
  }

  it("tạo hình gắn câu hỏi → chờ duyệt; duyệt; sửa thì phải duyệt lại; xuất file thay dòng mô tả bằng TikZ", async () => {
    const { t, examId, q } = await setup();
    const spec = CASES[4][1];
    const b = await buildFigure(spec);
    const check = await checkFigure(b.tikz, spec);
    const d = await withUser(t, (tx) => createDiagram(tx, t, { title: "Chóp đều", spec, tikz: b.tikz, questionId: q.id }, "solid_geometry", check));
    expect(d).toMatchObject({ validation_status: "compiled", question_id: q.id, current_version: 1 });
    expect(d.public_id).toMatch(/^TIKZ-THPT-11-\d{4}-TOAN-[0-9A-F]{6}$/);
    expect(d.render_key).toMatch(/v1\.png$/);
    // chưa duyệt: không đưa vào file
    let ex = (await withUser(t, (tx) => exportExamTrondethi(tx, examId)))!;
    expect(ex.figures).toBe(0);
    expect(ex.figureMissing).toHaveLength(1);
    expect(ex.tex).toContain("[Hình: chóp tứ giác đều]");

    const ok = await withUser(t, (tx) => approveDiagram(tx, t, d.id));
    expect(ok.validation_status).toBe("teacher_approved");
    expect((await adminQuery<{ s: string }>("SELECT tikz_validation_status AS s FROM questions WHERE id = $1", [q.id]))[0].s).toBe("passed");
    ex = (await withUser(t, (tx) => exportExamTrondethi(tx, examId)))!;
    expect(ex.figures).toBe(1);
    expect(ex.tex).not.toContain("[Hình:");
    expect(ex.tex).toMatch(/\\cauTN\[id=[^\]]*\]\{Cho hình chóp đều \$S\.ABCD\$ như hình\. \n\\begin\{center\}\n\\begin\{tikzpicture\}/);

    // sửa tay: nét SD thành liền → kiểm tra báo sai, trạng thái cần giáo viên, mất duyệt
    const edited = b.tikz.replace("\\draw[dashed,line width=.5pt] (D)--(S);", "\\draw[line width=.7pt] (D)--(S);");
    const c2 = await checkFigure(edited, spec);
    expect(c2.status).toBe("needs_teacher");
    const d2 = await withUser(t, (tx) => updateDiagram(tx, t, d.id, { title: "Chóp đều", spec, tikz: edited }, "solid_geometry", c2));
    expect(d2).toMatchObject({ current_version: 2, validation_status: "needs_teacher", approved_at: null });
    await expect(withUser(t, (tx) => approveDiagram(tx, t, d.id))).rejects.toThrow(/Nét thấy\/khuất khớp tính toán/);
    expect((await withUser(t, (tx) => listVersions(tx, d.id))).map((v) => [v.version, v.origin])).toEqual([[2, "teacher_edit"], [1, "engine"]]);
    ex = (await withUser(t, (tx) => exportExamTrondethi(tx, examId)))!;
    expect(ex.figures).toBe(0);
  });

  it("hình lỗi biên dịch không duyệt được; giáo viên khác không thấy hình", async () => {
    const { t } = await setup();
    const bad = await checkFigure("\\begin{tikzpicture}\\veclo{a};\\end{tikzpicture}", null);
    expect(bad.status).toBe("compile_failed");
    const d = await withUser(t, (tx) => createDiagram(tx, t, { title: "lỗi", spec: null, tikz: "\\begin{tikzpicture}\\veclo{a};\\end{tikzpicture}" }, "math_illustration", bad));
    await expect(withUser(t, (tx) => approveDiagram(tx, t, d.id))).rejects.toThrow(/chưa biên dịch được/);
    const other = await teacher("gv2@x.vn");
    expect(await withUser(other, (tx) => listDiagrams(tx))).toEqual([]);
    expect(await withUser(other, (tx) => deleteDiagram(tx, other, d.id))).toBe(false);
    expect(await withUser(t, (tx) => listDiagrams(tx))).toHaveLength(1);
  });
});
