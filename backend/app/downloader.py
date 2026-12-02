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

from .config import store

MAX_PARALLEL_JOBS = int(os.getenv("MAX_PARALLEL_JOBS", "2"))
JOB_TTL_SECONDS = int(os.getenv("JOB_TTL_SECONDS", str(30 * 60)))
JOB_TIMEOUT_SECONDS = int(os.getenv("JOB_TIMEOUT_SECONDS", str(60 * 60)))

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
    if platform and detected != platform:
        raise UserError(f"Link này là của {detected.capitalize()}, không phải {platform.capitalize()}.")
    cfg = store.get()
    if cfg.get("maintenance"):
        raise UserError(cfg.get("notice") or "Hệ thống đang bảo trì, vui lòng thử lại sau.")
    if not cfg["platforms"].get(detected, {}).get("enabled", True):
        raise UserError(f"Tải từ {detected.capitalize()} đang tạm tắt.")
    return detected


def _base_args(platform: str, workdir: str) -> list[str]:
    cfg = store.get()
    args = [sys.executable, "-m", "yt_dlp", "--no-playlist", "--no-warnings", "--ignore-config"]
    if cfg.get("proxy"):
        args += ["--proxy", cfg["proxy"]]
    if cfg.get("userAgent"):
        args += ["--user-agent", cfg["userAgent"]]
    pcfg = cfg["platforms"].get(platform, {})
    cookies = (pcfg.get("cookies") or "").strip()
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


def _clean_error(stderr: str) -> str:
    lines = [l for l in stderr.strip().splitlines() if "ERROR" in l] or stderr.strip().splitlines()[-1:]
    msg = (lines[-1] if lines else "Lỗi không xác định").replace("ERROR: ", "")
    low = msg.lower()
    if "sign in to confirm" in low or "not a bot" in low:
        return "YouTube đang chặn máy chủ (yêu cầu đăng nhập). Admin cần thêm cookies YouTube trong trang quản trị."
    if "private" in low or "login" in low or "log in" in low:
        return "Video riêng tư hoặc cần đăng nhập. Admin có thể thêm cookies cho nền tảng này."
    if "unsupported url" in low:
        return "Link không được hỗ trợ."
    return msg[:400]


def get_info(url: str, platform: str) -> dict:
    platform = validate(url, platform)
    workdir = tempfile.mkdtemp(prefix="info-")
    try:
        cmd = _base_args(platform, workdir) + ["-J", url]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=120, cwd=workdir)
        if res.returncode != 0:
            raise UserError(_clean_error(res.stderr))
        data = json.loads(res.stdout)
    except subprocess.TimeoutExpired:
        raise UserError("Lấy thông tin video quá lâu, vui lòng thử lại.")
    finally:
        shutil.rmtree(workdir, ignore_errors=True)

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
        "options": [
            {"key": k, "label": cfg["formats"][k].get("label", k)} for k in FORMAT_KEYS if k in cfg["formats"]
        ],
    }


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
    filepath: str = ""
    filename: str = ""
    filesize: int = 0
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
            "filename": self.filename,
            "filesize": self.filesize,
        }


_jobs: dict[str, Job] = {}
_jobs_lock = threading.Lock()
_slots = threading.Semaphore(MAX_PARALLEL_JOBS)
PROG_RE = re.compile(r"^PROG\s+([\d.]+)%\s*(\S*)\s*(\S*)")


def create_job(url: str, platform: str, fmt: str) -> Job:
    platform = validate(url, platform)
    if fmt not in FORMAT_KEYS:
        raise UserError("Định dạng không hợp lệ.")
    job = Job(id=uuid.uuid4().hex, url=url.strip(), platform=platform, fmt=fmt, workdir=tempfile.mkdtemp(prefix="job-"))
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
    fcfg = cfg["formats"][job.fmt]
    out_dir = os.path.join(job.workdir, "out")
    os.makedirs(out_dir, exist_ok=True)
    cmd = _base_args(job.platform, job.workdir)
    cmd += ["-f", fcfg.get("format") or "bv*+ba/b"]
    if fcfg.get("sort"):
        cmd += ["-S", ",".join(fcfg["sort"])]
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

    job.status = "downloading"
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, cwd=job.workdir)
    stderr_buf: list[str] = []
    threading.Thread(target=lambda: stderr_buf.extend(proc.stderr), daemon=True).start()
    deadline = time.time() + JOB_TIMEOUT_SECONDS
    last_pct = 0.0
    for line in proc.stdout:  # type: ignore[union-attr]
        line = line.strip()
        m = PROG_RE.match(line)
        if m:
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
    if proc.returncode != 0:
        job.status = "error"
        job.error = job.error or _clean_error("".join(stderr_buf))
        return
    files = [f for f in os.listdir(out_dir) if not f.endswith((".part", ".ytdl"))]
    if not files:
        job.status = "error"
        job.error = "Không tạo được file (có thể video vượt quá thời lượng cho phép)."
        return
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
