# TikZ Engine

## Trạng thái Phase 4 (đã làm)
- Mã nguồn: `src/lib/tikz/geometry.ts` (bộ máy hình học), `presets.ts` (mẫu hình), `tables.ts` (BBT, bảng xét dấu), `plots.ts` (đồ thị, biểu đồ), `figure.ts` (loại hình, kiểm tra), `src/server/tikz/compile.ts` (biên dịch an toàn), `build.ts` (dựng + kiểm tra), `tools/mathcheck/check.py` (phân tích hàm bằng SymPy).
- Phép chiếu xiên: P(x,y,z) = (x + k·y·cos α, z + k·y·sin α), mặc định α = 40°, k = 0,5. Hướng nhìn v = (−k cos α, 1, −k sin α) chuẩn hóa.
- Cạnh của khối lồi: thấy khi thuộc ít nhất một mặt có pháp tuyến ngoài · v < 0. Đoạn khác (đường phụ, thiết diện, giao tuyến) được cắt tại giao điểm 2D với các cạnh, mỗi đoạn con bắn tia từ trung điểm về phía người nhìn để biết thấy hay khuất. Trường hợp suy biến (khối không lồi, mặt nhìn nghiêng, mặt không phẳng) gắn cờ cần giáo viên xem.
- Điểm: tọa độ, trung điểm, tỉ số, trọng tâm, chân đường vuông góc (lên đường/mặt), giao điểm (đường–đường, đường–mặt), tịnh tiến, điểm trên đường tròn, tiếp điểm, tâm ngoại tiếp, tâm nội tiếp.
- BBT/bảng xét dấu: SymPy tính tập xác định, nghiệm đạo hàm, điểm không xác định, giới hạn, dấu; bảng nhập tay được kiểm tra (x tăng, dấu khớp mũi tên, hàng cuối là tích, có `||` tại điểm không xác định).
- Đồ thị: PGFPlots, tách nhánh tại tiệm cận đứng, vẽ tiệm cận nét đứt, điểm đặc biệt; khung nhìn tự chọn quanh tiệm cận.
- Biên dịch: XeLaTeX `-no-shell-escape`, `openin_any=p`, `openout_any=p`, thư mục tạm, 40 giây, tối đa 2 song song; chặn trước `\input`, `\include`, `\write`, `\csname`, `\catcode`, `^^`...; ảnh PNG qua `pdftocairo`.
- Trạng thái hình: `compiled` / `compile_failed` / `needs_teacher`, chỉ thành `teacher_approved` khi giáo viên bấm duyệt; không duyệt được khi lỗi biên dịch hay còn bước kiểm tra lỗi; sửa thì mất duyệt.
- Xuất file đề: hình đã duyệt thay dòng `\textit{[Hình: ...]}` trong câu (bọc `center`), đầu file ghi gói cần nạp và các câu có hình chưa duyệt.
- Chưa làm: AI dựng mô hình từ đề bài, hình tròn xoay, phép chiếu khác ngoài chiếu xiên.

---
Phần dưới là thiết kế ban đầu (Phase 1).

Phase 1 mới chuẩn bị nền: bảng `tikz_diagrams` (có `geometry_model` JSON), `tikz_versions`, loại hình khi giáo viên đánh dấu vùng hình vẽ (11 loại), và file mẫu của giáo viên `docs/reference/latex/TOAN12_C2_BAI6.tex` để học quy ước vẽ.

## Quy ước rút ra từ file mẫu của giáo viên
- Hình đặt trong `\hinh{\begin{tikzpicture}...}` hoặc minipage bên cạnh nội dung.
- Tùy chọn thường dùng: `scale`, `font=\footnotesize`, `line join=round`, `line cap=round`, `>=Stealth`.
- Cạnh thấy: `line width=.7pt` (hoặc style `dcdam`). Cạnh khuất: `dashed` hoặc style `an`. Vectơ: style `vecto` với màu `dcchinh`/`dcnhan`. Điểm: `\fill (...) circle (.045)`.
- Nhãn đặt bằng `\node[below left] at (...)`, hướng nhãn chọn theo vị trí đỉnh.
- Hình hộp/lập phương dùng phép chiếu xiên với tọa độ 2D đã tính sẵn (3 chữ số thập phân).

TikZ Engine sẽ sinh mã theo đúng các quy ước này (style cấu hình được trong template).

## Mô hình hình học (geometry_model)
```json
{
  "kind": "solid_geometry",
  "projection": { "type": "oblique", "angle": 37, "depthScale": 0.5 },
  "points": { "A": [0,0,0], "B": [3,0,0], "C": [3,3,0], "D": [0,3,0], "S": [1.5,1.5,4] },
  "faces": [["A","B","C","D"], ["S","A","B"], ["S","B","C"], ["S","C","D"], ["S","D","A"]],
  "edges": [{ "from": "A", "to": "B", "role": "object" }, { "from": "S", "to": "H", "role": "auxiliary" }],
  "labels": { "A": "below left" },
  "givens": ["SA ⊥ (ABCD)", "ABCD là hình vuông"]
}
```
Mỗi cạnh được gán `visible | hidden | auxiliary | intersection | projection` **bằng tính toán**, không do AI tự gán.

## Thuật toán cạnh thấy / khuất (bắt buộc)
1. Tính tọa độ chiếu 2D của mọi đỉnh theo phép chiếu đã chọn.
2. Xác định hướng nhìn; với mỗi mặt (đa giác lồi của khối lồi) tính pháp tuyến ngoài, mặt quay về phía người nhìn là mặt thấy.
3. Cạnh của khối lồi là **thấy** nếu thuộc ít nhất một mặt thấy; ngược lại **khuất**.
4. Với khối không lồi, giao tuyến, thiết diện, đường phụ: chia đoạn tại các giao điểm chiếu với cạnh/mặt khác, với mỗi đoạn con lấy trung điểm và kiểm tra tia nhìn có cắt mặt nào nằm trước không (ray casting) → nét liền hoặc nét đứt cho từng đoạn.
5. Trường hợp suy biến (cạnh nằm trên đường viền, mặt song song hướng nhìn, thiếu dữ kiện góc nhìn) → `needs_teacher`.
Không dùng quy tắc "cạnh phía sau theo tọa độ" chung cho mọi cạnh.

## Bảng biến thiên / bảng xét dấu
- AI phân tích toán học trước (đạo hàm, nghiệm, điểm không xác định, giới hạn), SymPy kiểm tra, sau đó mới sinh bảng.
- Dữ liệu bảng ở dạng JSON có cấu trúc (hàng x, f'(x), f(x), nhiều hàng khi cần) → macro TikZ tái sử dụng.
- Kiểm tra: dấu đạo hàm khớp chiều mũi tên, giá trị cực trị khớp f tại điểm tới hạn, ký hiệu `||` tại điểm không xác định.

## Đồ thị hàm số
PGFPlots với `domain`, `samples`, tiệm cận vẽ riêng, điểm đặc biệt tính bằng SymPy; không dùng đường cong trang trí.

## Kiểm tra hình
Biên dịch được; mọi điểm được định nghĩa; nhãn đủ, không trùng; không thiếu cạnh so với mô hình; nét thấy/khuất khớp kết quả tính; không có giao điểm sai; hình nằm trong khung; tọa độ hữu hạn. So sánh bố cục với hình gốc bằng computer vision chỉ là một tín hiệu phụ.

## Bộ test bắt buộc (Phase 4)
14 trường hợp theo yêu cầu (tam giác có đường cao, trung tuyến, đường tròn có tiếp tuyến, chóp tam giác, chóp tứ giác, lăng trụ, hình hộp, nhiều cạnh khuất, thiết diện, giao tuyến, đồ thị, bảng biến thiên, bảng xét dấu, biểu đồ), mỗi hình không gian có test nét liền/nét đứt từng cạnh.
