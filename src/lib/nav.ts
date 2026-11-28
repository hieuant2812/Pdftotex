import type { IconName } from "@/components/icons";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Giai đoạn triển khai theo ROADMAP; null = đã có trong Phase 1. */
  phase: number | null;
  description: string;
  /** Chỉ hiện với quản trị viên. */
  adminOnly?: boolean;
}

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard", phase: null, description: "Tổng quan đề, trang, câu hỏi và hoạt động." },
  { href: "/exams", label: "Exam Studio", icon: "studio", phase: null, description: "Tải đề, xem trang, đánh dấu vùng câu hỏi và hình vẽ." },
  { href: "/question-bank", label: "Question Bank", icon: "bank", phase: null, description: "Ngân hàng câu hỏi: tìm theo ID, nội dung, chủ đề, lớp, mức độ; tìm gần đúng không dấu; phát hiện câu gần trùng; duyệt câu; bộ sưu tập." },
  { href: "/ai-assistant", label: "AI Math Assistant", icon: "assistant", phase: null, description: "Giải một câu bằng AI miễn phí (Gemini) hoặc chép-dán prompt, kiểm tra lại đáp án bằng SymPy." },
  { href: "/tikz-studio", label: "TikZ Studio", icon: "tikz", phase: null, description: "Tái dựng hình phẳng, hình không gian (nét thấy/khuất), đồ thị, bảng biến thiên, bảng xét dấu bằng TikZ/PGFPlots." },
  { href: "/latex-editor", label: "LaTeX Studio", icon: "latex", phase: null, description: "Soạn LaTeX với preview, biên dịch trong sandbox, quản lý template (hỗ trợ trondethi: \\cauTN, \\cauDS, \\cauTLN)." },
  { href: "/exam-builder", label: "Exam Builder", icon: "builder", phase: null, description: "Tạo đề từ ngân hàng theo ma trận NB–TH–VD cấu hình được (mặc định 4:3:3), nhiều mã đề, đáp án, hướng dẫn chấm." },
  { href: "/math-toolkit", label: "Math Toolkit", icon: "toolkit", phase: null, description: "Giải phương trình, bất phương trình, đạo hàm, nguyên hàm, tích phân, giới hạn, rút gọn bằng SymPy; thống kê mẫu số liệu; bảng biến thiên/xét dấu qua TikZ Studio." },
  { href: "/history", label: "History", icon: "history", phase: null, description: "Tác vụ xử lý nền và nhật ký hoạt động." },
  { href: "/admin", label: "Admin", icon: "shield", phase: null, adminOnly: true, description: "Quản lý tài khoản giáo viên, hàng đợi xử lý, lượt gọi AI, dọn dẹp." },
  { href: "/settings", label: "Settings", icon: "settings", phase: null, description: "Tài khoản và cấu hình nhà cung cấp AI." },
];
