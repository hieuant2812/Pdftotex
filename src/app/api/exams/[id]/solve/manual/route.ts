import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import { writeAudit } from "@/server/repos/audit";
import { getExam } from "@/server/repos/exams";
import { applySolveOutput, prepareSolve } from "@/server/repos/solve";
import { limiter } from "@/server/security/rate-limit";

type Ctx = { params: Promise<{ id: string }> };
const body = z.object({ rawOutput: z.string().trim().min(1, "Chưa dán kết quả.").max(300_000) });

/** Chế độ chép-dán: giáo viên dán kết quả giải từ chat AI miễn phí; vẫn qua kiểm tra SymPy như đường tự động. */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const examId = z.string().uuid().parse((await ctx.params).id);
  const input = body.parse(await req.json());
  if (limiter("solve-manual", 40, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều lần dán, thử lại sau ít phút.", "rate_limited");
  const ip = await clientIp();
  await withUser(user, async (tx) => {
    if (!(await getExam(tx, examId))) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
  });
  // Bộ kiểm tra SymPy chạy ngoài giao dịch DB.
  const prepared = await prepareSolve(input.rawOutput);
  if (!prepared.items.length) throw new HttpError(422, prepared.issues.map((i) => i.message).join(". ") || "Không đọc được kết quả.", "parse_failed");
  const report = await withUser(user, async (tx) => {
    const r = await applySolveOutput(tx, { examId, prepared, source: "manual", actorId: user.id });
    await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "exam.solve_manual", entityType: "exam", entityId: examId, ip, details: { items: r.items.length } });
    return r;
  });
  return json(report, { status: 201 });
});
