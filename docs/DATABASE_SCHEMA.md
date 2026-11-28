# Lược đồ database

Nguồn chuẩn: `db/migrations/*.sql` (chạy bằng `npm run db:migrate`, ghi nhận trong `schema_migrations`). Tất cả khóa chính là UUID (`gen_random_uuid()`), trừ bảng log dùng `bigserial`. Mọi bảng chính có `created_at`/`updated_at` (trigger), xóa mềm bằng `deleted_at` khi phù hợp.

## Nhóm bảng

### Người dùng
| Bảng | Mục đích |
|---|---|
| `users` | Giáo viên/quản trị. Email duy nhất (không phân biệt hoa thường), mật khẩu scrypt, `role` admin/teacher. |
| `sessions` | Phiên đăng nhập; chỉ lưu SHA-256 của token, có hạn và thu hồi. |

### Tài liệu nguồn
| Bảng | Mục đích |
|---|---|
| `exams` | Đề thi: metadata (tên, môn, cấp, lớp, năm học, học kỳ, loại đề, trường, thời gian, người ra đề, ghi chú), `status` theo pipeline, `ai_metadata_suggestion` (Phase 2, chờ giáo viên xác nhận). |
| `exam_files` | File gốc của đề (một PDF hoặc nhiều ảnh): `storage_key`, `sha256`, kích thước, số trang. |
| `exam_pages` | Từng trang đã tách thành ảnh: kích thước, DPI, `rotation`, `skew_correction`, `is_selected`, `quality` (JSON: blurScore, contrast, skewAngle...). |
| `document_regions` | Vùng trên trang (câu hỏi, hình vẽ + loại hình, vùng OCR...). `bbox` chuẩn hóa [0,1] theo ảnh gốc. Phase 2 thêm `raw_text`, `latex_text`, `confidence`, `verification_status`. |

### Câu hỏi (dùng từ Phase 2)
| Bảng | Mục đích |
|---|---|
| `questions` | `public_id` cố định, cấu trúc cha–con (`parent_id`, `sub_label`), nguồn (đề/trang/vùng/bbox), lớp, chủ đề, `question_type`, mức độ (`difficulty` giáo viên chốt, `difficulty_ai` + lý do + độ tin cậy), `level_framework`, `problem_type_id`, nội dung OCR gốc và chuẩn hóa, 4 trạng thái kiểm định + trạng thái duyệt của giáo viên. |
| `question_options` | Phương án A–D hoặc các ý a–d của câu đúng/sai. |
| `question_solutions` | Nhiều lời giải theo chế độ (chuẩn, ngắn gọn, chi tiết, tọa độ...), nguồn AI/giáo viên, kết quả kiểm tra công cụ. |
| `question_metadata`, `question_tags` | Metadata mở rộng, thẻ. |
| `question_versions` | Ảnh chụp toàn bộ câu ở mỗi lần sửa (OCR, AI chuẩn hóa, giáo viên sửa, khôi phục). Không ghi đè. |
| `question_collections`, `question_collection_items` | Bộ sưu tập / thư mục lồng nhau. |

### Phân loại (theo tài liệu của tổ chuyên môn, migration 003)
| Bảng | Mục đích |
|---|---|
| `cognitive_levels` | Khung `gdpt2018`: NB, TH, VD (VD gộp VD và VDC cũ). Khung `legacy`: NB, TH, VD, VDC để nhập đề cũ. Ràng buộc `questions_level_in_framework` cấm VDC ở khung hiện hành. |
| `math_problem_types` | 686 dạng toán lớp 10–12. `key` = `Toán|<lớp>|C<chương>-B<bài>-D<dạng>`. Nạp từ `db/seeds/math_problem_types.csv`; dạng bị bỏ khỏi file được đánh dấu `is_active=false`, không xóa. |
| `matrix_templates` | Mẫu tỉ lệ mức độ cho Exam Builder. Mẫu hệ thống: NB 40 – TH 30 – VD 30. |

### TikZ, LaTeX, xuất bản
`tikz_diagrams` (mô hình hình học JSON, mã TikZ, trạng thái kiểm định), `tikz_versions`, `latex_templates` (preamble, cấu hình ánh xạ câu hỏi → macro), `exports`.

### Pipeline, kiểm định, chi phí, nhật ký
| Bảng | Mục đích |
|---|---|
| `ai_jobs` | Hàng đợi job bền vững: trạng thái, ưu tiên, `checkpoint`, tiến độ, số lần thử, khóa worker, yêu cầu hủy. |
| `ai_job_logs` | Nhật ký từng job. |
| `validation_reports` | Kết quả kiểm định theo 9 chiều, mức `critical/warning/info`, `checker_kind` phân biệt AI / công cụ / giáo viên. |
| `ai_provider_configs` | Nhà cung cấp AI; API key mã hóa AES-256-GCM, chỉ lưu thêm 4 ký tự cuối. |
| `ai_task_routes` | Model cho từng tác vụ, nhiệt độ, token, timeout, retry, đơn giá, chuỗi fallback. |
| `ai_usage_records` | Token và chi phí từng lần gọi AI. |
| `audit_logs` | Nhật ký thao tác (chỉ thêm, không sửa/xóa). |

## Row Level Security

- Ứng dụng đặt `app.user_id`, `app.user_role` bằng `set_config(..., true)` ở đầu mỗi transaction.
- Bảng có `owner_id`: chính sách `app_owns(owner_id)` (chủ sở hữu hoặc `system`).
- Bảng con (phương án, lời giải, phiên bản...): quyền theo bản ghi cha.
- `admin` quản lý tài khoản và đọc nhật ký, **không** tự động đọc đề của giáo viên khác.
- Dữ liệu tham chiếu (`cognitive_levels`, `math_problem_types`, template hệ thống): ai cũng đọc, chỉ `system` sửa.
- `FORCE ROW LEVEL SECURITY` để cả role sở hữu bảng cũng bị áp chính sách. Role ứng dụng `mathexam_app` phải là `NOSUPERUSER NOBYPASSRLS` (test tích hợp kiểm tra điều này).

## Bổ sung Phase 2 (004_extraction.sql)
- `page_extractions`: mỗi lần đọc một trang (nguồn `ai`/`manual`, model, phiên bản lời nhắc, **nguyên văn kết quả**, trạng thái `parsed/parse_failed/empty/superseded`, số câu, số lỗi, báo cáo). RLS theo `owner_id`.
- `exam_pages.extraction_status` (`not_started/queued/done/needs_manual/failed`) + `extraction_message`.
- `questions.extraction_id`, `sort_index`, `has_figure`, `issues` (danh sách lỗi/cảnh báo của bộ kiểm tra).

## Mã câu hỏi (005_question_codes.sql)
Quy ước giáo viên chốt ngày 28/11/2026: `T<lớp>-C<chương>-B<bài>-D<số dạng 3 chữ số>-<NB|TH|VD>-<số thứ tự 3 chữ số>`, ví dụ `T10-C1-B2-D124-TH-007`.
- `questions.code`, `code_seq`: duy nhất theo (giáo viên, mã) và (giáo viên, dạng, số thứ tự). Số thứ tự riêng mỗi dạng, không lặp giữa các mức.
- Đổi mức: giữ số thứ tự, chỉ đổi phần mức. Đổi dạng: số thứ tự mới. Mã cũ lưu ở `question_code_aliases` (tìm theo mã cũ vẫn ra câu) và không bao giờ được cấp lại.
- Câu chưa chọn dạng chưa có mã, dùng `public_id` nội bộ (MATH-…).
- `math_problem_types.owner_id`: dạng giáo viên tự thêm, số từ 901 trong mỗi lớp, chỉ người tạo thấy. Danh mục hệ thống có `owner_id` NULL.

## Index chính
`exams(owner_id, created_at)`, `exam_pages(exam_id, page_number)`, `document_regions(page_id)`, `questions(grade, difficulty, question_type)`, GIN trigram trên `questions.content` và `math_problem_types.name`, `ai_jobs(priority, run_after) WHERE status='queued'`.

## Migration 008–011 (Phase 5–8)
- `008_latex_studio`: `latex_templates` thêm `kind` (builtin/trondethi/custom), `description`; bảng `latex_template_files` (file mẫu trong storage, sha256), `latex_documents` (mã nguồn, trạng thái biên dịch, lỗi, PDF), `latex_document_versions`; `exports` thêm `document_id`, `filename`, `size_bytes`, `sha256`, `checks`, `verified`.
- `009_question_bank`: extension `unaccent`, hàm `app_unaccent()` + GIN trigram trên nội dung không dấu; `questions.review_note`; index cho duyệt và bộ sưu tập.
- `010_exam_builder`: `exam_sets` (cấu hình ma trận, câu đã chọn, ô thiếu, tài liệu LaTeX), `exam_set_versions` (bản chụp câu và đáp án từng mã đề).
- `011_qualified_rls_functions`: viết rõ schema `public.` trong hàm RLS để `pg_dump/pg_restore` (search_path rỗng) chạy được.
- Mọi bảng mới bật `FORCE ROW LEVEL SECURITY` theo chủ sở hữu (bảng con theo bảng cha).

## Dự kiến bổ sung
- Tìm kiếm ngữ nghĩa: `CREATE EXTENSION vector`; cột `questions.embedding` + HNSW (cần model embedding; hiện dùng trigram).
- Tên chương/bài cho `math_problem_types` khi giáo viên cung cấp; danh mục THCS 6–9.
