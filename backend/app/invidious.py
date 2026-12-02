"""Dự phòng cho YouTube qua các máy chủ Invidious công khai.

Khi YouTube chặn IP máy chủ tải, ta nhờ máy chủ Invidious (IP khác) lấy video:
- /api/v1/videos/<id>?local=true trả danh sách định dạng, đường dẫn đi qua chính máy chủ Invidious.
- Máy chủ tải tải hình + tiếng qua đó rồi ghép bằng ffmpeg như bình thường.
Danh sách máy chủ tự lấy từ api.invidious.io (ưu tiên máy chủ ổn định), admin có thể tự điền thêm.
"""
from __future__ import annotations

import os
import re
import subprocess
import threading
import time
from urllib.parse import parse_qs, urlparse

import httpx

DIRECTORY = "https://api.invidious.io/instances.json?sort_by=health"
UA = {"user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}

_dir_cache: dict = {"t": 0.0, "list": []}
_good: list[str] = []  # máy chủ chạy được gần đây, thử trước
_lock = threading.Lock()


def video_id(url: str) -> str | None:
    u = urlparse(url)
    host = (u.hostname or "").lower()
    if host.endswith("youtu.be"):
        return u.path.strip("/").split("/")[0] or None
    if "youtube" in host:
        if u.path == "/watch":
            return (parse_qs(u.query).get("v") or [None])[0]
        m = re.match(r"^/(shorts|embed|live|v)/([\w-]{6,})", u.path)
        if m:
            return m.group(2)
    return None


def _directory() -> list[str]:
    if time.time() - _dir_cache["t"] < 6 * 3600 and _dir_cache["list"]:
        return _dir_cache["list"]
    out: list[str] = []
    try:
        data = httpx.get(DIRECTORY, timeout=10, headers=UA).json()
        for _name, info in data:
            if info.get("type") == "https" and info.get("api") and info.get("uri"):
                out.append(info["uri"].rstrip("/"))
    except Exception:  # noqa: BLE001
        pass
    _dir_cache.update(t=time.time(), list=out)
    return out


def instances(cfg: dict) -> list[str]:
    own = [u.strip().rstrip("/") for u in cfg.get("invidiousInstances") or [] if u.strip()]
    found = _directory() if cfg.get("invidiousAuto", True) else []
    seen, out = set(), []
    for u in _good + own + found:
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out[: int(cfg.get("invidiousMaxTries") or 6)]


def _remember(inst: str) -> None:
    with _lock:
        if inst in _good:
            _good.remove(inst)
        _good.insert(0, inst)
        del _good[5:]


def _height(f: dict) -> int:
    m = re.match(r"(\d+)p", f.get("qualityLabel") or f.get("resolution") or "")
    return int(m.group(1)) if m else 0


def fetch(url: str, cfg: dict, deadline: float) -> tuple[str, dict] | None:
    """Trả (máy chủ, dữ liệu video) từ máy chủ Invidious đầu tiên chạy được."""
    vid = video_id(url)
    if not vid:
        return None
    for inst in instances(cfg):
        if time.time() > deadline:
            break
        try:
            r = httpx.get(f"{inst}/api/v1/videos/{vid}", params={"local": "true"}, timeout=15, headers=UA)
            if r.status_code != 200:
                continue
            d = r.json()
            if d.get("error") or not (d.get("adaptiveFormats") or d.get("formatStreams")):
                continue
            _remember(inst)
            return inst, d
        except Exception:  # noqa: BLE001
            continue
    return None


def to_info(inst: str, d: dict) -> dict:
    """Chuyển dữ liệu Invidious sang dạng giống yt-dlp để dùng chung phần hiển thị."""
    formats = []
    for f in d.get("adaptiveFormats") or []:
        t = f.get("type") or ""
        if t.startswith("video/"):
            formats.append({"height": _height(f), "vcodec": "video", "acodec": "none"})
        elif t.startswith("audio/"):
            formats.append({"height": 0, "vcodec": "none", "acodec": "audio"})
    thumbs = d.get("videoThumbnails") or []
    thumb = next((t.get("url") for t in thumbs if t.get("quality") in ("maxres", "high", "medium")), None)
    if thumb and thumb.startswith("/"):
        thumb = inst + thumb
    return {
        "id": d.get("videoId"),
        "title": d.get("title"),
        "uploader": d.get("author"),
        "thumbnail": thumb,
        "duration": d.get("lengthSeconds") or 0,
        "formats": formats,
        "viaInvidious": inst,
    }


def _abs(inst: str, u: str) -> str:
    return inst + u if u.startswith("/") else u


def _pick(d: dict, inst: str, fmt: str, cap: int = 0) -> tuple[str | None, str | None, str]:
    """Chọn đường dẫn hình và tiếng phù hợp định dạng. Trả (video_url, audio_url, đuôi file video)."""
    limit = {"4k": 2160, "4k_noaudio": 2160, "2k": 1440}.get(fmt, 0)
    if cap:
        limit = min(limit, cap)
    vids, auds = [], []
    for f in d.get("adaptiveFormats") or []:
        t = f.get("type") or ""
        if t.startswith("video/") and f.get("url"):
            vids.append(f)
        elif t.startswith("audio/") and f.get("url"):
            auds.append(f)
    # Tiếng: ưu tiên m4a (AAC) để ghép vào MP4 xem được trên iPhone, rồi chọn bitrate cao nhất.
    auds.sort(key=lambda f: ("audio/mp4" in (f.get("type") or ""), int(f.get("bitrate") or 0)), reverse=True)
    audio = _abs(inst, auds[0]["url"]) if auds else None
    if fmt == "mp3":
        return None, audio, ""
    cand = [f for f in vids if _height(f) <= limit] or vids
    # Cao nhất trước; cùng độ phân giải thì ưu tiên H.264 (avc1), rồi bitrate.
    cand.sort(key=lambda f: (_height(f), "avc1" in (f.get("type") or ""), int(f.get("bitrate") or 0)), reverse=True)
    if not cand:
        # Không có luồng tách riêng: dùng luồng gộp sẵn (thường tối đa 720p).
        muxed = sorted(d.get("formatStreams") or [], key=_height, reverse=True)
        return (_abs(inst, muxed[0]["url"]) if muxed else None), None, "mp4"
    ext = "mp4" if "mp4" in (cand[0].get("type") or "") else "webm"
    return _abs(inst, cand[0]["url"]), audio, ext


def _get(url: str, path: str, on_bytes) -> None:
    with httpx.stream("GET", url, timeout=httpx.Timeout(30, read=120), follow_redirects=True, headers=UA) as r:
        r.raise_for_status()
        with open(path, "wb") as f:
            for chunk in r.iter_bytes(1 << 20):
                f.write(chunk)
                on_bytes(len(chunk))


def download(inst: str, d: dict, fmt: str, cfg: dict, out_dir: str, on_progress, cap: int = 0) -> str:
    v_url, a_url, ext = _pick(d, inst, fmt, cap)
    title = re.sub(r'[\\/:*?"<>|]+', "_", d.get("title") or "video")[:80]
    base = os.path.join(out_dir, f"{title} [{d.get('videoId')}]")
    tmp = os.path.join(out_dir, ".tmp")
    os.makedirs(tmp, exist_ok=True)
    got = {"n": 0, "t0": time.time()}

    def tick(n: int) -> None:
        got["n"] += n
        speed = got["n"] / max(time.time() - got["t0"], 0.1)
        on_progress(got["n"], f"{speed / 1048576:.1f}MiB/s")

    try:
        if fmt == "mp3":
            if not a_url:
                raise RuntimeError("Không có luồng âm thanh")
            src = os.path.join(tmp, "a")
            _get(a_url, src, tick)
            out = base + ".mp3"
            _ffmpeg(["-i", src, "-vn", "-c:a", "libmp3lame", "-b:a", f"{cfg.get('mp3Bitrate', '320')}k", out])
            return out
        if not v_url:
            raise RuntimeError("Không có luồng video")
        vsrc = os.path.join(tmp, "v." + ext)
        _get(v_url, vsrc, tick)
        out = base + ".mp4"
        if fmt == "4k_noaudio" or not a_url:
            _ffmpeg(["-i", vsrc, "-an", "-c", "copy", "-movflags", "+faststart", out])
        else:
            asrc = os.path.join(tmp, "a")
            _get(a_url, asrc, tick)
            _ffmpeg(["-i", vsrc, "-i", asrc, "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart", out])
        return out
    finally:
        import shutil

        shutil.rmtree(tmp, ignore_errors=True)


def _ffmpeg(args: list[str]) -> None:
    r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *args], capture_output=True, text=True, timeout=1800)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg: " + r.stderr[-300:])
