import { ReviewScreen } from "@/components/review-screen";
import { requireUser } from "@/server/http";

export const metadata = { title: "Duyệt câu hỏi" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser();
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const k of ["exam", "collection", "status", "ids"]) if (sp[k]) q.set(k, sp[k]!);
  return <ReviewScreen query={q.toString()} />;
}
