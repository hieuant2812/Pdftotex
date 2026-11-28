#!/bin/bash
# Bấm đúp để chạy trên macOS (mở bằng Terminal).
cd "$(dirname "$0")" && bash ./stop.sh
echo
read -n 1 -s -r -p "Bấm phím bất kỳ để đóng cửa sổ này..."
