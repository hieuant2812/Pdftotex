# Triển khai và quản trị

## Thành phần cần chạy
1. **PostgreSQL 14+** (tự host hoặc Supabase).
2. **Web**: `npm run build && npm start` (Node 20+), sau reverse proxy HTTPS.
3. **Worker**: `npm run worker` – ít nhất một tiến trình; có thể chạy nhiều để xử lý song song.
4. **Poppler** (`poppler-utils`) và **Python 3 + SymPy** trên máy chạy web và worker: `npm run mathcheck:setup` tạo `.venv-mathcheck`; hoặc đặt `MATHCHECK_PYTHON` trỏ tới Python có `sympy==1.14.0`. Ảnh Docker đã cài sẵn.
5. **TeX Live** cho TikZ Studio trên máy chạy web: `apt-get install texlive-xetex texlive-pictures texlive-latex-recommended texlive-latex-extra texlive-fonts-recommended lmodern` (cần `xelatex`, `pdftocairo`, `pdfinfo`). Biên dịch chạy với `-no-shell-escape`, `openin_any=p`, `openout_any=p`, thư mục tạm riêng, giới hạn 40 giây, tối đa 2 lần song song. Ảnh Docker đã cài sẵn.
6. **Storage**: thư mục bền vững (`STORAGE_LOCAL_DIR`, gắn volume) hoặc Supabase Storage (bucket **private**).

## Docker (chưa kiểm thử trong môi trường phát triển)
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

## Sao lưu
- DB: `pg_dump -Fc` hằng ngày + giữ 30 bản; với Supabase bật PITR.
- Storage: đồng bộ thư mục/bucket sang nơi lưu thứ hai hằng ngày.
- `APP_ENCRYPTION_KEY`: lưu trong trình quản lý bí mật, tách khỏi bản sao lưu DB.
- Diễn tập khôi phục định kỳ.
