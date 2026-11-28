#!/bin/bash
# Tắt MathExam AI. Dữ liệu (database, file) vẫn giữ nguyên cho lần sau.
set -euo pipefail
cd "$(dirname "$0")/../.."
docker compose -f docker-compose.home.yml --profile tunnel down
rm -f LINK.txt
echo "Đã tắt MathExam AI. Dữ liệu vẫn được giữ."
