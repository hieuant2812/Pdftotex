# LaTeX Engine và xuất bản

## Trạng thái triển khai (Phase 5 + 7)
- **Mẫu dựng sẵn** (`builtin`, không cần gói ngoài): macro riêng `\meSetMa`, `\mePhan`, `\meCau`, `\meLoiGiai`; chân trang "Trang x/y" theo từng mã đề; cột phương án tự chọn 4/2/1 theo độ dài; bảng đáp án, hướng dẫn chấm (thang điểm THPT 2025: TN 0,25; Đ/S 0,1/0,25/0,5/1; TLN 0,5), bảng đặc tả.
- **Mẫu gói `trondethi`** của giáo viên: tải `trondethi.sty` trong Quản lý mẫu (file này KHÔNG có trong repository). Sinh `\cauhinhtron{...}`, `\tieudede`, `\cauTN/\cauDS/\cauTLN`, `\dethi{mã}`, `\tatcadapan` hoặc `\inngoaichuong`.
- **Mẫu riêng**: soạn tay (chưa tự sinh đề vì không có lệnh câu hỏi).
- Hộp cát hiện tại (`src/server/latex/sandbox.ts`): thư mục tạm riêng mỗi lần, `ulimit` CPU/bộ nhớ/kích thước file, `-no-shell-escape`, `openin_any=p`, `openout_any=p`, lọc trước `\write18`, Lua, `\openout/\openin`, gói shell-escape, `\input` đường dẫn tuyệt đối hoặc `..`, `^^`. **Chưa** chạy trong container không mạng: nên bổ sung khi triển khai (mục bên dưới là thiết kế đích).
- Exam Builder: mỗi mã đề lưu bản chụp câu + đáp án (`exam_set_versions`); trộn theo seed nên sinh lại cho kết quả giống hệt.


## Template mặc định: mẫu của giáo viên
Nguồn: `docs/reference/latex/TOAN12_C2_BAI6.tex` (Toán 12, Chương II, Bài 6). Cấu trúc một bài học:

```
\baihoc{6}{Vectơ trong không gian}
\lithuyet            % lí thuyết: dinhnghia, dinhli, chuy, nhanxet
\viduminhhoa         % ví dụ: \subsubsection{dạng}, vidu, viduds
\luyentap            % bài tập: \phanbt{...} + các môi trường bai
```

Ánh xạ loại câu hỏi → macro (cấu hình trong `latex_templates.question_mapping`, không hard-code):

| Loại câu | Mã sinh ra |
|---|---|
| Trắc nghiệm 4 phương án | `\begin{bai} nội dung \pa{A}{B}{C}{D}\dapso{<chữ cái>. <giải ngắn>}\end{bai}` |
| Đúng/sai | `\begin{bai} nội dung \begin{dungsai} \y ý a \oDS ... \end{dungsai}\dapso{a) Đúng; b) Sai; ...}\end{bai}` |
| Trả lời ngắn | `\begin{bai} nội dung \otraloi\dapso{<số>}\end{bai}`; cuối phần là `\phieutln` |
| Tự luận | `\begin{bai} nội dung \dongke{<số dòng>}\dapso{...}\end{bai}` |
| Ví dụ có lời giải | `\begin{vidu} ... \begin{loigiai}\tuduy ... \giai ...\end{loigiai}\end{vidu}`; ví dụ đúng/sai dùng `viduds` |
| Hình | `\hinh{\begin{tikzpicture}...\end{tikzpicture}}` |
| Vectơ | `\vt{AB}` |

Tiêu đề nhóm: `\phanbt{Trắc nghiệm nhiều phương án lựa chọn}`, `\phanbt{Trắc nghiệm đúng/sai}`, `\phanbt{Trả lời ngắn}`, `\phanbt{Tự luận}`.

**Còn thiếu:** file mẫu chỉ có phần thân. Cần preamble / `.sty` / `.cls` định nghĩa các lệnh trên và style TikZ (`an`, `dcdam`, `dcchinh`, `dcnhan`, `dcxam`, `vecto`) để biên dịch thử.

## Template thứ hai: ngân hàng câu hỏi / đề thi (gói `trondethi`)
Nguồn: `docs/reference/latex/T10_D06_khoang_doan.tex` (Toán 10, C1-B2, 100 câu). Mỗi câu một lệnh, metadata nằm trong tuỳ chọn:

| Loại câu | Mã sinh ra |
|---|---|
| Trắc nghiệm | `\cauTN[id=<ID>,muc=<NB/TH/VD>,loigiai={...}]{đề}{PA đúng}{PA}{PA}{PA}` – phương án **đầu tiên** là đáp án đúng, gói tự đảo |
| Đúng/sai | `\cauDS[id=..,muc=..,loigiai={... a) Đúng. b) Sai. ...}]{đề}{\y{ý a}{d} \y{ý b}{s} \y{ý c}{..} \y{ý d}{..}}` |
| Trả lời ngắn | `\cauTLN[id=..,muc=..,loigiai={...}]{đề}{đáp án}` – đáp án là đối số cuối, tối đa 4 ký tự |

ID trong file mẫu: `T10-C1-B2-D06-NB-001` (lớp-chương-bài-dạng-mức-số thứ tự). Hệ thống dùng đúng mẫu này với số dạng theo danh mục 686 dạng (`D124` thay cho số tự đánh `D06`); xem DATABASE_SCHEMA.md mục Mã câu hỏi. File xuất dùng mã này cho `id=`; câu chưa chọn dạng tạm dùng mã nội bộ.

Kiểm tra tự động trước khi xuất (đã có trong `src/lib/latex/checks.ts`): đúng số đối số, đủ `id/muc/loigiai`, ID đúng mẫu và không trùng, mức trong ID khớp `muc`, đúng 4 ý `\y{..}{d|s}`, kết luận a)–d) trong lời giải khớp cờ d/s, 4 phương án khác nhau, đáp án TLN là số ≤ 4 ký tự; với dạng tập hợp trên R, tính lại phép giao/hợp/hiệu/phần bù và đếm số nguyên để đối chiếu đáp án.

## Template Manager
- Tải `.tex`/`.sty`, đọc preamble, nhận diện `\usepackage`, `\newcommand`/`\def`, `\newenvironment`, lưu vào `latex_templates.detected`.
- Nhiều template; mỗi template có `engine` (mặc định XeLaTeX cho tiếng Việt), ánh xạ câu hỏi, cấu hình lời giải/đáp án/hình.

## Biên dịch trong sandbox (bắt buộc)
- Container riêng, không mạng (`--network none`), file hệ thống chỉ đọc, thư mục làm việc tạm, người dùng không đặc quyền.
- `-no-shell-escape`, `openin_any=p`, `openout_any=p` (paranoid), chặn `\write18`, `\input`/`\include` đường dẫn tuyệt đối hoặc `..`, `\openout`, `\directlua`/`\luaexec` (LuaLaTeX) bằng bộ lọc trước khi biên dịch.
- Giới hạn CPU, RAM, thời gian (ví dụ 60 giây), dung lượng đầu ra; danh sách package được phép.
- Kết quả: PDF + log; lỗi được phân tích thành dòng/thông báo cho LaTeX Editor.

## Xuất bản
- `.tex` (nhúng TikZ trực tiếp), `.zip` (tex + template + README hướng dẫn biên dịch), `.json`, PDF biên dịch thử.
- Tùy chọn: không lời giải / kèm lời giải / đáp án riêng / từng câu / câu đã chọn / theo chủ đề / theo mức độ / chỉ câu đã duyệt.
- Chặn xuất bản cuối khi còn lỗi biên dịch hoặc lỗi Critical chưa xử lý; sau khi xuất, mở lại file (giải nén, biên dịch lại) để xác nhận toàn vẹn.
