#!/bin/bash
# Sao lưu database + file vào thư mục backups/ (giữ 30 ngày). Chạy: bash deploy/home/backup.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p backups
docker compose -f docker-compose.home.yml --profile tools run --rm backup
find backups -name 'mathexam-*' -mtime +30 -delete
