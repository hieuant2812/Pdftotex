"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { formatDateTime } from "./ui";

interface SessionRow { id: string; user_agent: string | null; ip_address: string | null; created_at: string; last_seen_at: string; current: boolean }

/** Tài khoản: hồ sơ, đổi mật khẩu, phiên đăng nhập, tải dữ liệu của mình. */
export function AccountPanel({ user }: { user: { full_name: string; email: string; school: string | null; role: string } }) {
  const [fullName, setFullName] = useState(user.full_name);
  const [school, setSchool] = useState(user.school ?? "");
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [next2, setNext2] = useState("");
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSessions = useCallback(async () => setSessions((await api<{ sessions: SessionRow[] }>("/api/account/sessions")).sessions), []);
  useEffect(() => {
    loadSessions().catch(() => undefined);
  }, [loadSessions]);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card mb-5 space-y-5 p-5">
      <div>
        <h2 className="text-sm font-semibold text-slate-800">Tài khoản</h2>
        <p className="text-xs text-slate-500">{user.email} · {user.role === "admin" ? "Quản trị viên" : "Giáo viên"}</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase text-slate-500">Hồ sơ</h3>
          <label className="block text-sm">Họ tên<input className="input mt-1 w-full" value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
          <label className="block text-sm">Trường<input className="input mt-1 w-full" value={school} onChange={(e) => setSchool(e.target.value)} /></label>
          <button className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api("/api/account/profile", { method: "PATCH", json: { fullName, school } }); return "Đã lưu hồ sơ."; })}>Lưu hồ sơ</button>
        </div>
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase text-slate-500">Đổi mật khẩu</h3>
          <input type="password" autoComplete="current-password" className="input w-full" placeholder="Mật khẩu hiện tại" value={cur} onChange={(e) => setCur(e.target.value)} data-testid="acc-cur" />
          <input type="password" autoComplete="new-password" className="input w-full" placeholder="Mật khẩu mới (ít nhất 10 ký tự, có chữ và số)" value={next} onChange={(e) => setNext(e.target.value)} data-testid="acc-new" />
          <input type="password" autoComplete="new-password" className="input w-full" placeholder="Nhập lại mật khẩu mới" value={next2} onChange={(e) => setNext2(e.target.value)} data-testid="acc-new2" />
          <button className="btn-secondary" disabled={busy || !cur || !next} data-testid="acc-change" onClick={() => run(async () => {
            if (next !== next2) throw new Error("Hai lần nhập mật khẩu mới không khớp.");
            const r = await api<{ revokedSessions: number }>("/api/account/password", { method: "PUT", json: { current: cur, next } });
            setCur(""); setNext(""); setNext2("");
            await loadSessions();
            return `Đã đổi mật khẩu.${r.revokedSessions ? ` Đã đăng xuất ${r.revokedSessions} phiên khác.` : ""}`;
          })}>Đổi mật khẩu</button>
        </div>
      </div>
      {msg && <p className={`rounded p-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`} role="status" data-testid="acc-msg">{msg.text}</p>}
      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Phiên đăng nhập</h3>
        <ul className="divide-y divide-slate-100 text-sm">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <span className="max-w-md truncate text-slate-700">{s.user_agent ?? "Không rõ thiết bị"}</span>
              <span className="text-xs text-slate-500">{s.ip_address ?? ""} · dùng lần cuối {formatDateTime(s.last_seen_at)}</span>
              {s.current ? <span className="badge ml-auto bg-brand-50 text-brand-700">Phiên này</span> : (
                <button className="btn-secondary ml-auto px-2 py-0.5 text-xs" onClick={() => run(async () => { await api(`/api/account/sessions?id=${s.id}`, { method: "DELETE" }); await loadSessions(); return "Đã đăng xuất phiên đó."; })}>Đăng xuất</button>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <a className="btn-secondary" href="/api/account/export" data-testid="acc-export">Tải toàn bộ dữ liệu của tôi (.zip)</a>
        <span className="text-xs text-slate-500">Gồm câu hỏi (mã LaTeX), đề, bộ sưu tập, đề đã tạo, tài liệu LaTeX, hình TikZ, nhật ký. Không gồm file PDF gốc.</span>
      </div>
    </section>
  );
}
