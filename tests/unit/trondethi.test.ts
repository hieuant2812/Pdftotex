import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hasErrors, isAnswerComplete, parseTrondethi, serializeQuestion, stripComments, toSerializeInput } from "@/lib/trondethi";

const bankFile = fs.readFileSync(path.join(import.meta.dirname, "../../docs/reference/latex/T10_D06_khoang_doan.tex"), "utf8");

describe("Đọc file ngân hàng trondethi của giáo viên", () => {
  const r = parseTrondethi(bankFile, "bank");
  it("đọc đủ 100 câu: 60 TN, 20 DS, 20 TLN", () => {
    expect(r.questions).toHaveLength(100);
    const count = (k: string) => r.questions.filter((q) => q.kind === k).length;
    expect([count("TN"), count("DS"), count("TLN")]).toEqual([60, 20, 20]);
  });
  it("bỏ qua lệnh nằm trong chú thích ở đầu file", () => {
    expect(r.questions[0].keys.id).toBe("T10-C1-B2-D06-NB-001");
  });
  it("không có lỗi cấu trúc; VDC chỉ là cảnh báo và được tính là VD", () => {
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(r.questions.filter(hasErrors).map((q) => q.keys.id)).toEqual([]);
    const vdc = r.questions.filter((q) => q.keys.muc === "VDC");
    expect(vdc).toHaveLength(10);
    expect(vdc.every((q) => q.level === "VD")).toBe(true);
  });
  it("TN: phương án đầu là đáp án đúng; DS: 4 ý có cờ; TLN: có đáp án", () => {
    expect(r.questions.every(isAnswerComplete)).toBe(true);
    const tn = r.questions.find((q) => q.kind === "TN")!;
    expect(tn.correctIndex).toBe(0);
    expect(tn.options[0]).toBe("$\\varnothing$.");
    const ds = r.questions.find((q) => q.keys.id === "T10-C1-B2-D06-NB-024")!;
    expect(ds.items.map((i) => i.value)).toEqual([false, false, false, false]);
  });
  it("sinh lại mã rồi đọc lại cho kết quả như cũ", () => {
    for (const q of r.questions) {
      const code = serializeQuestion(toSerializeInput(q), "bank")!;
      const again = parseTrondethi(code, "bank").questions[0];
      expect(again.kind).toBe(q.kind);
      expect(again.stem).toBe(q.stem);
      expect(again.options).toEqual(q.options);
      expect(again.items).toEqual(q.items);
      expect(again.answer).toBe(q.answer);
      expect(again.solution).toBe(q.solution);
      expect(again.keys.id).toBe(q.keys.id);
    }
  });
});

describe("Kiểm tra lỗi", () => {
  it("thiếu phương án", () => {
    const q = parseTrondethi("\\cauTN[muc=NB]{Đề}{A}{B}{C}", "bank").questions[0];
    expect(q.issues.some((i) => i.message.includes("4 phương án"))).toBe(true);
  });
  it("phương án trùng, muc sai, khóa lạ", () => {
    const q = parseTrondethi("\\cauTN[muc=XYZ,abc=1]{Đề}{$1$.}{$1$}{3}{4}", "bank").questions[0];
    const msgs = q.issues.map((i) => i.message).join("\n");
    expect(msgs).toMatch(/giống nhau/);
    expect(msgs).toMatch(/muc=XYZ/);
    expect(msgs).toMatch(/Khóa lạ "abc="/);
  });
  it("DS thiếu ý, cờ sai, lời giải mâu thuẫn", () => {
    const a = parseTrondethi("\\cauDS{Đề}{\\y{a}{d}\\y{b}{s}\\y{c}{x}}", "bank").questions[0];
    expect(a.issues.map((i) => i.message).join()).toMatch(/đúng 4 ý.*|Cờ "x"/);
    const b = parseTrondethi(
      "\\cauDS[loigiai={a) Đúng. b) Đúng. c) Sai. d) Sai.}]{Đề}{\\y{a}{d}\\y{b}{s}\\y{c}{s}\\y{d}{s}}",
      "bank",
    ).questions[0];
    expect(b.issues.some((i) => i.message.includes("Lời giải kết luận ĐĐSS"))).toBe(true);
  });
  it("ngoặc không đóng", () => {
    const q = parseTrondethi("\\cauTLN{Đề {chưa đóng}{5}", "bank").questions[0];
    expect(hasErrors(q)).toBe(true);
  });
  it("ID trùng trong cùng văn bản", () => {
    const r = parseTrondethi("\\cauTLN[id=X1,muc=NB]{a}{1}\n\\cauTLN[id=X1,muc=NB]{b}{2}", "bank");
    expect(r.issues.some((i) => i.message.includes("ID bị trùng"))).toBe(true);
  });
  it("chú thích: giữ \\% và số dòng", () => {
    expect(stripComments("a 50\\% b % bỏ\nc")).toBe("a 50\\% b \nc");
    const r = parseTrondethi("% \\cauTLN{x}{1}\n\n\\cauTLN{y}{2}", "bank");
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0].line).toBe(3);
  });
});

describe("Chế độ đọc đề (AI / chép-dán)", () => {
  const code = String.raw`
\cauTN[cau=1,muc=NB,hinh=co,dung=C]{Đồ thị sau là của hàm số nào?}{$y=\log_3(x+1)$.}{$y=\log_2x+1$.}{$y=\log_2(x+1)$.}{$y=\log_3x$.}
\cauTN[cau=2,muc=TH]{Tập nghiệm của $\log_3 81x>4$ là}{$(1;+\infty)$.}{$[1;+\infty)$.}{$(-\infty;1)$.}{$(-\infty;1]$.}
\cauDS[cau=1]{Cho hàm số $f(x)=2^x$.}{\y{$f(0)=1$}{d}\y{$f(1)=3$}{s}\y{Hàm số đồng biến}{?}\y{$f(-1)=\frac12$}{d}}
\cauTLN[cau=1,muc=VD]{Tính $\log_2 8$.}{?}`;
  const r = parseTrondethi(code, "extract");
  it("giữ thứ tự phương án và lấy đáp án từ dung=", () => {
    expect(r.questions[0].correctIndex).toBe(2);
    expect(r.questions[0].sourceNumber).toBe("1");
    expect(r.questions[0].hasFigure).toBe(true);
    expect(r.questions.every((q) => !hasErrors(q))).toBe(true);
  });
  it("thiếu dung= nghĩa là chưa biết đáp án, không đoán", () => {
    expect(r.questions[1].correctIndex).toBeNull();
    expect(isAnswerComplete(r.questions[1])).toBe(false);
    expect(r.questions[2].items[2].value).toBeNull();
    expect(r.questions[3].answer).toBeNull();
  });
  it("xuất kiểu ngân hàng: đáp án đúng lên đầu, bỏ khóa nội bộ; câu thiếu đáp án không xuất", () => {
    const out = serializeQuestion({ ...toSerializeInput(r.questions[0]), id: "Q1" }, "bank")!;
    expect(out).not.toMatch(/cau=|hinh=|dung=/);
    const back = parseTrondethi(out, "bank").questions[0];
    expect(back.options[0]).toBe("$y=\\log_2(x+1)$.");
    expect(back.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(serializeQuestion(toSerializeInput(r.questions[1]), "bank")).toBeNull();
    expect(serializeQuestion(toSerializeInput(r.questions[2]), "bank")).toBeNull();
    expect(serializeQuestion(toSerializeInput(r.questions[3]), "bank")).toBeNull();
  });
  it("xuất kiểu đọc đề giữ nguyên thông tin để sửa", () => {
    for (const q of r.questions) {
      const again = parseTrondethi(serializeQuestion(toSerializeInput(q), "extract")!, "extract").questions[0];
      expect(again.correctIndex).toBe(q.correctIndex);
      expect(again.items).toEqual(q.items);
      expect(again.answer).toBe(q.answer);
      expect(again.sourceNumber).toBe(q.sourceNumber);
    }
  });
});
