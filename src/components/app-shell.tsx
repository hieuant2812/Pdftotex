"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { NAV } from "@/lib/nav";
import { Icon } from "./icons";

export function AppShell({ user, children }: { user: { full_name: string; email: string; role: string }; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5 px-3">
      {NAV.filter((item) => !item.adminOnly || user.role === "admin").map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setOpen(false)}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
              active ? "bg-brand-50 font-medium text-brand-700" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Icon name={item.icon} className={`h-[18px] w-[18px] ${active ? "text-brand-600" : "text-slate-400"}`} />
            <span className="flex-1">{item.label}</span>
            {item.phase && <span className="text-[10px] font-medium text-slate-400">P{item.phase}</span>}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      {/* Sidebar desktop */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white py-4 lg:flex">
        <Brand />
        {nav}
        <UserBox user={user} onLogout={logout} />
      </aside>

      {/* Sidebar mobile/iPad */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/30" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 flex h-full w-64 flex-col bg-white py-4 shadow-xl">
            <Brand />
            {nav}
            <UserBox user={user} onLogout={logout} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden">
          <button className="btn-ghost px-2" aria-label="Mở menu" onClick={() => setOpen(true)}>
            <Icon name="menu" />
          </button>
          <span className="font-semibold text-slate-800">MathExam AI</span>
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <Link href="/dashboard" className="mb-5 flex items-center gap-2.5 px-6">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">∑</span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold text-slate-900">MathExam AI</span>
        <span className="block text-[11px] text-slate-500">Professional</span>
      </span>
    </Link>
  );
}

function UserBox({ user, onLogout }: { user: { full_name: string; email: string; role: string }; onLogout: () => void }) {
  return (
    <div className="mx-3 mt-4 flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-slate-800">{user.full_name}</p>
        <p className="truncate text-xs text-slate-500">{user.role === "admin" ? "Quản trị viên" : "Giáo viên"}</p>
      </div>
      <button className="btn-ghost px-2" onClick={onLogout} title="Đăng xuất" aria-label="Đăng xuất">
        <Icon name="logout" className="h-4 w-4" />
      </button>
    </div>
  );
}
