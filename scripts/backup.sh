#!/bin/sh
# Sao lưu MathExam AI: database (pg_dump định dạng custom) + file trong kho lưu trữ local.
#   DATABASE_ADMIN_URL=postgres://... STORAGE_LOCAL_DIR=./storage-data sh scripts/backup.sh [thư-mục-đích]
# Với STORAGE_DRIVER=supabase: file nằm trên Supabase Storage, sao lưu bucket bằng công cụ của Supabase.
set -eu
DEST="${1:-./backups}"
URL="${DATABASE_ADMIN_URL:-${DATABASE_URL:-}}"
[ -n "$URL" ] || { echo "Thiếu DATABASE_ADMIN_URL hoặc DATABASE_URL" >&2; exit 1; }
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$DEST"
umask 077
# Bảng dùng FORCE ROW LEVEL SECURITY: chạy pg_dump trong ngữ cảnh 'system' để chính sách RLS cho thấy mọi hàng.
# (Role superuser/BYPASSRLS không cần, nhưng ứng dụng không chạy bằng các role đó.)
PGOPTIONS="${PGOPTIONS:-} -c app.user_role=system" \
  pg_dump --format=custom --no-owner --no-privileges --enable-row-security --file "$DEST/.mathexam-$STAMP.dump.part" "$URL" \
  || { rm -f "$DEST/.mathexam-$STAMP.dump.part"; exit 1; }
pg_restore --list "$DEST/.mathexam-$STAMP.dump.part" > /dev/null   # kiểm tra file dump đọc được
mv "$DEST/.mathexam-$STAMP.dump.part" "$DEST/mathexam-$STAMP.dump"
if [ "${STORAGE_DRIVER:-local}" = "local" ] && [ -d "${STORAGE_LOCAL_DIR:-./storage-data}" ]; then
  tar -czf "$DEST/mathexam-storage-$STAMP.tar.gz" -C "${STORAGE_LOCAL_DIR:-./storage-data}" .
  tar -tzf "$DEST/mathexam-storage-$STAMP.tar.gz" > /dev/null
fi
( cd "$DEST" && sha256sum mathexam-*"$STAMP"* > "mathexam-$STAMP.sha256" )
echo "Đã sao lưu vào $DEST (mốc $STAMP):"
ls -l "$DEST" | grep "$STAMP"
