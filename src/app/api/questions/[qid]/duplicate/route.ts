import { z } from "zod";
import { bankCall } from "@/server/bank-http";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { markDuplicate } from "@/server/repos/bank";

type Ctx = { params: Promise<{ qid: string }> };

/** Đánh dấu câu này là bản trùng của câu gốc `of` (null = bỏ đánh dấu). */
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  const { of } = z.object({ of: z.string().uuid().nullable() }).parse(await req.json());
  await bankCall(() => withUser(user, (tx) => markDuplicate(tx, user, qid, of)));
  return json({ ok: true });
});
