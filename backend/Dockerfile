# --- Công cụ WARP: wgcf (tạo tài khoản Cloudflare WARP miễn phí) + wireproxy (WARP -> SOCKS5, không cần quyền root mạng)
FROM golang:1.26-bookworm AS gotools
RUN GOBIN=/out go install github.com/windtf/wireproxy/cmd/wireproxy@v1.1.3 \
 && GOBIN=/out go install github.com/ViRb3/wgcf/v2@v2.3.1

# --- Bộ tạo PO Token YouTube (bgutil), giúp vượt "Sign in to confirm you're not a bot"
FROM node:22-bookworm-slim AS pot
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /bgutil
RUN git clone --depth 1 --single-branch --branch 2.0.2 https://github.com/Brainicism/bgutil-ytdlp-pot-provider.git . \
 && cd server && npm ci --no-audit --no-fund && npx tsc && npm prune --omit=dev

# --- Máy chủ tải
FROM python:3.12-slim-bookworm

# ffmpeg: ghép hình + tiếng 4K, chuyển MP3. deno: yt-dlp cần để giải mã chữ ký YouTube.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg aria2 curl unzip ca-certificates \
    && curl -fsSL https://deno.land/install.sh | DENO_INSTALL=/usr/local sh -s -- -y \
    && apt-get purge -y unzip && rm -rf /var/lib/apt/lists/*

COPY --from=gotools /out/ /usr/local/bin/
COPY --from=pot /usr/local/bin/node /usr/local/bin/node
COPY --from=pot /bgutil/server /opt/bgutil/server

WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY start.sh .

ENV PORT=8000 ENABLE_WARP=1 ENABLE_POT=1
EXPOSE 8000
CMD ["sh", "/srv/start.sh"]
