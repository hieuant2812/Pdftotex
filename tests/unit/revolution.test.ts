import { describe, expect, it } from "vitest";
import { revolutionSchema, revolutionToTikz } from "@/lib/tikz/revolution";

const spec = (o: Record<string, unknown>) => revolutionSchema.parse(o);

describe("khối tròn xoay", () => {
  it("hình nón: đường sinh biên tiếp xúc đúng elip đáy, cung sau nét đứt", () => {
    const r = revolutionToTikz(spec({ solid: "cone", r: 2, h: 4, marks: { h: "h", r: "r" } }));
    expect(r.ok).toBe(true);
    const [p, q] = r.tangency!;
    const a = 2, b = 0.6, h = 4;
    // Điểm nằm trên elip
    expect((p.x / a) ** 2 + (p.y / b) ** 2).toBeCloseTo(1, 9);
    // Tiếp tuyến tại P: x·px/a² + y·py/b² = 1 đi qua đỉnh S(0, h)
    expect((h * p.y) / (b * b)).toBeCloseTo(1, 9);
    expect(q.x).toBeCloseTo(-p.x, 12);
    expect(r.tikz).toMatch(/\\draw\[dashed, thin\] \([^)]*\) arc/);
    expect(r.tikz).toContain("node[above] {$S$}");
    expect(r.tikz).toContain("{$h$}");
  });

  it("hình trụ, nón cụt, mặt cầu; từ chối hình nón quá dẹt", () => {
    for (const solid of ["cylinder", "frustum", "sphere"]) {
      const r = revolutionToTikz(spec({ solid, r: 2, h: 3, r2: 1 }));
      expect(r.ok).toBe(true);
      expect(r.tikz.startsWith("\\begin{tikzpicture}")).toBe(true);
      expect((r.tikz.match(/dashed/g) ?? []).length).toBeGreaterThanOrEqual(1);
    }
    const flat = revolutionToTikz(spec({ solid: "cone", r: 3, h: 0.5 }));
    expect(flat.ok).toBe(false);
    expect(flat.issues[0]).toMatch(/quá nhỏ/);
    expect(revolutionToTikz(spec({ solid: "frustum", r: 2, r2: 2, h: 3 })).issues[0]).toMatch(/hình trụ/);
  });
});
