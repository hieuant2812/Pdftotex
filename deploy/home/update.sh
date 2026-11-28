#!/bin/bash
# Cập nhật MathExam AI lên bản mới nhất trên GitHub: sao lưu trước, tải mã mới, khởi động lại.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -d .git ] || { echo "Thư mục này không phải bản tải bằng git clone. Xem mục Cập nhật trong hướng dẫn." >&2; exit 1; }
if docker compose -f docker-compose.home.yml ps --status running -q db 2>/dev/null | grep -q .; then
  bash deploy/home/backup.sh
fi
git pull --ff-only
bash deploy/home/start.sh "$@"
