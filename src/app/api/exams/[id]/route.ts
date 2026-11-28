import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, clientIp, json, requireUser, route } from "@/server/http";
import {
  deleteExamStorage, examMetadataSchema, getExam, getExamFiles, getExamPages, softDeleteExam, updateExamMetadata,
} from "@/server/repos/exams";
import { listRegions } from "@/server/repos/regions";
import { listJobs, listQualityWarnings } from "@/server/repos/stats";

type Ctx = { params: Promise<{ id: string }> };
const uuid = z.string().uuid();

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = uuid.parse((await ctx.params).id);
  const data = await withUser(user, async (tx) => {
    const exam = await getExam(tx, id);
    if (!exam) return null;
    // Một giao dịch = một kết nối: chạy tuần tự (pg không hỗ trợ truy vấn song song trên cùng client).
    const pages = await getExamPages(tx, id);
    const files = await getExamFiles(tx, id);
    const regions = await listRegions(tx, id);
    const jobs = await listJobs(tx, { examId: id, limit: 10 });
    const warnings = await listQualityWarnings(tx, id);
    return { exam, pages, files, regions, jobs, warnings };
  });
  if (!data) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
  return json(data);
});

export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = uuid.parse((await ctx.params).id);
  const meta = examMetadataSchema.parse(await req.json());
  const ip = await clientIp();
  const ok = await withUser(user, (tx) => updateExamMetadata(tx, user, id, meta, ip));
  if (!ok) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
  return json({ ok: true });
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = uuid.parse((await ctx.params).id);
  const ip = await clientIp();
  const res = await withUser(user, (tx) => softDeleteExam(tx, user, id, ip));
  if (!res) throw new HttpError(404, "Không tìm thấy đề thi.", "not_found");
  await deleteExamStorage(res.ownerId, id).catch((e) => console.error("[exam.delete] dọn storage lỗi", e));
  return json({ ok: true });
});
