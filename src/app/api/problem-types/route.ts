import { withUser } from "@/server/db";
import { HttpError, json, requireUser, route } from "@/server/http";
import { createCustomType, customTypeSchema, listProblemTypes } from "@/server/repos/question-codes";

/** Danh mục dạng toán: ?grade=10&q=giao&chapter=1&lesson=2 */
export const GET = route(async (req) => {
  const user = await requireUser();
  const sp = new URL(req.url).searchParams;
  const num = (k: string) => (sp.get(k) && /^\d+$/.test(sp.get(k)!) ? Number(sp.get(k)) : undefined);
  const rows = await withUser(user, (tx) => listProblemTypes(tx, { grade: num("grade") ?? null, chapter: num("chapter"), lesson: num("lesson"), q: sp.get("q") }));
  return json({ types: rows });
});

/** Giáo viên thêm dạng mới (số từ D901). */
export const POST = route(async (req) => {
  const user = await requireUser();
  const input = customTypeSchema.parse(await req.json());
  const row = await withUser(user, (tx) => createCustomType(tx, user, input)).catch((e) => {
    throw new HttpError(400, (e as Error).message, "invalid");
  });
  return json(row, { status: 201 });
});
