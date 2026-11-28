# Lộ trình

| Phase | Nội dung | Trạng thái |
|---|---|---|
| 1 – Foundation | Kiến trúc, xác thực, database + RLS, Dashboard, upload, trình xem tài liệu, storage, job nền, AI Provider Manager, khung mức độ + danh mục dạng toán | **Hoàn thành** (28/11/2026) |
| 2 – OCR & tách câu | Phân tích bố cục 1/2 cột, OCR tiếng Việt + công thức, bounding box + confidence, tách câu cha–con, đề xuất metadata, sinh ID | Tiếp theo |
| 3 – AI Toán | Phân loại NB/TH/VD + dạng toán, giải toán theo lớp, SymPy kiểm tra, đáp án | |
| 4 – TikZ Studio | Geometry Engine, cạnh thấy/khuất, bảng biến thiên, bảng xét dấu, PGFPlots, editor, preview, kiểm tra | |
| 5 – LaTeX Studio | Template Manager (mẫu của giáo viên), editor, sandbox biên dịch, báo lỗi, xuất .tex/.zip/.json/PDF | |
| 6 – Kiểm duyệt & Ngân hàng | Màn hình duyệt 3 khu vực, phiên bản, autosave, tìm kiếm ngữ nghĩa, phát hiện trùng, collections | |
| 7 – Exam Builder | Tạo đề theo ma trận (mặc định 4:3:3), nhiều mã đề, đáp án, hướng dẫn chấm, đặc tả | |
| 8 – Production | Bảo mật nâng cao, hiệu năng, giám sát, chi phí, sao lưu, triển khai | |

## Đầu vào cần từ giáo viên
- Quy ước ID câu hỏi (file mẫu hiện chỉ có quy ước tên file `TOAN12_C2_BAI6`).
- Preamble / `.sty` của mẫu LaTeX để biên dịch thử.
- Tên chương, tên bài tương ứng mã C/B; danh mục dạng toán THCS 6–9 (nếu dùng).
- API key nhà cung cấp AI cho Phase 2.
- Vài đề PDF thật (rõ, mờ, 2 cột, ảnh chụp) làm bộ nghiệm thu OCR.
