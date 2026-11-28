import { NAV } from "@/lib/nav";
import { PageHeader } from "./ui";

/**
 * Trang cho module chưa triển khai. Hiển thị trung thực giai đoạn dự kiến,
 * không có nút bấm giả hay dữ liệu mẫu.
 */
export function ComingSoon({ href, planned }: { href: string; planned: string[] }) {
  const item = NAV.find((n) => n.href === href)!;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={item.label} description={item.description} />
      <div className="card p-6">
        <span className="badge bg-amber-50 text-amber-700">Chưa triển khai · Phase {item.phase}</span>
        <p className="mt-3 text-sm text-slate-600">
          Module này thuộc Phase {item.phase} trong lộ trình. Phase 1 đã xây nền móng dữ liệu cho module (bảng trong
          database, trạng thái kiểm duyệt, phân quyền), giao diện và chức năng sẽ được triển khai ở giai đoạn tương ứng.
        </p>
        <h2 className="mt-5 text-sm font-semibold text-slate-800">Phạm vi dự kiến</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
          {planned.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
