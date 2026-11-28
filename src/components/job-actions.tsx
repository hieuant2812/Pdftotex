"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client-api";

export function JobActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const call = async (action: "retry" | "cancel") => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/jobs/${id}/${action}`, { method: "POST" });
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="flex items-center gap-2">
      {(status === "failed" || status === "cancelled") && <button className="btn-secondary px-2 py-1 text-xs" disabled={busy} onClick={() => call("retry")}>Thử lại</button>}
      {(status === "queued" || status === "running") && <button className="btn-secondary px-2 py-1 text-xs" disabled={busy} onClick={() => call("cancel")}>Hủy</button>}
      {err && <span className="text-xs text-red-600">{err}</span>}
    </span>
  );
}
