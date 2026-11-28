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
const { EXTRACT_JOB } = await import("@/server/jobs/extract");
const { saveExtraction, listExamQuestions, updateQuestionLatex, exportExamTrondethi } = await import("@/server/repos/questions");
const { parseTrondethi } = await import("@/lib/trondethi");

/** Máy chủ giả lập API Gemini generateContent (đúng định dạng request/response/lỗi 429 của Google). */
type Reply = { status: number; body: unknown };
const calls: { model: string; key: string | undefined; body: { contents: { parts: Record<string, unknown>[] }[]; systemInstruction?: unknown } }[] = [];
let script: Record<string, Reply[]> = {};
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const model = decodeURIComponent(/models\/([^:]+):generateContent/.exec(req.url ?? "")?.[1] ?? "");
    calls.push({ model, key: req.headers["x-goog-api-key"] as string | undefined, body: JSON.parse(raw || "{}") });
    const queue = script[model] ?? [];
    const r = queue.length > 1 ? queue.shift()! : queue[0] ?? { status: 500, body: { error: { message: "không có kịch bản" } } };
    res.writeHead(r.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(r.body));
  });
});
let baseUrl = "";

const ok = (text: string): Reply => ({
  status: 200,
  body: { candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300 } },
});
const quota = (daily: boolean, delay = "1s"): Reply => ({
  status: 429,
  body: {
    error: {
      code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota.",
      details: [
        { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: daily ? "GenerateRequestsPerDayPerProjectPerModel-FreeTier" : "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" }] },
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: delay },
      ],
    },
  },
});

const PAGE_CODE = String.raw`\cauTN[cau=1,muc=NB,dung=B]{Tập nghiệm của $\log_3 x>1$ là}{$(1;+\infty)$.}{$(3;+\infty)$.}{$(0;3)$.}{$[3;+\infty)$.}

\cauTN[cau=2,muc=TH]{Giá trị của $\log_2 8$ là}{$2$.}{$3$.}{$4$.}{$8$.}

\cauDS[cau=1,muc=TH]{Cho hàm số $y=2^x$.}{
  \y{Hàm số đồng biến trên $\mathbb{R}$}{d}
  \y{Đồ thị đi qua $(0;0)$}{s}
  \y{$y(1)=2$}{d}
  \y{Tập giá trị là $\mathbb{R}$}{?}
}

\cauTLN[cau=1,muc=VD,hinh=co]{Tính $\log_2 32$. \textit{[Hình: đồ thị]}}{5}`;

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
const meta = { title: "Đề Toán 11", subject: "Toán", grade: 11, schoolLevel: "THPT" as const, examType: null, schoolName: null, authorName: null, notes: null };

async function newTeacher(email: string) {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV" }, opts);
  return (await withSystem((tx) => findSessionUser(tx, s.token)))!;
}
async function drain(max = 20) {
  let n = 0;
  while (n < max && (await processNext("test-worker"))) n++;
  return n;
}
async function examWithPages(t: { id: string; role: "teacher" | "admin" }, pages = 2) {
  const pdf = await makePdf(pages);
  const { examId } = await withUser(t, (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: pdf }], null));
  await drain();
  const p = await adminQuery<{ id: string }>("SELECT id FROM exam_pages WHERE exam_id = $1 ORDER BY page_number", [examId]);
  return { examId, pageIds: p.map((r) => r.id) };
}
async function geminiRoutes(t: { id: string; role: "teacher" | "admin" }, models: string[]) {
  const cfg = await withUser(t, (tx) => createProviderConfig(tx, t, { name: "Gemini miễn phí", provider: "google", apiKey: "AIza-test-key-9876", baseUrl }));
  for (let i = 0; i < models.length; i++) {
    await withUser(t, (tx) => saveRoute(tx, t, { task: "ocr", providerConfigId: cfg, priority: i, model: models[i], temperature: 0, maxTokens: 8192, timeoutSeconds: 30, maxRetries: 1, inputCostPerMTok: 0, outputCostPerMTok: 0 }));
  }
}
async function extract(t: { id: string }, examId: string, pageIds: string[]) {
  await withSystem((tx) => enqueueJob(tx, { ownerId: t.id, examId, type: EXTRACT_JOB, payload: { pageIds }, maxAttempts: 2 }));
  await adminQuery("UPDATE exam_pages SET extraction_status = 'queued' WHERE id = ANY($1)", [pageIds]);
  await drain();
}

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1beta`;
});
beforeEach(async () => {
  await resetDb();
  calls.length = 0;
  script = {};
});
afterAll(async () => {
  server.close();
  await closePool();
});

describe("Đọc đề bằng Gemini (máy chủ giả lập)", () => {
  it("gửi ảnh trang + lời nhắc, tạo câu hỏi có cấu trúc, ghi nhận lượt dùng", async () => {
    const t = await newTeacher("gv@x.vn");
    const { examId, pageIds } = await examWithPages(t, 2);
    await geminiRoutes(t, ["gemini-flash-test"]);
    script["gemini-flash-test"] = [ok("```latex\n" + PAGE_CODE + "\n```"), ok("% KHONG-CO-CAU-HOI")];
    await extract(t, examId, pageIds);

    expect(calls).toHaveLength(2);
    expect(calls[0].key).toBe("AIza-test-key-9876");
    const parts = calls[0].body.contents[0].parts;
    expect(String(parts[0].text)).toContain("\\cauTN");
    expect((parts[1].inline_data as { mime_type: string }).mime_type).toBe("image/jpeg");
    expect(calls[0].body.systemInstruction).toBeTruthy();

    const qs = await withUser(t, (tx) => listExamQuestions(tx, examId));
    expect(qs.map((q) => q.kind)).toEqual(["TN", "TN", "DS", "TLN"]);
    expect(qs[0].correct_answer).toBe("B");
    expect(qs[1].correct_answer).toBeNull(); // không có dung= → chưa biết, không đoán
    expect(qs[2].correct_answer).toBeNull(); // còn ý "?"
    expect(qs[3].correct_answer).toBe("5");
    expect(qs[3].has_figure).toBe(true);
    expect(qs.every((q) => q.difficulty === null)).toBe(true); // mức chỉ là AI đề xuất
    expect(qs[0].difficulty_ai).toBe("NB");
    const pages = await adminQuery<{ extraction_status: string }>("SELECT extraction_status FROM exam_pages WHERE exam_id = $1 ORDER BY page_number", [examId]);
    expect(pages.map((p) => p.extraction_status)).toEqual(["done", "done"]);
    const ex = await adminQuery<{ status: string; raw_output: string }>("SELECT status, raw_output FROM page_extractions ORDER BY created_at");
    expect(ex.map((e) => e.status)).toEqual(["parsed", "empty"]);
    expect(ex[0].raw_output).toContain("```latex"); // lưu nguyên văn
    const usage = await adminQuery<{ input_tokens: number; success: boolean }>("SELECT input_tokens, success FROM ai_usage_records");
    expect(usage).toEqual([{ input_tokens: 1200, success: true }, { input_tokens: 1200, success: true }]);
    const opt = await adminQuery<{ label: string; is_correct: boolean | null }>(
      "SELECT o.label, o.is_correct FROM question_options o JOIN questions q ON q.id = o.question_id WHERE q.id = $1 ORDER BY sort_order", [qs[0].id]);
    expect(opt.map((o) => o.is_correct)).toEqual([false, true, false, false]);
  });

  it("model chính hết lượt trong ngày thì chuyển sang model dự phòng", async () => {
    const t = await newTeacher("gv@x.vn");
    const { examId, pageIds } = await examWithPages(t, 1);
    await geminiRoutes(t, ["model-chinh", "model-du-phong"]);
    script["model-chinh"] = [quota(true)];
    script["model-du-phong"] = [ok(PAGE_CODE)];
    await extract(t, examId, pageIds);
    expect(calls.map((c) => c.model)).toEqual(["model-chinh", "model-du-phong"]);
    const ex = await adminQuery<{ model: string }>("SELECT model FROM page_extractions");
    expect(ex[0].model).toBe("model-du-phong");
  });

  it("giới hạn lượt/phút: chờ đúng thời gian Google yêu cầu rồi thử lại", async () => {
    const t = await newTeacher("gv@x.vn");
    const { examId, pageIds } = await examWithPages(t, 1);
    await geminiRoutes(t, ["gemini-flash-test"]);
    script["gemini-flash-test"] = [quota(false, "1s"), ok(PAGE_CODE)];
    const started = Date.now();
    await extract(t, examId, pageIds);
    expect(Date.now() - started).toBeGreaterThanOrEqual(1000);
    expect(calls).toHaveLength(2);
    expect((await withUser(t, (tx) => listExamQuestions(tx, examId))).length).toBe(4);
  }, 20_000);

  it("mọi model hết lượt: trang chuyển sang chép-dán; dán kết quả từ chat miễn phí tạo câu hỏi", async () => {
    const t = await newTeacher("gv@x.vn");
    const { examId, pageIds } = await examWithPages(t, 2);
    await geminiRoutes(t, ["gemini-flash-test"]);
    script["gemini-flash-test"] = [quota(true)];
    await extract(t, examId, pageIds);
    expect(calls).toHaveLength(1); // không gọi tiếp khi đã biết hết lượt
    const pages = await adminQuery<{ extraction_status: string }>("SELECT extraction_status FROM exam_pages WHERE exam_id = $1 ORDER BY page_number", [examId]);
    expect(pages.map((p) => p.extraction_status)).toEqual(["needs_manual", "needs_manual"]);
    const job = await adminQuery<{ status: string; result: { needsManual: number } }>("SELECT status, result FROM ai_jobs WHERE job_type = 'questions.extract'");
    expect(job[0].status).toBe("succeeded");
    expect(job[0].result.needsManual).toBe(2);

    const r = await withUser(t, (tx) => saveExtraction(tx, { examId, pageId: pageIds[1], source: "manual", rawOutput: PAGE_CODE, actorId: t.id }));
    expect(r.questionCount).toBe(4);
    const ex = await adminQuery<{ source: string }>("SELECT source FROM page_extractions");
    expect(ex[0].source).toBe("manual");
  });

  it("đọc lại trang: thay câu chưa sửa, giữ câu giáo viên đã sửa; sửa tạo phiên bản mới", async () => {
    const t = await newTeacher("gv@x.vn");
    const { examId, pageIds } = await examWithPages(t, 1);
    await withUser(t, (tx) => saveExtraction(tx, { examId, pageId: pageIds[0], source: "manual", rawOutput: PAGE_CODE, actorId: t.id }));
    let qs = await withUser(t, (tx) => listExamQuestions(tx, examId));
    const edited = qs[1];
    const fixed = edited.latex_source!.replace("muc=TH", "muc=TH,dung=B");
    const res = await withUser(t, (tx) => updateQuestionLatex(tx, t, edited.id, { latex: fixed, difficulty: "TH" }));
    expect(res.ok).toBe(true);
    const bad = await withUser(t, (tx) => updateQuestionLatex(tx, t, edited.id, { latex: "\\cauTN{chỉ}{có}{ba}{pa}", difficulty: null }));
    expect(bad.ok).toBe(false);

    const r = await withUser(t, (tx) => saveExtraction(tx, { examId, pageId: pageIds[0], source: "manual", rawOutput: PAGE_CODE, actorId: t.id }));
    expect(r.replacedCount).toBe(3);
    expect(r.keptEditedCount).toBe(1);
    qs = await withUser(t, (tx) => listExamQuestions(tx, examId));
    expect(qs).toHaveLength(5);
    const kept = qs.find((q) => q.id === edited.id)!;
    expect(kept.correct_answer).toBe("B");
    expect(kept.difficulty).toBe("TH");
    const versions = await adminQuery<{ version: number; origin: string }>("SELECT version, origin FROM question_versions WHERE question_id = $1 ORDER BY version", [edited.id]);
    expect(versions).toEqual([{ version: 1, origin: "ocr" }, { version: 2, origin: "teacher_edit" }]);
  });

  it("xuất file trondethi: câu đủ đáp án đặt phương án đúng lên đầu; câu thiếu đáp án để dạng chú thích", async () => {
    const t = await newTeacher("gv@x.vn");
    const { examId, pageIds } = await examWithPages(t, 1);
    await withUser(t, (tx) => saveExtraction(tx, { examId, pageId: pageIds[0], source: "manual", rawOutput: PAGE_CODE, actorId: t.id }));
    const out = (await withUser(t, (tx) => exportExamTrondethi(tx, examId)))!;
    expect(out.exported).toBe(2);
    expect(out.total).toBe(4);
    const parsed = parseTrondethi(out.tex, "bank");
    expect(parsed.questions).toHaveLength(2); // câu chưa có đáp án nằm trong chú thích
    expect(parsed.questions[0].options[0]).toBe("$(3;+\\infty)$.");
    expect(parsed.questions.every((q) => q.issues.every((i) => i.severity !== "error"))).toBe(true);
    expect(out.tex).not.toMatch(/^\\cau[A-Z]+\[[^\n]*(cau=|dung=|hinh=)/m);
    expect(out.tex).toContain("% CHƯA XUẤT (chưa có đáp án)");
  });

  it("giáo viên khác không thấy câu hỏi và kết quả đọc của đề", async () => {
    const a = await newTeacher("a@x.vn");
    const b = await newTeacher("b@x.vn");
    const { examId, pageIds } = await examWithPages(a, 1);
    await withUser(a, (tx) => saveExtraction(tx, { examId, pageId: pageIds[0], source: "manual", rawOutput: PAGE_CODE, actorId: a.id }));
    expect(await withUser(b, (tx) => listExamQuestions(tx, examId))).toEqual([]);
    expect((await withUser(b, (tx) => tx.query("SELECT * FROM page_extractions"))).rowCount).toBe(0);
    await expect(withUser(b, (tx) => saveExtraction(tx, { examId, pageId: pageIds[0], source: "manual", rawOutput: PAGE_CODE, actorId: b.id }))).rejects.toThrow(/Không tìm thấy/);
    expect(await withUser(b, (tx) => exportExamTrondethi(tx, examId))).toBeNull();
  });
});
