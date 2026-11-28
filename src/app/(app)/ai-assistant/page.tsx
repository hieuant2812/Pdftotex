import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "AI Math Assistant" };
export default function Page() {
  return (
    <ComingSoon
      href="/ai-assistant"
      planned={[
        "Giải chuẩn, ngắn gọn, chi tiết, theo phương pháp lớp cụ thể, theo hướng dẫn chấm",
        "Ưu tiên phương pháp trong chương trình THCS 6–9 / THPT 10–12",
        "Kiểm tra độc lập bằng SymPy: nghiệm, đạo hàm, tính tương đương, đáp án trắc nghiệm",
        "Mọi lời giải AI có trạng thái kiểm duyệt, giáo viên duyệt trước khi dùng",
      ]}
    />
  );
}
