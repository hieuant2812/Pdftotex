import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "Exam Builder" };
export default function Page() {
  return (
    <ComingSoon
      href="/exam-builder"
      planned={[
        "Chọn cấp học, lớp, học kỳ, chủ đề, thời gian, tổng điểm, số câu, hình thức",
        "Phân bố NB–TH–VD (mặc định mẫu 4:3:3, giáo viên cấu hình được); hỗ trợ khung 4 mức cũ có VDC khi nhập đề cũ",
        "Thêm/xóa/đổi câu, đổi thứ tự, chỉnh điểm, nhiều mã đề",
        "Tạo đáp án, lời giải, hướng dẫn chấm, ma trận, bản đặc tả",
        "Giáo viên kiểm duyệt mọi đề trước khi xuất",
      ]}
    />
  );
}
