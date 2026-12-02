#!/bin/sh
# Khởi động các dịch vụ phụ trợ vượt chặn rồi chạy máy chủ tải.

if [ "$ENABLE_WARP" = "1" ]; then
  mkdir -p /srv/warp && cd /srv/warp
  if [ ! -f wgcf-profile.conf ]; then
    timeout 40 wgcf register --accept-tos >/dev/null 2>&1 && timeout 40 wgcf generate >/dev/null 2>&1 \
      && echo "[warp] Đã tạo tài khoản Cloudflare WARP" || echo "[warp] Không tạo được tài khoản WARP"
  fi
  if [ -f wgcf-profile.conf ]; then
    printf 'WGConfig = /srv/warp/wgcf-profile.conf\n\n[Socks5]\nBindAddress = 127.0.0.1:40000\n' > wireproxy.conf
    ( while true; do wireproxy -s -c wireproxy.conf; echo "[warp] wireproxy dừng, chạy lại sau 5s"; sleep 5; done ) &
  fi
  cd /srv
fi

if [ "$ENABLE_POT" = "1" ]; then
  ( cd /opt/bgutil/server && while true; do node build/main.js; echo "[pot] dừng, chạy lại sau 5s"; sleep 5; done ) &
fi

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
