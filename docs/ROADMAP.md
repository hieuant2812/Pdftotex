# Lộ trình

| Phase | Nội dung | Trạng thái |
|---|---|---|
| 1 – Foundation | Kiến trúc, xác thực, database + RLS, Dashboard, upload, trình xem tài liệu, storage, job nền, AI Provider Manager, khung mức độ + danh mục dạng toán | **Hoàn thành** (28/11/2026) |
| 2 – OCR & tách câu | Đọc trang bằng AI miễn phí (Gemini) hoặc chép-dán qua chat miễn phí, ra mã trondethi; kiểm tra cấu trúc; sửa câu; xuất .tex. Còn lại: bbox từng câu, ghép câu qua trang | **Phần chính xong** (28/11/2026) |
| 3 – AI Toán | Giải + đề xuất dạng và mức (Gemini miễn phí hoặc chép-dán), kiểm tra đáp án độc lập bằng SymPy, mã câu theo quy ước giáo viên, nhận đề xuất một lần bấm. Còn lại: thử với key Gemini thật, kiểm tra hình học/xác suất (SymPy chưa mô tả được) | **Phần chính xong** (28/11/2026) |
| 4 – TikZ Studio | Geometry Engine (chiếu xiên, cạnh thấy/khuất tính bằng mặt và tia nhìn), bảng biến thiên, bảng xét dấu (SymPy), PGFPlots, biểu đồ, editor, biên dịch XeLaTeX thật, kiểm tra hình, phiên bản, giáo viên duyệt, gắn vào câu và xuất file. Còn lại: AI dựng mô hình hình học từ đề (chưa làm), hình tròn xoay (nón, trụ, cầu), phép chiếu song song khác | **Phần chính xong** (28/11/2026) |
| 5 – LaTeX Studio | Template Manager (mẫu của giáo viên), editor, sandbox biên dịch, báo lỗi, xuất .tex/.zip/.json/PDF | |
| 6 – Kiểm duyệt & Ngân hàng | Màn hình duyệt 3 khu vực, phiên bản, autosave, tìm kiếm ngữ nghĩa, phát hiện trùng, collections | |
| 7 – Exam Builder | Tạo đề theo ma trận (mặc định 4:3:3), nhiều mã đề, đáp án, hướng dẫn chấm, đặc tả | |
| 8 – Production | Bảo mật nâng cao, hiệu năng, giám sát, chi phí, sao lưu, triển khai | |

## Đầu vào cần từ giáo viên
- ~~Quy ước ID câu hỏi~~: đã chốt `T<lớp>-C<chương>-B<bài>-D<dạng 3 số>-<mức>-<số thứ tự>` (xem LATEX_EXPORT.md).
- Preamble / `.sty` của mẫu LaTeX để biên dịch thử.
- Tên chương, tên bài tương ứng mã C/B; danh mục dạng toán THCS 6–9 (nếu dùng).
- Key Gemini miễn phí (aistudio.google.com) nếu muốn đọc tự động; không có key vẫn dùng chép-dán.
- Vài đề PDF thật (rõ, mờ, 2 cột, ảnh chụp) làm bộ nghiệm thu OCR.
