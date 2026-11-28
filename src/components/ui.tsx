export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export const EXAM_STATUS: Record<string, { label: string; cls: string }> = {
  uploaded: { label: "Đã tải lên", cls: "bg-slate-100 text-slate-700" },
  processing: { label: "Đang tách trang", cls: "bg-amber-50 text-amber-700" },
  pages_ready: { label: "Đã tách trang", cls: "bg-brand-50 text-brand-700" },
  failed: { label: "Lỗi xử lý", cls: "bg-red-50 text-red-700" },
  ocr_completed: { label: "Đã OCR", cls: "bg-brand-50 text-brand-700" },
  question_extracted: { label: "Đã tách câu", cls: "bg-brand-50 text-brand-700" },
  ai_solved: { label: "AI đã giải", cls: "bg-brand-50 text-brand-700" },
  tikz_generated: { label: "Đã sinh TikZ", cls: "bg-brand-50 text-brand-700" },
  tikz_validation_required: { label: "Cần duyệt TikZ", cls: "bg-amber-50 text-amber-700" },
  latex_generated: { label: "Đã sinh LaTeX", cls: "bg-brand-50 text-brand-700" },
  compilation_failed: { label: "Lỗi biên dịch", cls: "bg-red-50 text-red-700" },
  awaiting_review: { label: "Chờ duyệt", cls: "bg-amber-50 text-amber-700" },
  teacher_approved: { label: "Giáo viên đã duyệt", cls: "bg-emerald-50 text-emerald-700" },
  exported: { label: "Đã xuất", cls: "bg-emerald-50 text-emerald-700" },
};

export function StatusBadge({ status }: { status: string }) {
  const s = EXAM_STATUS[status] ?? { label: status, cls: "bg-slate-100 text-slate-700" };
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}

export const JOB_STATUS: Record<string, { label: string; cls: string }> = {
  queued: { label: "Đang chờ", cls: "bg-slate-100 text-slate-700" },
  running: { label: "Đang chạy", cls: "bg-amber-50 text-amber-700" },
  succeeded: { label: "Hoàn thành", cls: "bg-emerald-50 text-emerald-700" },
  failed: { label: "Thất bại", cls: "bg-red-50 text-red-700" },
  cancelled: { label: "Đã hủy", cls: "bg-slate-100 text-slate-500" },
};

export const JOB_TYPES: Record<string, string> = {
  "document.ingest": "Tách trang & phân tích ảnh",
  "questions.extract": "Đọc đề bằng AI",
  "questions.solve": "Giải & phân loại bằng AI",
};

export function formatDateTime(d: Date | string) {
  return new Date(d).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
