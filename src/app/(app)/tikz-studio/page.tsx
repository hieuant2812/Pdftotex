import { z } from "zod";
import { TikzStudio } from "@/components/tikz-studio";
import { withUser } from "@/server/db";
import { requireUser } from "@/server/http";
import { questionBrief } from "@/server/repos/tikz";

export const metadata = { title: "TikZ Studio" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ questionId?: string; id?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const qid = z.string().uuid().safeParse(sp.questionId);
  const question = qid.success ? await withUser(user, (tx) => questionBrief(tx, qid.data)) : null;
  const did = z.string().uuid().safeParse(sp.id);
  return <TikzStudio question={question} openId={did.success ? did.data : null} />;
}
