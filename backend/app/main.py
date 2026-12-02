from __future__ import annotations

import hmac
import os
import subprocess
import sys

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

from . import diagnostics, downloader
from .config import BACKEND_SECRET, CONFIG_URL, store

app = FastAPI(title="Video Downloader Backend")

origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "Content-Length"],
)


class InfoReq(BaseModel):
    url: str
    platform: str = ""


class JobReq(InfoReq):
    format: str


@app.exception_handler(downloader.UserError)
def _user_error(_req, exc: downloader.UserError):
    return JSONResponse({"error": str(exc)}, status_code=400)


def _ytdlp_version() -> str:
    try:
        res = subprocess.run([sys.executable, "-m", "yt_dlp", "--version"], capture_output=True, text=True, timeout=30)
        return res.stdout.strip()
    except Exception:  # noqa: BLE001
        return "?"


@app.get("/api/health")
def health():
    store.get()
    return {
        "ok": True,
        "ytdlp": _ytdlp_version(),
        "configConnected": bool(CONFIG_URL) and not store.last_error,
        "configError": store.last_error,
    }


@app.post("/api/info")
def info(req: InfoReq):
    return downloader.get_info(req.url, req.platform)


@app.post("/api/jobs")
def create_job(req: JobReq):
    job = downloader.create_job(req.url, req.platform, req.format)
    return job.public()


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    job = downloader.get_job(job_id)
    if not job:
        raise HTTPException(404, "Không tìm thấy yêu cầu tải (có thể đã hết hạn).")
    return job.public()


@app.get("/api/jobs/{job_id}/file")
def job_file(job_id: str):
    job = downloader.get_job(job_id)
    if not job or job.status != "done" or not os.path.exists(job.filepath):
        raise HTTPException(404, "File chưa sẵn sàng hoặc đã hết hạn.")
    media = "audio/mpeg" if job.filename.endswith(".mp3") else "video/mp4"
    return FileResponse(job.filepath, media_type=media, filename=job.filename)


def _check_secret(secret: str | None) -> None:
    if not BACKEND_SECRET or not secret or not hmac.compare_digest(secret, BACKEND_SECRET):
        raise HTTPException(401, "Sai mã bí mật")


@app.post("/api/admin/update-ytdlp")
def update_ytdlp(x_backend_secret: str | None = Header(default=None)):
    """Admin (qua Vercel) gọi để cập nhật yt-dlp ngay lập tức."""
    _check_secret(x_backend_secret)
    store._fetched_at = 0  # lấy lại cấu hình mới nhất (kênh stable/nightly)
    store.get()
    log = store.update_ytdlp()
    return {"ok": True, "ytdlp": _ytdlp_version(), "log": log[-1000:]}


@app.post("/api/admin/reload-config")
def reload_config(x_backend_secret: str | None = Header(default=None)):
    _check_secret(x_backend_secret)
    store._fetched_at = 0
    store.get()
    return {"ok": not store.last_error, "error": store.last_error}


class DiagReq(BaseModel):
    url: str = ""


@app.post("/api/admin/diagnose")
def diagnose(req: DiagReq, x_backend_secret: str | None = Header(default=None)):
    """Kiểm tra toàn bộ hệ thống, và chạy thử một link nếu có."""
    _check_secret(x_backend_secret)
    out = {"checks": diagnostics.system_checks()}
    if req.url.strip():
        out["test"] = diagnostics.test_url(req.url.strip())
    return out
