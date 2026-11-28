import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader, StatusBadge, formatDateTime } from "@/components/ui";
import { UploadPanel } from "@/components/upload-panel";
import { config } from "@/server/config";
import { withUser } from "@/server/db";
import { requireUser } from "@/server/http";
import { listExams } from "@/server/repos/exams";

export const metadata = { title: "Exam Studio" };
export const dynamic = "force-dynamic";

export default async function ExamsPage({ searchParams }: { searchParams: Promise<{ q?: string; grade?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const { items, total } = await withUser(user, (tx) =>
    listExams(tx, { q: sp.q?.slice(0, 100), grade: Number(sp.grade) || undefined, limit: 100 }),
  );
  const cfg = config();
  const processing = items.some((e) => e.status === "uploaded" || e.status === "processing");

  return (
    <div className="mx-auto max-w-7xl">
      <AutoRefresh active={processing} />
      <PageHeader title="Exam Studio" description="Tải đề PDF/ảnh, hệ thống tách từng trang thành ảnh, phân tích chất lượng và lưu vào kho đề của bạn." />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,440px)_1fr]">
        <UploadPanel maxMb={cfg.MAX_UPLOAD_MB} maxFiles={cfg.MAX_FILES_PER_UPLOAD} />

        <section className="card min-w-0 p-5">
          <form className="mb-4 flex flex-wrap gap-2" action="/exams">
            <input name="q" defaultValue={sp.q} placeholder="Tìm theo tên đề, trường..." className="input max-w-xs" />
            <select name="grade" defaultValue={sp.grade ?? ""} className="input w-32">
              <option value="">Mọi lớp</option>
              {[6, 7, 8, 9, 10, 11, 12].map((g) => <option key={g} value={g}>Lớp {g}</option>)}
            </select>
            <button className="btn-secondary" type="submit">Lọc</button>
            <span className="ml-auto self-center text-sm text-slate-500">{total} đề</span>
          </form>
          {items.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">Chưa có đề nào. Hãy tải đề đầu tiên ở khung bên trái.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {items.map((e) => (
                <li key={e.id}>
                  <Link href={`/exams/${e.id}`} className="flex gap-3 rounded-lg border border-slate-200 p-3 transition-colors hover:border-brand-300 hover:bg-brand-50/40">
                    <div className="flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50">
                      {e.thumb_page_id ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/exams/${e.id}/pages/${e.thumb_page_id}/image?variant=thumb`} alt="" className="h-full w-full object-cover object-top" />
                      ) : (
                        <span className="text-[10px] text-slate-400">…</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-medium text-slate-800">{e.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {[e.grade && `Lớp ${e.grade}`, e.academic_year, e.exam_type].filter(Boolean).join(" · ") || "Chưa có thông tin lớp"}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2">
                        <StatusBadge status={e.status} />
                        <span className="text-xs text-slate-400">{e.page_count} trang</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(e.created_at)}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
