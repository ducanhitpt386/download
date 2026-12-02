"""Chẩn đoán vì sao không tải được: kiểm tra công cụ, mạng, cấu hình và chạy thử một link."""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import time

import httpx

from . import bypass, downloader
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

    warp = bypass.warp_available()
    warp_ip = ""
    if warp:
        try:
            warp_ip = httpx.get("https://api.ipify.org", timeout=8, proxy=bypass.WARP_PROXY).text.strip()
        except Exception as e:  # noqa: BLE001
            warp_ip = f"lỗi: {str(e)[:120]}"
    checks.append(_check("Cloudflare WARP (đường mạng dự phòng)", warp and not warp_ip.startswith("lỗi"),
                         f"Đang chạy, IP {warp_ip}" if warp else "Không chạy.",
                         "" if warp else "Deploy backend bằng Dockerfile mới (ENABLE_WARP=1). Xem nhật ký khởi động trên Render."))
    pot = bypass.pot_available()
    checks.append(_check("Bộ tạo PO Token YouTube", pot, "Đang chạy" if pot else "Không chạy.",
                         "" if pot else "Deploy backend bằng Dockerfile mới (ENABLE_POT=1)."))
    if cfg.get("invidiousEnabled", True):
        from . import invidious

        lst = invidious.instances(cfg)
        checks.append(_check("Dự phòng YouTube (Invidious)", bool(lst), f"{len(lst)} máy chủ sẵn sàng để thử" if lst else "Không tìm được máy chủ Invidious nào.",
                             "" if lst else "Điền địa chỉ máy chủ Invidious trong Nâng cao > Vượt chặn."))
    if cfg.get("cobaltUrl"):
        try:
            r = httpx.get(cfg["cobaltUrl"].rstrip("/") + "/", timeout=10)
            ok = r.status_code < 500
            checks.append(_check("Máy chủ dự phòng cobalt", ok, f"HTTP {r.status_code}", "" if ok else "Kiểm tra địa chỉ cobalt."))
        except Exception as e:  # noqa: BLE001
            checks.append(_check("Máy chủ dự phòng cobalt", False, str(e)[:200], "Kiểm tra địa chỉ cobalt."))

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

    from concurrent.futures import ThreadPoolExecutor

    def site(item):
        name, url = item
        t = time.time()
        try:
            r = httpx.get(url, timeout=10, follow_redirects=True, proxy=proxy, headers={"user-agent": "Mozilla/5.0"})
            ms = int((time.time() - t) * 1000)
            ok = r.status_code < 400
            return _check(f"Kết nối {name}", ok, f"HTTP {r.status_code}, {ms} ms",
                          "" if ok else "Nền tảng chặn IP máy chủ, nên đặt Proxy.")
        except Exception as e:  # noqa: BLE001
            return _check(f"Kết nối {name}", False, str(e)[:200], "Lỗi mạng từ máy chủ, thử bật Chỉ dùng IPv4 hoặc đặt Proxy.")

    with ThreadPoolExecutor(3) as ex:
        checks += list(ex.map(site, SITES.items()))
    return checks


def test_url(url: str) -> dict:
    platform = downloader.detect_platform(url or "")
    if not platform:
        return {"ok": False, "reason": "Link không phải YouTube/TikTok/Facebook.", "fix": "", "log": "", "attempts": []}
    t = time.time()
    data, err, attempts = downloader._try_info(url, platform, time.time() + 120)
    secs = round(time.time() - t, 1)
    if data:
        heights = [f.get("height") or 0 for f in data.get("formats") or [] if (f.get("vcodec") or "none") != "none"]
        return {"ok": True, "platform": platform, "title": data.get("title"), "maxHeight": max(heights) if heights else 0,
                "formats": len(data.get("formats") or []), "seconds": secs, "attempts": attempts, "log": ""}
    cfg = store.get()
    if platform == "youtube" and cfg.get("invidiousEnabled", True):
        from . import invidious

        res = invidious.fetch(url, cfg, time.time() + 40)
        if res:
            info = invidious.to_info(*res)
            hs = [f["height"] for f in info["formats"] if f["height"]]
            attempts.append({"strategy": f"Invidious {res[0]}", "ok": True})
            return {"ok": True, "platform": platform, "title": info.get("title"), "maxHeight": max(hs) if hs else 0,
                    "formats": len(info["formats"]), "seconds": round(time.time() - t, 1), "attempts": attempts,
                    "log": "", "note": "YouTube chặn máy chủ, nhưng người dùng vẫn tải được qua máy chủ dự phòng Invidious."}
        attempts.append({"strategy": "Invidious", "ok": False, "reason": "Không máy chủ Invidious nào trả được video"})
    lines = [l for l in err.splitlines() if "cookie" not in l.lower() and "proxy" not in l.lower()]
    out = {"ok": False, "platform": platform, "seconds": secs, **downloader.diagnose_error(err),
           "attempts": attempts, "log": "\n".join(lines[-30:])}
    if bypass.cobalt_enabled(store.get()):
        out["fix"] = "Người dùng vẫn tải được nhờ máy chủ dự phòng cobalt. " + out.get("fix", "")
    return out
