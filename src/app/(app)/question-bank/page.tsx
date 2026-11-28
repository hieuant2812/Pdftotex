import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "Question Bank" };
export default function Page() {
  return (
    <ComingSoon
      href="/question-bank"
      planned={[
        "Tìm theo ID, nội dung, chủ đề, lớp, mức độ, dạng toán, loại câu hỏi, nguồn, năm học",
        "Lọc câu đã duyệt / chưa duyệt",
        "Tìm kiếm ngữ nghĩa bằng vector search (pgvector), ví dụ: “10 câu Toán 12 về cực trị có tham số m, mức vận dụng”",
        "Phát hiện câu trùng hoặc gần giống, liên kết/gộp sau khi giáo viên xác nhận",
        "Collections và folders",
      ]}
    />
  );
}
