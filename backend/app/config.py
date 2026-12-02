"""Cấu hình động: lấy từ trang admin (Vercel) định kỳ, có giá trị mặc định khi chưa kết nối."""
from __future__ import annotations

import copy
import logging
import os
import subprocess
import sys
import threading
import time

import httpx

log = logging.getLogger("config")

CONFIG_URL = os.getenv("CONFIG_URL", "")  # vd: https://ten-app.vercel.app/api/internal/config
BACKEND_SECRET = os.getenv("BACKEND_SECRET", "")
REFRESH_SECONDS = int(os.getenv("CONFIG_REFRESH_SECONDS", "60"))

DEFAULT_CONFIG: dict = {
    "notice": "",
    "maintenance": False,
    "maxDurationSeconds": 3 * 60 * 60,
    "proxy": "",
    "userAgent": "",
    "globalArgs": [],
    "forceIpv4": False,
    "retries": 3,
    "sleepRequests": 0,
    "impersonate": "",
    "geoBypassCountry": "",
    "fastDownload": True,
    "connections": 8,
    "autoBypass": True,
    "useWarp": True,
    "tryDirect": True,
    "maxAttempts": 8,
    "youtubeClients": ["default", "tv_simply", "tv,web_safari", "android_vr", "mweb", "web_embedded"],
    "useCookies": False,
    "invidiousEnabled": True,
    "invidiousAuto": True,
    "invidiousInstances": [],
    "invidiousMaxTries": 6,
    "cobaltUrl": "",
    "cobaltKey": "",
    "ytdlpChannel": "stable",  # stable | nightly
    "ytdlpUpdateToken": 0,
    "mp3Bitrate": "320",
    "platforms": {
        "youtube": {"enabled": True, "cookies": "", "args": [], "proxy": "", "impersonate": "", "playerClient": "", "poToken": "", "maxHeight": 0},
        "tiktok": {"enabled": True, "cookies": "", "args": [], "proxy": "", "impersonate": ""},
        "facebook": {"enabled": True, "cookies": "", "args": [], "proxy": "", "impersonate": ""},
    },
    "formats": {
        "4k": {
            "label": "MP4 4K có tiếng",
            "format": "bv*+ba/b",
            "sort": ["res:2160", "vcodec:h264", "acodec:aac"],
        },
        "4k_noaudio": {
            "label": "MP4 4K không tiếng",
            "format": "bv*/b",
            "sort": ["res:2160", "vcodec:h264"],
        },
        "2k": {
            "label": "MP4 2K có tiếng",
            "format": "bv*+ba/b",
            "sort": ["res:1440", "vcodec:h264", "acodec:aac"],
        },
        "mp3": {"label": "MP3", "format": "ba/b", "sort": []},
    },
}


def _merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


class ConfigStore:
    def __init__(self) -> None:
        self._config = copy.deepcopy(DEFAULT_CONFIG)
        self._fetched_at = 0.0
        self._lock = threading.Lock()
        self._applied_update_token = None
        self.last_error = ""
        self.update_log = ""

    def get(self) -> dict:
        if CONFIG_URL and time.time() - self._fetched_at > REFRESH_SECONDS:
            self.refresh()
        return self._config

    def refresh(self) -> None:
        with self._lock:
            if time.time() - self._fetched_at <= REFRESH_SECONDS and self._fetched_at:
                return
            self._fetched_at = time.time()
            try:
                r = httpx.get(CONFIG_URL, headers={"x-backend-secret": BACKEND_SECRET}, timeout=10)
                r.raise_for_status()
                self._config = _merge(DEFAULT_CONFIG, r.json())
                self.last_error = ""
            except Exception as e:  # giữ cấu hình cũ nếu lỗi mạng
                self.last_error = f"Không lấy được cấu hình: {e}"
                log.warning(self.last_error)
                return
        self._maybe_update_ytdlp()

    def _maybe_update_ytdlp(self) -> None:
        token = self._config.get("ytdlpUpdateToken", 0)
        if self._applied_update_token is None:
            # Lần đầu khởi động: chỉ ghi nhận, không cập nhật.
            self._applied_update_token = token
            return
        if token == self._applied_update_token:
            return
        self._applied_update_token = token
        threading.Thread(target=self.update_ytdlp, daemon=True).start()

    def update_ytdlp(self) -> str:
        nightly = self._config.get("ytdlpChannel") == "nightly"
        cmd = [sys.executable, "-m", "pip", "install", "-U", "--no-cache-dir"]
        if nightly:
            cmd += ["--pre", "yt-dlp[default,curl-cffi]"]
        else:
            cmd += ["yt-dlp[default,curl-cffi]"]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        self.update_log = (res.stdout[-1500:] + res.stderr[-1500:]).strip()
        log.info("yt-dlp update: %s", self.update_log)
        return self.update_log


store = ConfigStore()


def report_usage(platform: str, route: str, nbytes: int) -> None:
    """Báo dung lượng đã tải qua proxy về trang admin (để theo dõi chi phí proxy)."""
    if not CONFIG_URL or not nbytes:
        return
    url = CONFIG_URL.replace("/api/internal/config", "/api/internal/usage")

    def send() -> None:
        try:
            httpx.post(url, json={"platform": platform, "route": route, "bytes": int(nbytes)},
                       headers={"x-backend-secret": BACKEND_SECRET}, timeout=10)
        except Exception:  # noqa: BLE001
            pass

    threading.Thread(target=send, daemon=True).start()
