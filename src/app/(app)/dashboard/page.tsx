import Link from "next/link";
import { BarChart } from "@/components/bar-chart";
import { PageHeader, formatDateTime } from "@/components/ui";
import { withUser } from "@/server/db";
import { requireUser } from "@/server/http";
import { ACTION_LABELS, listAudit } from "@/server/repos/audit";
import { dashboardStats } from "@/server/repos/stats";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireUser();
  const { stats, activity } = await withUser(user, async (tx) => ({
    stats: await dashboardStats(tx),
    activity: await listAudit(tx, 8),
  }));

  const primary = [
    { label: "Đề đã tải", value: stats.exams },
    { label: "Trang đã xử lý", value: stats.pages },
    { label: "Câu hỏi", value: stats.questions },
    { label: "Hình TikZ", value: stats.tikzDiagrams },
  ];
  const secondary = [
    { label: "NB", value: stats.byDifficulty.NB },
    { label: "TH", value: stats.byDifficulty.TH },
    { label: stats.legacyVdc ? `VD (gồm ${stats.legacyVdc} VDC cũ)` : "VD", value: stats.byDifficulty.VD },
    { label: "Chờ duyệt", value: stats.pendingReview },
    { label: "Đã duyệt", value: stats.approved },
    { label: "Lỗi LaTeX", value: stats.latexErrors },
    { label: "Chi phí AI", value: `$${stats.aiCostUsd.toFixed(2)}` },
  ];

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title={`Xin chào, ${user.full_name}`}
        description="Tổng quan hoạt động. Số liệu câu hỏi, TikZ, LaTeX sẽ tăng khi các Phase 2–5 được triển khai."
        actions={<Link href="/exams" className="btn-primary">Tải đề mới</Link>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {primary.map((s) => (
          <div key={s.label} className="card px-4 py-3.5">
            <p className="text-xs text-slate-500">{s.label}</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="card mt-3 grid grid-cols-4 divide-x divide-y divide-slate-100 sm:grid-cols-7 sm:divide-y-0">
        {secondary.map((s) => (
          <div key={s.label} className="px-3 py-2.5 text-center">
            <p className="text-[11px] text-slate-500">{s.label}</p>
            <p className="text-base font-semibold text-slate-800">{s.value}</p>
          </div>
        ))}
      </div>

      {(stats.activeJobs > 0 || stats.failedJobs > 0 || stats.qualityWarnings > 0) && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {stats.activeJobs > 0 && <Link href="/history" className="badge bg-amber-50 px-3 py-1 text-amber-700">{stats.activeJobs} tác vụ đang xử lý</Link>}
          {stats.failedJobs > 0 && <Link href="/history" className="badge bg-red-50 px-3 py-1 text-red-700">{stats.failedJobs} tác vụ lỗi</Link>}
          {stats.qualityWarnings > 0 && <span className="badge bg-slate-100 px-3 py-1 text-slate-700">{stats.qualityWarnings} cảnh báo chất lượng ảnh</span>}
        </div>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Theo tháng (12 tháng gần nhất)</h2>
          <BarChart
            data={stats.byMonth.map((m) => ({ label: m.month.slice(5) + "/" + m.month.slice(2, 4), values: [m.exams, m.pages] }))}
            series={[{ name: "Đề", color: "#2f80e4" }, { name: "Trang", color: "#bcdbfb" }]}
          />
        </section>
        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Theo lớp</h2>
          <BarChart
            data={stats.byGrade.map((g) => ({ label: `Lớp ${g.grade}`, values: [g.exams, g.questions] }))}
            series={[{ name: "Đề", color: "#2f80e4" }, { name: "Câu hỏi", color: "#94a3b8" }]}
          />
        </section>
      </div>

      <section className="card mt-4 p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">Hoạt động gần đây</h2>
          <Link href="/history" className="text-sm text-brand-600 hover:underline">Xem tất cả</Link>
        </div>
        {activity.length === 0 ? (
          <p className="text-sm text-slate-500">Chưa có hoạt động.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {activity.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="text-slate-700">
                  {ACTION_LABELS[a.action] ?? a.action}
                  {typeof a.details?.title === "string" && <span className="text-slate-500"> · {a.details.title}</span>}
                </span>
                <span className="shrink-0 text-xs text-slate-400">{formatDateTime(a.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
