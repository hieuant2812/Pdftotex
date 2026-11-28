#!/bin/bash
# Khởi động MathExam AI trên máy này (macOS/Linux có Docker). Chạy: bash deploy/home/start.sh
#   --no-tunnel   chỉ dùng trên máy này, không tạo đường link Cloudflare
# Chạy lại bao nhiêu lần cũng được: không ghi đè .env và dữ liệu đã có.
set -euo pipefail
cd "$(dirname "$0")/../.."
TUNNEL=1; [ "${1:-}" = "--no-tunnel" ] && TUNNEL=0
C=(docker compose -f docker-compose.home.yml)
[ "$TUNNEL" = 1 ] && C+=(--profile tunnel)
say() { printf '\n==> %s\n' "$*"; }

docker info >/dev/null 2>&1 || { echo "Docker chưa chạy. Hãy mở Docker Desktop, đợi nó báo 'Engine running' rồi chạy lại." >&2; exit 1; }

if [ ! -f .env ]; then
  say "Tạo file cấu hình .env (mật khẩu ngẫu nhiên)"
  umask 077
  cat > .env <<ENV
# Tạo tự động bởi deploy/home/start.sh. GIỮ BÍ MẬT file này, không gửi cho ai, không đưa lên GitHub.
DB_OWNER_PASSWORD=$(openssl rand -hex 20)
DB_APP_PASSWORD=$(openssl rand -hex 20)
# Khóa mã hóa API key AI đã lưu. Mất khóa này thì phải nhập lại API key.
APP_ENCRYPTION_KEY=$(openssl rand -hex 32)
# https để cookie đăng nhập luôn có cờ Secure (trình duyệt vẫn chấp nhận trên http://localhost).
APP_URL=https://localhost
ALLOW_REGISTRATION=true
SESSION_DAYS=30
MAX_UPLOAD_MB=50
MAX_FILES_PER_UPLOAD=20
MAX_PDF_PAGES=60
PAGE_RENDER_DPI=170
WORKER_POLL_MS=1500
ENV
fi

say "Đóng gói ứng dụng (lần đầu mất 10-20 phút, các lần sau nhanh)"
[ "${SKIP_BUILD:-0}" = 1 ] || "${C[@]}" build web
say "Khởi động database và cập nhật cấu trúc dữ liệu (migration)"
"${C[@]}" up -d --wait db
"${C[@]}" run --rm --no-deps web npm run db:migrate
say "Khởi động web và worker"
"${C[@]}" up -d

for _ in $(seq 1 60); do curl -fsS -o /dev/null http://localhost:3000/api/health 2>/dev/null && break; sleep 2; done
curl -fsS -o /dev/null http://localhost:3000/api/health || { echo "Web chưa chạy. Xem lỗi: ${C[*]} logs --tail 50 web" >&2; exit 1; }
echo "Trên máy này: http://localhost:3000"
[ "$(uname)" = Darwin ] && open http://localhost:3000 || true

if [ "$TUNNEL" = 1 ]; then
  LINK=""
  for _ in $(seq 1 30); do
    LINK="$("${C[@]}" logs tunnel 2>/dev/null | grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' | grep -v '//api\.' | tail -1 || true)"
    [ -n "$LINK" ] && break; sleep 2
  done
  if [ -n "$LINK" ]; then
    echo "$LINK" > LINK.txt
    echo "Từ điện thoại/máy khác: $LINK  (đã lưu vào LINK.txt; link đổi mỗi lần khởi động lại)"
  else
    echo "Chưa lấy được link Cloudflare. Xem: ${C[*]} logs tunnel" >&2
  fi
fi
