import { notFound } from "next/navigation";
import { z } from "zod";
import { QuestionsStudio } from "@/components/questions-studio";
import { withUser } from "@/server/db";
import { requireUser } from "@/server/http";
import { getExam } from "@/server/repos/exams";

export const dynamic = "force-dynamic";

export default async function ExamQuestionsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const parsed = z.string().uuid().safeParse((await params).id);
  if (!parsed.success) notFound();
  const exam = await withUser(user, (tx) => getExam(tx, parsed.data));
  if (!exam) notFound();
  return <QuestionsStudio examId={exam.id} title={exam.title} totalPages={exam.page_count} />;
}
