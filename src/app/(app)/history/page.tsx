import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { JobActions } from "@/components/job-actions";
import { JOB_STATUS, JOB_TYPES, PageHeader, formatDateTime } from "@/components/ui";
import { withUser } from "@/server/db";
import { requireUser } from "@/server/http";
import { ACTION_LABELS, listAudit } from "@/server/repos/audit";
import { listJobs } from "@/server/repos/stats";

export const metadata = { title: "History" };
export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const user = await requireUser();
  const { jobs, audit } = await withUser(user, async (tx) => ({ jobs: await listJobs(tx, { limit: 50 }), audit: await listAudit(tx, 100) }));
  const active = jobs.some((j) => j.status === "queued" || j.status === "running");
  return (
    <div className="mx-auto max-w-6xl">
      <AutoRefresh active={active} />
      <PageHeader title="History" description="Tác vụ xử lý nền (lưu bền vững trong database, tiếp tục được sau khi máy chủ khởi động lại) và nhật ký hoạt động." />
      <section className="card overflow-hidden">
        <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-800">Tác vụ xử lý</h2>
        {jobs.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">Chưa có tác vụ.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-2 font-medium">Đề</th>
                  <th className="px-3 py-2 font-medium">Tác vụ</th>
                  <th className="px-3 py-2 font-medium">Trạng thái</th>
                  <th className="px-3 py-2 font-medium">Tiến độ</th>
                  <th className="px-3 py-2 font-medium">Bắt đầu</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td className="max-w-64 truncate px-5 py-2.5">
                      {j.exam_id ? <Link href={`/exams/${j.exam_id}`} className="text-brand-700 hover:underline">{j.exam_title ?? "(đã xóa)"}</Link> : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{JOB_TYPES[j.job_type] ?? j.job_type}</td>
                    <td className="px-3 py-2.5">
                      <span className={`badge ${JOB_STATUS[j.status]?.cls}`}>{JOB_STATUS[j.status]?.label ?? j.status}</span>
                      {j.last_error && <p className="mt-1 max-w-72 truncate text-xs text-red-600" title={j.last_error}>{j.last_error}</p>}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">
                      {Math.round(j.progress * 100)}%{j.progress_label && j.status === "running" ? ` · ${j.progress_label}` : ""}
                      <span className="block text-slate-400">lần {j.attempts}/{j.max_attempts}</span>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-500">{formatDateTime(j.created_at)}</td>
                    <td className="px-3 py-2.5"><JobActions id={j.id} status={j.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card mt-5 overflow-hidden">
        <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-800">Nhật ký hoạt động</h2>
        <ul className="divide-y divide-slate-100">
          {audit.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
              <span className="min-w-0 truncate text-slate-700">
                {ACTION_LABELS[a.action] ?? a.action}
                {typeof a.details?.title === "string" && <span className="text-slate-500"> · {a.details.title}</span>}
                {a.actor_name && <span className="text-slate-400"> · {a.actor_name}</span>}
              </span>
              <span className="shrink-0 text-xs text-slate-400">{formatDateTime(a.created_at)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
