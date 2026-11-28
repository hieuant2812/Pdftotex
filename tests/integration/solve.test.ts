import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { adminQuery, resetDb, setupTestEnv } from "../helpers/db";
import { makePdf } from "../helpers/fixtures";

setupTestEnv();

const { withUser, withSystem, closePool } = await import("@/server/db");
const { registerUser } = await import("@/server/auth/service");
const { findSessionUser } = await import("@/server/auth/session");
const { createExamWithFiles } = await import("@/server/repos/exams");
const { createProviderConfig, saveRoute } = await import("@/server/repos/ai-settings");
const { processNext } = await import("@/server/jobs/worker");
const { enqueueJob } = await import("@/server/jobs/queue");
const { SOLVE_JOB } = await import("@/server/jobs/solve");
const { saveExtraction, listExamQuestions, exportExamTrondethi, updateQuestionLatex } = await import("@/server/repos/questions");
const { applySolveOutput, buildSolvePrompts, loadCatalog, loadSolveTargets, prepareSolve } = await import("@/server/repos/solve");

/** Máy chủ giả lập API Gemini generateContent. */
type Reply = { status: number; body: unknown };
const calls: { model: string; prompt: string }[] = [];
let replies: ((prompt: string) => Reply)[] = [];
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const model = decodeURIComponent(/models\/([^:]+):generateContent/.exec(req.url ?? "")?.[1] ?? "");
    const body = JSON.parse(raw || "{}");
    const prompt = body.contents?.[0]?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    calls.push({ model, prompt });
    const fn = replies.length > 1 ? replies.shift()! : replies[0];
    const r = fn ? fn(prompt) : { status: 500, body: { error: { message: "không có kịch bản" } } };
    res.writeHead(r.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(r.body));
  });
});
let baseUrl = "";
const ok = (text: string): Reply => ({
  status: 200,
  body: { candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 5000, candidatesTokenCount: 800 } },
});
const dailyQuota: Reply = {
  status: 429,
  body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "quota", details: [
    { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] },
    { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "3600s" },
  ] } },
};

// Đề lớp 11: câu 1 có đáp án in sẵn đúng; câu TLN 2 có đáp án in sẵn SAI (5) để kiểm tra AI không ghi đè.
const PAGE = String.raw`\cauTN[cau=1,muc=NB,dung=B]{Tập nghiệm của $\log_3 x>1$ là}{$(1;+\infty)$.}{$(3;+\infty)$.}{$(0;3)$.}{$[3;+\infty)$.}

\cauTN[cau=2,muc=TH]{Giá trị của $\log_2 8$ là}{$2$.}{$3$.}{$4$.}{$8$.}

\cauDS[cau=1,muc=TH]{Xét các mệnh đề sau.}{
  \y{$\log_2 4=2$}{?}
  \y{$\log_2 1=1$}{?}
  \y{$x=-1$ là nghiệm của $2^x=\dfrac12$}{?}
  \y{$\log_2(xy)=\log_2x+\log_2y$ với $x,y>0$}{?}
}

\cauTLN[cau=1,muc=VD]{Tính $\log_2 32$.}{?}

\cauTLN[cau=2,muc=NB]{Tính $\log_2 16$.}{5}

\cauTN[cau=3,muc=NB,hinh=co]{Đồ thị trong hình là của hàm số nào? \textit{[Hình: đồ thị]}}{$y=2^x$.}{$y=\log_2x$.}{$y=x^2$.}{$y=x$.}`;

/** Trả lời của "AI" theo id trong lời nhắc (theo đúng thứ tự câu). */
function aiAnswer(prompt: string) {
  const ids = [...prompt.matchAll(/% id=(\S+)/g)].map((m) => m[1]);
  const [q1, q2, q3, q4, q5, q6] = ids;
  return [
    String.raw`\giai[id=${q1},dapan=B,muc=NB,dang=C6-B21-D250,kiemtra={loai=bpt; bpt=log(3,x)>1; bien=x; dapan=(3;+oo)}]{Điều kiện $x>0$. $\log_3x>1\Leftrightarrow x>3$. Chọn B.}`,
    String.raw`\giai[id=${q2},dapan=B,muc=NB,dang=C6-B19-D224,kiemtra={loai=giatri; bt=log(2,8); dapan=3}]{$\log_2 8=\log_2 2^3=3$. Chọn B.}`,
    String.raw`\giai[id=${q3},dapan=dsdd,muc=TH,dang=C6-B19-D225,kiemtra_a={loai=giatri; bt=log(2,4); dapan=2},kiemtra_b={loai=giatri; bt=log(2,1); dapan=1},kiemtra_c={loai=nghiem; pt=2^x=1/2; bien=x; dapan=-1},kiemtra_d={loai=dongnhat; vt=log(2,x*y); vp=log(2,x)+log(2,y); duong=x,y; dapan=dung}]{a) Đúng. b) Sai vì $\log_21=0$. c) Đúng. d) Đúng.}`,
    String.raw`\giai[id=${q4},dapan=6,muc=VD,dang=C6-B19-D224,kiemtra={loai=giatri; bt=log(2,32); dapan=6}]{$\log_2 32=6$.}`,
    String.raw`\giai[id=${q5},dapan=4,muc=NB,dang=C6-B19-D224,kiemtra={loai=giatri; bt=log(2,16); dapan=4}]{$\log_2 16=4$.}`,
    String.raw`\giai[id=${q6},dapan=B,muc=NB,dang={moi:Nhận dạng đồ thị qua hình vẽ}]{Đồ thị đi qua $(1;0)$, đồng biến nên là $y=\log_2x$.}`,
    String.raw`\giai[id=MATH-KHONG-CO,dapan=A]{lạ}`,
  ].join("\n\n");
}

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
const meta = { title: "Đề Toán 11", subject: "Toán", grade: 11, schoolLevel: "THPT" as const, examType: null, schoolName: null, authorName: null, notes: null };

async function setup(email = "gv@x.vn") {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV" }, opts);
  const t = (await withSystem((tx) => findSessionUser(tx, s.token)))!;
  const pdf = await makePdf(1);
  const { examId } = await withUser(t, (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: pdf }], null));
  while (await processNext("t")) { /* tách trang */ }
  const [p] = await adminQuery<{ id: string }>("SELECT id FROM exam_pages WHERE exam_id = $1", [examId]);
  await withUser(t, (tx) => saveExtraction(tx, { examId, pageId: p.id, source: "manual", rawOutput: PAGE, actorId: t.id }));
  return { t, examId, pageId: p.id };
}
async function geminiRoute(t: { id: string; role: "teacher" | "admin" }, task: "math_reasoning" | "ocr" = "math_reasoning") {
  const cfg = await withUser(t, (tx) => createProviderConfig(tx, t, { name: "Gemini miễn phí", provider: "google", apiKey: "AIza-test-key-9876", baseUrl }));
  await withUser(t, (tx) => saveRoute(tx, t, { task, providerConfigId: cfg, priority: 0, model: "gemini-solve-test", temperature: 0, maxTokens: 8192, timeoutSeconds: 30, maxRetries: 1, inputCostPerMTok: 0, outputCostPerMTok: 0 }));
}
async function solveJob(t: { id: string }, examId: string) {
  await withSystem((tx) => enqueueJob(tx, { ownerId: t.id, examId, type: SOLVE_JOB, payload: {}, maxAttempts: 2 }));
  while (await processNext("t")) { /* giải */ }
  const [job] = await adminQuery<{ status: string; result: Record<string, number> }>(
    "SELECT status, result FROM ai_jobs WHERE job_type = $1 ORDER BY created_at DESC LIMIT 1", [SOLVE_JOB]);
  return job;
}
const bySource = (qs: Awaited<ReturnType<typeof listExamQuestions>>) =>
  Object.fromEntries(qs.map((q) => [`${q.kind}${q.source_question_number}`, q]));

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1beta`;
});
beforeEach(async () => {
  await resetDb();
  calls.length = 0;
  replies = [];
});
afterAll(async () => {
  server.close();
  await closePool();
});

describe("Giải + phân loại + kiểm tra SymPy", () => {
  it("lời nhắc không lộ đáp án in sẵn, có danh mục dạng của lớp và id cố định", async () => {
    const { t, examId } = await setup();
    const [batch] = await withUser(t, async (tx) => {
      const targets = await loadSolveTargets(tx, examId);
      return buildSolvePrompts(targets, await loadCatalog(tx, t.id, 11), 11);
    });
    expect(batch.ids).toHaveLength(6);
    expect(batch.prompt).not.toMatch(/dung=B/);
    expect(batch.prompt).not.toMatch(/\{5\}/); // đáp án TLN in sẵn bị ẩn
    expect(batch.prompt).toContain("C6-B21-D250 | Giải bất phương trình lôgarit cơ bản");
    expect(batch.prompt).not.toMatch(/^C1-B2-D124 \|/m); // dạng lớp 10 không đưa vào
    expect([...batch.prompt.matchAll(/% id=MATH-THPT-11-/g)]).toHaveLength(6);
  });

  it("job Gemini: nhận đáp án đã kiểm, không ghi đè đáp án in sẵn, bác đáp án sai, đề xuất dạng/mức", async () => {
    const { t, examId } = await setup();
    await geminiRoute(t);
    replies = [(p) => ok("```latex\n" + aiAnswer(p) + "\n```")];
    const job = await solveJob(t, examId);
    expect(job.status).toBe("succeeded");
    expect(job.result).toMatchObject({ questions: 6, solved: 6, applied: 3, passed: 3, failed: 2, inconclusive: 1, remaining: 0 });
    expect(calls).toHaveLength(1);

    const q = bySource(await withUser(t, (tx) => listExamQuestions(tx, examId)));
    // Câu 1: đáp án in sẵn B, AI cũng ra B và SymPy xác nhận.
    expect(q.TN1).toMatchObject({ correct_answer: "B", answer_source: "printed", math_validation_status: "passed", problem_type_ai_dkey: "C6-B21-D250" });
    expect(q.TN1.latex_source).toContain("loigiai={Điều kiện"); // thêm lời giải vì câu chưa có
    // Câu 2: chưa có đáp án → nhận đáp án AI B (đã kiểm).
    expect(q.TN2).toMatchObject({ correct_answer: "B", answer_source: "ai", math_validation_status: "passed", difficulty_ai: "NB" });
    expect(q.TN2.latex_source).toContain("dung=B");
    // Đúng/sai: SymPy kiểm cả 4 ý (ý d qua đồng nhất thức với x, y dương).
    expect(q.DS1).toMatchObject({ correct_answer: "ĐSĐĐ", answer_source: "ai", math_validation_status: "passed" });
    // TLN 1: AI ra 6 nhưng SymPy tính 5 → không nhận.
    expect(q.TLN1).toMatchObject({ correct_answer: null, answer_source: null, math_validation_status: "failed" });
    expect(q.TLN1.ai_solve).toMatchObject({ answer: "6", applied: false, status: "failed", current: true });
    // TLN 2: đáp án in sẵn 5 (sai), AI ra 4 được SymPy xác nhận → giữ 5, báo lệch.
    expect(q.TLN2).toMatchObject({ correct_answer: "5", answer_source: "printed", math_validation_status: "failed" });
    expect(q.TLN2.ai_solve?.messages[0]).toMatch(/AI giải ra 4, khác đáp án in sẵn 5/);
    // TN 3 có hình, không kiểm được bằng SymPy → nhận đáp án nhưng ghi "chưa kiểm được"; dạng mới chỉ là ghi chú.
    expect(q.TN3).toMatchObject({ correct_answer: "B", answer_source: "ai", math_validation_status: "inconclusive", problem_type_ai_id: null, problem_type_ai_note: "Nhận dạng đồ thị qua hình vẽ" });
    // Không câu nào được tự duyệt, không tự cấp mã.
    expect(Object.values(q).every((x) => x.teacher_review_status === "pending" && x.code === null)).toBe(true);

    const reports = await adminQuery<{ n: number }>("SELECT count(*)::int AS n FROM validation_reports WHERE checker = 'sympy' AND checker_kind = 'tool_check'");
    expect(reports[0].n).toBe(6);
    const [run] = await adminQuery<{ report: { unknownIds: string[] } }>("SELECT report FROM solve_runs");
    expect(run.report.unknownIds).toEqual(["MATH-KHONG-CO"]);
    const [usage] = await adminQuery<{ task: string; n: number }>("SELECT task, count(*)::int AS n FROM ai_usage_records GROUP BY task");
    expect(usage).toEqual({ task: "math_reasoning", n: 1 });

    // Xuất: TLN1 chưa có đáp án → chú thích; TN3 đáp án AI chưa kiểm → xuất nhưng ghi rõ ở đầu file.
    const ex = (await withUser(t, (tx) => exportExamTrondethi(tx, examId)))!;
    expect(ex.exported).toBe(5);
    expect(ex.aiUnverified).toHaveLength(1);
    expect(ex.tex).toMatch(/SymPy CHƯA kiểm được/);

    // Chạy lại: không gửi lại câu đã giải ở phiên bản hiện tại.
    expect(await withUser(t, (tx) => loadSolveTargets(tx, examId))).toHaveLength(0);
  });

  it("sửa câu sau khi giải thì câu đó được giải lại; đọc lại trang vẫn thay câu chỉ do AI giải", async () => {
    const { t, examId, pageId } = await setup();
    await geminiRoute(t);
    replies = [(p) => ok(aiAnswer(p))];
    await solveJob(t, examId);
    const q = bySource(await withUser(t, (tx) => listExamQuestions(tx, examId)));
    await withUser(t, (tx) => updateQuestionLatex(tx, t, q.TLN1.id, { latex: String.raw`\cauTLN[cau=1,muc=VD]{Tính $\log_2 32$.}{5}`, difficulty: "VD" }));
    const left = await withUser(t, (tx) => loadSolveTargets(tx, examId));
    expect(left.map((x) => x.id)).toEqual([q.TLN1.id]);
    const after = bySource(await withUser(t, (tx) => listExamQuestions(tx, examId)));
    expect(after.TLN1).toMatchObject({ correct_answer: "5", answer_source: "teacher", math_validation_status: "not_checked" });
    expect(after.TLN1.ai_solve?.current).toBe(false);

    await withUser(t, (tx) => saveExtraction(tx, { examId, pageId, source: "manual", rawOutput: PAGE, actorId: t.id }));
    const again = await withUser(t, (tx) => listExamQuestions(tx, examId));
    expect(again).toHaveLength(7); // 6 câu đọc lại + câu giáo viên đã sửa (giữ nguyên như Phase 2)
    expect(again.filter((x) => x.id === q.TLN1.id)).toHaveLength(1); // câu giáo viên sửa được giữ
    expect(again.filter((x) => x.id === q.TN2.id)).toHaveLength(0); // câu chỉ do AI giải được thay
  });

  it("hết lượt miễn phí: job không lỗi, báo số câu còn lại để chép-dán; chép-dán đi qua cùng bộ kiểm tra", async () => {
    const { t, examId } = await setup();
    await geminiRoute(t, "ocr"); // chỉ có route OCR: vẫn dùng được cho việc giải
    replies = [() => dailyQuota];
    const job = await solveJob(t, examId);
    expect(job.status).toBe("succeeded");
    expect(job.result).toMatchObject({ solved: 0, remaining: 6 });

    const [batch] = await withUser(t, async (tx) => buildSolvePrompts(await loadSolveTargets(tx, examId), await loadCatalog(tx, t.id, 11), 11, 40));
    const prepared = await prepareSolve(aiAnswer(batch.prompt));
    const report = await withUser(t, (tx) => applySolveOutput(tx, { examId, prepared, source: "manual", actorId: t.id }));
    expect(report).toMatchObject({ applied: 3, passed: 3, failed: 2, inconclusive: 1 });
    const [sol] = await adminQuery<{ ai_model: string }>("SELECT ai_model FROM question_solutions WHERE source = 'ai' LIMIT 1");
    expect(sol.ai_model).toBe("chép-dán");
  });

  it("không có Python/SymPy: mọi câu là chưa kiểm được, không bao giờ báo khớp", async () => {
    const { t, examId } = await setup();
    const prev = process.env.MATHCHECK_PYTHON;
    process.env.MATHCHECK_PYTHON = "/khong/co/python";
    const { resetConfigCache } = await import("@/server/config");
    resetConfigCache();
    try {
      const [batch] = await withUser(t, async (tx) => buildSolvePrompts(await loadSolveTargets(tx, examId), [], 11, 40));
      const prepared = await prepareSolve(aiAnswer(batch.prompt));
      const report = await withUser(t, (tx) => applySolveOutput(tx, { examId, prepared, source: "manual", actorId: t.id }));
      expect(report.passed).toBe(0);
      expect(report.items.every((i) => i.verdict !== "passed")).toBe(true);
    } finally {
      process.env.MATHCHECK_PYTHON = prev;
      resetConfigCache();
    }
  });
});
