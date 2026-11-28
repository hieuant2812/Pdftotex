import { describe, expect, it } from "vitest";
import { parseSolveOutput, readAnswer, solvePrompt } from "@/lib/solve-prompt";
import { numberOf, sameAnswer, verdictFor } from "@/server/repos/solve";

describe("Đọc kết quả giải \\giai[...]", () => {
  const out = String.raw`Đây là kết quả:
` + "```latex\n" + String.raw`\giai[id=Q1,dapan=C,muc=VDC,dang=c6-b21-d239,kiemtra={loai=bpt; bpt=log(3,x)>1; bien=x; dapan=(3;+oo)}]{Ta có $x>3$, chọn C.}

\giai[id=Q2,dapan=Đ S Đ ?,muc=TH,dang={moi:Đếm số nguyên trong tập},kiemtra_a={loai=giatri; bt=log(2,4); dapan=2}]{a) Đúng}

\giai[id=Q3,dapan=?]{Thiếu hình.}

\giai{không có khóa}` + "\n```";
  const r = parseSolveOutput(out);
  it("đọc khóa, bỏ khối ``` và chuẩn hóa mức/dạng", () => {
    expect(r.items.map((i) => i.id)).toEqual(["Q1", "Q2", "Q3"]);
    expect(r.items[0]).toMatchObject({ level: "VD", dkey: "C6-B21-D239", checks: { "": "loai=bpt; bpt=log(3,x)>1; bien=x; dapan=(3;+oo)" } });
    expect(r.items[1]).toMatchObject({ newType: "Đếm số nguyên trong tập", checks: { a: "loai=giatri; bt=log(2,4); dapan=2" } });
    expect(r.issues.some((i) => i.message.includes("thiếu phần"))).toBe(true);
  });
  it("diễn giải đáp án theo loại câu; ? là chưa giải được", () => {
    expect(readAnswer(r.items[0], "TN").tn).toBe(2);
    expect(readAnswer(r.items[1], "DS").ds).toEqual([true, false, true, null]);
    expect(readAnswer(r.items[2], "TLN").tln).toBeNull();
    expect(readAnswer({ ...r.items[0], rawAnswer: "E" }, "TN").issues.at(-1)?.message).toMatch(/không phải A, B, C, D/);
  });
  it("lời nhắc có danh mục và câu hỏi, không có đáp án", () => {
    const p = solvePrompt({ grade: 11, questions: [{ id: "Q1", kind: "TN", latex: "\\cauTN[id=Q1]{a}{1}{2}{3}{4}" }], catalog: [{ dkey: "C6-B21-D239", name: "PT mũ" }] });
    expect(p).toContain("C6-B21-D239 | PT mũ");
    expect(p).toContain("% id=Q1");
  });
});

describe("Kết luận kiểm tra", () => {
  const item = (over: object) => ({ ...parseSolveOutput("\\giai[id=X,dapan=A]{}").items[0], ...over });
  const res = (status: "passed" | "failed" | "inconclusive", computed = "", spec = "loai=giatri; bt=1; dapan=1") => ({ id: "", status, computed, expected: "", message: "", spec });
  it("TN/TLN theo đặc tả chính", () => {
    expect(verdictFor(item({ checks: {} }), "TN", new Map()).status).toBe("inconclusive");
    expect(verdictFor(item({ checks: { "": "s" } }), "TN", new Map([["X#", res("passed")]])).status).toBe("passed");
    expect(verdictFor(item({ checks: { "": "s" } }), "TN", new Map([["X#", res("failed")]])).status).toBe("failed");
    // Đặc tả ghi dapan khác đáp án TLN: không tin kết quả kiểm tra.
    expect(verdictFor(item({ tln: "4", checks: { "": "x" } }), "TLN", new Map([["X#", res("passed", "", "loai=giatri; bt=log(2,32); dapan=5")]])).status).toBe("inconclusive");
  });
  it("DS: mệnh đề đúng ⇔ đặc tả khớp; dongnhat theo kết quả tính", () => {
    const checks = { a: "1", b: "2", c: "3", d: "4" };
    const m = new Map([
      ["X#a", res("passed")], ["X#b", res("failed")], ["X#c", res("passed")],
      ["X#d", res("failed", "đúng", "loai=dongnhat; vt=x; vp=x; dapan=sai")],
    ]);
    expect(verdictFor(item({ ds: [true, false, true, true], checks }), "DS", m).status).toBe("passed");
    expect(verdictFor(item({ ds: [true, true, true, true], checks }), "DS", m).status).toBe("failed");
    expect(verdictFor(item({ ds: [true, false, true, true], checks: { a: "1" } }), "DS", m)).toMatchObject({ status: "inconclusive", messages: ["SymPy xác nhận 1/4 ý"] });
  });
  it("so sánh đáp án số", () => {
    expect(numberOf("2,5")).toBe(2.5);
    expect(numberOf("$\\dfrac{-3}{4}$")).toBe(-0.75);
    expect(sameAnswer("0.5", "1/2")).toBe(true);
    expect(sameAnswer("5", "4")).toBe(false);
  });
});
