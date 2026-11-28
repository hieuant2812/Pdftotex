# Chạy MathExam AI trên máy Mac và mở từ mọi nơi

Hướng dẫn này dành cho giáo viên, không cần biết lập trình. MathExam AI sẽ chạy ngay trên máy Mac của Thầy/Cô.
Mở trên chính máy Mac thì vào `http://localhost:3000`. Muốn mở từ điện thoại hay máy ở trường thì dùng
một đường link miễn phí do Cloudflare tạo ra, dạng `https://xxxx.trycloudflare.com`.

**Chi phí:** 0 đồng, không cần thẻ ngân hàng, không cần tài khoản Cloudflare.

**Điều kiện:**
- macOS 13 trở lên. Chạy được cả máy chip Apple (M1, M2, M3, M4) và máy chip Intel.
- Còn trống ít nhất 15 GB ổ đĩa (TeX Live để biên dịch LaTeX chiếm phần lớn) và có 8 GB RAM trở lên.
- Khi Thầy/Cô muốn người khác vào được, máy Mac phải đang bật, không ngủ và có Internet.

---

## Phần A. Cài đặt lần đầu (khoảng 30–45 phút, chủ yếu là chờ tải)

### Bước 1. Cài Docker Desktop
Docker là phần mềm chạy MathExam AI cùng database, XeLaTeX và Python trong một "hộp" riêng, không ảnh hưởng máy.

1. Vào https://www.docker.com/products/docker-desktop/ và bấm **Download for Mac**.
   Chọn **Apple Silicon** nếu máy dùng chip M1/M2/M3/M4, hoặc **Intel** nếu máy dùng chip Intel.
   Muốn biết máy dùng chip gì: menu Táo → **Giới thiệu về máy Mac này**, xem dòng "Chip" hoặc "Bộ xử lý".
2. Mở file `Docker.dmg` vừa tải, kéo biểu tượng Docker vào thư mục **Applications**.
3. Mở **Docker** từ Launchpad. Bấm **Accept** điều khoản. Docker Desktop miễn phí cho cá nhân và giáo dục.
   Có thể chọn **Skip** ở bước đăng nhập, không cần tài khoản Docker.
4. Đợi đến khi góc dưới bên trái cửa sổ Docker hiện chữ **Engine running** (màu xanh).
5. Nên tăng bộ nhớ cho Docker: bấm biểu tượng bánh răng **Settings** → **Resources** → kéo **Memory** lên ít nhất **4 GB** → **Apply & restart**.

### Bước 2. Tải MathExam AI về máy
1. Mở ứng dụng **Terminal** (bấm `Cmd + Space`, gõ `Terminal`, Enter).
2. Gõ (hoặc dán) dòng sau rồi Enter:
   ```
   git clone https://github.com/hieuant2812/pdftotex.git ~/MathExam
   ```
   Nếu máy hỏi cài **Command Line Developer Tools**, bấm **Cài đặt**, chờ xong rồi gõ lại dòng trên.
3. Mã nguồn nằm trong thư mục **MathExam** ở thư mục người dùng (Finder → Đi → Thư mục Nhà, phím tắt `Shift + Cmd + H`).

### Bước 3. Khởi động lần đầu
1. Trong Finder mở **MathExam** → **deploy** → **home**.
2. Bấm đúp vào **Bat-dau.command**.
   - Nếu macOS báo không mở được vì "nhà phát triển không xác định": bấm chuột phải vào file → **Mở** → **Mở**.
   - Nếu Terminal hỏi quyền truy cập thư mục, bấm **Cho phép**.
3. Cửa sổ Terminal hiện tiến trình. **Lần đầu mất 10–20 phút** vì phải tải và đóng gói TeX Live, Node, PostgreSQL.
   Script tự làm hết: tạo mật khẩu ngẫu nhiên trong file `.env`, tạo database, chạy migration (cập nhật cấu trúc dữ liệu)
   và nạp 686 dạng toán.
4. Khi xong, Terminal in ra hai dòng:
   ```
   Trên máy này: http://localhost:3000
   Từ điện thoại/máy khác: https://xxxx-xxxx-xxxx.trycloudflare.com
   ```
   Trình duyệt sẽ tự mở trang `http://localhost:3000`. Đường link Cloudflare cũng được lưu trong file **LINK.txt** trong thư mục MathExam.

### Bước 4. Tạo tài khoản quản trị
1. Ở trang vừa mở, bấm **Đăng ký** và tạo tài khoản của Thầy/Cô.
   **Người đăng ký đầu tiên tự động là quản trị viên**, nên hãy đăng ký ngay sau khi khởi động lần đầu.
2. Nếu không muốn người lạ có link tự đăng ký: mở file `.env` trong thư mục MathExam bằng TextEdit
   (file ẩn, trong Finder bấm `Shift + Cmd + .` để thấy), đổi `ALLOW_REGISTRATION=true` thành `ALLOW_REGISTRATION=false`,
   lưu lại, rồi bấm đúp **Bat-dau.command** lần nữa. Sau đó, đồng nghiệp muốn dùng thì Thầy/Cô bật lại tạm thời.

### Bước 5. (Tùy chọn) Nhập API key Gemini miễn phí
Vào **Cài đặt** trong MathExam AI, chọn Gemini và dán API key lấy tại https://aistudio.google.com/apikey.
Không có key vẫn dùng được cách "sao chép prompt sang chat AI miễn phí rồi dán kết quả về".

---

## Phần B. Dùng hằng ngày

| Việc | Làm gì |
|---|---|
| Bật MathExam AI | Mở Docker Desktop, đợi **Engine running**, rồi bấm đúp **Bat-dau.command**. Các lần sau chỉ mất khoảng 1 phút. |
| Lấy đường link cho điện thoại | Xem dòng cuối trong cửa sổ Terminal hoặc file **LINK.txt**. **Link đổi mỗi lần khởi động lại.** |
| Tắt | Bấm đúp **Tat.command**. Dữ liệu vẫn được giữ nguyên. |
| Sao lưu | Bấm đúp **Sao-luu.command**. Bản sao lưu nằm trong thư mục **MathExam/backups**, giữ 30 ngày. Nên chép thư mục này sang Google Drive hoặc USB mỗi tuần. |
| Cập nhật bản mới | Bấm đúp **Cap-nhat.command**. Script tự sao lưu trước, tải mã mới, chạy migration rồi khởi động lại. |

**Giữ máy không ngủ khi cho người khác dùng:** Cài đặt hệ thống → **Màn hình khóa** (hoặc **Pin/Bộ tiết kiệm năng lượng**)
→ chọn không cho máy tự ngủ khi đang cắm sạc. Gập máy MacBook cũng làm máy ngủ và link ngừng hoạt động.

**Bật cùng máy:** Docker Desktop → Settings → General → bật **Start Docker Desktop when you sign in**.
MathExam AI tự chạy lại khi Docker bật, nhưng link Cloudflare sẽ là link mới: bấm đúp **Bat-dau.command** để xem link.

---

## Phần C. Những điều cần biết

- **Đường link Cloudflare miễn phí** (Quick Tunnel) không cần tài khoản, nhưng Cloudflare ghi rõ là để dùng thử và
  **không cam kết luôn hoạt động**. Mỗi lần khởi động lại sẽ có link mới. Muốn link cố định cần mua tên miền riêng
  (khoảng vài trăm nghìn đồng/năm) và tạo tunnel có tài khoản Cloudflare. Khi cần, em sẽ hướng dẫn thêm.
- Qua link Cloudflare, mỗi lần tải lên tối đa khoảng **100 MB** (giới hạn của Cloudflare). Tải nhiều PDF lớn thì chia thành nhiều lần,
  hoặc tải trên chính máy Mac qua `http://localhost:3000` (không giới hạn này).
- Ai có link và có tài khoản đều vào được. Không gửi link ở nơi công khai. Dùng mật khẩu mạnh cho tài khoản quản trị.
- File **`.env`** chứa mật khẩu database và khóa mã hóa API key. **Không gửi file này cho ai, không đưa lên GitHub.**
  Nên chép một bản `.env` vào USB riêng: mất file này thì không mở được các API key đã lưu.
- Dữ liệu (database, PDF, file xuất) nằm trong Docker, không nằm trong thư mục MathExam. **Không bấm "Delete" volume
  `mathexam-ai_pgdata` hoặc `mathexam-ai_storage` trong Docker Desktop**, nếu không sẽ mất dữ liệu.
  Xóa thư mục MathExam rồi tải lại vẫn giữ dữ liệu, miễn là giữ file `.env` cũ.

## Phần D. Khi gặp lỗi

| Hiện tượng | Cách xử lý |
|---|---|
| "Docker chưa chạy" | Mở Docker Desktop, đợi **Engine running**, chạy lại **Bat-dau.command**. |
| Đóng gói bị dừng với chữ `Killed` | Tăng Memory cho Docker lên 4–6 GB (Phần A, Bước 1.5) rồi chạy lại. |
| "Chưa lấy được link Cloudflare" | Kiểm tra Internet rồi chạy lại **Bat-dau.command**. Trên máy vẫn dùng được `http://localhost:3000`. |
| Trang báo lỗi sau khi cập nhật | Chạy lại **Bat-dau.command** (script luôn chạy migration trước khi bật web). |
| Cần xem lỗi chi tiết để gửi em | Trong Terminal: `cd ~/MathExam && docker compose -f docker-compose.home.yml logs --tail 100 web worker` rồi chép kết quả gửi em. |

**Khôi phục từ bản sao lưu** (chỉ khi thật cần, sẽ ghi đè dữ liệu hiện tại): trong Terminal gõ
`cd ~/MathExam && bash deploy/home/restore.sh` để xem danh sách mốc, rồi `bash deploy/home/restore.sh <mốc>` và gõ `KHOIPHUC` khi được hỏi.
