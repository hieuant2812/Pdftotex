/**
 * Khối tròn xoay (nón, trụ, nón cụt, cầu) theo cách vẽ trong SGK: đáy là elip (phép chiếu xiên, tỉ số co k),
 * nửa elip phía sau nét đứt, nửa phía trước nét liền; với hình nón, đường sinh biên tiếp xúc ĐÚNG với elip đáy
 * (tính điểm tiếp xúc), nên ranh giới thấy/khuất trên đáy nằm tại hai điểm tiếp xúc chứ không phải hai đầu trục lớn.
 */
import { z } from "zod";

export const revolutionSchema = z.object({
  solid: z.enum(["cone", "cylinder", "frustum", "sphere"]),
  r: z.number().positive().max(10),
  /** Chiều cao (không dùng với cầu). */
  h: z.number().positive().max(15).optional(),
  /** Bán kính đáy trên của nón cụt. */
  r2: z.number().positive().max(10).optional(),
  /** Tỉ số co của elip (0.2–0.5). */
  k: z.number().min(0.15).max(0.6).default(0.3),
  labels: z.object({
    center: z.string().max(4).default("O"),
    top: z.string().max(4).default("S"),
    edge: z.string().max(4).default("A"),
  }).default({ center: "O", top: "S", edge: "A" }),
  showHeight: z.boolean().default(true),
  showRadius: z.boolean().default(true),
  /** Ghi độ dài: h, r, l (đường sinh). */
  marks: z.object({ h: z.string().max(20).optional(), r: z.string().max(20).optional(), l: z.string().max(20).optional() }).default({}),
});
export type RevolutionSpec = z.infer<typeof revolutionSchema>;

export interface RevolutionResult {
  ok: boolean;
  tikz: string;
  issues: string[];
  /** Điểm tiếp xúc của đường sinh biên với elip đáy (nón), dùng để kiểm tra. */
  tangency?: { x: number; y: number }[];
}

const f = (x: number) => {
  const v = Math.round(x * 1000) / 1000;
  return Object.is(v, -0) ? "0" : String(v);
};
const deg = (rad: number) => (rad * 180) / Math.PI;

/** Cung elip tâm (cx, cy), bán trục a, b, từ góc t1 đến t2 (độ, chiều dương). */
const arc = (cx: number, cy: number, a: number, b: number, t1: number, t2: number, style: string) =>
  `\\draw[${style}] (${f(cx + a * Math.cos((t1 * Math.PI) / 180))},${f(cy + b * Math.sin((t1 * Math.PI) / 180))}) arc[start angle=${f(t1)}, end angle=${f(t2)}, x radius=${f(a)}, y radius=${f(b)}];`;

const label = (name: string, x: number, y: number, pos: string) => (name ? `\\fill (${f(x)},${f(y)}) circle (1.2pt) node[${pos}] {$${name}$};` : "");

export function revolutionToTikz(input: RevolutionSpec): RevolutionResult {
  const s = revolutionSchema.parse(input);
  const { r, k } = s;
  const b = k * r;
  const L = s.labels;
  const issues: string[] = [];
  const lines: string[] = ["\\begin{tikzpicture}[line join=round, line cap=round, thick, font=\\small]"];
  const dashed = "dashed, thin";

  if (s.solid === "sphere") {
    lines.push(`\\draw (0,0) circle (${f(r)});`);
    lines.push(arc(0, 0, r, b, 180, 360, ""));
    lines.push(arc(0, 0, r, b, 0, 180, dashed));
    lines.push(label(L.center, 0, 0, "below left"));
    if (s.showRadius) {
      lines.push(`\\draw[${dashed}] (0,0) -- (${f(r)},0)${s.marks.r ? ` node[midway, above] {$${s.marks.r}$}` : ""};`);
      lines.push(label(L.edge, r, 0, "right"));
    }
    lines.push("\\end{tikzpicture}");
    return { ok: true, tikz: lines.filter(Boolean).join("\n"), issues };
  }

  const h = s.h ?? 0;
  if (!h) return { ok: false, tikz: "", issues: ["Chưa nhập chiều cao h"] };

  if (s.solid === "cone") {
    // Tiếp tuyến từ S(0,h) tới elip x²/r² + y²/b² = 1: điểm tiếp xúc có y0 = b²/h.
    if (h <= b * 1.05) return { ok: false, tikz: "", issues: [`Chiều cao h = ${h} quá nhỏ so với elip đáy (cần h > ${f(b)}): đỉnh nằm trong elip, không vẽ được đường sinh biên`] };
    const y0 = (b * b) / h;
    const x0 = r * Math.sqrt(1 - (y0 * y0) / (b * b));
    const t = deg(Math.asin(y0 / b));
    lines.push(`\\draw (${f(-x0)},${f(y0)}) -- (0,${f(h)}) -- (${f(x0)},${f(y0)});`);
    lines.push(arc(0, 0, r, b, 180 - t, 360 + t, ""));
    lines.push(arc(0, 0, r, b, t, 180 - t, dashed));
    lines.push(label(L.top, 0, h, "above"));
    lines.push(label(L.center, 0, 0, "below"));
    if (s.showHeight) lines.push(`\\draw[${dashed}] (0,0) -- (0,${f(h)})${s.marks.h ? ` node[midway, left] {$${s.marks.h}$}` : ""};`);
    if (s.showRadius) {
      lines.push(`\\draw[${dashed}] (0,0) -- (${f(r)},0)${s.marks.r ? ` node[midway, below] {$${s.marks.r}$}` : ""};`);
      lines.push(label(L.edge, r, 0, "right"));
      if (s.marks.l) lines.push(`\\draw (0,${f(h)}) -- (${f(r)},0) node[midway, right] {$${s.marks.l}$};`);
    }
    lines.push("\\end{tikzpicture}");
    return { ok: true, tikz: lines.filter(Boolean).join("\n"), issues, tangency: [{ x: -x0, y: y0 }, { x: x0, y: y0 }] };
  }

  const r2 = s.solid === "cylinder" ? r : s.r2 ?? r / 2;
  if (s.solid === "frustum" && Math.abs(r2 - r) < 1e-9) issues.push("Nón cụt có hai bán kính bằng nhau: đó là hình trụ");
  const b2 = k * r2;
  // Đường sinh biên giữa hai elip (gần đúng bằng nối hai đầu trục lớn, như SGK).
  lines.push(`\\draw (${f(-r)},0) -- (${f(-r2)},${f(h)});`);
  lines.push(`\\draw (${f(r)},0) -- (${f(r2)},${f(h)});`);
  lines.push(`\\draw (0,${f(h)}) ellipse[x radius=${f(r2)}, y radius=${f(b2)}];`);
  lines.push(arc(0, 0, r, b, 180, 360, ""));
  lines.push(arc(0, 0, r, b, 0, 180, dashed));
  lines.push(label(L.center, 0, 0, "below"));
  lines.push(label(L.top, 0, h, "above"));
  if (s.showHeight) lines.push(`\\draw[${dashed}] (0,0) -- (0,${f(h)})${s.marks.h ? ` node[midway, left] {$${s.marks.h}$}` : ""};`);
  if (s.showRadius) {
    lines.push(`\\draw[${dashed}] (0,0) -- (${f(r)},0)${s.marks.r ? ` node[midway, below] {$${s.marks.r}$}` : ""};`);
    lines.push(label(L.edge, r, 0, "right"));
  }
  lines.push("\\end{tikzpicture}");
  return { ok: true, tikz: lines.filter(Boolean).join("\n"), issues };
}
