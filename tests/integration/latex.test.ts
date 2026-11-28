import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDb, setupTestEnv } from "../helpers/db";
import { makePdf } from "../helpers/fixtures";

/** LaTeX Studio: biên dịch THẬT bằng XeLaTeX (cần TeX Live + poppler-utils). */
setupTestEnv();
const { withUser, withSystem, closePool } = await import("@/server/db");
const { registerUser } = await import("@/server/auth/service");
const { findSessionUser } = await import("@/server/auth/session");
const { createExamWithFiles } = await import("@/server/repos/exams");
const { processNext } = await import("@/server/jobs/worker");
const { saveExtraction } = await import("@/server/repos/questions");
const L = await import("@/server/repos/latex");
const S = await import("@/server/latex/service");
const { readZip } = await import("@/server/latex/zip");
const { storage } = await import("@/server/storage");

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
async function teacher(email: string) {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV" }, opts);
  return (await withSystem((tx) => findSessionUser(tx, s.token)))!;
}

const PAGE = String.raw`\cauTN[cau=1,muc=NB,dung=B]{Tập nghiệm của $\log_3 x>1$ là}{$(1;+\infty)$.}{$(3;+\infty)$.}{$(0;3)$.}{$[3;+\infty)$.}

\cauTN[cau=2,muc=TH]{Giá trị của $\log_2 8$ là}{$2$.}{$3$.}{$4$.}{$8$.}

\cauDS[cau=1,muc=TH]{Cho hàm số $y=2^x$.}{
  \y{Đồng biến trên $\mathbb{R}$}{d}
  \y{Đi qua $(0;0)$}{s}
  \y{$y(1)=2$}{d}
  \y{Tập giá trị $(0;+\infty)$}{d}
}

\cauTLN[cau=1,muc=VD,loigiai={$81=3^4$.}]{Tính $\log_3 81$.}{4}`;

async function examWithQuestions(t: Awaited<ReturnType<typeof teacher>>) {
  const meta = { title: "Đề Toán 11", subject: "Toán", grade: 11, schoolLevel: "THPT" as const, examType: null, schoolName: null, authorName: null, notes: null };
  const pdf = await makePdf(1);
  const { examId } = await withUser(t, (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: pdf }], null));
  while (await processNext("t")) { /* tách trang */ }
  const [p] = (await withUser(t, (tx) => tx.query<{ id: string }>("SELECT id FROM exam_pages WHERE exam_id = $1", [examId]))).rows;
  await withUser(t, (tx) => saveExtraction(tx, { examId, pageId: p.id, source: "manual", actorId: t.id, rawOutput: PAGE }));
  return examId;
}
const builtinId = async (t: Awaited<ReturnType<typeof teacher>>) => (await withUser(t, (tx) => L.listTemplates(tx))).find((x) => x.kind === "builtin")!.id;

beforeEach(resetDb);
afterAll(closePool);

describe("Mẫu LaTeX", () => {
  it("mẫu dựng sẵn của hệ thống; tạo mẫu riêng có file .sty và nhận diện lệnh câu hỏi", async () => {
    const t = await teacher("a@x.vn");
    const list = await withUser(t, (tx) => L.listTemplates(tx));
    expect(list.some((x) => x.kind === "builtin" && x.owner_id === null)).toBe(true);
    const sty = Buffer.from(String.raw`\ProvidesPackage{minitron}
\RequirePackage{xparse}
\NewDocumentCommand \cauTN { O{} +m +m +m +m +m } {}
\NewDocumentCommand \cauDS { O{} +m +m } {}
\NewDocumentCommand \cauTLN { O{} +m m } {}
\newenvironment{dethi}{}{}
\tikzset{an/.style={dashed}}`);
    const tp = await withUser(t, (tx) => L.createTemplate(tx, t, { name: "Mini", description: "", engine: "xelatex", preamble: "\\usepackage{minitron}" }, [{ name: "minitron.sty", data: sty }]));
    expect(tp.kind).toBe("trondethi");
    expect(tp.detected).toMatchObject({ providesPackage: "minitron", packages: ["minitron", "xparse"], environments: ["dethi"], tikzStyles: ["an"] });
    expect(tp.files.map((f) => f.filename)).toEqual(["minitron.sty"]);
    const after = await withUser(t, (tx) => L.removeTemplateFile(tx, tp.id, "minitron.sty"));
    expect(after.kind).toBe("custom");
  });

  it("từ chối file mẫu chạy lệnh hệ thống, tên file lạ; không sửa được mẫu hệ thống; giáo viên khác không thấy mẫu", async () => {
    const t = await teacher("a@x.vn");
    await expect(withUser(t, (tx) => L.createTemplate(tx, t, { name: "x", description: "", engine: "xelatex", preamble: "" }, [{ name: "evil.sty", data: Buffer.from("\\immediate\\write18{rm -rf /}") }]))).rejects.toThrow(/write18/);
    await expect(withUser(t, (tx) => L.createTemplate(tx, t, { name: "x", description: "", engine: "xelatex", preamble: "" }, [{ name: "../a.sty", data: Buffer.from("") }]))).rejects.toThrow(/không hợp lệ/);
    await expect(withUser(t, (tx) => L.createTemplate(tx, t, { name: "x", description: "", engine: "xelatex", preamble: "" }, [{ name: "a.exe", data: Buffer.from("") }]))).rejects.toThrow(/chỉ nhận/);
    await expect(withUser(t, async (tx) => L.updateTemplate(tx, await builtinId(t), { name: "y", description: "", engine: "xelatex", preamble: "" }))).rejects.toThrow(/Mẫu hệ thống/);
    const mine = await withUser(t, (tx) => L.createTemplate(tx, t, { name: "Riêng", description: "", engine: "xelatex", preamble: "" }, [{ name: "a.sty", data: Buffer.from("\\ProvidesPackage{a}") }]));
    const other = await teacher("b@x.vn");
    expect((await withUser(other, (tx) => L.listTemplates(tx))).map((x) => x.id)).not.toContain(mine.id);
    expect(await withUser(other, (tx) => L.templateFileContents(tx, mine.id))).toEqual([]);
  });
});

describe("Tài liệu: sinh từ đề, biên dịch thật, phiên bản", () => {
  it("sinh ngân hàng theo mẫu dựng sẵn → biên dịch ra PDF; báo lỗi câu thiếu đáp án", async () => {
    const t = await teacher("a@x.vn");
    const examId = await examWithQuestions(t);
    const r = await S.generateDocumentFromExam(t, { examId, templateId: await builtinId(t), title: "Ngân hàng", options: { header: { title: "NGÂN HÀNG" }, mode: "bank" } });
    expect(r.count).toBe(4);
    expect(r.issues.filter((i) => i.severity === "error").map((i) => i.message)).toEqual(["Chưa có đáp án đúng"]);
    expect(r.document.source).toContain("\\meCau{1}Tập nghiệm của");
    const c = await S.compileDocumentById(t, r.document.id);
    expect(c.result.errors).toEqual([]);
    expect(c.document).toMatchObject({ compile_status: "compiled", compiled_version: 1 });
    expect(c.document.page_count).toBeGreaterThanOrEqual(1);
    const pdf = await storage().get(c.document.pdf_key!);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("lỗi biên dịch có số dòng; chặn đọc file hệ thống; tự lưu gộp phiên bản; khôi phục", async () => {
    const t = await teacher("a@x.vn");
    const d = await withUser(t, (tx) => L.createDocument(tx, t, { title: "Thử", source: "\\documentclass{article}\n\\begin{document}\nA\n\\veclo{x}\n\\end{document}\n" }));
    const c = await S.compileDocumentById(t, d.id);
    expect(c.document.compile_status).toBe("failed");
    expect(c.document.errors[0]).toMatchObject({ file: "main.tex", line: 4, message: "Undefined control sequence." });
    const s1 = await withUser(t, (tx) => L.saveDocument(tx, t, d.id, { source: "\\documentclass{article}\\begin{document}\\input{/etc/passwd}\\end{document}" }, "autosave"));
    expect(s1.current_version).toBe(2);
    const s2 = await withUser(t, (tx) => L.saveDocument(tx, t, d.id, { source: "\\documentclass{article}\\begin{document}\\input{../../etc/hosts}\\end{document}" }, "autosave"));
    expect(s2.current_version).toBe(2);
    const c2 = await S.compileDocumentById(t, d.id);
    expect(c2.document.errors[0].message).toMatch(/đọc file ngoài thư mục/);
    const s3 = await withUser(t, (tx) => L.saveDocument(tx, t, d.id, { source: "\\documentclass{article}\\begin{document}OK\\end{document}" }, "edit"));
    expect(s3.current_version).toBe(3);
    const v = await withUser(t, (tx) => L.listDocumentVersions(tx, d.id));
    expect(v.map((x) => [x.version, x.origin])).toEqual([[3, "edit"], [2, "autosave"], [1, "edit"]]);
    const v1 = await withUser(t, (tx) => L.getDocumentVersion(tx, d.id, 1));
    const s4 = await withUser(t, (tx) => L.saveDocument(tx, t, d.id, { source: v1! }, "restore"));
    expect(s4.current_version).toBe(4);
    expect(s4.source).toContain("\\veclo");
  });

  it("giáo viên khác không mở, không biên dịch được tài liệu", async () => {
    const t = await teacher("a@x.vn");
    const d = await withUser(t, (tx) => L.createDocument(tx, t, { title: "Riêng", source: "\\documentclass{article}\\begin{document}x\\end{document}" }));
    const o = await teacher("b@x.vn");
    expect(await withUser(o, (tx) => L.getDocument(tx, d.id))).toBeNull();
    await expect(S.compileDocumentById(o, d.id)).rejects.toThrow(/Không tìm thấy/);
    expect(await withUser(o, (tx) => L.deleteDocument(tx, o, d.id))).toBe(false);
  });
});

describe("Xuất bản", () => {
  it("xuất .tex/.json/.pdf/.zip; gói zip đọc lại đủ file; bản cuối bị chặn khi còn lỗi câu hỏi hoặc lỗi biên dịch", async () => {
    const t = await teacher("a@x.vn");
    const examId = await examWithQuestions(t);
    const { document: d } = await S.generateDocumentFromExam(t, { examId, templateId: await builtinId(t), title: "Đề giữa kì", options: { header: { title: "ĐỀ" }, mode: "exam" } });
    // Bản cuối: còn câu TN chưa có đáp án → chặn
    const blocked = await S.exportDocument(t, d.id, { format: "pdf", final: true });
    expect(blocked.blocked).toBe(true);
    expect(blocked.blockers.join(" ")).toMatch(/Chưa có đáp án đúng/);
    expect(blocked.export.status).toBe("blocked");
    // Bản nháp: xuất được
    const pdf = await S.exportDocument(t, d.id, { format: "pdf", final: false });
    expect(pdf.blocked).toBe(false);
    expect(pdf.export).toMatchObject({ status: "succeeded", filename: "De-giua-ki.pdf" });
    const zip = await S.exportDocument(t, d.id, { format: "zip", final: false });
    expect(zip.export.verified).toBe(true);
    const entries = readZip(await storage().get(zip.export.storage_key!));
    expect(entries.map((e) => e.name)).toEqual(["De-giua-ki/main.tex", "De-giua-ki/main.pdf", "De-giua-ki/cau-hoi.json", "De-giua-ki/README.txt"]);
    const json = await S.exportDocument(t, d.id, { format: "json", final: false });
    const parsed = JSON.parse((await storage().get(json.export.storage_key!)).toString("utf8"));
    expect(parsed.questions).toHaveLength(4);
    expect(parsed.questions[2].items.map((i: { value: boolean }) => i.value)).toEqual([true, false, true, true]);
    // Lỗi biên dịch → chặn cả bản nháp PDF
    await withUser(t, (tx) => L.saveDocument(tx, t, d.id, { source: d.source.replace("\\end{document}", "\\veclo\n\\end{document}") }, "edit"));
    const bad = await S.exportDocument(t, d.id, { format: "pdf", final: false });
    expect(bad.blocked).toBe(true);
    expect(bad.blockers[0]).toMatch(/Biên dịch lỗi: Undefined control sequence/);
    const tex = await S.exportDocument(t, d.id, { format: "tex", final: false });
    expect(tex.blocked).toBe(false);
    const hist = await withUser(t, (tx) => L.listExports(tx, { documentId: d.id }));
    expect(hist.map((h) => `${h.format}:${h.status}`)).toEqual(["tex:succeeded", "pdf:blocked", "json:succeeded", "zip:succeeded", "pdf:succeeded", "pdf:blocked"]);
    const other = await teacher("b@x.vn");
    expect(await withUser(other, (tx) => L.getExport(tx, zip.export.id))).toBeNull();
  });

  const STY = path.join(process.cwd(), "docs/reference/latex/trondethi.sty");
  it.skipIf(!fs.existsSync(STY))("mẫu trondethi của giáo viên (file riêng, không có trong repository): sinh đề 2 mã + đáp án, biên dịch thật", async () => {
    const t = await teacher("a@x.vn");
    const examId = await examWithQuestions(t);
    const tp = await withUser(t, (tx) => L.createTemplate(tx, t, { name: "trondethi", description: "", engine: "xelatex", preamble: "" }, [{ name: "trondethi.sty", data: fs.readFileSync(STY) }]));
    expect(tp.kind).toBe("trondethi");
    const r = await S.generateDocumentFromExam(t, { examId, templateId: tp.id, title: "Đề trộn", options: { header: { title: "ĐỀ" }, mode: "exam" } });
    expect(r.skipped).toHaveLength(1); // câu TN chưa có đáp án không đưa vào (gói sẽ hiểu sai đáp án)
    await withUser(t, (tx) => L.saveDocument(tx, t, r.document.id, { source: r.document.source.replace("\\dethi{000}", "\\dethi{101}\n\\dethi{102}") }, "edit"));
    const c = await S.compileDocumentById(t, r.document.id);
    expect(c.result.errors).toEqual([]);
    expect(c.document.page_count).toBeGreaterThanOrEqual(3);
  });
});
