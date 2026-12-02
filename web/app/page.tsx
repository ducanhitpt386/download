"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Background, Icon, InstallPrompt, Logo, ThemeToggle } from "./ui";
import { DEFAULT_TEXTS, DEFAULT_YOUTUBE_SITE, type SiteTexts, type YoutubeSite } from "@/lib/config";

type Platform = "tiktok" | "facebook" | "youtube";
type FormatKey = "4k" | "4k_noaudio" | "2k" | "mp3";

const PLATFORMS: { key: Platform; label: string; hint: string }[] = [
  { key: "tiktok", label: "TikTok", hint: "https://www.tiktok.com/@user/video/..." },
  { key: "facebook", label: "Facebook", hint: "https://www.facebook.com/watch?v=... hoặc fb.watch/..." },
  { key: "youtube", label: "YouTube", hint: "https://www.youtube.com/watch?v=... hoặc youtu.be/..." },
];

const FORMAT_STYLE: Record<FormatKey, { icon: () => React.ReactElement; color: string }> = {
  "4k": { icon: Icon.film, color: "linear-gradient(135deg,#ff2d92,#af52de)" },
  "4k_noaudio": { icon: Icon.mute, color: "linear-gradient(135deg,#5e5ce6,#0a84ff)" },
  "2k": { icon: Icon.hd, color: "linear-gradient(135deg,#0a84ff,#30d0c6)" },
  mp3: { icon: Icon.music, color: "linear-gradient(135deg,#ff9500,#ff2d55)" },
};

const FORMAT_DESC: Record<FormatKey, string> = {
  "4k": "Hình cao nhất (tới 2160p) + tiếng",
  "4k_noaudio": "Chỉ hình, cao nhất (tới 2160p)",
  "2k": "Tới 1440p + tiếng, nhẹ hơn",
  mp3: "Chỉ âm thanh, 320kbps",
};

interface PublicConfig {
  backendUrl: string;
  texts?: SiteTexts;
  youtubeSite?: YoutubeSite;
  notice: string;
  maintenance: boolean;
  platforms: Record<string, { enabled: boolean }>;
  formats: Record<string, { label: string }>;
}

interface Info {
  title: string;
  uploader: string;
  thumbnail?: string;
  duration: number;
  maxHeight: number;
  hasAudio: boolean;
  tooLong: boolean;
  viaFallback?: boolean;
  options: { key: FormatKey; label: string; desc?: string }[];
}

interface Job {
  id: string;
  status: "queued" | "downloading" | "processing" | "done" | "error";
  progress: number;
  phase: number;
  speed: string;
  eta: string;
  error: string;
  note?: string;
  filename: string;
  filesize: number;
  downloaded?: number;
}

function detect(url: string): Platform | null {
  try {
    const h = new URL(url).hostname.toLowerCase();
    if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(h)) return "youtube";
    if (/(^|\.)tiktok\.com$/.test(h)) return "tiktok";
    if (/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/.test(h)) return "facebook";
  } catch {}
  return null;
}

function fmtDuration(s: number) {
  if (!s) return "";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(sec).padStart(2, "0")}`;
}

function fmtSize(b: number) {
  if (!b) return "";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b.toFixed(i > 1 ? 1 : 0)} ${u[i]}`;
}

const isMobile = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
// Trên điện thoại, file lớn hơn mức này sẽ tải trực tiếp thay vì đưa vào bộ nhớ để lưu vào thư viện ảnh.
const MAX_SHARE_BYTES = 1.5 * 1024 ** 3;

export default function Home() {
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [platform, setPlatform] = useState<Platform>("tiktok");
  const [url, setUrl] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const [jobFmt, setJobFmt] = useState<FormatKey | null>(null);
  const [savedFile, setSavedFile] = useState<File | null>(null);
  const [prepPct, setPrepPct] = useState<number | null>(null);
  const [doneMsg, setDoneMsg] = useState("");
  const [noBackend, setNoBackend] = useState(false);
  const [waking, setWaking] = useState(false);
  const [embed, setEmbed] = useState(false);
  const [ytMsg, setYtMsg] = useState("");
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetch("/api/public-config")
      .then((r) => r.json())
      .then((c: PublicConfig) => {
        setCfg(c);
        // Đánh thức máy chủ tải ngay khi mở trang (gói miễn phí Render ngủ sau 15 phút).
        if (c.backendUrl) fetch(c.backendUrl + "/api/health", { cache: "no-store" }).catch(() => {});
      })
      .catch(() => setError("Không tải được cấu hình."));
    return () => { if (pollRef.current) clearTimeout(pollRef.current); };
  }, []);

  const api = cfg?.backendUrl || "";
  const tx: SiteTexts = { ...DEFAULT_TEXTS, ...(cfg?.texts || {}) };
  const yt: YoutubeSite = { ...DEFAULT_YOUTUBE_SITE, ...(cfg?.youtubeSite || {}) };

  useEffect(() => {
    document.title = [tx.title, tx.by].filter(Boolean).join(" ");
  }, [tx.title, tx.by]);

  const reset = () => {
    setNoBackend(false); setEmbed(false); setYtMsg(""); setInfo(null); setJob(null); setJobFmt(null); setSavedFile(null); setPrepPct(null); setError(""); setDoneMsg("");
    if (pollRef.current) clearTimeout(pollRef.current);
  };

  const onUrlChange = (v: string) => {
    setUrl(v);
    const p = detect(v.trim());
    if (p) setPlatform(p);
  };

  const paste = async () => {
    try { onUrlChange(await navigator.clipboard.readText()); } catch { setError("Trình duyệt không cho đọc clipboard, hãy dán thủ công."); }
  };

  /** Chờ máy chủ tải thức dậy (tối đa ~2 phút). */
  const wakeBackend = async () => {
    const until = Date.now() + 120_000;
    while (Date.now() < until) {
      try {
        const r = await fetch(api + "/api/health", { cache: "no-store" });
        if (r.ok) return true;
      } catch {}
      await new Promise((res) => setTimeout(res, 4000));
    }
    return false;
  };

  const post = async (path: string, body: unknown) => {
    const send = () => fetch(api + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    let r: Response | null = null;
    try {
      r = await send();
    } catch {}
    if (!r || [502, 503, 504].includes(r.status)) {
      // Máy chủ đang ngủ hoặc đang khởi động lại: tự đánh thức rồi thử lại, người dùng không phải bấm lại.
      setWaking(true);
      const ok = await wakeBackend();
      setWaking(false);
      if (!ok) throw new Error("Máy chủ tải chưa phản hồi. Có thể máy chủ đang được cập nhật, bạn thử lại sau ít phút nhé.");
      try {
        r = await send();
      } catch {
        throw new Error("Không kết nối được máy chủ tải. Bạn thử lại sau ít phút nhé.");
      }
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || data.detail || `Lỗi máy chủ (${r.status})`);
    return data;
  };

  /** YouTube: chép link người dùng đã dán rồi mở trang tải bên ngoài. */
  const openYoutube = () => {
    reset();
    const link = url.trim();
    if (link) navigator.clipboard?.writeText(link).catch(() => {});
    if (yt.mode === "embed") {
      setEmbed(true);
      if (link) setYtMsg("Đã chép link. Bấm vào ô nhập link ở khung bên dưới rồi chọn Dán.");
    } else {
      window.open(yt.url, "_blank", "noopener,noreferrer");
      setYtMsg(link ? "Đã chép link và mở trang tải YouTube trong tab mới. Bấm vào ô nhập link ở trang đó rồi chọn Dán." : "Đã mở trang tải YouTube trong tab mới.");
    }
  };

  const getInfo = async () => {
    if (platform === "youtube" || detect(url.trim()) === "youtube") {
      setPlatform("youtube");
      return openYoutube();
    }
    reset();
    if (!api) return setNoBackend(true);
    if (!url.trim()) return setError("Hãy dán link video.");
    const d = detect(url.trim());
    if (d && d !== platform) setPlatform(d);
    setLoading(true);
    try {
      setInfo(await post("/api/info", { url: url.trim(), platform: d || platform }));
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  const prepareForPhotos = useCallback(async (j: Job) => {
    // Tải file về bộ nhớ trình duyệt để có thể "Lưu video" vào Thư viện ảnh qua bảng chia sẻ.
    setPrepPct(0);
    const r = await fetch(`${api}/api/jobs/${j.id}/file`);
    if (!r.ok || !r.body) throw new Error("Không tải được file.");
    const total = Number(r.headers.get("content-length")) || j.filesize;
    const reader = r.body.getReader();
    const chunks: BlobPart[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total) setPrepPct(Math.round((got / total) * 100));
    }
    const type = j.filename.endsWith(".mp3") ? "audio/mpeg" : "video/mp4";
    setSavedFile(new File(chunks, j.filename, { type }));
    setPrepPct(null);
  }, [api]);

  const poll = useCallback((id: string) => {
    fetch(`${api}/api/jobs/${id}`)
      .then((r) => r.json())
      .then(async (j: Job) => {
        setJob(j);
        if (j.status === "done") {
          const canShare = isMobile() && typeof navigator.canShare === "function" && j.filesize < MAX_SHARE_BYTES;
          if (canShare) {
            try { await prepareForPhotos(j); } catch (e: any) { setPrepPct(null); setError(e.message); }
          } else {
            directDownload(j);
          }
        } else if (j.status === "error") {
          setError(j.error || "Tải thất bại.");
        } else {
          pollRef.current = setTimeout(() => poll(id), 1000);
        }
      })
      .catch(() => { pollRef.current = setTimeout(() => poll(id), 2000); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, prepareForPhotos]);

  const directDownload = (j: Job) => {
    const a = document.createElement("a");
    a.href = `${api}/api/jobs/${j.id}/file`;
    a.download = j.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setDoneMsg("Đã bắt đầu tải file. Kiểm tra thư mục Tải xuống của bạn.");
  };

  const start = async (fmt: FormatKey) => {
    setError(""); setJob(null); setSavedFile(null); setDoneMsg(""); setJobFmt(fmt);
    try {
      const j: Job = await post("/api/jobs", { url: url.trim(), platform, format: fmt });
      setJob(j);
      poll(j.id);
    } catch (e: any) {
      setError(e.message || String(e));
      setJobFmt(null);
    }
  };

  const saveToPhotos = async () => {
    if (!savedFile) return;
    const data = { files: [savedFile], title: savedFile.name };
    try {
      if (navigator.canShare && navigator.canShare(data)) {
        await navigator.share(data);
        setDoneMsg("Chọn \"Lưu video\" (iPhone) hoặc ứng dụng Thư viện/Ảnh (Android) để lưu vào máy.");
      } else {
        throw new Error("no-share");
      }
    } catch (e: any) {
      if (e?.name === "AbortError") return;
      // Không chia sẻ được: lưu như file thường.
      const href = URL.createObjectURL(savedFile);
      const a = document.createElement("a");
      a.href = href; a.download = savedFile.name; a.click();
      setTimeout(() => URL.revokeObjectURL(href), 60_000);
      setDoneMsg("Đã lưu file vào mục Tải xuống.");
    }
  };

  const busy = !!job && job.status !== "done" && job.status !== "error";
  const enabled = (p: Platform) => cfg?.platforms?.[p]?.enabled !== false && (p !== "youtube" || !!yt.url);
  const isYt = platform === "youtube";
  const current = PLATFORMS.find((p) => p.key === platform)!;

  let statusText = "";
  if (job) {
    if (job.note) statusText = job.note;
    else if (job.status === "queued") statusText = "Đang chờ đến lượt...";
    else if (job.status === "downloading" && !job.progress && job.downloaded) statusText = `Đang tải nhanh: ${fmtSize(job.downloaded)}${job.speed ? " · " + job.speed : ""}`;
    else if (job.status === "downloading") statusText = `Đang tải${job.phase ? " (luồng " + (job.phase + 1) + ")" : ""}: ${job.progress}% ${job.speed && job.speed !== "NA" ? "· " + job.speed : ""}${job.eta && job.eta !== "NA" ? " · còn " + job.eta : ""}`;
    else if (job.status === "processing") statusText = jobFmt === "mp3" ? "Đang chuyển sang MP3..." : "Đang ghép hình và tiếng...";
    else if (job.status === "done") statusText = `Hoàn tất: ${job.filename} (${fmtSize(job.filesize)})`;
  }

  const Err = ({ text }: { text: string }) => (
    <div className="alert error"><Icon.alert /><div>{text}</div></div>
  );

  return (
    <>
      <Background />
      <main className="wrap">
        <div className="topbar">
          <ThemeToggle />
          <a className="pill" href="/admin"><Icon.user /> Đăng nhập</a>
        </div>

        <header className="hero">
          <div className="appicon"><Logo /></div>
          <h1>{tx.title}{tx.by && <> <span className="by">{tx.by}</span></>}</h1>
          {tx.tagline && <p className="sub">{tx.tagline}</p>}
          {tx.badge && <span className="badge">{tx.badge}</span>}
        </header>

        {cfg?.notice && <div className="alert warn" style={{ marginTop: 0, marginBottom: 16 }}><Icon.alert /><div>{cfg.notice}</div></div>}

        <section className="card">
          <div className="platforms" role="tablist">
            {PLATFORMS.map((p) => {
              const I = Icon[p.key];
              return (
                <button key={p.key} className="tab" role="tab" data-p={p.key} data-active={platform === p.key} aria-selected={platform === p.key}
                  disabled={!enabled(p.key)} onClick={() => { setPlatform(p.key); reset(); }}>
                  <I />{p.label}
                </button>
              );
            })}
          </div>
          {isYt && yt.text && <p className="hint" style={{ marginTop: 0, marginBottom: 10 }}>{yt.text}</p>}
          <div className="field">
            <Icon.link />
            <input type="url" inputMode="url" placeholder={current.hint} value={url} aria-label="Link video"
              onChange={(e) => onUrlChange(e.target.value)} onKeyDown={(e) => e.key === "Enter" && getInfo()} />
            {url ? <button className="paste" onClick={() => { setUrl(""); reset(); }}>Xoá</button>
              : <button className="paste" onClick={paste}>Dán</button>}
          </div>
          {isYt ? (
            <button className="btn full yt" onClick={openYoutube} disabled={!enabled("youtube")}>
              <Icon.youtube /> Mở trang tải YouTube
            </button>
          ) : (
          <button className="btn full" onClick={getInfo} disabled={loading || busy || cfg?.maintenance || !enabled(platform)}>
            {waking ? <><span className="spin" /> Đang khởi động máy chủ tải (tối đa 1 phút)...</> : loading ? <><span className="spin" /> Đang lấy thông tin (có thể mất tới 1 phút)...</> : <><Icon.download /> Tải video</>}
          </button>
          )}
          {ytMsg && <div className="alert ok"><Icon.check /><div>{ytMsg}</div></div>}
          {noBackend && (
            <div className="alert warn">
              <Icon.alert />
              <div>
                <b>Máy chủ tải chưa sẵn sàng</b>
                Trang web đã chạy nhưng chưa được nối với máy chủ tải video. Nếu bạn là quản trị viên, hãy đăng nhập
                và nhập "Địa chỉ máy chủ tải" trong phần Cài đặt chung.
                <div><a className="btn small" href="/admin"><Icon.user /> Đăng nhập quản trị</a></div>
              </div>
            </div>
          )}
          {error && <Err text={error} />}
        </section>

        {isYt && embed && (
          <section className="card embed">
            <iframe src={yt.url} title="Tải YouTube" referrerPolicy="no-referrer" allow="clipboard-read; clipboard-write" />
            <p className="hint">Khung trống hoặc báo lỗi? <a href={yt.url} target="_blank" rel="noopener noreferrer">Mở trong tab mới</a>.</p>
          </section>
        )}

        {info && (
          <section className="card">
            <div className="info">
              {info.thumbnail && <img src={info.thumbnail} alt="" referrerPolicy="no-referrer" />}
              <div style={{ minWidth: 0 }}>
                <h2>{info.title}</h2>
                <div className="meta">{info.uploader}</div>
                <div className="chips">
                  {info.duration > 0 && <span className="chip">{fmtDuration(info.duration)}</span>}
                  {info.maxHeight > 0 && <span className="chip">Gốc {info.maxHeight}p</span>}
                </div>
              </div>
            </div>
            {info.tooLong && <Err text="Video quá dài so với giới hạn của hệ thống." />}
            {info.maxHeight > 0 && info.maxHeight < 2160 && (
              <p className="hint">Video này cao nhất {info.maxHeight}p, nên chỉ hiện những lựa chọn tải được.</p>
            )}
            <div className="list">
              {info.options.map((o) => {
                const st = FORMAT_STYLE[o.key];
                return (
                  <button key={o.key} className="row-item" disabled={busy || info.tooLong || (o.key === "mp3" && !info.hasAudio)} onClick={() => start(o.key)}>
                    <span className="ico" style={{ background: st.color }}><st.icon /></span>
                    <span><b>{o.label}</b><span>{o.desc || FORMAT_DESC[o.key]}</span></span>
                    {jobFmt === o.key && busy ? <span className="spin" style={{ marginLeft: "auto", borderColor: "var(--fill2)", borderTopColor: "#af52de" }} /> : <Icon.chev />}
                  </button>
                );
              })}
            </div>

            {job && job.status !== "error" && (
              <>
                <div className="bar"><div style={{ width: `${job.status === "processing" || job.status === "done" ? 100 : job.progress}%` }} /></div>
                <div className="meta">{statusText}</div>
              </>
            )}

            {prepPct !== null && <div className="meta" style={{ marginTop: 8 }}>Đang chuẩn bị để lưu vào máy: {prepPct}%</div>}

            {savedFile && (
              <>
                <button className="btn green full" onClick={saveToPhotos}>
                  <Icon.photo /> {savedFile.type.startsWith("video") ? "Lưu vào Thư viện ảnh" : "Lưu file MP3"}
                </button>
                <button className="btn secondary full" onClick={() => job && directDownload(job)}>Tải file trực tiếp</button>
              </>
            )}
            {job?.status === "done" && !savedFile && prepPct === null && (
              <button className="btn secondary full" onClick={() => directDownload(job)}>Tải lại file</button>
            )}
            {doneMsg && <div className="alert ok"><Icon.check /><div>{doneMsg}</div></div>}
          </section>
        )}

        <InstallPrompt />

        {tx.footer && <p className="foot" style={{ whiteSpace: "pre-line" }}>{tx.footer}</p>}
      </main>
    </>
  );
}
