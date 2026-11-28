import { z } from "zod";
import { bankCall } from "@/server/bank-http";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { setTags, tagsSchema } from "@/server/repos/bank";

type Ctx = { params: Promise<{ qid: string }> };

export const PUT = route(async (req, ctx: Ctx) => {
  const user = await requireUser();
  const qid = z.string().uuid().parse((await ctx.params).qid);
  const { tags } = z.object({ tags: tagsSchema }).parse(await req.json());
  return json({ tags: await bankCall(() => withUser(user, (tx) => setTags(tx, qid, tags))) });
});
