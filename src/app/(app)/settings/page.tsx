import { AiSettings } from "@/components/ai-settings";
import { PageHeader } from "@/components/ui";
import { AI_TASKS, PROVIDERS } from "@/server/ai/providers";
import { config } from "@/server/config";
import { withUser } from "@/server/db";
import { requireUser } from "@/server/http";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();
  const cfg = config();
  const levels = await withUser(user, async (tx) =>
    (await tx.query<{ code: string; name: string; requirement: string }>(
      "SELECT code, name, requirement FROM cognitive_levels WHERE framework = 'gdpt2018' ORDER BY sort_order",
    )).rows,
  );
  const types = await withUser(user, async (tx) =>
    (await tx.query<{ grade: number; n: string }>("SELECT grade, count(*) AS n FROM math_problem_types WHERE is_active GROUP BY grade ORDER BY grade")).rows,
  );
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Settings" description="Tài khoản, khung phân loại và cấu hình nhà cung cấp AI." />
      <section className="card mb-5 p-5">
        <h2 className="text-sm font-semibold text-slate-800">Tài khoản</h2>
        <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div className="flex gap-2"><dt className="text-slate-500">Họ tên:</dt><dd className="text-slate-800">{user.full_name}</dd></div>
          <div className="flex gap-2"><dt className="text-slate-500">Email:</dt><dd className="text-slate-800">{user.email}</dd></div>
          <div className="flex gap-2"><dt className="text-slate-500">Trường:</dt><dd className="text-slate-800">{user.school ?? "—"}</dd></div>
          <div className="flex gap-2"><dt className="text-slate-500">Vai trò:</dt><dd className="text-slate-800">{user.role === "admin" ? "Quản trị viên" : "Giáo viên"}</dd></div>
        </dl>
      </section>
      <section className="card mb-5 p-5">
        <h2 className="text-sm font-semibold text-slate-800">Khung phân loại</h2>
        <p className="mt-1 text-xs text-slate-500">Mức độ nhận thức theo tài liệu tổ chuyên môn. Ma trận mặc định 4:3:3 (NB 40% – TH 30% – VD 30%), cấu hình được ở Exam Builder.</p>
        <ul className="mt-3 space-y-2 text-sm">
          {levels.map((l) => (
            <li key={l.code}><span className="badge mr-2 bg-brand-50 text-brand-700">{l.code}</span><b className="text-slate-800">{l.name}</b> <span className="text-slate-600">– {l.requirement}</span></li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-slate-500">
          Danh mục dạng toán: {types.map((t) => `lớp ${t.grade}: ${t.n} dạng`).join(", ") || "chưa nạp"}.
        </p>
      </section>
      <AiSettings meta={{ providers: PROVIDERS, tasks: AI_TASKS }} encryptionReady={!!cfg.APP_ENCRYPTION_KEY && cfg.APP_ENCRYPTION_KEY.length >= 32} />
    </div>
  );
}
