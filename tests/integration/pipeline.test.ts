import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { adminQuery, resetDb, setupTestEnv } from "../helpers/db";
import { makePdf, makeTextImage } from "../helpers/fixtures";

setupTestEnv();

// Import sau khi đặt biến môi trường.
const { withUser, withSystem, closePool } = await import("@/server/db");
const { registerUser, loginUser } = await import("@/server/auth/service");
const { findSessionUser } = await import("@/server/auth/session");
const { createExamWithFiles, getExam, getExamPages, listExams, softDeleteExam, updatePage } = await import("@/server/repos/exams");
const { createRegion, listRegions } = await import("@/server/repos/regions");
const { processNext } = await import("@/server/jobs/worker");
const { claimJob, recoverStaleJobs, requestCancel, retryJob } = await import("@/server/jobs/queue");
const { dashboardStats } = await import("@/server/repos/stats");
const { createProviderConfig, listProviderConfigs, saveRoute, listRoutes } = await import("@/server/repos/ai-settings");
const { storage } = await import("@/server/storage");

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
const meta = { title: "Đề thử nghiệm", subject: "Toán", grade: 12, schoolLevel: "THPT" as const, examType: null, schoolName: null, authorName: null, notes: null };

async function newTeacher(email: string) {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV " + email }, opts);
  const user = await withSystem((tx) => findSessionUser(tx, s.token));
  return user!;
}

async function drain(max = 20) {
  let n = 0;
  while (n < max && (await processNext("test-worker"))) n++;
  return n;
}

beforeAll(async () => {
  const rows = await adminQuery<{ rolsuper: boolean; rolbypassrls: boolean }>(
    "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'mathexam_app'",
  );
  expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
});
beforeEach(resetDb);
afterAll(closePool);

describe("Xác thực", () => {
  it("người đăng ký đầu tiên là admin, người sau là giáo viên; email không trùng", async () => {
    const a = await registerUser({ email: "a@truong.edu.vn", password: "MatKhau2026", fullName: "Thầy A" }, opts);
    const b = await registerUser({ email: "B@truong.edu.vn", password: "MatKhau2026", fullName: "Cô B" }, opts);
    expect(a.role).toBe("admin");
    expect(b.role).toBe("teacher");
    await expect(registerUser({ email: "b@truong.edu.vn", password: "MatKhau2026", fullName: "X" }, opts)).rejects.toThrow(/đã được đăng ký/);
  });

  it("đóng đăng ký thì chỉ người đầu tiên tạo được tài khoản", async () => {
    await registerUser({ email: "a@x.vn", password: "MatKhau2026", fullName: "A" }, { ...opts, allowRegistration: false });
    await expect(registerUser({ email: "b@x.vn", password: "MatKhau2026", fullName: "B" }, { ...opts, allowRegistration: false })).rejects.toThrow(/tắt đăng ký/);
  });

  it("đăng nhập đúng tạo phiên; sai mật khẩu bị từ chối và ghi nhật ký", async () => {
    await registerUser({ email: "a@x.vn", password: "MatKhau2026", fullName: "A" }, opts);
    const s = await loginUser({ email: "a@x.vn", password: "MatKhau2026" }, opts);
    expect((await withSystem((tx) => findSessionUser(tx, s.token)))?.email).toBe("a@x.vn");
    await expect(loginUser({ email: "a@x.vn", password: "sai-mat-khau1" }, opts)).rejects.toThrow(/không đúng/);
    await expect(loginUser({ email: "khong@co.vn", password: "MatKhau2026" }, opts)).rejects.toThrow(/không đúng/);
    const logs = await adminQuery("SELECT action FROM audit_logs WHERE action = 'auth.login_failed'");
    expect(logs).toHaveLength(1);
  });

  it("phiên hết hạn hoặc bị thu hồi không còn hiệu lực", async () => {
    const s = await registerUser({ email: "a@x.vn", password: "MatKhau2026", fullName: "A" }, opts);
    await adminQuery("UPDATE sessions SET expires_at = now() - interval '1 minute'");
    expect(await withSystem((tx) => findSessionUser(tx, s.token))).toBeNull();
    expect(await withSystem((tx) => findSessionUser(tx, "token-khong-ton-tai"))).toBeNull();
  });
});

describe("Upload → tách trang → lưu trữ", () => {
  it("PDF 3 trang được tách thành 3 trang ảnh có thumbnail và chỉ số chất lượng", async () => {
    const t = await newTeacher("gv@x.vn");
    const pdf = await makePdf(3);
    const { examId, jobId } = await withUser(t, (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: pdf }], null));
    expect((await withUser(t, (tx) => getExam(tx, examId)))?.status).toBe("uploaded");

    expect(await drain()).toBe(1);
    const exam = await withUser(t, (tx) => getExam(tx, examId));
    expect(exam?.status).toBe("pages_ready");
    expect(exam?.page_count).toBe(3);
    const pages = await withUser(t, (tx) => getExamPages(tx, examId));
    expect(pages.map((p) => p.page_number)).toEqual([1, 2, 3]);
    expect(pages[0].render_dpi).toBe(100);
    expect(pages[0].quality).toHaveProperty("blurScore");
    const keys = await adminQuery<{ image_key: string; thumb_key: string }>("SELECT image_key, thumb_key FROM exam_pages WHERE exam_id = $1", [examId]);
    for (const k of keys) {
      expect(await storage().exists(k.image_key)).toBe(true);
      expect(await storage().exists(k.thumb_key)).toBe(true);
    }
    const job = await adminQuery<{ status: string; progress: number }>("SELECT status, progress FROM ai_jobs WHERE id = $1", [jobId]);
    expect(job[0]).toEqual({ status: "succeeded", progress: 1 });
    // File gốc không nằm trong DB
    const cols = await adminQuery("SELECT column_name FROM information_schema.columns WHERE table_name = 'exam_files' AND data_type = 'bytea'");
    expect(cols).toHaveLength(0);
  });

  it("nhiều ảnh chụp gộp thành một đề theo đúng thứ tự; ảnh nghiêng được cảnh báo", async () => {
    const t = await newTeacher("gv@x.vn");
    const a = await makeTextImage();
    const b = await makeTextImage({ rotate: 4 });
    const { examId } = await withUser(t, (tx) =>
      createExamWithFiles(tx, t, meta, [{ filename: "p1.png", mime: "image/png", data: a }, { filename: "p2.png", mime: "image/png", data: b }], null),
    );
    await drain();
    const pages = await withUser(t, (tx) => getExamPages(tx, examId));
    expect(pages).toHaveLength(2);
    expect(pages[0].quality.isSkewed).toBe(false);
    expect(pages[1].quality.isSkewed).toBe(true);
    const reports = await adminQuery<{ message: string; checker_kind: string }>("SELECT message, checker_kind FROM validation_reports");
    expect(reports.some((r) => r.message.includes("nghiêng") && r.checker_kind === "tool_check")).toBe(true);
  });

  it("job bị gián đoạn chạy lại chỉ xử lý trang còn thiếu (idempotent, không trùng trang)", async () => {
    const t = await newTeacher("gv@x.vn");
    const { examId, jobId } = await withUser(t, async (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: await makePdf(3) }], null));
    await drain();
    // Giả lập mất trang 3 do worker chết giữa chừng rồi chạy lại.
    await adminQuery("DELETE FROM exam_pages WHERE exam_id = $1 AND page_number = 3", [examId]);
    const firstIds = (await adminQuery<{ id: string }>("SELECT id FROM exam_pages WHERE exam_id = $1 ORDER BY page_number", [examId])).map((r) => r.id);
    await adminQuery("UPDATE ai_jobs SET status = 'failed' WHERE id = $1", [jobId]);
    expect(await withUser(t, (tx) => retryJob(tx, jobId))).toBe(true);
    await drain();
    const after = await adminQuery<{ id: string; page_number: number }>("SELECT id, page_number FROM exam_pages WHERE exam_id = $1 ORDER BY page_number", [examId]);
    expect(after.map((r) => r.page_number)).toEqual([1, 2, 3]);
    expect(after.slice(0, 2).map((r) => r.id)).toEqual(firstIds);
  });

  it("PDF hỏng: lỗi vĩnh viễn, không thử lại vô ích, đề chuyển trạng thái lỗi", async () => {
    const t = await newTeacher("gv@x.vn");
    const bad = Buffer.from("%PDF-1.4\n" + "x".repeat(500));
    const { examId } = await withUser(t, (tx) => createExamWithFiles(tx, t, meta, [{ filename: "hong.pdf", mime: "application/pdf", data: bad }], null));
    await drain();
    const exam = await withUser(t, (tx) => getExam(tx, examId));
    expect(exam?.status).toBe("failed");
    const job = await adminQuery<{ status: string; attempts: number }>("SELECT status, attempts FROM ai_jobs WHERE exam_id = $1", [examId]);
    expect(job[0]).toEqual({ status: "failed", attempts: 1 });
  });

  it("vượt giới hạn số trang thì từ chối", async () => {
    const t = await newTeacher("gv@x.vn");
    const { examId } = await withUser(t, async (tx) => createExamWithFiles(tx, t, meta, [{ filename: "dai.pdf", mime: "application/pdf", data: await makePdf(12) }], null));
    await drain();
    expect((await withUser(t, (tx) => getExam(tx, examId)))?.status_message).toMatch(/vượt giới hạn 10 trang/);
  });
});

describe("Hàng đợi job bền vững", () => {
  it("job bị kẹt (worker chết) được trả lại hàng đợi; hủy job đang chờ", async () => {
    const t = await newTeacher("gv@x.vn");
    const { jobId } = await withUser(t, async (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: await makePdf(1) }], null));
    const claimed = await claimJob("worker-chet", ["document.ingest"]);
    expect(claimed?.id).toBe(jobId);
    expect(await claimJob("worker-khac", ["document.ingest"])).toBeNull(); // không lấy trùng
    await adminQuery("UPDATE ai_jobs SET locked_at = now() - interval '1 hour' WHERE id = $1", [jobId]);
    expect(await recoverStaleJobs(600)).toBe(1);
    expect((await adminQuery<{ status: string }>("SELECT status FROM ai_jobs WHERE id = $1", [jobId]))[0].status).toBe("queued");
    expect(await withUser(t, (tx) => requestCancel(tx, jobId))).toBe(true);
    expect((await adminQuery<{ status: string }>("SELECT status FROM ai_jobs WHERE id = $1", [jobId]))[0].status).toBe("cancelled");
    expect(await drain()).toBe(0);
  });
});

describe("Phân quyền dữ liệu (RLS)", () => {
  it("giáo viên B không đọc, sửa, xóa được đề của giáo viên A", async () => {
    const a = await newTeacher("a@x.vn");
    const b = await newTeacher("b@x.vn");
    const { examId } = await withUser(a, async (tx) => createExamWithFiles(tx, a, meta, [{ filename: "de.pdf", mime: "application/pdf", data: await makePdf(1) }], null));
    await drain();
    expect((await withUser(b, (tx) => listExams(tx))).total).toBe(0);
    expect(await withUser(b, (tx) => getExam(tx, examId))).toBeNull();
    expect(await withUser(b, (tx) => getExamPages(tx, examId))).toHaveLength(0);
    expect(await withUser(b, (tx) => softDeleteExam(tx, b, examId, null))).toBe(false);
    const pageId = (await adminQuery<{ id: string }>("SELECT id FROM exam_pages WHERE exam_id = $1", [examId]))[0].id;
    expect(await withUser(b, (tx) => updatePage(tx, b, examId, pageId, { rotation: 90 }))).toBeNull();
    // B không thể chèn dữ liệu mang owner_id của A
    await expect(withUser(b, (tx) => tx.query("INSERT INTO exams (owner_id, title) VALUES ($1, 'x')", [a.id]))).rejects.toThrow(/row-level security/);
    // Admin cũng không tự động đọc đề của giáo viên
    const admin = await withSystem(async (tx) => (await tx.query<{ id: string; role: "admin" }>("SELECT id, role FROM users WHERE role = 'admin'")).rows[0]);
    expect(admin.id).toBe(a.id);
    expect((await withUser({ id: b.id, role: "admin" }, (tx) => listExams(tx))).total).toBe(0);
    // A vẫn thấy đề của mình
    expect((await withUser(a, (tx) => listExams(tx))).total).toBe(1);
  });

  it("không có ngữ cảnh người dùng thì không thấy gì", async () => {
    const a = await newTeacher("a@x.vn");
    await withUser(a, async (tx) => createExamWithFiles(tx, a, meta, [{ filename: "de.pdf", mime: "application/pdf", data: await makePdf(1) }], null));
    const { pool } = await import("@/server/db");
    const r = await pool().query("SELECT count(*)::int AS n FROM exams");
    expect(r.rows[0].n).toBe(0);
  });
});

describe("Trang, vùng đánh dấu, Dashboard", () => {
  it("xoay trang, bỏ chọn trang, đánh dấu vùng câu hỏi/hình vẽ và thống kê", async () => {
    const t = await newTeacher("gv@x.vn");
    const { examId } = await withUser(t, async (tx) => createExamWithFiles(tx, t, meta, [{ filename: "de.pdf", mime: "application/pdf", data: await makePdf(2) }], null));
    await drain();
    const pages = await withUser(t, (tx) => getExamPages(tx, examId));
    const p = await withUser(t, (tx) => updatePage(tx, t, examId, pages[1].id, { rotation: 90, isSelected: false }));
    expect(p).toMatchObject({ rotation: 90, is_selected: false });
    const q = await withUser(t, (tx) => createRegion(tx, t, examId, { pageId: pages[0].id, regionType: "question", label: "Câu 1", bbox: { x: 0.1, y: 0.1, w: 0.8, h: 0.2 } }));
    const f = await withUser(t, (tx) => createRegion(tx, t, examId, { pageId: pages[0].id, regionType: "figure", figureKind: "solid_geometry", bbox: { x: 0.5, y: 0.6, w: 0.3, h: 0.3 } }));
    expect(q && f).toBeTruthy();
    const regions = await withUser(t, (tx) => listRegions(tx, examId));
    expect(regions.map((r) => r.region_type)).toEqual(["question", "figure"]);
    expect(regions[1].figure_kind).toBe("solid_geometry");

    const stats = await withUser(t, (tx) => dashboardStats(tx));
    expect(stats).toMatchObject({ exams: 1, pages: 2, questions: 0, byDifficulty: { NB: 0, TH: 0, VD: 0 } });
    expect(stats.byMonth).toHaveLength(12);
    expect(stats.byMonth.at(-1)?.exams).toBe(1);
    expect(stats.byGrade.find((g) => g.grade === 12)?.exams).toBe(1);
  });
});

describe("Khung mức độ và danh mục dạng toán", () => {
  it("đã nạp 686 dạng toán lớp 10–12 và khung 3 mức NB/TH/VD", async () => {
    const t = await newTeacher("gv@x.vn");
    const rows = await withUser(t, async (tx) => (await tx.query<{ grade: number; n: number }>("SELECT grade, count(*)::int AS n FROM math_problem_types GROUP BY grade ORDER BY grade")).rows);
    expect(rows).toEqual([{ grade: 10, n: 264 }, { grade: 11, n: 243 }, { grade: 12, n: 179 }]);
    const levels = await withUser(t, async (tx) => (await tx.query<{ code: string }>("SELECT code FROM cognitive_levels WHERE framework = 'gdpt2018' ORDER BY sort_order")).rows);
    expect(levels.map((l) => l.code)).toEqual(["NB", "TH", "VD"]);
    const m = await withUser(t, async (tx) => (await tx.query("SELECT ratios FROM matrix_templates WHERE owner_id IS NULL")).rows);
    expect(m[0].ratios).toEqual({ NB: 40, TH: 30, VD: 30 });
  });

  it("câu hỏi khung GDPT 2018 không được gán VDC; khung cũ thì được", async () => {
    const t = await newTeacher("gv@x.vn");
    const insert = (fw: string) =>
      withUser(t, (tx) => tx.query(
        `INSERT INTO questions (public_id, owner_id, question_type, difficulty, level_framework) VALUES ($1, $2, 'multiple_choice', 'VDC', $3)`,
        [`MATH-THPT-12-2026-TOAN-${fw === "legacy" ? "AAAAAA" : "BBBBBB"}`, t.id, fw],
      ));
    await expect(insert("gdpt2018")).rejects.toThrow(/questions_level_in_framework/);
    await expect(insert("legacy")).resolves.toBeTruthy();
    expect((await withUser(t, (tx) => dashboardStats(tx)))).toMatchObject({ byDifficulty: { VD: 1 }, legacyVdc: 1 });
  });
});

describe("AI Provider Manager", () => {
  it("API key được lưu mã hóa, không trả về; route theo tác vụ có fallback", async () => {
    const t = await newTeacher("gv@x.vn");
    const id = await withUser(t, (tx) => createProviderConfig(tx, t, { name: "Claude", provider: "anthropic", apiKey: "sk-ant-test-0000-ABCD", baseUrl: null }));
    const list = await withUser(t, (tx) => listProviderConfigs(tx));
    expect(JSON.stringify(list)).not.toContain("sk-ant-test");
    expect(list[0].api_key_last4).toBe("ABCD");
    const raw = await adminQuery<{ api_key_encrypted: string }>("SELECT api_key_encrypted FROM ai_provider_configs");
    expect(raw[0].api_key_encrypted).not.toContain("sk-ant");
    const base = { task: "ocr", providerConfigId: id, temperature: 0, maxTokens: 4096, timeoutSeconds: 120, maxRetries: 2, inputCostPerMTok: 0, outputCostPerMTok: 0 };
    await withUser(t, (tx) => saveRoute(tx, t, { ...base, priority: 0, model: "claude-opus-5-5" }));
    await withUser(t, (tx) => saveRoute(tx, t, { ...base, priority: 1, model: "claude-sonnet-5-5" }));
    const routes = await withUser(t, (tx) => listRoutes(tx));
    expect(routes.map((r: { model: string }) => r.model)).toEqual(["claude-opus-5-5", "claude-sonnet-5-5"]);
    const fb = await adminQuery<{ priority: number; fallback_route_id: string | null; id: string }>("SELECT id, priority, fallback_route_id FROM ai_task_routes ORDER BY priority");
    expect(fb[0].fallback_route_id).toBe(fb[1].id);
    expect(fb[1].fallback_route_id).toBeNull();
  });
});
