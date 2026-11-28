# Ảnh dùng chung cho web và worker. Chưa kiểm thử build trong môi trường phát triển hiện tại.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app ./
RUN useradd -r -u 10001 app && mkdir -p /data/storage && chown -R app /data
USER app
EXPOSE 3000
CMD ["npm", "start"]
