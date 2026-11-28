import { bankCall } from "@/server/bank-http";
import { withUser } from "@/server/db";
import { json, requireUser, route } from "@/server/http";
import { collectionSchema, createCollection, listCollections } from "@/server/repos/bank";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ collections: await withUser(user, (tx) => listCollections(tx)) });
});

export const POST = route(async (req) => {
  const user = await requireUser();
  const input = collectionSchema.parse(await req.json());
  return json({ id: await bankCall(() => withUser(user, (tx) => createCollection(tx, user, input))) }, { status: 201 });
});
