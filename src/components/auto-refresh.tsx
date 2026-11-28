"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Làm mới dữ liệu server component định kỳ khi còn tác vụ đang chạy. */
export function AutoRefresh({ active, intervalMs = 2500 }: { active: boolean; intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(t);
  }, [active, intervalMs, router]);
  return null;
}
