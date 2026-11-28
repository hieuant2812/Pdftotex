# LaTeX Engine và xuất bản (thiết kế cho Phase 5)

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

**Còn thiếu:** file mẫu chỉ có phần thân. Cần preamble / `.sty` / `.cls` định nghĩa các lệnh trên và style TikZ (`an`, `dcdam`, `dcchinh`, `dcnhan`, `dcxam`, `vecto`) để biên dịch thử. Ghi chú từ buổi làm việc trước có nhắc gói `trondethi` (`\cauTN`, `\cauDS`, `\cauTLN`); nếu giáo viên vẫn dùng cho đề thi, sẽ thêm thành template thứ hai.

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
