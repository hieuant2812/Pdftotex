import { z } from "zod";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { duplicateCandidates } from "@/server/repos/bank";

export const runtime = "nodejs";

export const GET = route(async (req) => {
  const user = await requireUser();
  const threshold = z.coerce.number().min(0.3).max(1).parse(new URL(req.url).searchParams.get("threshold") ?? "0.7");
  return json({ pairs: await withUser(user, (tx) => duplicateCandidates(tx, threshold)) });
});
