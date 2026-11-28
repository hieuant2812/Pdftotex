#!/bin/bash
# Khôi phục từ một bản sao lưu trong backups/. GHI ĐÈ dữ liệu hiện có.
#   bash deploy/home/restore.sh 20261128T020000Z
# (mốc thời gian là phần giữa tên file, ví dụ backups/mathexam-20261128T020000Z.dump)
set -euo pipefail
cd "$(dirname "$0")/../.."
STAMP="${1:-}"
if [ -z "$STAMP" ]; then
  echo "Các bản sao lưu hiện có:"; ls backups/*.dump 2>/dev/null | sed -E 's/.*mathexam-(.*)\.dump/  \1/' || echo "  (chưa có)"
  echo "Chạy lại kèm mốc thời gian, ví dụ: bash deploy/home/restore.sh <mốc>"; exit 1
fi
C=(docker compose -f docker-compose.home.yml)
"${C[@]}" stop web worker
"${C[@]}" --profile tools run --rm -it backup sh /scripts/restore.sh /backups "$STAMP"
"${C[@]}" run --rm --no-deps --user root web chown -R app /data/storage
bash deploy/home/start.sh
