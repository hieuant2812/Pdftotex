import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDb, setupTestEnv } from "../helpers/db";

setupTestEnv();
const { withSystem, closePool } = await import("@/server/db");
const { registerUser } = await import("@/server/auth/service");
const { findSessionUser } = await import("@/server/auth/session");
const A = await import("@/server/math/assistant");
const { runAnalysis } = await import("@/server/math/check");

const opts = { allowRegistration: true, sessionDays: 30, ip: "127.0.0.1", userAgent: "vitest" };
async function teacher(email: string) {
  const s = await registerUser({ email, password: "MatKhau2026", fullName: "GV" }, opts);
  return (await withSystem((tx) => findSessionUser(tx, s.token)))!;
}

const TN = A.assistantInputSchema.parse({
  kind: "TN", grade: 11, stem: "Nghiệm của phương trình $10^{1-5x}=10^6$ là", options: ["$x=1$", "$x=-2$", "$x=-1$", "$x=2$"],
});

beforeEach(resetDb);
afterAll(closePool);

describe("AI Math Assistant (chép-dán, không cần khóa AI)", () => {
  it("sinh prompt có câu hỏi và danh mục dạng", async () => {
    const t = await teacher("a@x.vn");
    const p = await A.assistantPrompt(t, TN);
    expect(p).toContain("\\cauTN[id=Q1]");
    expect(p).toContain("10^{1-5x}");
    expect(p).toContain("\\giai[id=");
  });

  it("đáp án đúng: SymPy xác nhận, trả câu trondethi có phương án đúng đặt đầu", async () => {
    const out = String.raw`\giai[id=Q1,dapan=C,muc=TH,dang=C6-B21-D239,kiemtra={loai=nghiem; pt=10^(1-5*x)=1000000; bien=x; dapan=-1}]{Ta có $1-5x=6\Leftrightarrow x=-1$. Chọn C.}`;
    const r = await A.checkAssistantOutput(TN, out, "paste");
    expect(r.answer).toBe("C");
    expect(r.level).toBe("TH");
    expect(r.verdict.status).toBe("passed");
    expect(r.latex).toMatch(/^\\cauTN/);
    expect(r.latex!.indexOf("$x=-1$")).toBeLessThan(r.latex!.indexOf("$x=1$"));
  });

  it("đáp án sai: SymPy báo khác; không có đặc tả: chưa kiểm được; thiếu phương án: lỗi", async () => {
    const wrong = String.raw`\giai[id=Q1,dapan=A,muc=TH,kiemtra={loai=nghiem; pt=10^(1-5*x)=1000000; bien=x; dapan=1}]{Chọn A.}`;
    expect((await A.checkAssistantOutput(TN, wrong, "paste")).verdict.status).toBe("failed");
    const none = String.raw`\giai[id=Q1,dapan=C,muc=TH]{Chọn C.}`;
    expect((await A.checkAssistantOutput(TN, none, "paste")).verdict.status).toBe("inconclusive");
    await expect(A.checkAssistantOutput({ ...TN, options: ["1", "2"] }, none, "paste")).rejects.toThrow(/4 phương án/);
    await expect(A.checkAssistantOutput(TN, "xin chào", "paste")).rejects.toThrow(/giai/);
  });

  it("chưa cấu hình model thì báo dùng chép-dán, không giả kết quả", async () => {
    const t = await teacher("a@x.vn");
    await expect(A.solveWithAi(t, TN)).rejects.toThrow(/Chép prompt/);
  });
});

describe("Math Toolkit (SymPy)", () => {
  it("giải bất phương trình logarit, tích phân, giới hạn, từ chối tên lạ", async () => {
    const bpt = await runAnalysis<{ result: string; domain: string }>({ task: "toolkit", op: "solve", expr: "log(2,x-1)<3" });
    expect(bpt.ok && bpt.result.result).toBe("S = (1; 9)");
    const tp = await runAnalysis<{ result: string }>({ task: "toolkit", op: "integrate", expr: "x^2", a: "0", b: "3" });
    expect(tp.ok && tp.result.result).toBe("9");
    const gh = await runAnalysis<{ result: string }>({ task: "toolkit", op: "limit", expr: "(x^2-1)/(x-1)", at: "1" });
    expect(gh.ok && gh.result.result).toBe("2");
    const bad = await runAnalysis({ task: "toolkit", op: "evaluate", expr: "__import__('os')" });
    expect(bad.ok).toBe(false);
  });
});
