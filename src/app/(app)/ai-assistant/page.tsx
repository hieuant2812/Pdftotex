import { MathAssistant } from "@/components/math-assistant";
import { requireUser } from "@/server/http";

export const metadata = { title: "AI Math Assistant" };
export const dynamic = "force-dynamic";

export default async function Page() {
  await requireUser();
  return <MathAssistant />;
}
