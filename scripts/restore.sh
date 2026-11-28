#!/bin/sh
# Khôi phục từ bản sao lưu của scripts/backup.sh. GHI ĐÈ dữ liệu hiện có: chỉ chạy trên database/kho đích đã chọn.
#   DATABASE_ADMIN_URL=postgres://... STORAGE_LOCAL_DIR=./storage-data sh scripts/restore.sh ./backups 20261128T050000Z
set -eu
DIR="${1:?thư mục sao lưu}"
STAMP="${2:?mốc thời gian, ví dụ 20261128T050000Z}"
URL="${DATABASE_ADMIN_URL:-${DATABASE_URL:-}}"
[ -n "$URL" ] || { echo "Thiếu DATABASE_ADMIN_URL hoặc DATABASE_URL" >&2; exit 1; }
( cd "$DIR" && sha256sum -c "mathexam-$STAMP.sha256" )
printf "Khôi phục mốc %s vào database này sẽ ghi đè dữ liệu hiện có. Gõ KHOIPHUC để tiếp tục: " "$STAMP"
read -r ok
[ "$ok" = "KHOIPHUC" ] || { echo "Đã hủy."; exit 1; }
PGOPTIONS="${PGOPTIONS:-} -c app.user_role=system" pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --dbname "$URL" "$DIR/mathexam-$STAMP.dump"
if [ -f "$DIR/mathexam-storage-$STAMP.tar.gz" ]; then
  mkdir -p "${STORAGE_LOCAL_DIR:-./storage-data}"
  tar -xzf "$DIR/mathexam-storage-$STAMP.tar.gz" -C "${STORAGE_LOCAL_DIR:-./storage-data}"
fi
echo "Đã khôi phục. Chạy lại: npm run db:migrate (để chắc chắn schema mới nhất), rồi khởi động web và worker."
