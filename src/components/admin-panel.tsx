"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { PageHeader, formatBytes, formatDateTime } from "./ui";

interface UserRow { id: string; email: string; full_name: string; school: string | null; role: "admin" | "teacher"; is_active: boolean; last_login_at: string | null; created_at: string; exams: number; questions: number; storage_bytes: string | number }
interface Metrics {
  users: { total: number; active: number; admins: number };
  jobs: { status: string; n: number }[];
  jobTypes: { job_type: string; succeeded: number; failed: number; avg_s: number | null }[];
  stuck: number;
  recentFailures: { id: string; job_type: string; error: string | null; finished_at: string | null; email: string }[];
  ai: { provider: string; model: string; calls: number; ok: number; input_tokens: number; output_tokens: number; cost_usd: number }[];
  latex: { compiled: number; failed: number; exports: number; blocked: number };
  storage: { files: number; bytes: number };
  content: { exams: number; questions: number; approved: number; exam_sets: number };
}

export function AdminPanel({ selfId }: { selfId: string }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [m, setM] = useState<Metrics | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    const [u, mm] = await Promise.all([api<{ users: UserRow[] }>("/api/admin/users"), api<{ metrics: Metrics }>("/api/admin/metrics")]);
    setUsers(u.users);
    setM(mm.metrics);
  }, []);
  useEffect(() => {
    load().catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [load]);

  const act = async (fn: () => Promise<string>) => {
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  const patch = (u: UserRow, body: { isActive?: boolean; role?: "admin" | "teacher" }, text: string) =>
    act(async () => { await api(`/api/admin/users/${u.id}`, { method: "PATCH", json: body }); return text; });

  return (
    <div>
      <PageHeader
        title="Quản trị"
        description="Tài khoản giáo viên, hàng đợi xử lý, lượt gọi AI, biên dịch và dọn dẹp dữ liệu tạm."
        actions={<button className="btn-secondary" onClick={() => act(async () => {
          const r = (await api<{ report: { sessions: number; jobLogs: number; blockedExports: number; exportFiles: number } }>("/api/admin/cleanup", { method: "POST" })).report;
          return `Đã dọn: ${r.sessions} phiên hết hạn, ${r.jobLogs} dòng log job cũ, ${r.blockedExports} bản xuất bị chặn, ${r.exportFiles} file xuất cũ.`;
        })} data-testid="admin-cleanup">Dọn dẹp ngay</button>}
      />
      {msg && <p className={`mb-3 rounded p-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`} role="status" data-testid="admin-msg">{msg.text}</p>}
      {m && (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="admin-metrics">
          <Stat label="Giáo viên" value={`${m.users.active}/${m.users.total}`} hint={`${m.users.admins} quản trị viên`} />
          <Stat label="Câu hỏi" value={String(m.content.questions)} hint={`${m.content.approved} đã duyệt · ${m.content.exams} đề · ${m.content.exam_sets} đề tạo`} />
          <Stat label="File đề đã tải" value={formatBytes(m.storage.bytes)} hint={`${m.storage.files} file`} />
          <Stat label="LaTeX" value={`${m.latex.compiled} biên dịch được`} hint={`${m.latex.failed} lỗi · ${m.latex.exports} lần xuất / 30 ngày`} />
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="card overflow-x-auto p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-700">Tài khoản</h2>
          <table className="w-full text-sm" data-testid="admin-users">
            <thead><tr className="text-left text-xs text-slate-500"><th>Người dùng</th><th>Nội dung</th><th>Đăng nhập</th><th /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-slate-100 align-top">
                  <td className="py-1.5 pr-2">
                    <div className="font-medium text-slate-800">{u.full_name} {u.role === "admin" && <span className="badge bg-brand-50 text-brand-700">admin</span>} {!u.is_active && <span className="badge bg-red-50 text-red-700">đã khóa</span>}</div>
                    <div className="text-xs text-slate-500">{u.email}{u.school ? ` · ${u.school}` : ""}</div>
                  </td>
                  <td className="py-1.5 pr-2 text-xs text-slate-600">{u.exams} đề · {u.questions} câu · {formatBytes(Number(u.storage_bytes))}</td>
                  <td className="py-1.5 pr-2 text-xs text-slate-600">{u.last_login_at ? formatDateTime(u.last_login_at) : "chưa"}</td>
                  <td className="py-1.5 text-right">
                    {u.id !== selfId && (
                      <span className="flex justify-end gap-1">
                        <button className="btn-secondary px-2 py-0.5 text-xs" onClick={() => patch(u, { isActive: !u.is_active }, u.is_active ? `Đã khóa ${u.email} và đăng xuất mọi phiên.` : `Đã mở khóa ${u.email}.`)} data-testid="admin-toggle">{u.is_active ? "Khóa" : "Mở khóa"}</button>
                        <button className="btn-secondary px-2 py-0.5 text-xs" onClick={() => patch(u, { role: u.role === "admin" ? "teacher" : "admin" }, `Đã đổi vai trò của ${u.email}.`)}>{u.role === "admin" ? "Bỏ quyền admin" : "Cấp quyền admin"}</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {m && (
          <section className="card space-y-3 p-4">
            <h2 className="text-sm font-semibold text-slate-700">Hàng đợi xử lý (7 ngày)</h2>
            <p className="text-sm">{m.jobs.map((j) => `${j.status}: ${j.n}`).join(" · ") || "Chưa có job."}{m.stuck > 0 && <span className="ml-2 font-medium text-red-700">{m.stuck} job đang chạy nhưng không báo tiến độ quá 10 phút (worker có thể đã dừng).</span>}</p>
            {m.jobTypes.length > 0 && (
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500"><th>Loại</th><th>Xong</th><th>Lỗi</th><th>TB (giây)</th></tr></thead>
                <tbody>{m.jobTypes.map((j) => <tr key={j.job_type} className="border-t border-slate-100"><td className="font-mono">{j.job_type}</td><td>{j.succeeded}</td><td className={j.failed ? "text-red-700" : ""}>{j.failed}</td><td>{j.avg_s ?? "—"}</td></tr>)}</tbody>
              </table>
            )}
            {m.recentFailures.length > 0 && (
              <details className="text-xs"><summary className="cursor-pointer text-red-700">{m.recentFailures.length} lỗi gần nhất</summary>
                <ul className="mt-1 space-y-1">{m.recentFailures.map((f) => <li key={f.id}><span className="font-mono">{f.job_type}</span> · {f.email} · {f.finished_at ? formatDateTime(f.finished_at) : ""}<br /><span className="text-slate-600">{f.error}</span></li>)}</ul>
              </details>
            )}
            <h2 className="pt-2 text-sm font-semibold text-slate-700">Lượt gọi AI (30 ngày)</h2>
            {m.ai.length ? (
              <table className="w-full text-xs" data-testid="admin-ai">
                <thead><tr className="text-left text-slate-500"><th>Model</th><th>Lượt</th><th>Thành công</th><th>Token vào/ra</th><th>Chi phí ước tính</th></tr></thead>
                <tbody>{m.ai.map((a) => <tr key={`${a.provider}|${a.model}`} className="border-t border-slate-100"><td>{a.provider} · {a.model}</td><td>{a.calls}</td><td>{a.ok}</td><td>{a.input_tokens.toLocaleString("vi-VN")} / {a.output_tokens.toLocaleString("vi-VN")}</td><td>${a.cost_usd.toFixed(4)}</td></tr>)}</tbody>
              </table>
            ) : <p className="text-xs text-slate-500">Chưa có lượt gọi AI nào (chế độ chép-dán không tính lượt).</p>}
          </section>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-xl font-semibold text-slate-800">{value}</div>
      <div className="text-xs text-slate-500">{hint}</div>
    </div>
  );
}
