import { QuestionBank } from "@/components/question-bank";
import { requireUser } from "@/server/http";

export const metadata = { title: "Ngân hàng câu hỏi" };
export const dynamic = "force-dynamic";

export default async function Page() {
  await requireUser();
  return <QuestionBank />;
}
