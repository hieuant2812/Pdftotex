import { notFound } from "next/navigation";
import { z } from "zod";
import { ExamWorkspace } from "@/components/exam-workspace";
import { withUser } from "@/server/db";
import { requireUser } from "@/server/http";
import { getExam, getExamFiles, getExamPages } from "@/server/repos/exams";
import { listRegions } from "@/server/repos/regions";
import { listJobs, listQualityWarnings } from "@/server/repos/stats";

export const dynamic = "force-dynamic";

export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const parsed = z.string().uuid().safeParse((await params).id);
  if (!parsed.success) notFound();
  const id = parsed.data;
  const data = await withUser(user, async (tx) => {
    const exam = await getExam(tx, id);
    if (!exam) return null;
    return {
      exam,
      pages: await getExamPages(tx, id),
      files: await getExamFiles(tx, id),
      regions: await listRegions(tx, id),
      jobs: await listJobs(tx, { examId: id, limit: 5 }),
      warnings: await listQualityWarnings(tx, id),
    };
  });
  if (!data) notFound();
  // Chuẩn hóa kiểu dữ liệu để truyền sang client component.
  return <ExamWorkspace initial={JSON.parse(JSON.stringify(data))} />;
}
