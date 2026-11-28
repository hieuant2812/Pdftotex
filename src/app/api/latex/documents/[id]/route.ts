import { z } from "zod";
import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { latexCall } from "@/server/latex/http";
import { deleteDocument, getDocument, getDocumentVersion, saveDocument } from "@/server/repos/latex";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const d = await withUser(user, (tx) => getDocument(tx, id));
  if (!d) throw new HttpError(404, "Không tìm thấy tài liệu.", "not_found");
  return json(d);
});

const patchSchema = z.object({
  source: z.string().min(1).max(2_000_000).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  templateId: z.string().uuid().nullable().optional(),
  engine: z.enum(["xelatex", "lualatex", "pdflatex"]).optional(),
  origin: z.enum(["edit", "autosave", "restore"]).default("edit"),
  /** Khôi phục: lấy mã nguồn của phiên bản này. */
  restoreVersion: z.number().int().positive().optional(),
});

export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  const p = patchSchema.parse(await req.json());
  return json(
    await latexCall(() =>
      withUser(user, async (tx) => {
        let source = p.source;
        if (p.restoreVersion) {
          const s = await getDocumentVersion(tx, id, p.restoreVersion);
          if (s === null) throw new HttpError(404, "Không có phiên bản này.", "not_found");
          source = s;
        }
        return saveDocument(tx, user, id, { source, title: p.title, templateId: p.templateId, engine: p.engine }, p.restoreVersion ? "restore" : p.origin);
      }),
    ),
  );
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser();
  const id = z.string().uuid().parse((await ctx.params).id);
  if (!(await withUser(user, (tx) => deleteDocument(tx, user, id)))) throw new HttpError(404, "Không tìm thấy tài liệu.", "not_found");
  return json({ ok: true });
});
