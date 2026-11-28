import { redirect } from "next/navigation";
import { AdminPanel } from "@/components/admin-panel";
import { requireUser } from "@/server/http";

export const metadata = { title: "Quản trị" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/dashboard");
  return <AdminPanel selfId={user.id} />;
}
