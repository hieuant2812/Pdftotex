# Triển khai và quản trị

## Thành phần cần chạy
1. **PostgreSQL 14+** (tự host hoặc Supabase).
2. **Web**: `npm run build && npm start` (Node 20+), sau reverse proxy HTTPS.
3. **Worker**: `npm run worker` – ít nhất một tiến trình; có thể chạy nhiều để xử lý song song.
4. **Poppler** (`poppler-utils`) và **Python 3 + SymPy** trên máy chạy web và worker: `npm run mathcheck:setup` tạo `.venv-mathcheck`; hoặc đặt `MATHCHECK_PYTHON` trỏ tới Python có `sympy==1.14.0`. Ảnh Docker đã cài sẵn.
5. **TeX Live** cho TikZ Studio trên máy chạy web: `apt-get install texlive-xetex texlive-pictures texlive-latex-recommended texlive-latex-extra texlive-fonts-recommended lmodern` (cần `xelatex`, `pdftocairo`, `pdfinfo`). Biên dịch chạy với `-no-shell-escape`, `openin_any=p`, `openout_any=p`, thư mục tạm riêng, giới hạn 40 giây, tối đa 2 lần song song. Ảnh Docker đã cài sẵn.
6. **Storage**: thư mục bền vững (`STORAGE_LOCAL_DIR`, gắn volume) hoặc Supabase Storage (bucket **private**).

## Chạy trên máy giáo viên (macOS) + link Cloudflare
Hướng dẫn từng bước cho người không chuyên: [HUONG_DAN_CHAY_TREN_MAC.md](HUONG_DAN_CHAY_TREN_MAC.md).
`docker-compose.home.yml` gồm `db`, `web` (chỉ mở 127.0.0.1:3000), `worker`, `tunnel` (Cloudflare Quick Tunnel, profile `tunnel`)
và `backup` (profile `tools`). `deploy/home/start.sh` tạo `.env` ngẫu nhiên lần đầu, build, chạy migration rồi bật mọi dịch vụ;
`stop.sh`, `backup.sh`, `restore.sh`, `update.sh` và các file `.command` để bấm đúp trên macOS.
Đã chạy thử trên Linux x86_64 (Docker 29): build ảnh, DB mới, migration, 33/33 bước e2e qua `http://localhost:3000`, tắt/bật giữ dữ liệu, sao lưu rồi khôi phục.
Chưa thử: máy Mac thật (Apple Silicon/arm64), link Cloudflare (môi trường thử chặn kết nối ra Cloudflare).

## Docker (docker-compose.yml, chạy thử)
```bash
cp .env.example .env    # điền mật khẩu, APP_ENCRYPTION_KEY, APP_URL
docker compose up -d --build
docker compose exec web npm run db:migrate
```
`docker-compose.yml` gồm `db`, `web`, `worker` và volume `storage`.

## Supabase
- Chạy migration bằng connection string của role sở hữu schema (`DATABASE_ADMIN_URL`).
- Tạo role `mathexam_app` (scripts/create-db-role.sql) và dùng nó cho `DATABASE_URL` (pooler chế độ session hoặc transaction đều được vì mọi `set_config` đều nằm trong transaction).
- `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (chỉ ở server), tạo bucket private `mathexam`.

## Quản trị
- Người đăng ký đầu tiên là admin; sau đó đặt `ALLOW_REGISTRATION=false`.
- Theo dõi: `/api/health`, trang History (job lỗi), log worker.
- Job kẹt tự trả về hàng đợi sau 10 phút; job lỗi có nút "Thử lại".
- Cập nhật danh mục dạng toán: sửa `db/seeds/math_problem_types.csv` rồi chạy `npm run db:migrate` (upsert; dạng bị bỏ chuyển `is_active=false`).

- Trang **Admin** (chỉ quản trị viên): khóa/mở tài khoản, cấp quyền admin, hàng đợi job và job kẹt, lượt gọi AI 30 ngày, nút "Dọn dẹp ngay".
- Cấp quyền admin bằng dòng lệnh cho tài khoản đã đăng ký: `npm run db:seed-admin -- email@truong.edu.vn`.
- Worker tự dọn dữ liệu tạm mỗi 6 giờ (phiên hết hạn > 30 ngày, log job xong > 90 ngày, bản xuất bị chặn > 30 ngày, file xuất > 90 ngày); chạy tay: `npm run cleanup`.
- Đặt `ENABLE_HSTS=1` khi đã chạy sau HTTPS.

## Sao lưu
- `DATABASE_ADMIN_URL=... npm run backup -- ./backups`: `pg_dump -Fc` (chạy trong ngữ cảnh RLS `system` để lấy đủ dữ liệu), kiểm tra đọc lại được, nén thư mục storage local, ghi checksum SHA-256. Đặt lịch hằng ngày (cron) và giữ 30 bản; với Supabase bật thêm PITR.
- Khôi phục: `DATABASE_ADMIN_URL=... sh scripts/restore.sh ./backups <mốc>` (kiểm tra checksum, hỏi xác nhận, ghi đè). Đã chạy thử khôi phục vào database mới: số câu, người dùng, migration khớp bản gốc.
- Storage Supabase: sao lưu bucket bằng công cụ của Supabase.
- `APP_ENCRYPTION_KEY`: lưu trong trình quản lý bí mật, tách khỏi bản sao lưu DB.
- Diễn tập khôi phục định kỳ.
