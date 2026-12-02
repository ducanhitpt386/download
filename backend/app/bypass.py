"""Tự vượt chặn: thử lần lượt nhiều cách kết nối, nhớ cách chạy được, và dự phòng bằng cobalt.

Người dùng cuối không phải làm gì. Admin chỉ cần (tuỳ chọn) dán cookies hoặc địa chỉ cobalt.
"""
from __future__ import annotations

import os
import re
import socket
import threading
import time
from dataclasses import dataclass
from urllib.parse import quote

import httpx

WARP_PROXY = os.getenv("WARP_PROXY", "socks5://127.0.0.1:40000")
POT_URL = os.getenv("POT_URL", "http://127.0.0.1:4416")

DEFAULT_YT_CLIENTS = ["default", "tv_simply", "tv,web_safari", "android_vr", "mweb", "web_embedded"]


@dataclass(frozen=True)
class Strategy:
    route: str  # tên đường mạng: "direct" | "proxy" | "warp"
    proxy: str  # "" = không dùng proxy
    client: str  # player client YouTube, "" = mặc định
    cookies: bool = False  # chỉ dùng cookies ở bước cuối cùng

    @property
    def key(self) -> str:
        return f"{self.route}|{self.client}|{int(self.cookies)}"

    @property
    def label(self) -> str:
        route = {"direct": "Trực tiếp", "proxy": "Proxy của bạn", "warp": "Cloudflare WARP"}.get(self.route, self.route)
        return route + (f" + client {self.client}" if self.client and self.client != "default" else "") + (" + cookies" if self.cookies else "")


def _port_open(host: str, port: int) -> bool:
    try:
        with socket.create_connection((host, port), timeout=1):
            return True
    except OSError:
        return False


def warp_available() -> bool:
    m = re.match(r".*://([^:/]+):(\d+)", WARP_PROXY)
    return bool(m) and _port_open(m.group(1), int(m.group(2)))


def pot_available() -> bool:
    try:
        return httpx.get(POT_URL + "/ping", timeout=3).status_code == 200
    except Exception:  # noqa: BLE001
        return False


_last_good: dict[str, str] = {}  # nền tảng -> key cách chạy được gần nhất
_url_strategy: dict[str, Strategy] = {}  # link -> cách đã lấy được thông tin
_url_cobalt: set[str] = set()  # link chỉ lấy được qua cobalt
_lock = threading.Lock()


def strategies(platform: str, cfg: dict) -> list[Strategy]:
    pcfg = cfg["platforms"].get(platform, {})
    auto = cfg.get("autoBypass", True)
    own_proxy = (pcfg.get("proxy") or cfg.get("proxy") or "").strip()

    routes: list[tuple[str, str]] = [("proxy", own_proxy)] if own_proxy else [("direct", "")]
    if auto and cfg.get("useWarp", True) and warp_available() and own_proxy != WARP_PROXY:
        routes.append(("warp", WARP_PROXY))
    if auto and own_proxy and cfg.get("tryDirect", True):
        routes.append(("direct", ""))

    clients: list[str] = []
    if platform == "youtube":
        if pcfg.get("playerClient"):
            clients.append(pcfg["playerClient"].replace(" ", ""))
        if auto:
            for c in cfg.get("youtubeClients") or DEFAULT_YT_CLIENTS:
                c = c.replace(" ", "")
                if c and c not in clients:
                    clients.append(c)
    if not clients:
        clients = [""]

    # Xen kẽ: mỗi kiểu client thử qua mọi đường mạng trước khi sang client khác.
    out = [Strategy(r, p, c) for c in clients for r, p in routes]
    # Ưu tiên cách vừa chạy được gần nhất.
    good = _last_good.get(platform)
    out.sort(key=lambda s: 0 if s.key == good else 1)
    limit = int(cfg.get("maxAttempts") or 8) if auto else 1
    out = out[: max(1, limit)]
    # Cookies là phương án cuối: chỉ dùng khi mọi cách không cần đăng nhập đều thất bại.
    if (pcfg.get("cookies") or "").strip() and cfg.get("useCookies", False):
        out += [Strategy(r, p, clients[0], True) for r, p in routes]
    return out


def remember(platform: str, url: str, s: Strategy) -> None:
    with _lock:
        _last_good[platform] = s.key
        _url_strategy[url] = s
        _url_cobalt.discard(url)
        if len(_url_strategy) > 500:
            _url_strategy.pop(next(iter(_url_strategy)))


def strategy_for(url: str) -> Strategy | None:
    return _url_strategy.get(url)


def mark_cobalt(url: str) -> None:
    with _lock:
        _url_cobalt.add(url)


def needs_cobalt(url: str) -> bool:
    return url in _url_cobalt


NON_RETRYABLE = ("unsupported url", "private video", "video unavailable", "this video is unavailable",
                 "has been removed", "does not pass filter", "is live", "premieres in")


def retryable(stderr: str) -> bool:
    low = stderr.lower()
    return not any(k in low for k in NON_RETRYABLE)


# ---------------------------------------------------------------- cobalt

def cobalt_enabled(cfg: dict) -> bool:
    return bool((cfg.get("cobaltUrl") or "").strip())


def _cobalt_request(url: str, fmt: str, cfg: dict) -> dict:
    api = cfg["cobaltUrl"].strip().rstrip("/") + "/"
    headers = {"accept": "application/json", "content-type": "application/json"}
    if cfg.get("cobaltKey"):
        headers["authorization"] = "Api-Key " + cfg["cobaltKey"].strip()
    body: dict = {"url": url, "filenameStyle": "basic"}
    if fmt == "mp3":
        body |= {"downloadMode": "audio", "audioFormat": "mp3", "audioBitrate": str(cfg.get("mp3Bitrate", "320"))}
    else:
        body |= {
            "downloadMode": "mute" if fmt == "4k_noaudio" else "auto",
            "videoQuality": "1440" if fmt == "2k" else "max",
            "youtubeVideoCodec": "vp9",
        }
    r = httpx.post(api, json=body, headers=headers, timeout=60)
    data = r.json()
    if data.get("status") == "error":
        raise RuntimeError("cobalt: " + str((data.get("error") or {}).get("code", "lỗi")))
    if data.get("status") == "picker":
        items = [i for i in data.get("picker") or [] if i.get("type") == "video"] or data.get("picker") or []
        if not items:
            raise RuntimeError("cobalt: không có video")
        return {"url": items[0]["url"], "filename": data.get("filename") or "video.mp4"}
    if data.get("status") in ("tunnel", "redirect"):
        return {"url": data["url"], "filename": data.get("filename") or "video.mp4"}
    raise RuntimeError(f"cobalt: phản hồi lạ ({r.status_code})")


def cobalt_download(url: str, fmt: str, cfg: dict, out_dir: str, on_progress) -> str:
    """Tải qua cobalt vào out_dir, trả về đường dẫn file."""
    res = _cobalt_request(url, fmt, cfg)
    name = re.sub(r'[\\/:*?"<>|]+', "_", res["filename"])[:150] or "video.mp4"
    if fmt == "mp3" and not name.endswith(".mp3"):
        name = os.path.splitext(name)[0] + ".mp3"
    path = os.path.join(out_dir, name)
    with httpx.stream("GET", res["url"], timeout=httpx.Timeout(60, read=300), follow_redirects=True) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length") or 0)
        got, t0 = 0, time.time()
        with open(path, "wb") as f:
            for chunk in r.iter_bytes(1 << 20):
                f.write(chunk)
                got += len(chunk)
                speed = got / max(time.time() - t0, 0.1)
                on_progress(got * 100 / total if total else 0, f"{speed / 1048576:.1f}MiB/s")
    return path


def oembed_info(url: str, platform: str) -> dict:
    """Lấy tiêu đề/ảnh bìa qua oEmbed (ít bị chặn) khi yt-dlp không lấy được."""
    endpoints = {
        "youtube": "https://www.youtube.com/oembed?format=json&url=",
        "tiktok": "https://www.tiktok.com/oembed?url=",
    }
    if platform not in endpoints:
        return {}
    try:
        d = httpx.get(endpoints[platform] + quote(url, safe=""), timeout=10).json()
        return {"title": d.get("title"), "uploader": d.get("author_name"), "thumbnail": d.get("thumbnail_url")}
    except Exception:  # noqa: BLE001
        return {}
