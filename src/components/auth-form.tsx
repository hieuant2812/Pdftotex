"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client-api";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const body = Object.fromEntries(fd.entries());
    try {
      await api(`/api/auth/${mode}`, { method: "POST", json: body });
      const next = params.get("next");
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-4 p-6 shadow-sm" noValidate>
      <h2 className="text-lg font-semibold text-slate-900">{mode === "login" ? "Đăng nhập" : "Tạo tài khoản giáo viên"}</h2>
      {mode === "register" && (
        <>
          <div>
            <label className="label" htmlFor="fullName">Họ và tên</label>
            <input className="input" id="fullName" name="fullName" required autoComplete="name" />
          </div>
          <div>
            <label className="label" htmlFor="school">Trường (không bắt buộc)</label>
            <input className="input" id="school" name="school" autoComplete="organization" />
          </div>
        </>
      )}
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" required autoComplete="email" />
      </div>
      <div>
        <label className="label" htmlFor="password">Mật khẩu</label>
        <input
          className="input"
          id="password"
          name="password"
          type="password"
          required
          autoComplete={mode === "login" ? "current-password" : "new-password"}
        />
        {mode === "register" && <p className="mt-1 text-xs text-slate-500">Tối thiểu 10 ký tự, gồm cả chữ và số.</p>}
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button className="btn-primary w-full" disabled={busy} type="submit">
        {busy ? "Đang xử lý..." : mode === "login" ? "Đăng nhập" : "Đăng ký"}
      </button>
      <p className="text-center text-sm text-slate-500">
        {mode === "login" ? (
          <>Chưa có tài khoản? <Link className="font-medium text-brand-600 hover:underline" href="/register">Đăng ký</Link></>
        ) : (
          <>Đã có tài khoản? <Link className="font-medium text-brand-600 hover:underline" href="/login">Đăng nhập</Link></>
        )}
      </p>
    </form>
  );
}
