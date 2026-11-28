import { z } from "zod";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { reviewQueue } from "@/server/repos/bank";

const schema = z.object({
  exam: z.string().uuid().optional(), collection: z.string().uuid().optional(),
  status: z.enum(["pending", "approved", "rejected", "changes_requested"]).optional(),
  ids: z.string().optional().transform((s) => (s ? s.split(",").map((x) => z.string().uuid().parse(x)) : undefined)),
});

export const GET = route(async (req) => {
  const user = await requireUser();
  const sel = schema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return json({ items: await withUser(user, (tx) => reviewQueue(tx, sel)) });
});
