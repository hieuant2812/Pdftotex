import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDb, setupTestEnv } from "../helpers/db";
import { makePdf } from "../helpers/fixtures";

setupTestEnv();
const { withUser, withSystem, closePool } = await import("@/server/db");
const { registerUser } = await import("@/server/auth/service");
const { findSessionUser } = await import("@/server/auth/session");
const { createExamWithFiles } = await import("@/server/repos/exams");
const { processNext } = await import("@/server/jobs/worker");
const { saveExtraction } = await import("@/server/repos/questions");
const E = await import("@/server/repos/exam-sets");
const S = await import("@/server/latex/service");
const { loadDocQuestions } = await import("@/server/repos/doc-questions");

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
async function teacher(email: string) {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV" }, opts);
  return (await withSystem((tx) => findSessionUser(tx, s.token)))!;
}
type T = Awaited<ReturnType<typeof teacher>>;

// 6 câu TN (NB×3, TH×2, VD×1), 1 câu DS, 1 câu TLN, 1 câu TN thiếu đáp án (không được chọn).
const tn = (n: number, muc: string, dung: string, a: number) =>
  String.raw`\cauTN[cau=${n},muc=${muc},dung=${dung}]{Câu số ${n}: giá trị của $${a}+${n}$ là}{$${a + n}$ (A${n}).}{$${a + n + 1}$ (B${n}).}{$${a + n + 2}$ (C${n}).}{$${a + n + 3}$ (D${n}).}`;
const PAGE = [
  tn(1, "NB", "A", 10), tn(2, "NB", "B", 20), tn(3, "NB", "C", 30), tn(4, "TH", "D", 40), tn(5, "TH", "A", 50), tn(6, "VD", "B", 60),
  String.raw`\cauTN[cau=7,muc=NB]{Câu chưa có đáp án $1+1$.}{$1$.}{$2$.}{$3$.}{$4$.}`,
  String.raw`\cauDS[cau=1,muc=TH]{Cho hàm số $y=2^x$.}{
  \y{Đồng biến trên $\mathbb{R}$}{d}
  \y{Đi qua $(0;0)$}{s}
  \y{$y(1)=2$}{d}
  \y{Tập giá trị $(0;+\infty)$}{d}
}`,
  String.raw`\cauTLN[cau=1,muc=VD,loigiai={$81=3^4$.}]{Tính $\log_3 81$.}{4}`,
].join("\n\n");

async function seed(t: T) {
  const meta = { title: "Đề 12", subject: "Toán", grade: 12, schoolLevel: "THPT" as const, examType: null, schoolName: null, authorName: null, notes: null };
  const pdf = await makePdf(1);
  const { examId } = await withUser(t, (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: pdf }], null));
  while (await processNext("t")) { /* tách trang */ }
  const [p] = (await withUser(t, (tx) => tx.query<{ id: string }>("SELECT id FROM exam_pages WHERE exam_id = $1", [examId]))).rows;
  await withUser(t, (tx) => saveExtraction(tx, { examId, pageId: p.id, source: "manual", actorId: t.id, rawOutput: PAGE }));
  return examId;
}

const CELLS = { TN: { NB: 2, TH: 1, VD: 1 }, DS: { NB: 0, TH: 1, VD: 0 }, TLN: { NB: 0, TH: 0, VD: 1 } };
const config = (over: Record<string, unknown> = {}) =>
  E.examSetConfigSchema.parse({
    header: { title: "KIỂM TRA GIỮA KỲ", subject: "Toán", grade: "12", duration: "45 phút" },
    filters: { approvedOnly: false },
    cells: CELLS,
    versions: 2,
    seed: 7,
    ...over,
  });
const only = (tn: { NB: number; TH: number; VD: number }) => ({ TN: tn, DS: { NB: 0, TH: 0, VD: 0 }, TLN: { NB: 0, TH: 0, VD: 0 } });

beforeEach(resetDb);
afterAll(closePool);

describe("Exam Builder", () => {
  it("xem trước ma trận: đếm câu có sẵn, loại câu thiếu đáp án, báo ô thiếu", async () => {
    const t = await teacher("a@x.vn");
    await seed(t);
    const plan = await E.planExamSet(t, config({ cells: { ...CELLS, TN: { NB: 2, TH: 1, VD: 3 } } }));
    expect(plan.available.TN).toEqual({ NB: 3, TH: 2, VD: 1 });
    expect(plan.available.DS.TH).toBe(1);
    expect(plan.incomplete).toBe(1);
    expect(plan.shortages).toEqual([{ kind: "TN", level: "VD", need: 3, have: 1 }]);
    expect(plan.total).toBe(8);
    // Mặc định chỉ lấy câu đã duyệt: chưa có câu nào được duyệt.
    const approved = await E.planExamSet(t, config({ filters: { approvedOnly: true } }));
    expect(approved.available.TN).toEqual({ NB: 0, TH: 0, VD: 0 });
  });

  it("sinh 2 mã đề có trộn, đáp án khớp phương án đã trộn, biên dịch PDF thật", async () => {
    const t = await teacher("a@x.vn");
    await seed(t);
    const id = await withUser(t, (tx) => E.createExamSet(tx, t, { name: "Giữa kỳ 12", config: config() }));
    const r = await E.generateExamSet(t, id);
    expect(r.codes).toEqual(["101", "102"]);
    expect(r.questions).toBe(6);
    expect(r.shortages).toEqual([]);
    const detail = (await E.examSetDetail(t, id))!;
    expect(detail.status).toBe("generated");
    expect(detail.questions.map((q) => `${q.kind}${q.level}`)).toEqual(["TNNB", "TNNB", "TNTH", "TNVD", "DSTH", "TLNVD"]);
    const base = await withUser(t, (tx) => loadDocQuestions(tx, { ids: detail.selection }));
    const versions = await withUser(t, (tx) => E.listVersions(tx, id));
    expect(versions.map((v) => v.code)).toEqual(["101", "102"]);
    for (const v of versions) {
      const tns = v.questions.filter((q) => q.kind === "TN");
      expect(tns).toHaveLength(4);
      tns.forEach((q, i) => {
        const orig = base.find((b) => b.id === q.id)!;
        const letter = v.answer_key!.TN[i];
        expect(q.options["ABCD".indexOf(letter)]).toBe(orig.options[orig.correctIndex!]);
      });
      expect(v.answer_key!.DS).toEqual(["ĐSĐĐ"]);
      expect(v.answer_key!.TLN).toEqual(["4"]);
    }
    expect(JSON.stringify(versions[0].questions)).not.toBe(JSON.stringify(versions[1].questions));
    const c = await S.compileDocumentById(t, r.documentId);
    expect(c.result.errors).toEqual([]);
    expect(c.result.ok).toBe(true);
    expect(c.result.pages).toBeGreaterThanOrEqual(4);
    // Sinh lại với cùng seed: kết quả giống hệt; tài liệu cũ được cập nhật, không tạo tài liệu mới.
    await E.generateExamSet(t, id, { keepSelection: true });
    const again = await withUser(t, (tx) => E.listVersions(tx, id));
    expect(again.map((v) => v.answer_key)).toEqual(versions.map((v) => v.answer_key));
    expect((await E.examSetDetail(t, id))!.document!.id).toBe(r.documentId);
  }, 60_000);

  it("thiếu câu thì dừng và báo; cho phép thiếu thì vẫn sinh; ghim câu; đổi câu", async () => {
    const t = await teacher("a@x.vn");
    await seed(t);
    const id = await withUser(t, (tx) => E.createExamSet(tx, t, { name: "Thiếu", config: config({ cells: only({ NB: 1, TH: 0, VD: 2 }) }) }));
    await expect(E.generateExamSet(t, id)).rejects.toThrow(/chưa đủ câu/);
    const r = await E.generateExamSet(t, id, { allowShortage: true });
    expect(r.questions).toBe(2);
    expect(r.shortages).toEqual([{ kind: "TN", level: "VD", need: 2, have: 1 }]);

    const all = await withUser(t, (tx) => tx.query<{ id: string; content: string }>("SELECT id, content FROM questions WHERE question_type = 'multiple_choice'"));
    const q3 = all.rows.find((q) => q.content.includes("Câu số 3"))!.id;
    const id2 = await withUser(t, (tx) => E.createExamSet(tx, t, { name: "Ghim", config: config({ pinned: [q3], versions: 1 }) }));
    await E.generateExamSet(t, id2);
    expect((await E.examSetDetail(t, id2))!.selection).toContain(q3);
    const s = await E.swapQuestion(t, id2, q3);
    const d3 = (await E.examSetDetail(t, id2))!;
    expect(d3.selection).not.toContain(q3);
    expect(d3.selection).toContain(s.replaced.to);
    expect(d3.questions.find((q) => q.questionId === s.replaced.to)!.level).toBe("NB");
    const vd = d3.questions.find((q) => q.level === "VD")!.questionId;
    await expect(E.swapQuestion(t, id2, vd, q3)).rejects.toThrow(/cùng loại, cùng mức/);
  });

  it("tránh câu đã dùng ở đề khác; giáo viên khác không thấy đề", async () => {
    const t = await teacher("a@x.vn");
    await seed(t);
    const one = config({ cells: only({ NB: 2, TH: 0, VD: 0 }), versions: 1 });
    const a = await withUser(t, (tx) => E.createExamSet(tx, t, { name: "A", config: one }));
    await E.generateExamSet(t, a);
    const used = (await E.examSetDetail(t, a))!.selection;
    const avoid = E.examSetConfigSchema.parse({ ...one, filters: { approvedOnly: false, avoidUsed: true } });
    expect((await E.planExamSet(t, avoid)).available.TN.NB).toBe(1);
    const b = await withUser(t, (tx) => E.createExamSet(tx, t, { name: "B", config: avoid }));
    const rb = await E.generateExamSet(t, b, { allowShortage: true });
    expect(rb.questions).toBe(1);
    expect(used).not.toContain((await E.examSetDetail(t, b))!.selection[0]);

    const other = await teacher("b@x.vn");
    expect(await E.examSetDetail(other, a)).toBeNull();
    expect(await withUser(other, (tx) => E.listExamSets(tx))).toEqual([]);
    await expect(E.generateExamSet(other, a)).rejects.toThrow(/Không tìm thấy/);
  });
});
