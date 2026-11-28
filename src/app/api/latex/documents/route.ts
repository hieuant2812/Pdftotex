import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { latexCall } from "@/server/latex/http";
import { blankSource, generateDocumentFromExam } from "@/server/latex/service";
import { collectionQuestionIds } from "@/server/repos/bank";
import { createDocument, getTemplate, listDocuments } from "@/server/repos/latex";
import { limiter } from "@/server/security/rate-limit";

export const runtime = "nodejs";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ documents: await withUser(user, (tx) => listDocuments(tx)) });
});

const headerSchema = z.object({
  school: z.string().max(120).optional(), department: z.string().max(120).optional(), title: z.string().max(200).default("ĐỀ KIỂM TRA"),
  subject: z.string().max(60).optional(), grade: z.string().max(10).optional(), duration: z.string().max(60).optional(), note: z.string().max(300).optional(),
});
const bodySchema = z.union([
  z.object({
    kind: z.literal("blank"), title: z.string().trim().min(1).max(200), templateId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    kind: z.literal("exam"), title: z.string().trim().min(1).max(200), templateId: z.string().uuid(),
    examId: z.string().uuid().optional(), questionIds: z.array(z.string().uuid()).max(500).optional(), collectionId: z.string().uuid().optional(),
    mode: z.enum(["bank", "exam"]).default("bank"), header: headerSchema.default({ title: "ĐỀ KIỂM TRA" }),
    showAnswers: z.boolean().optional(), showSolutions: z.boolean().optional(), approvedOnly: z.boolean().optional(),
  }),
]);

/** Tạo tài liệu: trống theo mẫu, hoặc sinh từ câu hỏi của một đề. */
export const POST = route(async (req) => {
  const user = await requireUser();
  if (limiter("latex-doc", 60, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều yêu cầu, thử lại sau ít phút.", "rate_limited");
  const b = bodySchema.parse(await req.json());
  if (b.kind === "blank") {
    const doc = await latexCall(() =>
      withUser(user, async (tx) => {
        const t = b.templateId ? await getTemplate(tx, b.templateId) : null;
        if (b.templateId && !t) throw new HttpError(404, "Không tìm thấy mẫu.", "not_found");
        return createDocument(tx, user, { title: b.title, templateId: b.templateId ?? null, source: blankSource(t) });
      }),
    );
    return json({ document: doc, issues: [], skipped: [] }, { status: 201 });
  }
  const questionIds = b.collectionId ? await withUser(user, (tx) => collectionQuestionIds(tx, b.collectionId!)) : b.questionIds;
  const r = await latexCall(() =>
    generateDocumentFromExam(user, {
      examId: b.examId, questionIds, templateId: b.templateId, title: b.title,
      options: { header: b.header, mode: b.mode, showAnswers: b.showAnswers, showSolutions: b.showSolutions, approvedOnly: b.approvedOnly },
    }),
  );
  return json(r, { status: 201 });
});
