# AI Pipeline

## Trạng thái hiện tại (Phase 1)
- **Đã có:** hàng đợi job bền vững, worker, tiến độ, retry/hủy/tiếp tục; AI Provider Manager (cấu hình, mã hóa key, kiểm tra kết nối, model theo tác vụ, fallback, đơn giá); bảng ghi chi phí; khung mức độ và danh mục dạng toán để phân loại.
- **Chưa có:** gọi AI để OCR, tách câu, phân loại, giải toán, sinh TikZ (Phase 2–4). Chưa kiểm thử kết nối với API key hợp lệ vì chưa có key; e2e chỉ xác nhận hệ thống gọi thật và báo lỗi đúng khi key sai.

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
