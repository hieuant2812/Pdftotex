# Kiến trúc MathExam AI Professional

## 1. Khảo sát ban đầu

Dự án bắt đầu từ repository trống (chưa có website ngân hàng đề cũ để tích hợp), nên kiến trúc được thiết kế mới. Lựa chọn công nghệ:

| Thành phần | Lựa chọn | Lý do |
|---|---|---|
| Web + API | Next.js 15 (App Router), TypeScript | Một codebase cho giao diện và REST API; server component đọc DB trực tiếp; hệ sinh thái lớn, dễ thuê người bảo trì. |
| Giao diện | Tailwind CSS v4 | Nhanh, nhất quán, không phụ thuộc thư viện UI nặng. |
| Database | PostgreSQL 14+ (tương thích Supabase) | Quan hệ phức tạp (đề → trang → vùng → câu → ý con → lời giải → phiên bản), RLS, full-text/trigram, pgvector cho Phase 6. Không khóa vào một nhà cung cấp. |
| Truy cập DB | SQL thuần qua `pg`, migration file `.sql` | Lược đồ và RLS viết một nơi, chạy được cả Postgres thường lẫn Supabase; không có lớp ORM che giấu truy vấn. |
| Xác thực | Tự xây (scrypt + phiên lưu DB) | Chạy được không cần dịch vụ ngoài; có thể thay bằng Supabase Auth sau vì mọi truy vấn chỉ phụ thuộc `app.user_id`. |
| Job nền | Hàng đợi trên PostgreSQL (`FOR UPDATE SKIP LOCKED`) + tiến trình worker riêng | Bền vững khi server khởi động lại, không cần Redis; đủ cho quy mô một trường/tổ chuyên môn. |
| Tách trang PDF | Poppler `pdfinfo` / `pdftoppm` | Render chính xác, nhanh, gọi bằng `execFile` có timeout. |
| Xử lý ảnh | sharp (libvips) | Thumbnail, xoay, CLAHE, đo độ mờ/nghiêng. |
| Lưu trữ file | Adapter: đĩa cục bộ / Supabase Storage | File không nằm trong DB; đổi nơi lưu bằng biến môi trường. |
| AI | Provider Manager nhiều nhà cung cấp, model riêng từng tác vụ | Thay nhà cung cấp không phải viết lại pipeline. |

## 2. Sơ đồ thành phần

```
Trình duyệt (giáo viên)
   │  HTTPS, cookie phiên httpOnly
   ▼
Next.js (web + REST API)  ──────────────►  Object storage (đĩa / Supabase Storage)
   │  withUser(): SET LOCAL app.user_id          ▲
   ▼                                             │
PostgreSQL (RLS)  ◄─── ai_jobs (hàng đợi) ───► Worker (npm run worker)
                                                 │  pdftoppm, sharp, (Phase 2+) AI providers,
                                                 │  SymPy service, LaTeX sandbox
                                                 ▼
                                           Nhà cung cấp AI (Anthropic / OpenAI / Gemini / ...)
```

## 3. 18 module và vị trí trong mã nguồn

| # | Module | Phase | Vị trí |
|---|---|---|---|
| 1 | Frontend Application | 1 | `src/app/(app)`, `src/components` |
| 2 | Backend API | 1 | `src/app/api`, `src/server/http.ts` |
| 3 | Authentication | 1 | `src/server/auth` |
| 4 | Database | 1 | `db/migrations`, `src/server/db.ts`, `src/server/repos` |
| 5 | File Storage | 1 | `src/server/storage` |
| 6 | Document Processing | 1 | `src/server/documents`, `src/server/jobs/ingest.ts` |
| 7 | OCR & Vision | 2 | (dự kiến) `src/server/ai/tasks/ocr.ts` |
| 8 | Math Reasoning | 3 | (dự kiến) service Python SymPy riêng `services/math` |
| 9 | Question Classification | 3 | dùng `cognitive_levels`, `math_problem_types` |
| 10 | TikZ Generation | 4 | xem TIKZ_ENGINE.md |
| 11 | TikZ Validation | 4 | xem TIKZ_ENGINE.md |
| 12 | LaTeX Generation | 5 | xem LATEX_EXPORT.md |
| 13 | LaTeX Compilation (sandbox) | 5 | container riêng, không mạng |
| 14 | Question Bank | 6 | bảng `questions*`, `question_collections*` |
| 15 | Exam Builder | 7 | `matrix_templates` |
| 16 | Export | 5 | bảng `exports` |
| 17 | AI Cost Monitoring | 1 (schema), 2 (ghi nhận) | `ai_usage_records`, đơn giá trong `ai_task_routes` |
| 18 | Audit & Versioning | 1 (audit), 6 (versions) | `audit_logs`, `question_versions`, `tikz_versions` |

## 4. Nguyên tắc thiết kế

1. **Mọi truy vấn dữ liệu đi qua `withUser` / `withSystem`** (`src/server/db.ts`): mở transaction, đặt `app.user_id` và `app.user_role`, để RLS trong PostgreSQL chặn truy cập chéo kể cả khi code có lỗi.
2. **Pipeline có trạng thái, tiếp tục được**: mỗi bước là một job trong `ai_jobs` có `checkpoint`; handler idempotent (ví dụ tách trang bỏ qua trang đã có). Lỗi tạm thời được thử lại với backoff; lỗi vĩnh viễn (PDF hỏng) dừng ngay.
3. **Tách AI theo tác vụ**: OCR, giải toán, phân loại, sinh TikZ, review TikZ, sửa LaTeX, biên tập. Mỗi tác vụ có prompt nhỏ, model riêng, fallback riêng.
4. **Phân biệt 3 loại xác nhận**: độ tin cậy AI (`ai_confidence`), kiểm tra bằng công cụ (`tool_check`: SymPy, trình biên dịch, thuật toán ảnh), giáo viên xác nhận (`teacher`). Cột `checker_kind` trong `validation_reports`.
5. **Không bao giờ tự động "Teacher approved"**: trạng thái này chỉ được đặt từ thao tác của giáo viên.
6. **Truy ngược nguồn**: câu hỏi lưu `source_exam_id`, `source_page_id`, `source_region_id`, `source_bbox` (chuẩn hóa theo ảnh gốc chưa xoay, nên không lệch khi đổi góc xoay).
7. **Không có nút giả**: module chưa triển khai hiển thị rõ "Chưa triển khai · Phase N".

## 5. Luồng Phase 1: tải đề → trang sẵn sàng

1. `POST /api/exams` (multipart): kiểm tra từng file bằng magic bytes, giới hạn dung lượng, chặn PDF nguy hiểm.
2. Trong một transaction: tạo `exams`, ghi file vào storage, tạo `exam_files` (SHA-256 để phát hiện trùng), xếp job `document.ingest`, ghi audit. Lỗi giữa chừng thì rollback và dọn file đã ghi.
3. Worker lấy job → đếm trang (`pdfinfo`) → render từng trang (`pdftoppm`, DPI tự giảm cho khổ lớn) hoặc chuẩn hóa ảnh (xoay theo EXIF) → thumbnail WebP → phân tích chất lượng → `exam_pages` + `validation_reports` (cảnh báo). Cập nhật tiến độ và kiểm tra yêu cầu hủy sau mỗi trang.
4. Giao diện tự làm mới khi còn job chạy; giáo viên xem, xoay, chọn trang, đánh dấu vùng.
