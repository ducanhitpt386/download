"""Chẩn đoán vì sao không tải được: kiểm tra công cụ, mạng, cấu hình và chạy thử một link."""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import time

import httpx

from . import downloader
from .config import CONFIG_URL, store

SITES = {
    "YouTube": "https://www.youtube.com/",
    "TikTok": "https://www.tiktok.com/",
    "Facebook": "https://www.facebook.com/",
}


def _check(name: str, ok: bool, detail: str, fix: str = "") -> dict:
    return {"name": name, "ok": ok, "detail": detail, "fix": fix}


def _version(cmd: list[str]) -> str | None:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
        return (r.stdout or r.stderr).strip().splitlines()[0] if r.returncode == 0 else None
    except Exception:  # noqa: BLE001
        return None


def system_checks() -> list[dict]:
    checks: list[dict] = []
    cfg = store.get()

    ver = _version([sys.executable, "-m", "yt_dlp", "--version"])
    latest = ""
    try:
        latest = httpx.get("https://pypi.org/pypi/yt-dlp/json", timeout=8).json()["info"]["version"]
    except Exception:  # noqa: BLE001
        pass
    if not ver:
        checks.append(_check("yt-dlp", False, "Không chạy được yt-dlp.", "Bấm Cập nhật yt-dlp hoặc deploy lại backend."))
    elif latest and tuple(map(int, ver.split(".")[:3])) < tuple(map(int, latest.split(".")[:3])):
        checks.append(_check("yt-dlp", False, f"Đang dùng {ver}, bản mới nhất là {latest}.", "Bấm Cập nhật yt-dlp."))
    else:
        checks.append(_check("yt-dlp", True, f"Phiên bản {ver}" + (f" (mới nhất {latest})" if latest else "")))

    ff = _version(["ffmpeg", "-version"])
    checks.append(_check("ffmpeg (ghép 4K, MP3)", bool(ff), ff or "Không có ffmpeg.", "" if ff else "Deploy backend bằng Dockerfile có sẵn."))
    deno = _version(["deno", "--version"])
    checks.append(_check("deno (giải mã YouTube)", bool(deno), deno or "Không có deno, YouTube có thể lỗi chữ ký.", "" if deno else "Deploy backend bằng Dockerfile có sẵn."))

    if not CONFIG_URL:
        checks.append(_check("Đồng bộ cấu hình", False, "Backend chưa có biến CONFIG_URL.", "Đặt CONFIG_URL = https://<web>/api/internal/config trên máy chủ backend."))
    else:
        store._fetched_at = 0
        store.get()
        checks.append(_check("Đồng bộ cấu hình", not store.last_error, store.last_error or "Backend đã nhận cấu hình từ trang admin.",
                             "Kiểm tra BACKEND_SECRET giống nhau ở Vercel và backend." if store.last_error else ""))

    free = shutil.disk_usage(tempfile.gettempdir()).free
    checks.append(_check("Dung lượng trống", free > 2 * 1024**3, f"{free / 1024**3:.1f} GB",
                         "" if free > 2 * 1024**3 else "Máy chủ sắp hết dung lượng, video 4K có thể không tải được."))

    proxy = cfg.get("proxy") or None
    try:
        ip = httpx.get("https://api.ipify.org", timeout=8, proxy=proxy).text.strip()
        checks.append(_check("IP ra ngoài của máy chủ", True, ip + (" (qua proxy)" if proxy else "")))
    except Exception as e:  # noqa: BLE001
        checks.append(_check("IP ra ngoài của máy chủ", False, str(e)[:200], "Kiểm tra Proxy trong cấu hình."))

    for name, url in SITES.items():
        t = time.time()
        try:
            r = httpx.get(url, timeout=10, follow_redirects=True, proxy=proxy, headers={"user-agent": "Mozilla/5.0"})
            ms = int((time.time() - t) * 1000)
            ok = r.status_code < 400
            checks.append(_check(f"Kết nối {name}", ok, f"HTTP {r.status_code}, {ms} ms",
                                 "" if ok else "Nền tảng chặn IP máy chủ, nên đặt Proxy hoặc dán cookies."))
        except Exception as e:  # noqa: BLE001
            checks.append(_check(f"Kết nối {name}", False, str(e)[:200], "Lỗi mạng từ máy chủ, thử bật Chỉ dùng IPv4 hoặc đặt Proxy."))
    return checks


def test_url(url: str) -> dict:
    platform = downloader.detect_platform(url or "")
    if not platform:
        return {"ok": False, "reason": "Link không phải YouTube/TikTok/Facebook.", "fix": "", "log": ""}
    workdir = tempfile.mkdtemp(prefix="diag-")
    try:
        cmd = downloader._base_args(platform, workdir) + ["-J", "-v", url]
        cmd = [c for c in cmd if c != "--no-warnings"]
        t = time.time()
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=100, cwd=workdir)
        secs = round(time.time() - t, 1)
    except subprocess.TimeoutExpired:
        return {"ok": False, "platform": platform, "reason": "Quá 100 giây chưa lấy được thông tin.", "fix": "Thử đặt Proxy hoặc bật Chỉ dùng IPv4.", "log": ""}
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
    # Ẩn cookies/proxy khỏi nhật ký
    log_lines = [l for l in r.stderr.splitlines() if "cookie" not in l.lower() and "proxy" not in l.lower()]
    log = "\n".join(log_lines[-40:])
    if r.returncode == 0:
        import json

        data = json.loads(r.stdout)
        heights = [f.get("height") or 0 for f in data.get("formats") or [] if (f.get("vcodec") or "none") != "none"]
        return {
            "ok": True,
            "platform": platform,
            "title": data.get("title"),
            "maxHeight": max(heights) if heights else 0,
            "formats": len(data.get("formats") or []),
            "seconds": secs,
            "log": log,
        }
    hint = downloader.diagnose_error(r.stderr)
    return {"ok": False, "platform": platform, "seconds": secs, **hint, "log": log}
