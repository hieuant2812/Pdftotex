import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "TikZ Studio" };
export default function Page() {
  return (
    <ComingSoon
      href="/tikz-studio"
      planned={[
        "Mã TikZ bên trái, hình xem trước bên phải; biên dịch trong sandbox",
        "Geometry Engine: mô hình 3D, phép chiếu xiên/song song, xác định cạnh thấy (nét liền) và cạnh khuất (nét đứt) theo quan hệ che khuất của các mặt",
        "Sinh bảng biến thiên, bảng xét dấu bằng TikZ sau khi phân tích toán học",
        "Đồ thị hàm số bằng PGFPlots giữ đúng hệ trục, tiệm cận, điểm đặc biệt",
        "Kiểm tra hình: điểm chưa định nghĩa, nhãn thiếu/trùng, cạnh bỏ sót, hình vượt khung",
        "Lưu phiên bản, khôi phục, tải mã nguồn",
      ]}
    />
  );
}
