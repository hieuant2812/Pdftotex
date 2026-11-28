import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminQuery, resetDb, setupTestEnv } from "../helpers/db";
import { makePdf } from "../helpers/fixtures";

setupTestEnv();
const { withUser, withSystem, closePool } = await import("@/server/db");
const { registerUser } = await import("@/server/auth/service");
const { findSessionUser } = await import("@/server/auth/session");
const { createExamWithFiles } = await import("@/server/repos/exams");
const { processNext } = await import("@/server/jobs/worker");
const { saveExtraction, listExamQuestions, updateQuestionLatex, exportExamTrondethi } = await import("@/server/repos/questions");
const { assignQuestionCode, createCustomType, findByCode, listProblemTypes } = await import("@/server/repos/question-codes");

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
const meta = { title: "Đề Toán 10", subject: "Toán", grade: 10, schoolLevel: "THPT" as const, examType: null, schoolName: null, authorName: null, notes: null };
const CODE = String.raw`\cauTN[cau=1,muc=NB,dung=A]{Cho $A=[1;5]$, $B=(3;7)$. $A\cap B$ là}{$(3;5]$.}{$[1;7)$.}{$[1;3]$.}{$(5;7)$.}

\cauTN[cau=2,muc=TH,dung=B]{Cho $A=[0;2]$, $B=[1;4]$. $A\cap B$ là}{$[0;4]$.}{$[1;2]$.}{$[0;1)$.}{$(2;4]$.}

\cauTLN[cau=1,muc=VD]{Số nguyên thuộc $[-2;3)$ là}{5}`;

async function teacher(email: string) {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV" }, opts);
  return (await withSystem((tx) => findSessionUser(tx, s.token)))!;
}
async function setup(email = "gv@x.vn") {
  const t = await teacher(email);
  const pdf = await makePdf(1);
  const { examId } = await withUser(t, (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: pdf }], null));
  while (await processNext("t")) { /* tách trang */ }
  const [p] = await adminQuery<{ id: string }>("SELECT id FROM exam_pages WHERE exam_id = $1", [examId]);
  await withUser(t, (tx) => saveExtraction(tx, { examId, pageId: p.id, source: "manual", rawOutput: CODE, actorId: t.id }));
  const qs = await withUser(t, (tx) => listExamQuestions(tx, examId));
  const types = await withUser(t, (tx) => listProblemTypes(tx, { grade: 10, chapter: 1, lesson: 2 }));
  const D124 = types.find((x) => x.type_no === 124)!;
  const D127 = types.find((x) => x.type_no === 127)!;
  return { t, examId, qs, D124, D127 };
}

beforeEach(resetDb);
afterAll(closePool);

describe("Cấp mã câu hỏi theo dạng toán", () => {
  it("số thứ tự riêng mỗi dạng, không lặp giữa các mức; đổi mức chỉ đổi phần mức, mã cũ thành mã phụ", async () => {
    const { t, examId, qs, D124 } = await setup();
    const a = await withUser(t, (tx) => assignQuestionCode(tx, t, qs[0].id, { problemTypeId: D124.id, level: "NB" }));
    const b = await withUser(t, (tx) => assignQuestionCode(tx, t, qs[1].id, { problemTypeId: D124.id, level: "TH" }));
    expect(a.ok && a.code).toBe("T10-C1-B2-D124-NB-001");
    expect(b.ok && b.code).toBe("T10-C1-B2-D124-TH-002");
    const c = await withUser(t, (tx) => assignQuestionCode(tx, t, qs[0].id, { problemTypeId: D124.id, level: "TH" }));
    expect(c.ok && c.code).toBe("T10-C1-B2-D124-TH-001");
    const found = await withUser(t, (tx) => findByCode(tx, "T10-C1-B2-D124-NB-001"));
    expect(found).toEqual([expect.objectContaining({ id: qs[0].id, code: "T10-C1-B2-D124-TH-001", via_alias: true })]);
    const q = (await withUser(t, (tx) => listExamQuestions(tx, examId)))
      .find((x) => x.id === qs[0].id)!;
    expect(q.difficulty).toBe("TH");
    expect(q.code_aliases).toEqual(["T10-C1-B2-D124-NB-001"]);
  });

  it("đổi dạng: số thứ tự mới; số cũ không bao giờ cấp lại cho câu khác", async () => {
    const { t, qs, D124, D127 } = await setup();
    await withUser(t, (tx) => assignQuestionCode(tx, t, qs[0].id, { problemTypeId: D124.id, level: "NB" }));
    const moved = await withUser(t, (tx) => assignQuestionCode(tx, t, qs[0].id, { problemTypeId: D127.id, level: "NB" }));
    expect(moved.ok && moved.code).toBe("T10-C1-B2-D127-NB-001");
    const next = await withUser(t, (tx) => assignQuestionCode(tx, t, qs[1].id, { problemTypeId: D124.id, level: "NB" }));
    expect(next.ok && next.code).toBe("T10-C1-B2-D124-NB-002"); // 001 đã là mã phụ của câu kia
  });

  it("sửa mức trong mã LaTeX thì mã đổi theo; câu có mã không được bỏ mức", async () => {
    const { t, qs, D124 } = await setup();
    await withUser(t, (tx) => assignQuestionCode(tx, t, qs[0].id, { problemTypeId: D124.id, level: "NB" }));
    const r = await withUser(t, (tx) => updateQuestionLatex(tx, t, qs[0].id, { latex: qs[0].latex_source!, difficulty: "VD" }));
    expect(r.ok).toBe(true);
    const [row] = await adminQuery<{ code: string }>("SELECT code FROM questions WHERE id = $1", [qs[0].id]);
    expect(row.code).toBe("T10-C1-B2-D124-VD-001");
    const bad = await withUser(t, (tx) => updateQuestionLatex(tx, t, qs[0].id, { latex: qs[0].latex_source!, difficulty: null }));
    expect(bad.ok).toBe(false);
  });

  it("dạng tự thêm đánh số từ D901, chỉ giáo viên đó thấy; hai giáo viên có dãy mã riêng", async () => {
    const { t, qs } = await setup("a@x.vn");
    const custom = await withUser(t, (tx) => createCustomType(tx, t, { grade: 10, chapter: 1, lesson: 2, name: "Bài toán thực tế về khoảng" }));
    expect(custom.type_no).toBe(901);
    const c2 = await withUser(t, (tx) => createCustomType(tx, t, { grade: 10, chapter: 1, lesson: 2, name: "Dạng thứ hai" }));
    expect(c2.type_no).toBe(902);
    const r = await withUser(t, (tx) => assignQuestionCode(tx, t, qs[2].id, { problemTypeId: custom.id, level: "VD" }));
    expect(r.ok && r.code).toBe("T10-C1-B2-D901-VD-001");

    const other = await setup("b@x.vn");
    const seen = await withUser(other.t, (tx) => listProblemTypes(tx, { grade: 10, chapter: 1, lesson: 2 }));
    expect(seen.some((x) => x.is_custom)).toBe(false);
    const r2 = await withUser(other.t, (tx) => assignQuestionCode(tx, other.t, other.qs[0].id, { problemTypeId: other.D124.id, level: "NB" }));
    expect(r2.ok && r2.code).toBe("T10-C1-B2-D124-NB-001"); // trùng chữ với giáo viên khác nhưng là dãy riêng
    const cross = await withUser(other.t, (tx) => assignQuestionCode(tx, other.t, qs[0].id, { problemTypeId: other.D124.id, level: "NB" }));
    expect(cross.ok).toBe(false); // không đụng được câu của giáo viên khác
  });

  it("file xuất dùng mã theo quy ước làm id=", async () => {
    const { t, examId, qs, D124 } = await setup();
    await withUser(t, (tx) => assignQuestionCode(tx, t, qs[0].id, { problemTypeId: D124.id, level: "NB" }));
    const out = (await withUser(t, (tx) => exportExamTrondethi(tx, examId)))!;
    expect(out.tex).toMatch(/^\\cauTN\[id=T10-C1-B2-D124-NB-001,muc=NB/m);
    expect(out.tex).toMatch(/^\\cauTN\[id=MATH-THPT-10-/m);
    expect(out.tex).toContain("câu chưa chọn dạng");
  });
});
