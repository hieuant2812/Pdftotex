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

## Kết quả lần chạy gần nhất (28/11/2026, Phase 5–8)
- Unit + tích hợp: 172/172 đạt (23 file). End-to-end: 33/33 bước đạt: ngân hàng và duyệt câu, LaTeX Studio (biên dịch thật, lỗi đúng dòng, bản cuối bị chặn khi thiếu đáp án, xuất .zip), Exam Builder (2 mã đề, đáp án CSV, biên dịch), Math Toolkit, AI Math Assistant (chép-dán, SymPy xác nhận/bác), hình nón, đổi mật khẩu, tải dữ liệu, chặn trang quản trị.
- Test mới: `tests/integration/latex.test.ts` (biên dịch thật cả gói trondethi khi có file `.sty`), `bank.test.ts`, `exam-builder.test.ts`, `assistant.test.ts`, `account.test.ts`; `tests/unit/exam-builder.test.ts`, `stats.test.ts`, `revolution.test.ts`, `geometry-prompt.test.ts`.
- Sao lưu và khôi phục đã chạy thử thủ công vào database mới.

## Kết quả Phase 4 (28/11/2026)
- Unit + tích hợp: 138/138 đạt. End-to-end: 27/27 bước đạt (biên dịch XeLaTeX thật).

## Kết quả Phase 3 (28/11/2026)
- Unit + tích hợp: 96/96 đạt. End-to-end: 24/24 bước đạt.

## Kết quả Phase 2 (28/11/2026)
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

## Phase 3
Chuẩn bị bộ kiểm tra: `npm run mathcheck:setup` (venv `.venv-mathcheck` có sympy 1.14.0).

**Unit** – bộ kiểm tra SymPy chạy thật: nghiệm PT mũ, BPT log, giá trị log, biểu thức có biến (kiểm bằng số), đồng nhất thức với biến dương, giao tập, đếm số nguyên; đáp án sai bị bác; chuỗi chèn mã (`__import__`, `open`) và loại lạ đều "chưa kiểm được"; thiếu Python → "chưa kiểm được". Bộ đọc `\giai` (khối ```, VDC → VD, dạng mới, khóa thiếu), diễn giải đáp án TN/DS/TLN, kết luận DS theo từng ý, so đáp án số.

**Tích hợp** – lời nhắc không lộ đáp án in sẵn, chỉ có danh mục đúng lớp; job Gemini giả lập: nhận đáp án đã kiểm, giữ đáp án in sẵn, đáp án in sẵn sai bị báo lệch, đáp án AI sai bị bác, dạng/mức chỉ là đề xuất, không tự duyệt/tự cấp mã, ghi `validation_reports`/`solve_runs`/lượt dùng; xuất file; chạy lại không gửi lại câu đã giải; sửa câu thì câu đó cần giải lại; đọc lại trang vẫn thay câu chỉ do AI giải; hết lượt → báo số câu còn lại, chép-dán đi cùng bộ kiểm tra; không có Python → không câu nào "khớp".

**End-to-end** – mở Giải bằng chép-dán, lời nhắc có danh mục và không lộ đáp án, dán 2 câu (1 đúng, 1 sai cố ý), nhãn "✓ SymPy khớp" / "✗ SymPy không khớp", câu sai không nhận đáp án, bấm "Chấp nhận đề xuất" cấp mã T12-…

## Phase 4 (TikZ Studio)
Cần TeX Live (`texlive-xetex texlive-pictures texlive-latex-extra texlive-fonts-recommended lmodern`) và `poppler-utils`; thiếu thì test biên dịch thất bại, không bỏ qua.

**Unit (20)** – nét khuất do máy tính: chóp tứ giác đều (khuất DC, AD, DS, SO), chóp tam giác SA ⊥ đáy (khuất AC), lăng trụ tam giác (AC, BC, CC'), hình hộp (AD, CD, DD'), lập phương có đường chéo (7 đoạn khuất), thiết diện (A'BD), giao tuyến (O = AC ∩ BD), đoạn khuất một phần; mặt không phẳng, điểm định nghĩa sai bị báo; đối chiếu mã sửa tay (thiếu cạnh, sai nét); BBT có điểm gián đoạn, mũi tên sai chiều; bảng xét dấu sai quy tắc tích; số liệu biểu đồ.

**Tích hợp (22)** – 14 trường hợp bắt buộc dựng và biên dịch thật bằng XeLaTeX ra PNG (tam giác có đường cao, trung tuyến, đường tròn có tiếp tuyến, chóp tam giác, chóp tứ giác, lăng trụ, hình hộp, nhiều cạnh khuất, thiết diện, giao tuyến, đồ thị, bảng biến thiên, bảng xét dấu, biểu đồ); SymPy tính cực trị, tiệm cận, hàm lượng giác cần miền; chặn `\input`, `\csname`, `\write18`, `^^`; lỗi biên dịch có thông báo; lưu gắn câu → chờ duyệt, duyệt, xuất file thay dòng mô tả hình bằng TikZ; sửa sai nét khuất → cần xem lại, mất duyệt, không duyệt được; hình lỗi biên dịch không duyệt được; RLS giữa hai giáo viên.

**End-to-end** – dựng chóp tứ giác đều, danh sách cạnh khuất, biên dịch thật có ảnh, lưu, duyệt; sửa tay nét SD thành liền bị phát hiện, phiên bản 2, nút duyệt bị khóa; đồ thị phân thức và BBT do SymPy tính, biên dịch thật; mã chứa `\input{/etc/passwd}` bị chặn.

## Chưa kiểm thử được
- Giải bằng Gemini thật (chưa có key); chất lượng đặc tả `kiemtra` do model thật viết chưa đo được.
- Kết nối nhà cung cấp AI với API key hợp lệ, gồm cả đọc đề bằng Gemini thật (chưa có key).
- Dockerfile mới có TeX Live chưa build thử (không có Docker daemon); kích thước ảnh tăng khoảng 1 GB.
- Supabase Storage (chưa có dự án Supabase).
- Dockerfile / docker-compose (môi trường phát triển hiện tại không chạy được Docker daemon).
- PDF scan thật của giáo viên (mới dùng PDF/ảnh tạo bằng code). Nên chạy thử với vài đề thật trước khi dùng rộng.
