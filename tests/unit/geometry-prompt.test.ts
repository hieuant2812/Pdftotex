import { describe, expect, it } from "vitest";
import { computeGeometry, type GeometrySpec } from "@/lib/tikz/geometry";
import { extractGeometryJson, geometryPrompt } from "@/lib/tikz/geometry-prompt";

describe("mô hình hình học từ AI (chép-dán)", () => {
  it("prompt chứa đề; đọc JSON trong khối ```json; máy tính nét thấy/khuất", () => {
    expect(geometryPrompt("Cho hình chóp S.ABCD")).toContain("Cho hình chóp S.ABCD");
    const answer = 'Đây là mô hình:\n```json\n{"kind":"solid","points":{"A":[0,0,0],"B":[3,0,0],"C":[3,3,0],"D":[0,3,0],"S":[0,0,4]},"faces":[["A","B","C","D"],["S","A","B"],["S","B","C"],["S","C","D"],["S","D","A"]],"segments":[{"from":"S","to":"C","style":"aux"}]}\n```';
    const r = extractGeometryJson(answer);
    expect(r.ok).toBe(true);
    const g = computeGeometry((r as { model: unknown }).model as GeometrySpec);
    expect(g.ok).toBe(true);
    expect(g.tikz).toContain("\\begin{tikzpicture}");
    // Có ít nhất một cạnh khuất (nét đứt) ở hình chóp
    expect(g.edges.some((e) => e.visible === false || e.visible === "mixed")).toBe(true);
  });

  it("báo lỗi rõ khi JSON sai hoặc thiếu khóa", () => {
    expect(extractGeometryJson("không có gì")).toEqual({ ok: false, message: "Không thấy JSON trong câu trả lời" });
    expect(extractGeometryJson('{"points":{}}')).toMatchObject({ ok: false });
    expect(extractGeometryJson("{ sai }")).toMatchObject({ ok: false });
  });
});
