import { z } from "zod";
import { ExamBuilder } from "@/components/exam-builder";
import { requireUser } from "@/server/http";

export const metadata = { title: "Exam Builder" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  await requireUser();
  const d = z.string().uuid().safeParse((await searchParams).id);
  return <ExamBuilder initialId={d.success ? d.data : null} />;
}
