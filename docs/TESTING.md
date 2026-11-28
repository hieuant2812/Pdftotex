# Kiểm thử

## Chuẩn bị database test
```bash
psql -c "CREATE ROLE mathexam_owner LOGIN PASSWORD 'owner_dev_pw';"
psql -c "CREATE ROLE mathexam_app LOGIN PASSWORD 'app_dev_pw' NOSUPERUSER NOBYPASSRLS;"
psql -c "CREATE DATABASE mathexam_test OWNER mathexam_owner;"
psql -d mathexam_test -c "CREATE EXTENSION pgcrypto; CREATE EXTENSION pg_trgm;"
DATABASE_ADMIN_URL=postgres://mathexam_owner:owner_dev_pw@localhost:5432/mathexam_test npm run db:migrate
```
Đổi URL bằng `TEST_DATABASE_URL` / `TEST_DATABASE_ADMIN_URL` nếu khác mặc định. Cần Poppler (`pdfinfo`, `pdftoppm`).

## Lệnh
| Lệnh | Nội dung |
|---|---|
| `npm run test:unit` | Không cần DB. |
| `npm run test:integration` | PostgreSQL thật, role thường (RLS có hiệu lực), storage đĩa tạm. |
| `npm test` | Cả hai. |
| `npm run test:e2e` | Chromium thật qua Playwright; cần web (`npm run build && npm start`) và worker đang chạy, đặt `E2E_BASE_URL`. Ảnh chụp lưu ở `test-results/e2e`. |

## Kết quả lần chạy gần nhất (28/11/2026, Phase 2)
- Unit: 53/53 đạt (thêm 15 test bộ đọc trondethi).
- Tích hợp: 23/23 đạt (thêm 7 test đọc đề với máy chủ Gemini giả lập).
- End-to-end: 22/22 bước đạt. Bước chép-dán chạy với bản chép trang 1 đề Toán 11 thật (`E2E_PASTE_FILE`); file đề thật KHÔNG đưa vào repository (repository đang công khai).

## Phạm vi
**Unit** – bbox ↔ góc xoay (4 góc, khứ hồi); ID câu hỏi; scrypt; AES-GCM (sai khóa, dữ liệu bị sửa); token phiên; rate limiter; magic bytes PDF/JPEG/PNG/WEBP; file .exe đổi đuôi; đuôi không khớp; PDF có JavaScript; file rỗng/quá lớn/sai định dạng; làm sạch tên file; đọc số trang và kích thước PDF; render đúng DPI; giảm DPI khổ lớn; PDF hỏng; phát hiện ảnh mờ, tương phản thấp, tăng tương phản; ước lượng góc nghiêng 3°, −2,5°, 5° (sai số ≤ 0,5°).

**Tích hợp** – admin đầu tiên, email trùng, đóng đăng ký; đăng nhập đúng/sai, log đăng nhập thất bại; phiên hết hạn; PDF 3 trang → 3 trang ảnh + thumbnail trong storage, không lưu nhị phân trong DB; nhiều ảnh gộp một đề, ảnh nghiêng có cảnh báo; job gián đoạn chạy lại chỉ làm trang thiếu; PDF hỏng thất bại một lần không thử lại; vượt số trang; job kẹt được thu hồi, không bị hai worker lấy trùng, hủy job; RLS giữa hai giáo viên và với admin, không ngữ cảnh thì không thấy gì; xoay/bỏ chọn trang, đánh dấu vùng, số liệu Dashboard; 686 dạng toán, khung NB/TH/VD, mẫu 4:3:3; cấm VDC ở khung hiện hành; API key mã hóa, route và fallback.

**End-to-end** – chuyển hướng khi chưa đăng nhập; đăng ký (kiểm tra mật khẩu yếu); chặn file độc hại; upload PDF + metadata, tách trang; zoom, chuyển trang, xoay; bỏ chọn trang; đánh dấu vùng câu hỏi và hình không gian; tải lại vẫn giữ dữ liệu; bảng chất lượng + tăng tương phản; sửa thông tin đề; ảnh chụp nghiêng được cảnh báo và lưu chỉnh nghiêng; Dashboard số liệu thật; History; Settings AI (key không lộ, kiểm tra kết nối trả lỗi thật với key sai); module chưa làm không có nút giả; giáo viên khác nhận 404; giao diện điện thoại; đăng xuất → API trả 401.

## Phase 2
**Unit** – đọc file ngân hàng `T10_D06_khoang_doan.tex` (100 câu, đúng 60/20/20, bỏ lệnh trong chú thích, VDC → VD có cảnh báo); sinh lại mã rồi đọc lại không mất thông tin; lỗi thiếu phương án, phương án trùng, `muc` sai, khóa lạ, DS thiếu ý / cờ sai / lời giải mâu thuẫn, ngoặc không đóng, ID trùng; chế độ đọc đề giữ thứ tự phương án, thiếu `dung=` là chưa biết đáp án; xuất kiểu ngân hàng bỏ khóa nội bộ và không xuất câu thiếu đáp án.

**Tích hợp** – request đúng định dạng Gemini (key ở header, ảnh JPEG `inline_data`, system instruction); tạo câu có cấu trúc, phương án đúng/sai, ghi lượt dùng; hết lượt trong ngày → model dự phòng; giới hạn theo phút → chờ `retryDelay` rồi thử lại; mọi model hết lượt → trang chuyển chép-dán và không gọi thêm; dán kết quả tạo câu; đọc lại giữ câu đã sửa, phiên bản v1/v2; xuất file; RLS giữa hai giáo viên.

**End-to-end** – mở Tách câu hỏi; lời nhắc đúng trang; xem trước báo lỗi khi dán mã thiếu; dán kết quả có khối ```latex; lưu, hiển thị công thức; sửa câu thêm `dung=`, chốt mức, v2; tải file .tex; đọc bằng AI với key sai báo lỗi 401 thật ở từng trang, không tạo câu giả, trang đã chép-dán vẫn giữ "Đã đọc".

## Chưa kiểm thử được
- Kết nối nhà cung cấp AI với API key hợp lệ, gồm cả đọc đề bằng Gemini thật (chưa có key).
- Biên dịch file .tex xuất ra với trondethi.sty (máy chủ phát triển chưa có XeLaTeX/LuaLaTeX).
- Supabase Storage (chưa có dự án Supabase).
- Dockerfile / docker-compose (môi trường phát triển hiện tại không chạy được Docker daemon).
- PDF scan thật của giáo viên (mới dùng PDF/ảnh tạo bằng code). Nên chạy thử với vài đề thật trước khi dùng rộng.
