# AI Pipeline

## Trạng thái hiện tại (Phase 2)
- **Phase 1:** hàng đợi job bền vững, worker, tiến độ, retry/hủy/tiếp tục; AI Provider Manager (cấu hình, mã hóa key, kiểm tra kết nối, model theo tác vụ, fallback, đơn giá); bảng ghi chi phí; khung mức độ và danh mục dạng toán.
- **Phase 2 – đọc đề thành câu hỏi, chạy được KHÔNG tốn phí:**
  - Job `questions.extract`: gửi ảnh từng trang (đã xoay, JPEG ≤ 2000px) + lời nhắc cho model của tác vụ OCR. Có `generate` cho Gemini, Anthropic, OpenAI, máy chủ tương thích OpenAI.
  - Đầu ra là **mã trondethi** (`\cauTN`, `\cauDS`, `\cauTLN`) thay vì JSON: giáo viên đọc/sửa được, model viết LaTeX ổn định hơn JSON có dấu `\`.
  - Hết lượt miễn phí: 429 theo phút → chờ đúng `retryDelay` của Google (≤ 65 giây) rồi thử lại; 429 theo ngày → chuyển model dự phòng; mọi model hết lượt → các trang còn lại chuyển trạng thái **Cần chép-dán**, job vẫn thành công.
  - **Chế độ chép-dán** (không cần key): ảnh trang + đúng lời nhắc ấy, giáo viên dán vào Gemini/ChatGPT bản miễn phí rồi dán kết quả về. Cả hai đường đi qua cùng bộ đọc `src/lib/trondethi.ts` và cùng bộ kiểm tra.
  - Kết quả thô lưu nguyên văn ở `page_extractions`; đọc lại trang chỉ thay câu chưa được giáo viên sửa.
  - Đáp án: **không đoán**. Chỉ lấy từ bảng đáp án in sẵn. Nét khoanh tay bị bỏ qua (đề Toán 11 thật Thầy gửi có 2/6 câu khoanh sai). Mức NB/TH/VD của AI chỉ là đề xuất (`difficulty_ai`), giáo viên chốt (`difficulty`).
- **Chưa kiểm thử với API key Gemini thật** (chưa có key): đã kiểm thử với máy chủ giả lập đúng định dạng request/response/lỗi 429 của Gemini, và với key Anthropic sai (lỗi 401 thật được báo ở từng trang).
- **Chưa có:** cắt câu theo vùng (bbox) trên trang, ghép câu bị cắt sang trang sau (mới đánh dấu `% TIEP-TRANG-SAU`), giải toán/kiểm tra đáp án (Phase 3), TikZ (Phase 4).

## Pipeline mục tiêu (mỗi bước là một job, chạy lại được độc lập)

```
document.ingest      tách trang, ảnh, chất lượng                     (Phase 1 ✔)
layout.detect        bố cục 1/2 cột, vùng câu/hình/bảng, thứ tự đọc   (Phase 2)
ocr.region           văn bản tiếng Việt + công thức → LaTeX, bbox, confidence
question.extract     tách câu, cấu trúc cha–con (4a, 4b...), đáp án in sẵn
metadata.suggest     đề xuất metadata đề → giáo viên xác nhận
question.classify    mức độ NB/TH/VD + lý do + dạng toán (math_problem_types)  (Phase 3)
question.solve       lời giải theo cấp lớp + kiểm tra SymPy độc lập
figure.classify      loại hình (11 loại)                              (Phase 4)
figure.tikz          mô hình hình học → TikZ → biên dịch → so sánh → giáo viên xác nhận
latex.render         sinh LaTeX theo template giáo viên                (Phase 5)
latex.compile        biên dịch trong sandbox
```

Mỗi job ghi `checkpoint` sau từng đơn vị việc (trang, vùng, câu). Khi lỗi, chỉ job đó được thử lại; các bước đã xong không chạy lại.

## Tách AI theo tác vụ
Mỗi tác vụ có prompt nhỏ, đầu ra JSON có schema (kiểm tra bằng zod trước khi ghi DB), model riêng trong `ai_task_routes`:

| Tác vụ | Ghi chú |
|---|---|
| `ocr` | Model có vision. Không đoán ký hiệu: vùng có `confidence` thấp → `verification_status = needs_review`. |
| `classification` | Đầu vào: nội dung câu + mô tả 3 mức trong `cognitive_levels` + danh sách dạng toán của đúng lớp. Đầu ra: mức, lý do, dạng, độ tin cậy. Không phân loại theo độ dài câu. |
| `math_reasoning` | Giải theo chương trình lớp; kết quả luôn qua kiểm tra công cụ (SymPy) và không coi hai lần gọi cùng model là hai nguồn độc lập. |
| `tikz_generation` / `tikz_review` | Nên dùng hai model khác nhau. |
| `latex_repair` | Đọc log biên dịch, đề xuất sửa; giáo viên duyệt. |
| `editing` | Chuẩn hóa trình bày, không đổi số liệu. Có kiểm tra so khớp số liệu trước/sau. |

## Fallback và chi phí
- Route `priority = 0` là chính; lỗi mạng/5xx/429 hết số lần thử thì chuyển sang route có `priority` lớn hơn (`fallback_route_id`).
- Mỗi lần gọi ghi `ai_usage_records` (token vào/ra, chi phí = token × đơn giá cấu hình, độ trễ, thành công/lỗi). Dashboard hiển thị tổng chi phí.

## Nguyên tắc
- AI tạo nội dung → luôn ở trạng thái chờ duyệt.
- `validation_reports.checker_kind` phân biệt `ai_confidence`, `tool_check`, `teacher`; không gộp thành một điểm tổng.
- Không hard-code kết quả AI; test dùng dữ liệu tạo thật (PDF/ảnh sinh bằng pdf-lib, sharp), không dùng kết quả giả.
