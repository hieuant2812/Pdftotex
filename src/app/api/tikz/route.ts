import { z } from "zod";
import { FIGURE_KIND_OF } from "@/lib/tikz/figure";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { TikzError, createDiagram, diagramInputSchema, listDiagrams } from "@/server/repos/tikz";
import { limiter } from "@/server/security/rate-limit";
import { checkFigure } from "@/server/tikz/build";

export const runtime = "nodejs";

export const GET = route(async (req) => {
  const user = await requireUser();
  const url = new URL(req.url);
  const questionId = z.string().uuid().nullable().parse(url.searchParams.get("questionId"));
  const examId = z.string().uuid().nullable().parse(url.searchParams.get("examId"));
  return json({ diagrams: await withUser(user, (tx) => listDiagrams(tx, { questionId, examId })) });
});

/** Lưu hình mới: biên dịch thật + kiểm tra trước khi lưu; trạng thái chờ giáo viên duyệt. */
export const POST = route(async (req) => {
  const user = await requireUser();
  if (limiter("tikz-compile", 60, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều lần biên dịch, thử lại sau ít phút.", "rate_limited");
  const input = diagramInputSchema.parse(await req.json());
  const check = await checkFigure(input.tikz, input.spec ?? null);
  const kind = input.spec ? (input.spec.type === "geometry" && (input.spec.model as { kind?: string }).kind === "plane" ? "plane_geometry" : FIGURE_KIND_OF[input.spec.type]) : "math_illustration";
  try {
    const d = await withUser(user, (tx) => createDiagram(tx, user, input, kind, check));
    return json(d, { status: 201 });
  } catch (e) {
    if (e instanceof TikzError) throw new HttpError(e.status, e.message, "tikz");
    throw e;
  }
});
