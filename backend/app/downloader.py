"""Gọi yt-dlp (dạng tiến trình con) để lấy thông tin và tải video.

Chạy yt-dlp bằng subprocess để khi admin bấm "Cập nhật yt-dlp", lần tải sau
dùng ngay bản mới mà không cần khởi động lại server.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from urllib.parse import urlparse

from . import bypass, invidious
from .config import report_usage, store

MAX_PARALLEL_JOBS = int(os.getenv("MAX_PARALLEL_JOBS", "2"))
JOB_TTL_SECONDS = int(os.getenv("JOB_TTL_SECONDS", str(30 * 60)))
JOB_TIMEOUT_SECONDS = int(os.getenv("JOB_TIMEOUT_SECONDS", str(60 * 60)))
INFO_BUDGET_SECONDS = int(os.getenv("INFO_BUDGET_SECONDS", "75"))

PLATFORM_HOSTS = {
    "youtube": ("youtube.com", "youtu.be", "youtube-nocookie.com"),
    "tiktok": ("tiktok.com",),
    "facebook": ("facebook.com", "fb.watch", "fb.com"),
}

FORMAT_KEYS = ("4k", "4k_noaudio", "2k", "mp3")


class UserError(Exception):
    """Lỗi hiển thị cho người dùng."""


def detect_platform(url: str) -> str | None:
    try:
        host = (urlparse(url).hostname or "").lower()
    except ValueError:
        return None
    for name, hosts in PLATFORM_HOSTS.items():
        if any(host == h or host.endswith("." + h) for h in hosts):
            return name
    return None


def validate(url: str, platform: str) -> str:
    url = (url or "").strip()
    if not re.match(r"^https?://", url, re.I):
        raise UserError("Link không hợp lệ. Link phải bắt đầu bằng http:// hoặc https://")
    detected = detect_platform(url)
    if detected is None:
        raise UserError("Chỉ hỗ trợ link YouTube, TikTok và Facebook.")
    if detected == "youtube":
        raise UserError("Video YouTube hãy tải qua nút \"Mở trang tải YouTube\" ở tab YouTube trên trang chính.")
    if platform and detected != platform:
        raise UserError(f"Link này là của {detected.capitalize()}, không phải {platform.capitalize()}.")
    cfg = store.get()
    if cfg.get("maintenance"):
        raise UserError(cfg.get("notice") or "Hệ thống đang bảo trì, vui lòng thử lại sau.")
    if not cfg["platforms"].get(detected, {}).get("enabled", True):
        raise UserError(f"Tải từ {detected.capitalize()} đang tạm tắt.")
    return detected


def _base_args(platform: str, workdir: str, strategy: "bypass.Strategy | None" = None) -> list[str]:
    cfg = store.get()
    pcfg = cfg["platforms"].get(platform, {})
    args = [sys.executable, "-m", "yt_dlp", "--no-playlist", "--no-warnings", "--ignore-config"]
    proxy = strategy.proxy if strategy else (pcfg.get("proxy") or cfg.get("proxy"))
    if proxy:
        args += ["--proxy", proxy]
    if cfg.get("userAgent"):
        args += ["--user-agent", cfg["userAgent"]]
    if cfg.get("forceIpv4"):
        args += ["--force-ipv4"]
    if cfg.get("retries"):
        args += ["--retries", str(int(cfg["retries"])), "--extractor-retries", str(int(cfg["retries"]))]
    if cfg.get("sleepRequests"):
        args += ["--sleep-requests", str(cfg["sleepRequests"])]
    if cfg.get("geoBypassCountry"):
        args += ["--xff", str(cfg["geoBypassCountry"]).upper()]
    impersonate = pcfg.get("impersonate") or cfg.get("impersonate")
    if impersonate:
        args += ["--impersonate", impersonate]
    if platform == "youtube":
        yt = []
        client = strategy.client if strategy else (pcfg.get("playerClient") or "").replace(" ", "")
        if client:
            yt.append("player_client=" + client)
        if pcfg.get("poToken"):
            yt.append("po_token=" + pcfg["poToken"].strip())
        if yt:
            args += ["--extractor-args", "youtube:" + ";".join(yt)]
    use_cookies = strategy.cookies if strategy else cfg.get("useCookies", False)
    cookies = (pcfg.get("cookies") or "").strip() if use_cookies else ""
    if cookies:
        path = os.path.join(workdir, "cookies.txt")
        with open(path, "w", encoding="utf-8") as f:
            if not cookies.startswith("# Netscape"):
                f.write("# Netscape HTTP Cookie File\n")
            f.write(cookies + "\n")
        args += ["--cookies", path]
    args += [str(a) for a in cfg.get("globalArgs") or []]
    args += [str(a) for a in pcfg.get("args") or []]
    return args


# (từ khoá trong lỗi, giải thích, cách sửa)
ERROR_HINTS = [
    (("unable to connect to proxy", "tunnel connection failed", "proxyerror", "proxy error"), "Máy chủ không kết nối được qua proxy, hoặc mạng ra ngoài bị chặn.",
     "Kiểm tra lại Proxy (đúng địa chỉ, tài khoản, còn hạn), hoặc xoá Proxy để chạy trực tiếp."),
    (("sign in to confirm", "not a bot"), "YouTube chặn IP máy chủ, nghi là bot.",
     "Hệ thống đã tự thử các cách vượt chặn nhưng chưa được. Kiểm tra WARP và bộ tạo PO Token đang chạy (Chẩn đoán lỗi), bấm Cập nhật yt-dlp, hoặc điền máy chủ dự phòng cobalt. Cookies chỉ là cách cuối, dùng tài khoản phụ."),
    (("po token", "po_token", "gvs"), "YouTube yêu cầu PO Token.",
     "Bấm Cập nhật yt-dlp (kênh nightly), hoặc dán PO Token / cookies trong mục YouTube."),
    (("signature", "nsig", "n challenge", "javascript runtime", "js runtime", "deno"), "Không giải được mã chữ ký YouTube (YouTube vừa đổi script).",
     "Bấm Cập nhật yt-dlp. Nếu vẫn lỗi, đổi kênh sang nightly rồi cập nhật lại."),
    (("http error 429", "too many requests", "rate"), "Bị giới hạn số lượt truy cập (429).",
     "Đặt Proxy, tăng Nghỉ giữa các yêu cầu, hoặc dán cookies."),
    (("http error 403", "forbidden"), "Bị từ chối truy cập (403).",
     "Cập nhật yt-dlp, bật Giả lập trình duyệt (impersonate = chrome), hoặc dán cookies."),
    (("private", "login required", "log in", "login", "registered users", "cookies"), "Video riêng tư hoặc cần đăng nhập.",
     "Dán cookies của tài khoản xem được video này."),
    (("not available in your country", "geo", "region"), "Video bị chặn theo quốc gia.",
     "Đặt Proxy ở quốc gia được xem, hoặc điền Quốc gia giả lập."),
    (("unsupported url",), "Link không được hỗ trợ.", "Kiểm tra lại link (phải là link video cụ thể)."),
    (("unable to extract", "cannot parse", "no video formats", "keyerror", "jsondecodeerror"), "Trang đã đổi cấu trúc, yt-dlp chưa đọc được.",
     "Bấm Cập nhật yt-dlp (thử cả nightly). Với Facebook/TikTok, dán cookies thường giúp được."),
    (("timed out", "timeout", "connection", "resolve", "network is unreachable"), "Lỗi mạng từ máy chủ đến nền tảng.",
     "Thử lại, bật Chỉ dùng IPv4, hoặc đặt Proxy."),
    (("ffmpeg",), "Thiếu hoặc lỗi ffmpeg trên máy chủ.", "Deploy lại backend bằng Dockerfile có sẵn."),
]


def diagnose_error(stderr: str) -> dict:
    # Chỉ xét dòng lỗi/cảnh báo, tránh nhầm với nội dung nhật ký chi tiết (-v).
    important = [l for l in stderr.splitlines() if "ERROR" in l or "WARNING" in l]
    low = ("\n".join(important) if important else stderr).lower()
    for keys, reason, fix in ERROR_HINTS:
        if any(k in low for k in keys):
            return {"reason": reason, "fix": fix}
    return {"reason": "Lỗi chưa phân loại.", "fix": "Bấm Cập nhật yt-dlp rồi thử lại; xem nhật ký bên dưới để biết chi tiết."}


def _clean_error(stderr: str) -> str:
    lines = [l for l in stderr.strip().splitlines() if "ERROR" in l] or stderr.strip().splitlines()[-1:]
    msg = (lines[-1] if lines else "Lỗi không xác định").replace("ERROR: ", "")
    hint = diagnose_error(stderr)
    if hint["reason"] != "Lỗi chưa phân loại.":
        return f"{hint['reason']} Vui lòng thử lại sau ít phút."
    return msg[:400]


def _try_info(url: str, platform: str, deadline: float) -> tuple[dict | None, str, list[dict]]:
    """Thử lần lượt các cách kết nối. Trả về (dữ liệu, lỗi cuối, nhật ký các lần thử)."""
    cfg = store.get()
    tried: list[dict] = []
    last_err = ""
    for s in bypass.strategies(platform, cfg):
        if time.time() > deadline:
            break
        workdir = tempfile.mkdtemp(prefix="info-")
        try:
            cmd = _base_args(platform, workdir, s) + ["-J", url]
            left = max(10, min(60, deadline - time.time()))
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=left, cwd=workdir)
            if res.returncode == 0:
                bypass.remember(platform, url, s)
                tried.append({"strategy": s.label, "ok": True})
                return json.loads(res.stdout), "", tried
            last_err = res.stderr
            tried.append({"strategy": s.label, "ok": False, **diagnose_error(res.stderr)})
            if not bypass.retryable(res.stderr):
                break
        except subprocess.TimeoutExpired:
            last_err = "ERROR: timed out"
            tried.append({"strategy": s.label, "ok": False, "reason": "Quá thời gian", "fix": ""})
        finally:
            shutil.rmtree(workdir, ignore_errors=True)
    return None, last_err, tried


_info_cache: dict[str, tuple[float, dict]] = {}
_inv_cache: dict[str, tuple[float, str, dict]] = {}  # link -> (lúc lấy, máy chủ Invidious, dữ liệu)
INFO_CACHE_SECONDS = 10 * 60


def get_info(url: str, platform: str) -> dict:
    platform = validate(url, platform)
    url = url.strip()
    hit = _info_cache.get(url)
    if hit and time.time() - hit[0] < INFO_CACHE_SECONDS:
        return hit[1]
    result = _get_info(url, platform)
    _info_cache[url] = (time.time(), result)
    if len(_info_cache) > 300:
        _info_cache.pop(next(iter(_info_cache)))
    return result


def _get_info(url: str, platform: str) -> dict:
    cfg = store.get()
    data, err, _ = _try_info(url, platform, time.time() + INFO_BUDGET_SECONDS)
    if data is None and platform == "youtube" and cfg.get("invidiousEnabled", True) and bypass.retryable(err):
        # Dự phòng 1: nhờ máy chủ Invidious (IP khác) lấy video.
        res = invidious.fetch(url, cfg, time.time() + 40)
        if res:
            _inv_cache[url] = (time.time(), res[0], res[1])
            data = invidious.to_info(*res)
    if data is None:
        if bypass.cobalt_enabled(cfg) and bypass.retryable(err):
            # Dự phòng: tải qua cobalt, chỉ lấy tiêu đề/ảnh bìa bằng oEmbed.
            bypass.mark_cobalt(url)
            meta = bypass.oembed_info(url, platform)
            data = {"title": meta.get("title") or f"Video {platform.capitalize()}", "uploader": meta.get("uploader"),
                    "thumbnail": meta.get("thumbnail"), "formats": [], "viaFallback": True}
        else:
            raise UserError(_clean_error(err))

    formats = data.get("formats") or []
    heights = [f.get("height") or 0 for f in formats if (f.get("vcodec") or "none") != "none"]
    max_h = max(heights) if heights else (data.get("height") or 0)
    has_audio = any(f.get("acodec") != "none" for f in formats) or not formats
    duration = data.get("duration") or 0
    cfg = store.get()
    return {
        "platform": platform,
        "id": data.get("id"),
        "title": data.get("title") or "video",
        "uploader": data.get("uploader") or data.get("channel") or "",
        "thumbnail": data.get("thumbnail"),
        "duration": duration,
        "maxHeight": max_h,
        "hasAudio": has_audio,
        "tooLong": bool(duration and duration > cfg.get("maxDurationSeconds", 10**9)),
        "viaFallback": bool(data.get("viaFallback") or data.get("viaInvidious")),
        "options": _options(cfg, min(max_h, _cap(cfg, platform)) if _cap(cfg, platform) and max_h else max_h, has_audio),
    }


def _cap(cfg: dict, platform: str) -> int:
    return int(cfg["platforms"].get(platform, {}).get("maxHeight") or 0)


def _qname(h: int) -> str:
    return {4320: "8K", 2160: "4K", 1440: "2K"}.get(h, f"{h}p")


def _options(cfg: dict, max_h: int, has_audio: bool) -> list[dict]:
    """Chỉ đưa ra các lựa chọn video thật sự có, ghi đúng chất lượng (vd video chỉ có 1080p thì ghi 1080p)."""
    fm = cfg["formats"]
    if not max_h:  # không biết chất lượng (vd tải qua máy chủ dự phòng): giữ tên mặc định
        return [{"key": k, "label": fm[k].get("label", k), "desc": ""} for k in FORMAT_KEYS if k in fm]
    top = _qname(max_h)
    out = []
    if max_h >= 2160:
        out.append({"key": "4k", "label": fm["4k"].get("label", "MP4 4K có tiếng"), "desc": f"Cao nhất ({max_h}p) + tiếng"})
        out.append({"key": "4k_noaudio", "label": fm["4k_noaudio"].get("label", "MP4 4K không tiếng"), "desc": f"Chỉ hình, {max_h}p"})
        out.append({"key": "2k", "label": fm["2k"].get("label", "MP4 2K có tiếng"), "desc": "1440p + tiếng, nhẹ hơn"})
    else:
        out.append({"key": "4k", "label": f"MP4 {top} có tiếng", "desc": "Chất lượng cao nhất của video này"})
        out.append({"key": "4k_noaudio", "label": f"MP4 {top} không tiếng", "desc": "Chỉ hình, cao nhất"})
        if max_h > 1440:
            out.append({"key": "2k", "label": fm["2k"].get("label", "MP4 2K có tiếng"), "desc": "1440p + tiếng"})
    if has_audio:
        out.append({"key": "mp3", "label": fm["mp3"].get("label", "MP3"), "desc": f"Chỉ âm thanh, {cfg.get('mp3Bitrate', '320')}kbps"})
    return out


@dataclass
class Job:
    id: str
    url: str
    platform: str
    fmt: str
    workdir: str
    status: str = "queued"  # queued | downloading | processing | done | error
    progress: float = 0.0
    phase: int = 0
    speed: str = ""
    eta: str = ""
    error: str = ""
    note: str = ""
    filepath: str = ""
    filename: str = ""
    filesize: int = 0
    downloaded: int = 0
    created: float = field(default_factory=time.time)

    def public(self) -> dict:
        return {
            "id": self.id,
            "status": self.status,
            "progress": round(self.progress, 1),
            "phase": self.phase,
            "speed": self.speed,
            "eta": self.eta,
            "error": self.error,
            "note": self.note,
            "filename": self.filename,
            "filesize": self.filesize,
            "downloaded": self.downloaded,
        }


_jobs: dict[str, Job] = {}
_jobs_lock = threading.Lock()
_slots = threading.Semaphore(MAX_PARALLEL_JOBS)
PROG_RE = re.compile(r"^PROG\s+([\d.]+)%\s*(\S*)\s*(\S*)")


def create_job(url: str, platform: str, fmt: str) -> Job:
    platform = validate(url, platform)
    if fmt not in FORMAT_KEYS:
        raise UserError("Định dạng không hợp lệ.")
    url = url.strip()
    with _jobs_lock:
        # Dùng lại: cùng link + định dạng đang tải thì theo dõi chung; đã tải xong thì trả file ngay.
        for j in _jobs.values():
            if j.url != url or j.fmt != fmt or j.status == "error":
                continue
            if j.status != "done":
                return j
            if os.path.exists(j.filepath) and time.time() - j.created < JOB_TTL_SECONDS - 300:
                return j
    job = Job(id=uuid.uuid4().hex, url=url, platform=platform, fmt=fmt, workdir=tempfile.mkdtemp(prefix="job-"))
    with _jobs_lock:
        _jobs[job.id] = job
    threading.Thread(target=_run, args=(job,), daemon=True).start()
    return job


def get_job(job_id: str) -> Job | None:
    return _jobs.get(job_id)


def _run(job: Job) -> None:
    with _slots:
        try:
            _download(job)
        except Exception as e:  # noqa: BLE001
            job.status = "error"
            job.error = job.error or str(e)[:400]


def _download(job: Job) -> None:
    cfg = store.get()
    out_dir = os.path.join(job.workdir, "out")
    os.makedirs(out_dir, exist_ok=True)
    job.status = "downloading"

    last_err = ""
    if not bypass.needs_cobalt(job.url) and job.url not in _inv_cache:
        first = bypass.strategy_for(job.url)
        plan = bypass.strategies(job.platform, cfg)
        if first:
            plan = [first] + [s for s in plan if s.key != first.key]
        for i, s in enumerate(plan):
            if i:
                job.note = f"Đang thử cách khác ({i + 1}/{len(plan)})..."
            shutil.rmtree(out_dir, ignore_errors=True)
            os.makedirs(out_dir, exist_ok=True)
            job.progress, job.phase = 0, 0
            fast = _fast_ok(cfg, s)
            ok, last_err = _run_ytdlp(job, cfg, out_dir, s, fast)
            if not ok and fast and not job.error and (job.downloaded > 0 or "aria2" in last_err.lower()):
                # Tải nhiều luồng bị lỗi giữa chừng: thử lại cùng cách bằng tải thường.
                job.note = "Đang thử lại bằng chế độ tải thường..."
                shutil.rmtree(out_dir, ignore_errors=True)
                os.makedirs(out_dir, exist_ok=True)
                job.progress, job.phase, job.downloaded = 0, 0, 0
                ok, last_err = _run_ytdlp(job, cfg, out_dir, s, False)
            if ok:
                bypass.remember(job.platform, job.url, s)
                job.note = ""
                _finish(job, out_dir)
                if s.route == "proxy":
                    # Dung lượng qua proxy ~ tổng các luồng đã tải (hình + tiếng), xấp xỉ bằng kích thước file.
                    report_usage(job.platform, "proxy", max(job.downloaded, job.filesize))
                return
            if job.error or not bypass.retryable(last_err):
                break

    if job.platform == "youtube" and cfg.get("invidiousEnabled", True) and not job.error and (not last_err or bypass.retryable(last_err)):
        hit = _inv_cache.get(job.url)
        res = (hit[1], hit[2]) if hit and time.time() - hit[0] < 3 * 3600 else invidious.fetch(job.url, cfg, time.time() + 40)
        if res:
            job.note = "Đang tải qua máy chủ dự phòng..."
            job.status = "downloading"
            shutil.rmtree(out_dir, ignore_errors=True)
            os.makedirs(out_dir, exist_ok=True)

            def inv_prog(n: int, speed: str) -> None:
                job.downloaded, job.speed, job.note = n, speed, ""

            try:
                invidious.download(res[0], res[1], job.fmt, cfg, out_dir, inv_prog, _cap(cfg, "youtube"))
                job.note = ""
                return _finish(job, out_dir)
            except Exception as e:  # noqa: BLE001
                _inv_cache.pop(job.url, None)
                last_err = last_err or f"ERROR: {e}"

    if bypass.cobalt_enabled(cfg) and not job.error and (not last_err or bypass.retryable(last_err)):
        job.note = "Đang tải qua máy chủ dự phòng..."
        job.status = "downloading"
        shutil.rmtree(out_dir, ignore_errors=True)
        os.makedirs(out_dir, exist_ok=True)

        def prog(pct: float, speed: str) -> None:
            job.progress, job.speed = pct, speed

        try:
            bypass.cobalt_download(job.url, job.fmt, cfg, out_dir, prog)
            job.note = ""
            return _finish(job, out_dir)
        except Exception as e:  # noqa: BLE001
            last_err = last_err or f"ERROR: {e}"

    job.status = "error"
    job.error = job.error or _clean_error(last_err)


ARIA2 = shutil.which("aria2c")


def _fast_ok(cfg: dict, strategy: "bypass.Strategy") -> bool:
    """aria2c tải nhiều kết nối song song, nhưng không đi qua được proxy SOCKS (vd WARP)."""
    return bool(ARIA2 and cfg.get("fastDownload", True) and not (strategy.proxy or "").startswith("socks"))


def _dir_size(path: str) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total


def _run_ytdlp(job: Job, cfg: dict, out_dir: str, strategy: "bypass.Strategy", fast: bool = False) -> tuple[bool, str]:
    fcfg = cfg["formats"][job.fmt]
    conns = max(1, min(16, int(cfg.get("connections") or 8)))
    cmd = _base_args(job.platform, job.workdir, strategy)
    cmd += ["-N", str(conns), "--no-mtime"]
    if fast:
        cmd += [
            "--downloader", "https:aria2c",
            "--downloader-args",
            f"aria2c:-x{conns} -s{conns} -k1M --file-allocation=none --console-log-level=warn --summary-interval=0 --max-tries=5 --retry-wait=2",
        ]
    cmd += ["-f", fcfg.get("format") or "bv*+ba/b"]
    sort = list(fcfg.get("sort") or [])
    cap = _cap(cfg, job.platform)
    if cap and job.fmt != "mp3":
        # Giới hạn chất lượng (vd để tiết kiệm dung lượng proxy): thay "res:N" bằng mức trần.
        sort = [x for x in sort if not x.startswith("res")]
        sort.insert(0, f"res:{cap}")
    if sort:
        cmd += ["-S", ",".join(sort)]
    max_dur = cfg.get("maxDurationSeconds")
    if max_dur:
        cmd += ["--match-filter", f"!is_live & duration <=? {int(max_dur)}"]
    if job.fmt == "mp3":
        cmd += ["-x", "--audio-format", "mp3", "--audio-quality", f"{cfg.get('mp3Bitrate', '320')}K", "--embed-metadata"]
    else:
        cmd += ["--merge-output-format", "mp4", "--remux-video", "mp4"]
    cmd += [
        "--newline",
        "--progress-template",
        "download:PROG %(progress._percent_str)s %(progress._speed_str)s %(progress._eta_str)s",
        "--windows-filenames",
        "-o",
        os.path.join(out_dir, "%(title).80B [%(id)s].%(ext)s"),
        job.url,
    ]

    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, cwd=job.workdir)
    stderr_buf: list[str] = []
    t = threading.Thread(target=lambda: stderr_buf.extend(proc.stderr), daemon=True)
    t.start()
    deadline = time.time() + JOB_TIMEOUT_SECONDS
    last_pct = 0.0

    def monitor() -> None:
        prev, t_prev = 0, time.time()
        while proc.poll() is None:
            time.sleep(1)
            size = _dir_size(out_dir)
            now = time.time()
            job.downloaded = size
            if fast and size > prev and job.status == "downloading":
                job.note = ""
                job.speed = f"{(size - prev) / max(now - t_prev, 0.1) / 1048576:.1f}MiB/s"
            prev, t_prev = size, now

    threading.Thread(target=monitor, daemon=True).start()
    for line in proc.stdout:  # type: ignore[union-attr]
        line = line.strip()
        m = PROG_RE.match(line)
        if m:
            job.status = "downloading"
            job.note = ""
            pct = float(m.group(1))
            if pct + 5 < last_pct:  # bắt đầu tải luồng mới (vd: tiếng sau hình)
                job.phase += 1
            last_pct = pct
            job.progress, job.speed, job.eta = pct, m.group(2), m.group(3)
        elif line.startswith(("[Merger]", "[ExtractAudio]", "[VideoRemuxer]", "[Metadata]")):
            job.status = "processing"
        if time.time() > deadline:
            proc.kill()
            job.error = "Quá thời gian xử lý."
            break
    proc.wait()
    t.join(timeout=5)
    stderr = "".join(stderr_buf)
    if proc.returncode != 0:
        return False, stderr
    if not [f for f in os.listdir(out_dir) if not f.endswith((".part", ".ytdl"))]:
        job.error = "Không tạo được file (có thể video vượt quá thời lượng cho phép)."
        return False, stderr
    return True, ""


def _finish(job: Job, out_dir: str) -> None:
    files = [f for f in os.listdir(out_dir) if not f.endswith((".part", ".ytdl"))]
    files.sort(key=lambda f: os.path.getsize(os.path.join(out_dir, f)), reverse=True)
    job.filepath = os.path.join(out_dir, files[0])
    job.filename = files[0]
    job.filesize = os.path.getsize(job.filepath)
    job.progress = 100
    job.status = "done"


def _janitor() -> None:
    while True:
        time.sleep(60)
        now = time.time()
        with _jobs_lock:
            old = [j for j in _jobs.values() if now - j.created > JOB_TTL_SECONDS]
            for j in old:
                _jobs.pop(j.id, None)
        for j in old:
            shutil.rmtree(j.workdir, ignore_errors=True)


threading.Thread(target=_janitor, daemon=True).start()
