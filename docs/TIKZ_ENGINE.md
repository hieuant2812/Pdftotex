# TikZ Engine (thiết kế cho Phase 4)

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
