# MathExam AI Professional

Nền tảng web giúp giáo viên Toán THCS–THPT chuyển đề thi PDF/ảnh thành câu hỏi chuẩn hóa: có ID, mức độ NB–TH–VD, đáp án, lời giải, hình TikZ và mã LaTeX biên dịch được, qua bước giáo viên kiểm duyệt.

> **Trạng thái: đủ 8 phase, mọi module trong menu đều chạy thật.** Phần chưa kiểm thử được (key AI thật, Docker, Supabase) ghi rõ ở cuối trang và trong [docs/TESTING.md](docs/TESTING.md). Xem [docs/ROADMAP.md](docs/ROADMAP.md).

## Dùng ngay trên máy Mac
Không cần biết lập trình: cài Docker Desktop, tải mã về, bấm đúp `deploy/home/Bat-dau.command`.
Máy Mac chạy MathExam AI và tạo một đường link Cloudflare miễn phí để mở từ điện thoại hay máy khác.
Xem [docs/HUONG_DAN_CHAY_TREN_MAC.md](docs/HUONG_DAN_CHAY_TREN_MAC.md).

## Phase 1 có gì

| Module | Trạng thái | Kiểm thử |
|---|---|---|
| Đăng ký / đăng nhập / đăng xuất, phiên an toàn, giới hạn tần suất | Hoàn thành | unit + tích hợp + e2e |
| Database PostgreSQL 27 bảng, migration, Row Level Security | Hoàn thành | tích hợp (RLS thật với role thường) |
| Upload PDF/JPG/PNG/WEBP: kéo thả, nhiều file, gộp một đề hoặc mỗi file một đề | Hoàn thành | unit + e2e |
| Kiểm tra file bằng magic bytes, chặn PDF có JavaScript/nhúng file, chặn file mã hóa | Hoàn thành | unit + e2e |
| Tách trang PDF thành ảnh (Poppler), thumbnail, lưu object storage | Hoàn thành | tích hợp + e2e |
| Phân tích chất lượng ảnh: mờ, tương phản thấp, ảnh chụp nghiêng; chế độ tăng tương phản | Hoàn thành | unit + e2e |
| Trình xem tài liệu: thumbnail, zoom (cả Ctrl+cuộn), pan, xoay, chọn trang xử lý, đánh dấu vùng câu hỏi / hình vẽ (11 loại hình) / vùng OCR, bấm vùng → nhảy tới trang và vị trí | Hoàn thành | e2e |
| Hàng đợi job bền vững trên PostgreSQL + worker riêng: retry, hủy, tiếp tục từ trang dở, tự thu hồi job kẹt | Hoàn thành | tích hợp |
| Dashboard số liệu thật, biểu đồ theo tháng và theo lớp, hoạt động gần đây | Hoàn thành | tích hợp + e2e |
| History: tác vụ nền + nhật ký hoạt động (audit log) | Hoàn thành | e2e |
| AI Provider Manager: Anthropic / OpenAI / Gemini / máy chủ tương thích OpenAI, API key mã hóa AES-256-GCM, model riêng cho 7 tác vụ, fallback, đơn giá | Hoàn thành phần cấu hình | Kiểm tra kết nối thật **chưa thử với API key hợp lệ** |
| Khung mức độ NB–TH–VD (VD gộp VDC cũ), mẫu ma trận 4:3:3, danh mục 686 dạng toán lớp 10–12 | Dữ liệu + schema | tích hợp |
| Lưu trữ Supabase Storage | Đã viết adapter | **Chưa thử** (chưa có dự án Supabase) |

## Phase 2 có gì (đọc đề thành câu hỏi, miễn phí)

| Module | Trạng thái | Kiểm thử |
|---|---|---|
| Bộ đọc/ghi mã trondethi (`\cauTN`, `\cauDS`, `\cauTLN`), kiểm tra cấu trúc, khóa lạ, ID trùng, lời giải mâu thuẫn đáp án | Hoàn thành | unit (đọc đủ 100 câu file mẫu của giáo viên) |
| Đọc đề bằng AI (Gemini miễn phí hoặc nhà cung cấp khác), dự phòng nhiều model, xử lý hết lượt miễn phí | Hoàn thành | tích hợp với máy chủ Gemini giả lập; **chưa thử key thật** |
| Chế độ chép-dán qua chat AI miễn phí: chép ảnh, chép lời nhắc, xem trước lỗi trước khi lưu | Hoàn thành | e2e với một trang đề Toán 11 thật |
| Danh sách câu: hiển thị công thức (KaTeX), sửa bằng mã, chốt mức NB/TH/VD, lịch sử phiên bản | Hoàn thành | tích hợp + e2e |
| Xuất file `.tex` cho gói trondethi (đáp án đúng đặt đầu; câu chưa có đáp án để dạng chú thích) | Hoàn thành | tích hợp + e2e; máy chủ đã có XeLaTeX: file ngân hàng mẫu biên dịch được với trondethi.sty; file xuất từ đề thật chưa biên dịch thử |

## Phase 3 có gì (giải, phân loại, kiểm tra đáp án, miễn phí)

| Module | Trạng thái | Kiểm thử |
|---|---|---|
| Mã câu theo quy ước giáo viên `T<lớp>-C<chương>-B<bài>-D<dạng>-<mức>-<số>`, đổi mức chỉ đổi phần mức, giữ mã cũ để tra cứu, dạng tự thêm từ D901 | Hoàn thành | unit + tích hợp + e2e |
| AI giải + đề xuất dạng và mức (Gemini miễn phí hoặc chép-dán), không ghi đè đáp án in sẵn, không tự duyệt | Hoàn thành | tích hợp với máy chủ Gemini giả lập + e2e chép-dán; **chưa thử key thật** |
| Kiểm tra đáp án độc lập bằng SymPy (PT, BPT, giá trị, đồng nhất thức, tập hợp, đếm số nguyên); đáp án bị bác không được nhận, không được xuất | Hoàn thành | unit (chạy SymPy thật) + tích hợp + e2e |
| Nhận đề xuất dạng/mức một lần bấm (cấp mã) | Hoàn thành | e2e |

## Phase 4 có gì (TikZ Studio)

| Module | Trạng thái | Kiểm thử |
|---|---|---|
| Bộ máy hình học: chiếu xiên, nét thấy/khuất tính theo mặt của khối và tia nhìn (không do AI gán); mẫu chóp, lăng trụ, hộp, lập phương, tứ diện, tam giác, tiếp tuyến; điểm trung điểm, tỉ số, chân đường vuông góc, giao điểm; thiết diện, giao tuyến | Hoàn thành | unit + tích hợp + e2e |
| Bảng biến thiên, bảng xét dấu (SymPy tính hoặc nhập tay có kiểm tra), đồ thị PGFPlots có tiệm cận, biểu đồ thống kê | Hoàn thành | unit + tích hợp (biên dịch thật) + e2e |
| Trình soạn mã, biên dịch XeLaTeX an toàn, xem trước, kiểm tra hình (đủ cạnh, đúng nét khuất, kích thước) | Hoàn thành | tích hợp + e2e |
| Lưu, phiên bản, khôi phục, gắn vào câu hỏi, giáo viên duyệt; xuất file `.tex` dùng hình đã duyệt | Hoàn thành | tích hợp + e2e |

## Phase 5 có gì (LaTeX Studio)

| Module | Trạng thái | Kiểm thử |
|---|---|---|
| Quản lý mẫu: mẫu dựng sẵn, mẫu gói `trondethi` của giáo viên (tải `.sty`), mẫu riêng; nhận diện gói/lệnh/môi trường/style TikZ | Hoàn thành | tích hợp + e2e |
| Sinh tài liệu từ đề hoặc từ câu chọn trong ngân hàng (bản ngân hàng hoặc bản đề), soạn tay, tự lưu, phiên bản, khôi phục | Hoàn thành | tích hợp + e2e |
| Biên dịch XeLaTeX thật trong hộp cát tiến trình (chặn lệnh nguy hiểm, giới hạn CPU/bộ nhớ/thời gian), xem trước từng trang, lỗi chỉ đúng dòng | Hoàn thành | tích hợp + e2e |
| Xuất `.pdf`, `.zip` (mở lại kiểm tra CRC từng file), `.tex`, `.json`; bản cuối bị chặn khi còn lỗi biên dịch hoặc lỗi câu hỏi | Hoàn thành | tích hợp + e2e |

## Phase 6 có gì (Ngân hàng câu hỏi)

| Module | Trạng thái | Kiểm thử |
|---|---|---|
| Tìm theo mã (kể cả mã cũ), tìm nội dung không dấu và gần đúng (trigram), lọc lớp/loại/mức/dạng/trạng thái/bộ sưu tập/thẻ/hình/đáp án | Hoàn thành | tích hợp + e2e |
| Phát hiện câu gần trùng (độ tương tự trigram, **không phải tìm kiếm ngữ nghĩa bằng AI**), đánh dấu bản trùng | Hoàn thành | tích hợp |
| Màn hình duyệt 3 khu vực (ảnh trang gốc, xem trước, mã LaTeX), bản nháp tự lưu, phím tắt, duyệt/yêu cầu sửa/từ chối có ghi chú | Hoàn thành | tích hợp + e2e |
| Bộ sưu tập, thẻ, tạo tài liệu LaTeX từ câu đã chọn | Hoàn thành | tích hợp |

## Phase 7 có gì (Exam Builder)

| Module | Trạng thái | Kiểm thử |
|---|---|---|
| Ma trận loại câu × mức (mặc định THPT 2025: 12 TN, 4 Đ/S, 6 TLN; tỉ lệ 4:3:3, tự chỉnh từng ô), xem trước số câu có trong ngân hàng, báo ô thiếu | Hoàn thành | unit + tích hợp + e2e |
| Chọn câu xoay vòng theo dạng toán, chỉ câu đã duyệt (tùy chọn), bỏ câu trùng và câu thiếu đáp án, tránh câu đã dùng ở đề khác, ghim câu, đổi từng câu | Hoàn thành | tích hợp + e2e |
| Nhiều mã đề trộn theo seed (tái lập được), đáp án tính lại theo phương án đã trộn, hướng dẫn chấm, bảng đặc tả, đáp án CSV; hoặc xuất bằng gói `trondethi` (`\dethi`) | Hoàn thành | tích hợp (biên dịch thật) + e2e |

## Công cụ khác

| Module | Trạng thái | Kiểm thử |
|---|---|---|
| Math Toolkit: giải PT/BPT, đạo hàm, nguyên hàm, tích phân, giới hạn, rút gọn/phân tích, tổ hợp (SymPy, bộ đọc biểu thức riêng, không eval); thống kê mẫu số liệu theo SGK Toán 10 | Hoàn thành | unit + tích hợp + e2e |
| AI Math Assistant: giải một câu bằng model đã cấu hình hoặc chép-dán prompt sang AI miễn phí, kiểm tra lại bằng SymPy | Hoàn thành | tích hợp + e2e chép-dán; **chưa thử key thật** |
| TikZ: hình nón/trụ/nón cụt/cầu (đường sinh biên tiếp xúc đúng elip đáy); dựng mô hình hình học từ đề bài bằng AI chép-dán (AI chỉ mô tả điểm, máy tính nét thấy/khuất) | Hoàn thành | unit + e2e |

## Phase 8 có gì (vận hành)

| Module | Trạng thái | Kiểm thử |
|---|---|---|
| Tài khoản: sửa hồ sơ, đổi mật khẩu (đăng xuất các phiên khác), xem/đăng xuất phiên, tải toàn bộ dữ liệu của mình (.zip) | Hoàn thành | tích hợp + e2e |
| Trang quản trị: khóa/mở tài khoản (thu hồi phiên), cấp/bỏ quyền admin (luôn còn ít nhất 1 admin), hàng đợi job, job kẹt, lượt gọi AI, biên dịch, dung lượng | Hoàn thành | tích hợp + e2e (chặn giáo viên thường) |
| Dọn dẹp định kỳ trong worker (phiên hết hạn, log job cũ, file xuất cũ), `npm run cleanup` | Hoàn thành | tích hợp |
| Sao lưu/khôi phục `npm run backup`, `scripts/restore.sh` (kiểm tra checksum) | Hoàn thành | đã chạy thử sao lưu và khôi phục vào database mới, số liệu khớp |
| Header bảo mật (CSP, `object-src 'none'`, COOP, HSTS khi đặt `ENABLE_HSTS=1`) | Hoàn thành | kiểm tra header thật |

## Cài đặt nhanh (máy phát triển)

Yêu cầu: Node.js 20+, PostgreSQL 14+, Poppler (`pdfinfo`, `pdftoppm`), Python 3 (bộ kiểm tra SymPy: `npm run mathcheck:setup`), TeX Live có XeLaTeX cho TikZ Studio (xem docs/DEPLOYMENT.md).

```bash
npm install
cp .env.example .env              # sửa DATABASE_URL, APP_ENCRYPTION_KEY...

# Tạo database và role (chạy bằng tài khoản quản trị PostgreSQL)
psql -c "CREATE ROLE mathexam_owner LOGIN PASSWORD '...';"
psql -f scripts/create-db-role.sql           # tạo role ứng dụng mathexam_app (không BYPASSRLS)
psql -c "CREATE DATABASE mathexam OWNER mathexam_owner;"
psql -d mathexam -c "CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS unaccent;"

npm run db:migrate                # dùng DATABASE_ADMIN_URL, nạp luôn danh mục dạng toán
npm run dev                       # web: http://localhost:3000
npm run worker                    # tiến trình worker (terminal khác)
```

Người đăng ký đầu tiên trở thành quản trị viên. Đặt `ALLOW_REGISTRATION=false` để đóng đăng ký sau đó.

## Kiểm thử

```bash
npm test                 # unit + tích hợp (cần PostgreSQL test, xem docs/TESTING.md)
npm run test:e2e         # trình duyệt thật, cần web + worker đang chạy (E2E_BASE_URL)
npm run typecheck
```

Kết quả gần nhất: 172/172 test unit + tích hợp, 33/33 bước e2e (biên dịch XeLaTeX và SymPy thật).

Ảnh Docker (`docker-compose.home.yml`) đã chạy thử trên Linux: DB mới, migration, 33/33 bước e2e, sao lưu và khôi phục.

**Chưa kiểm thử được:** gọi Gemini/AI bằng key thật (chỉ thử với máy chủ giả lập và key sai), chạy trên máy Mac thật, link Cloudflare, Supabase Storage. Hộp cát biên dịch là giới hạn ở mức tiến trình, chưa phải container tách mạng (xem docs/SECURITY.md).

## Tài liệu

- [ARCHITECTURE.md](docs/ARCHITECTURE.md): kiến trúc, module, luồng dữ liệu
- [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md): bảng, quan hệ, RLS
- [API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md): REST API
- [AI_PIPELINE.md](docs/AI_PIPELINE.md): pipeline AI có trạng thái, provider manager
- [TIKZ_ENGINE.md](docs/TIKZ_ENGINE.md): thiết kế TikZ Engine (Phase 4)
- [LATEX_EXPORT.md](docs/LATEX_EXPORT.md): LaTeX Studio, mẫu, hộp cát biên dịch, xuất bản, Exam Builder
- [SECURITY.md](docs/SECURITY.md): bảo mật
- [TESTING.md](docs/TESTING.md): kiểm thử
- [DEPLOYMENT.md](docs/DEPLOYMENT.md): triển khai, quản trị, sao lưu
- [ROADMAP.md](docs/ROADMAP.md): lộ trình 8 phase
- [docs/reference/](docs/reference/): tài liệu chuyên môn do giáo viên cung cấp
