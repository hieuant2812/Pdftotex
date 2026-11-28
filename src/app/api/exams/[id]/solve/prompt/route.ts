import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { getExam } from "@/server/repos/exams";
import { buildSolvePrompts, loadCatalog, loadSolveTargets } from "@/server/repos/solve";

type Ctx = { params: Promise<{ id: string }> };

/** Chế độ chép-dán: lời nhắc giải cho các câu chưa giải, chia nhóm để vừa một lần chat. */
export const GET = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "1";
  const size = z.coerce.number().int().min(1).max(40).catch(15).parse(url.searchParams.get("size") ?? 15);
  const ids = url.searchParams.get("ids")?.split(",").filter(Boolean) ?? null;
  const res = await withUser(user, async (tx) => {
    const exam = await getExam(tx, examId);
    if (!exam) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
    const targets = await loadSolveTargets(tx, examId, { force, questionIds: ids ? z.array(z.string().uuid()).parse(ids) : null });
    const catalog = await loadCatalog(tx, user.id, exam.grade ?? null);
    return { questions: targets.length, batches: buildSolvePrompts(targets, catalog, exam.grade ?? null, size) };
  });
  return json(res);
});
