import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { latexCall, readTemplateForm } from "@/server/latex/http";
import { createTemplate, listTemplates, templateInputSchema } from "@/server/repos/latex";
import { limiter } from "@/server/security/rate-limit";

export const runtime = "nodejs";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ templates: await withUser(user, (tx) => listTemplates(tx)) });
});

/** Tạo mẫu mới: tên, preamble và các file .sty/.cls của giáo viên (multipart). */
export const POST = route(async (req) => {
  const user = await requireUser();
  if (limiter("latex-template", 30, 10 * 60_000).consume(user.id)) throw new HttpError(429, "Quá nhiều yêu cầu, thử lại sau ít phút.", "rate_limited");
  const { files, field } = await readTemplateForm(req);
  const input = templateInputSchema.parse({ name: field("name"), description: field("description"), engine: field("engine"), preamble: field("preamble") });
  return json(await latexCall(() => withUser(user, (tx) => createTemplate(tx, user, input, files))), { status: 201 });
});
