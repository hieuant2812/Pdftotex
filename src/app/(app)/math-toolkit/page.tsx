import { MathToolkit } from "@/components/math-toolkit";
import { requireUser } from "@/server/http";

export const metadata = { title: "Math Toolkit" };
export const dynamic = "force-dynamic";

export default async function Page() {
  await requireUser();
  return <MathToolkit />;
}
