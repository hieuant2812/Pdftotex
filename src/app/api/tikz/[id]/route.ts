import { z } from "zod";
import { FIGURE_KIND_OF } from "@/lib/tikz/figure";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { TikzError, deleteDiagram, diagramInputSchema, getDiagram, updateDiagram } from "@/server/repos/tikz";
import { limiter } from "@/server/security/rate-limit";
import { checkFigure } from "@/server/tikz/build";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };
const patchSchema = diagramInputSchema.extend({ origin: z.enum(["teacher_edit", "restore", "engine"]).optional() });

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const d = await withUser(user, (tx) => getDiagram(tx, id));
  if (!d) throw new HttpError(404, "Không tìm thấy hình.", "not_found");
  return json(d);
});

/** Sửa hình: biên dịch + kiểm tra lại, tạo phiên bản mới, hình đã duyệt phải duyệt lại. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  if (limiter("tikz-compile", 60, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều lần biên dịch, thử lại sau ít phút.", "rate_limited");
  const input = patchSchema.parse(await req.json());
  const check = await checkFigure(input.tikz, input.spec ?? null);
  const kind = input.spec ? (input.spec.type === "geometry" && (input.spec.model as { kind?: string }).kind === "plane" ? "plane_geometry" : FIGURE_KIND_OF[input.spec.type]) : "math_illustration";
  try {
    return json(await withUser(user, (tx) => updateDiagram(tx, user, id, input, kind, check, input.origin ?? "teacher_edit")));
  } catch (e) {
    if (e instanceof TikzError) throw new HttpError(e.status, e.message, "tikz");
    throw e;
  }
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const ok = await withUser(user, (tx) => deleteDiagram(tx, user, id));
  if (!ok) throw new HttpError(404, "Không tìm thấy hình.", "not_found");
  return json({ ok: true });
});
