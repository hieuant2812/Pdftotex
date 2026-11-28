import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDb, setupTestEnv } from "../helpers/db";
import { makePdf } from "../helpers/fixtures";

setupTestEnv();
const { withUser, withSystem, closePool } = await import("@/server/db");
const { registerUser } = await import("@/server/auth/service");
const { findSessionUser } = await import("@/server/auth/session");
const { createExamWithFiles } = await import("@/server/repos/exams");
const { processNext } = await import("@/server/jobs/worker");
const { saveExtraction, updateQuestionLatex } = await import("@/server/repos/questions");
const B = await import("@/server/repos/bank");
const S = await import("@/server/latex/service");
const L = await import("@/server/repos/latex");

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
async function teacher(email: string) {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV" }, opts);
  return (await withSystem((tx) => findSessionUser(tx, s.token)))!;
}
type T = Awaited<ReturnType<typeof teacher>>;

const PAGE = String.raw`\cauTN[cau=1,muc=NB,dung=B]{Tìm điểm cực đại của hàm số $y=x^3-3x+2$.}{$x=1$.}{$x=-1$.}{$x=0$.}{$x=2$.}

\cauTN[cau=2,muc=TH]{Giá trị của $\log_2 8$ là}{$2$.}{$3$.}{$4$.}{$8$.}

\cauTN[cau=3,muc=NB,dung=A]{Tìm điểm cực đại của hàm số $y=x^3-3x+5$.}{$x=-1$.}{$x=1$.}{$x=0$.}{$x=2$.}

\cauTLN[cau=1,muc=VD,loigiai={$81=3^4$.}]{Tính $\log_3 81$.}{4}`;

async function seed(t: T) {
  const meta = { title: "Đề 12", subject: "Toán", grade: 12, schoolLevel: "THPT" as const, examType: null, schoolName: null, authorName: null, notes: null };
  const pdf = await makePdf(1);
  const { examId } = await withUser(t, (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: pdf }], null));
  while (await processNext("t")) { /* tách trang */ }
  const [p] = (await withUser(t, (tx) => tx.query<{ id: string }>("SELECT id FROM exam_pages WHERE exam_id = $1", [examId]))).rows;
  await withUser(t, (tx) => saveExtraction(tx, { examId, pageId: p.id, source: "manual", actorId: t.id, rawOutput: PAGE }));
  const all = await withUser(t, (tx) => B.searchQuestions(tx, { limit: 50, offset: 0 }));
  const by = (needle: string) => all.items.find((i) => i.content.includes(needle))!;
  return { examId, cucTri: by("x^3-3x+2"), log2: by("log_2 8"), cucTri2: by("x^3-3x+5"), tln: by("log_3 81") };
}

beforeEach(resetDb);
afterAll(closePool);

describe("Tìm kiếm", () => {
  it("tìm không dấu, theo mã, theo bộ lọc; giáo viên khác không thấy", async () => {
    const t = await teacher("a@x.vn");
    const s = await seed(t);
    const r = await withUser(t, (tx) => B.searchQuestions(tx, { q: "diem cuc dai", limit: 50, offset: 0 }));
    expect(r.items.map((i) => i.id).sort()).toEqual([s.cucTri.id, s.cucTri2.id].sort());
    const byCode = await withUser(t, (tx) => B.searchQuestions(tx, { q: s.log2.public_id.slice(0, 12), limit: 50, offset: 0 }));
    expect(byCode.items.map((i) => i.id)).toContain(s.log2.id);
    expect((await withUser(t, (tx) => B.searchQuestions(tx, { kind: "TLN", limit: 50, offset: 0 }))).items.map((i) => i.id)).toEqual([s.tln.id]);
    expect((await withUser(t, (tx) => B.searchQuestions(tx, { answer: "missing", limit: 50, offset: 0 }))).items.map((i) => i.id)).toEqual([s.log2.id]);
    const other = await teacher("b@x.vn");
    expect((await withUser(other, (tx) => B.searchQuestions(tx, { q: "cuc dai", limit: 50, offset: 0 }))).total).toBe(0);
  });
});

describe("Câu gần giống và câu trùng", () => {
  it("phát hiện cặp gần trùng; đánh dấu, ẩn câu trùng; không tự trùng chính nó", async () => {
    const t = await teacher("a@x.vn");
    const s = await seed(t);
    const sim = await withUser(t, (tx) => B.similarQuestions(tx, s.cucTri.id));
    expect(sim[0].id).toBe(s.cucTri2.id);
    expect(sim[0].score).toBeGreaterThan(0.7);
    const pairs = await withUser(t, (tx) => B.duplicateCandidates(tx, 0.7));
    expect(pairs).toHaveLength(1);
    expect([pairs[0].a_id, pairs[0].b_id].sort()).toEqual([s.cucTri.id, s.cucTri2.id].sort());
    await withUser(t, (tx) => B.markDuplicate(tx, t, s.cucTri2.id, s.cucTri.id));
    expect(await withUser(t, (tx) => B.duplicateCandidates(tx, 0.7))).toEqual([]);
    const hidden = await withUser(t, (tx) => B.searchQuestions(tx, { duplicates: "hide", limit: 50, offset: 0 }));
    expect(hidden.items.map((i) => i.id)).not.toContain(s.cucTri2.id);
    await expect(withUser(t, (tx) => B.markDuplicate(tx, t, s.log2.id, s.log2.id))).rejects.toThrow(/chính nó/);
    await expect(withUser(t, (tx) => B.markDuplicate(tx, t, s.log2.id, s.cucTri2.id))).rejects.toThrow(/câu gốc thật/);
  });
});

describe("Duyệt câu", () => {
  it("không duyệt câu thiếu đáp án; duyệt được câu đủ; sửa câu đã duyệt thì về chờ duyệt; từ chối phải ghi lý do; nháp không tạo phiên bản", async () => {
    const t = await teacher("a@x.vn");
    const s = await seed(t);
    await expect(withUser(t, (tx) => B.reviewQuestion(tx, t, s.log2.id, { status: "approved" }))).rejects.toThrow(/chưa đủ đáp án/);
    await withUser(t, (tx) => B.reviewQuestion(tx, t, s.cucTri.id, { status: "approved" }));
    let it = (await withUser(t, (tx) => B.getReviewItem(tx, s.cucTri.id)))!;
    expect(it.teacher_review_status).toBe("approved");
    await withUser(t, (tx) => B.saveDraft(tx, s.cucTri.id, it.latex_source!.replace("Tìm", "Hãy tìm")));
    it = (await withUser(t, (tx) => B.getReviewItem(tx, s.cucTri.id)))!;
    expect(it.draft?.latex).toContain("Hãy tìm");
    expect(it.current_version).toBe(1);
    const r = await withUser(t, (tx) => updateQuestionLatex(tx, t, s.cucTri.id, { latex: it.draft!.latex, difficulty: "NB" }));
    expect(r.ok).toBe(true);
    it = (await withUser(t, (tx) => B.getReviewItem(tx, s.cucTri.id)))!;
    expect(it).toMatchObject({ teacher_review_status: "pending", draft: null, current_version: 2 });
    await expect(withUser(t, (tx) => B.reviewQuestion(tx, t, s.tln.id, { status: "rejected" }))).rejects.toThrow(/lý do/);
    await withUser(t, (tx) => B.reviewQuestion(tx, t, s.tln.id, { status: "changes_requested", note: "Thiếu đơn vị" }));
    expect((await withUser(t, (tx) => B.reviewQueue(tx, { status: "changes_requested" }))).map((x) => x.id)).toEqual([s.tln.id]);
    const other = await teacher("b@x.vn");
    await expect(withUser(other, (tx) => B.reviewQuestion(tx, other, s.tln.id, { status: "approved" }))).rejects.toThrow(/Không tìm thấy/);
  });
});

describe("Bộ sưu tập, thẻ, tạo tài liệu từ câu chọn", () => {
  it("gom câu, lọc theo bộ sưu tập và thẻ, sinh tài liệu LaTeX theo đúng thứ tự đã gom", async () => {
    const t = await teacher("a@x.vn");
    const s = await seed(t);
    const cid = await withUser(t, (tx) => B.createCollection(tx, t, { name: "Cực trị" }));
    await withUser(t, (tx) => B.addToCollection(tx, cid, [s.tln.id, s.cucTri.id]));
    await withUser(t, (tx) => B.addToCollection(tx, cid, [s.cucTri.id]));
    expect((await withUser(t, (tx) => B.listCollections(tx)))[0]).toMatchObject({ name: "Cực trị", count: 2 });
    expect(await withUser(t, (tx) => B.collectionQuestionIds(tx, cid))).toEqual([s.tln.id, s.cucTri.id]);
    expect((await withUser(t, (tx) => B.searchQuestions(tx, { collection: cid, limit: 50, offset: 0 }))).total).toBe(2);
    expect(await withUser(t, (tx) => B.setTags(tx, s.cucTri.id, ["hàm số", "cực trị", "hàm số"]))).toEqual(["hàm số", "cực trị"]);
    expect((await withUser(t, (tx) => B.searchQuestions(tx, { tag: "cực trị", limit: 50, offset: 0 }))).items.map((i) => i.id)).toEqual([s.cucTri.id]);
    const tpl = (await withUser(t, (tx) => L.listTemplates(tx))).find((x) => x.kind === "builtin")!;
    const doc = await S.generateDocumentFromExam(t, { questionIds: await withUser(t, (tx) => B.collectionQuestionIds(tx, cid)), templateId: tpl.id, title: "Tuyển tập", options: { header: { title: "TUYỂN TẬP" }, mode: "bank" } });
    expect(doc.count).toBe(2);
    expect(doc.document.source).toContain("log_3 81");
    // Trong cùng một phần, thứ tự theo bộ sưu tập
    await withUser(t, (tx) => B.addToCollection(tx, cid, [s.cucTri2.id]));
    await withUser(t, (tx) => B.removeFromCollection(tx, cid, [s.cucTri.id]));
    await withUser(t, (tx) => B.addToCollection(tx, cid, [s.cucTri.id]));
    const doc2 = await S.generateDocumentFromExam(t, { questionIds: await withUser(t, (tx) => B.collectionQuestionIds(tx, cid)), templateId: tpl.id, title: "Tuyển tập 2", options: { header: { title: "TUYỂN TẬP" }, mode: "bank" } });
    expect(doc2.document.source.indexOf("x^3-3x+5")).toBeLessThan(doc2.document.source.indexOf("x^3-3x+2"));
    const other = await teacher("b@x.vn");
    expect(await withUser(other, (tx) => B.listCollections(tx))).toEqual([]);
    await expect(withUser(other, (tx) => B.addToCollection(tx, cid, [s.tln.id]))).rejects.toThrow(/Không tìm thấy/);
  });
});
