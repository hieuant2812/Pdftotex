# Ảnh dùng chung cho web và worker (chạy được trên máy Intel/AMD và Apple Silicon).
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# Ảnh chạy dựa trên Ubuntu 24.04 (TeX Live 2023); Node 22 lấy từ ảnh node chính thức.
FROM ubuntu:24.04
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
COPY --from=deps /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx
# TikZ Studio (Phase 4) biên dịch thật bằng XeLaTeX; pdftocairo/pdfinfo nằm trong poppler-utils.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates poppler-utils python3 python3-venv \
      texlive-xetex texlive-pictures texlive-latex-recommended texlive-latex-extra texlive-fonts-recommended texlive-lang-other lmodern && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app ./
# Bộ kiểm tra toán SymPy (Phase 3) chạy trong venv riêng; MATHCHECK_PYTHON mặc định trỏ vào đây.
RUN python3 -m venv .venv-mathcheck && .venv-mathcheck/bin/pip install --no-cache-dir -r tools/mathcheck/requirements.txt
RUN useradd -r -u 10001 app && mkdir -p /data/storage && chown -R app /data
USER app
EXPOSE 3000
CMD ["npm", "start"]
