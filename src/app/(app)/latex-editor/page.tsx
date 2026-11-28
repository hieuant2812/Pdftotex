import { z } from "zod";
import { LatexStudio } from "@/components/latex-studio";
import { requireUser } from "@/server/http";

export const metadata = { title: "LaTeX Studio" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ doc?: string }> }) {
  await requireUser();
  const d = z.string().uuid().safeParse((await searchParams).doc);
  return <LatexStudio initialDocId={d.success ? d.data : null} />;
}
