import { z } from "zod";
import { answerCsv } from "@/lib/exam/builder";
import { withUser } from "@/server/db";
import { HttpError, requireUser, route } from "@/server/http";
import { getExamSet, listVersions } from "@/server/repos/exam-sets";

type Ctx = { params: Promise<{ id: string }> };

/** Bảng đáp án các mã đề dạng CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt). */
export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const { set, versions } = await withUser(user, async (tx) => ({ set: await getExamSet(tx, id), versions: await listVersions(tx, id) }));
  if (!set) throw new HttpError(404, "Không tìm thấy đề.", "not_found");
  const keyed = versions.filter((v) => v.answer_key).map((v) => ({ code: v.code, key: v.answer_key! }));
  if (!keyed.length) throw new HttpError(409, "Đề chưa sinh mã đề, hoặc dùng mẫu trondethi (đáp án do gói in khi biên dịch).", "no_key");
  return new Response(`﻿${answerCsv(keyed)}`, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="dap-an-${id.slice(0, 8)}.csv"` },
  });
});
