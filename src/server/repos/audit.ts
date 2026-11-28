import type { Tx } from "../db";

export interface AuditEntry {
  actorId: string | null;
  ownerId: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  details?: Record<string, unknown>;
  ip?: string | null;
}

export async function writeAudit(tx: Tx, e: AuditEntry) {
  await tx.query(
    `INSERT INTO audit_logs (actor_id, owner_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      e.actorId,
      e.ownerId,
      e.action,
      e.entityType ?? null,
      e.entityId ?? null,
      e.details ? JSON.stringify(e.details) : null,
      e.ip ?? null,
    ],
  );
}

export interface AuditRow {
  id: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  created_at: Date;
  actor_name: string | null;
}

export async function listAudit(tx: Tx, limit = 50, offset = 0): Promise<AuditRow[]> {
  const { rows } = await tx.query<AuditRow>(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, u.full_name AS actor_name
       FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
      ORDER BY a.created_at DESC, a.id DESC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return rows;
}

export const ACTION_LABELS: Record<string, string> = {
  "auth.register": "Đăng ký tài khoản",
  "auth.login": "Đăng nhập",
  "auth.login_failed": "Đăng nhập thất bại",
  "auth.logout": "Đăng xuất",
  "exam.upload": "Tải đề lên",
  "exam.update": "Cập nhật thông tin đề",
  "exam.delete": "Xóa đề",
  "exam.reprocess": "Xử lý lại đề",
  "page.update": "Chỉnh trang",
  "region.create": "Đánh dấu vùng",
  "region.delete": "Xóa vùng",
  "ai_provider.create": "Thêm nhà cung cấp AI",
  "ai_provider.delete": "Xóa nhà cung cấp AI",
  "ai_provider.test": "Kiểm tra kết nối AI",
  "ai_route.save": "Cấu hình model cho tác vụ",
  "job.retry": "Chạy lại tác vụ",
  "job.cancel": "Hủy tác vụ",
  "exam.extract": "Đọc đề bằng AI",
  "page.extraction_manual": "Dán kết quả đọc trang",
  "question.update": "Sửa câu hỏi",
  "question.delete": "Xóa câu hỏi",
  "exam.export": "Xuất file trondethi",
  "question.code": "Cấp mã câu hỏi",
  "problem_type.create": "Thêm dạng toán",
  "questions.solve": "Ghi kết quả giải",
  "exam.solve": "Giải & phân loại bằng AI",
  "exam.solve_manual": "Dán kết quả giải",
  "tikz.create": "Tạo hình TikZ",
  "tikz.update": "Sửa hình TikZ",
  "tikz.approve": "Duyệt hình TikZ",
  "tikz.delete": "Xóa hình TikZ",
  "latex.template_create": "Tạo mẫu LaTeX",
  "latex.template_delete": "Xóa mẫu LaTeX",
  "latex.document_create": "Tạo tài liệu LaTeX",
  "latex.document_delete": "Xóa tài liệu LaTeX",
  "latex.export": "Xuất bản tài liệu",
  "question.review": "Duyệt câu hỏi",
  "question.duplicate": "Đánh dấu câu trùng",
  "collection.create": "Tạo bộ sưu tập",
  "collection.update": "Sửa bộ sưu tập",
  "collection.delete": "Xóa bộ sưu tập",
  "examset.create": "Tạo đề từ ngân hàng",
  "examset.generate": "Sinh mã đề",
  "examset.delete": "Xóa đề đã tạo",
  "user.update": "Cập nhật tài khoản",
  "user.password": "Đổi mật khẩu",
  "data.export": "Tải toàn bộ dữ liệu",
  "system.cleanup": "Dọn dẹp dữ liệu tạm",
};
