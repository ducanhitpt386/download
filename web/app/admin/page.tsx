"use client";

import { useEffect, useState } from "react";
import type { AppConfig, FormatKey, PlatformKey } from "@/lib/config";

const PLATFORM_NAMES: Record<PlatformKey, string> = { youtube: "YouTube", tiktok: "TikTok", facebook: "Facebook" };
const FORMAT_NAMES: Record<FormatKey, string> = { "4k": "4K có tiếng", "4k_noaudio": "4K không tiếng", "2k": "2K có tiếng", mp3: "MP3" };

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

export default function Admin() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [defaults, setDefaults] = useState<AppConfig | null>(null);
  const [meta, setMeta] = useState({ storageReady: true, defaultPassword: false, backendSecretSet: true });
  const [backendOut, setBackendOut] = useState("");
  const [busy, setBusy] = useState(false);
  const [pwCur, setPwCur] = useState("");
  const [pwNew, setPwNew] = useState("");

  const load = async () => {
    const r = await fetch("/api/admin/config", { cache: "no-store" });
    if (r.status === 401) return setAuthed(false);
    const d = await r.json();
    setCfg(d.config); setDefaults(d.defaults);
    setMeta({ storageReady: d.storageReady, defaultPassword: d.defaultPassword, backendSecretSet: d.backendSecretSet });
    setAuthed(true);
  };

  useEffect(() => { load(); }, []);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const r = await fetch("/api/admin/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
    const d = await r.json();
    if (!r.ok) return setMsg({ ok: false, text: d.error });
    setPw("");
    load();
  };

  const logout = async () => { await fetch("/api/admin/logout", { method: "POST" }); setAuthed(false); setCfg(null); };

  const save = async (next = cfg) => {
    if (!next) return;
    setBusy(true); setMsg(null);
    const r = await fetch("/api/admin/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) });
    const d = await r.json();
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: d.error });
    setCfg(d.config);
    setMsg({ ok: true, text: "Đã lưu. Backend sẽ dùng cấu hình mới trong vòng 1 phút (hoặc bấm \"Áp dụng ngay\")." });
  };

  const backend = async (action: "health" | "reload" | "update") => {
    setBusy(true); setBackendOut(action === "update" ? "Đang cập nhật yt-dlp, có thể mất 1 phút..." : "Đang gọi backend...");
    const r = await fetch("/api/admin/backend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    setBackendOut(JSON.stringify(d, null, 2));
  };

  const changePw = async () => {
    setMsg(null);
    const r = await fetch("/api/admin/password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ current: pwCur, next: pwNew }) });
    const d = await r.json();
    if (!r.ok) return setMsg({ ok: false, text: d.error });
    setPwCur(""); setPwNew("");
    setMeta((m) => ({ ...m, defaultPassword: false }));
    setMsg({ ok: true, text: "Đã đổi mật khẩu." });
  };

  const set = (patch: Partial<AppConfig>) => setCfg((c) => (c ? { ...c, ...patch } : c));
  const setPlatform = (k: PlatformKey, patch: Partial<AppConfig["platforms"][PlatformKey]>) =>
    setCfg((c) => (c ? { ...c, platforms: { ...c.platforms, [k]: { ...c.platforms[k], ...patch } } } : c));
  const setFormat = (k: FormatKey, patch: Partial<AppConfig["formats"][FormatKey]>) =>
    setCfg((c) => (c ? { ...c, formats: { ...c.formats, [k]: { ...c.formats[k], ...patch } } } : c));

  if (authed === null) return <main className="wrap"><p className="sub">Đang tải...</p></main>;

  if (!authed)
    return (
      <main className="wrap" style={{ maxWidth: 420 }}>
        <h1>Quản trị</h1>
        <form className="card" onSubmit={login}>
          <label htmlFor="pw">Mật khẩu</label>
          <input id="pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
          <button className="btn full" type="submit">Đăng nhập</button>
          {msg && <div className={msg.ok ? "ok" : "error"}>{msg.text}</div>}
        </form>
      </main>
    );

  if (!cfg || !defaults) return null;

  return (
    <main className="wrap">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
        <h1>Quản trị</h1>
        <div className="row">
          <a className="btn secondary" href="/" style={{ textDecoration: "none" }}>Trang tải</a>
          <button className="btn secondary" onClick={logout}>Đăng xuất</button>
        </div>
      </div>

      {!meta.storageReady && <div className="notice">Chưa kết nối kho lưu trữ (Upstash Redis). Cấu hình sẽ mất khi Vercel khởi động lại. Xem README để kết nối.</div>}
      {meta.defaultPassword && <div className="notice">Bạn đang dùng mật khẩu mặc định. Hãy đổi mật khẩu ở cuối trang.</div>}
      {!meta.backendSecretSet && <div className="notice">Chưa đặt biến môi trường BACKEND_SECRET trên Vercel, backend sẽ không lấy được cấu hình.</div>}

      <section className="card">
        <h3>Chung</h3>
        <label>Địa chỉ backend (máy chủ yt-dlp + ffmpeg)</label>
        <input value={cfg.backendUrl} placeholder="https://ten-backend.onrender.com" onChange={(e) => set({ backendUrl: e.target.value })} />
        <label>Thông báo hiển thị trên trang tải</label>
        <input value={cfg.notice} placeholder="Để trống nếu không có" onChange={(e) => set({ notice: e.target.value })} />
        <div className="check"><input type="checkbox" checked={cfg.maintenance} onChange={(e) => set({ maintenance: e.target.checked })} /> Tạm dừng toàn bộ (bảo trì)</div>
        <div className="grid2">
          <div>
            <label>Thời lượng video tối đa (phút)</label>
            <input type="number" min={1} value={Math.round(cfg.maxDurationSeconds / 60)} onChange={(e) => set({ maxDurationSeconds: Number(e.target.value) * 60 })} />
          </div>
          <div>
            <label>Chất lượng MP3 (kbps)</label>
            <select value={cfg.mp3Bitrate} onChange={(e) => set({ mp3Bitrate: e.target.value })}>
              {["128", "192", "256", "320"].map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
        </div>
        <label>Proxy (tuỳ chọn)</label>
        <input value={cfg.proxy} placeholder="http://user:pass@host:port hoặc socks5://..." onChange={(e) => set({ proxy: e.target.value })} />
        <p className="hint">Dùng khi YouTube chặn IP của máy chủ.</p>
        <label>User-Agent (tuỳ chọn)</label>
        <input value={cfg.userAgent} onChange={(e) => set({ userAgent: e.target.value })} />
        <label>Tham số yt-dlp chung (mỗi dòng một phần)</label>
        <textarea value={cfg.globalArgs.join("\n")} placeholder={"--extractor-retries\n3"} onChange={(e) => set({ globalArgs: lines(e.target.value) })} />
      </section>

      {(Object.keys(PLATFORM_NAMES) as PlatformKey[]).map((k) => (
        <section className="card" key={k}>
          <h3>{PLATFORM_NAMES[k]}</h3>
          <div className="check"><input type="checkbox" checked={cfg.platforms[k].enabled} onChange={(e) => setPlatform(k, { enabled: e.target.checked })} /> Cho phép tải</div>
          <label>Cookies (định dạng Netscape / cookies.txt)</label>
          <textarea value={cfg.platforms[k].cookies} placeholder="Dán nội dung cookies.txt xuất từ trình duyệt đã đăng nhập" onChange={(e) => setPlatform(k, { cookies: e.target.value })} />
          <p className="hint">Dùng khi bị báo "cần đăng nhập" hoặc "xác nhận không phải bot". Nên dùng tài khoản phụ.</p>
          <label>Tham số yt-dlp riêng (mỗi dòng một phần)</label>
          <textarea value={cfg.platforms[k].args.join("\n")}
            placeholder={k === "youtube" ? "--extractor-args\nyoutube:player_client=default,web_safari" : ""}
            onChange={(e) => setPlatform(k, { args: lines(e.target.value) })} />
        </section>
      ))}

      <section className="card">
        <h3>Định dạng tải</h3>
        <p className="hint">Cú pháp theo yt-dlp: ô "format" là tham số -f, ô "sắp xếp" là -S (cách nhau bằng dấu phẩy).</p>
        {(Object.keys(FORMAT_NAMES) as FormatKey[]).map((k) => (
          <div key={k} style={{ borderTop: "1px solid var(--line)", marginTop: 12, paddingTop: 4 }}>
            <label>{FORMAT_NAMES[k]}: tên hiển thị</label>
            <input value={cfg.formats[k].label} onChange={(e) => setFormat(k, { label: e.target.value })} />
            <div className="grid2">
              <div>
                <label>format (-f)</label>
                <input value={cfg.formats[k].format} onChange={(e) => setFormat(k, { format: e.target.value })} />
              </div>
              <div>
                <label>sắp xếp (-S)</label>
                <input value={cfg.formats[k].sort.join(",")} onChange={(e) => setFormat(k, { sort: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
              </div>
            </div>
            <button className="btn secondary" style={{ marginTop: 8 }} onClick={() => setFormat(k, defaults.formats[k])}>Về mặc định</button>
          </div>
        ))}
      </section>

      <div className="row" style={{ position: "sticky", bottom: 12, zIndex: 2 }}>
        <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={() => save()}>Lưu cấu hình</button>
        <button className="btn secondary" disabled={busy} onClick={() => confirm("Khôi phục toàn bộ cấu hình mặc định (giữ địa chỉ backend)?") && save({ ...defaults, backendUrl: cfg.backendUrl })}>Khôi phục mặc định</button>
      </div>
      {msg && <div className={msg.ok ? "ok" : "error"}>{msg.text}</div>}

      <section className="card" style={{ marginTop: 16 }}>
        <h3>Backend và yt-dlp</h3>
        <p className="hint">Khi YouTube/TikTok/Facebook thay đổi làm lỗi tải, thường chỉ cần bấm "Cập nhật yt-dlp". Nếu bản ổn định chưa sửa, chọn kênh nightly, lưu cấu hình rồi cập nhật lại.</p>
        <label>Kênh cập nhật yt-dlp</label>
        <select value={cfg.ytdlpChannel} onChange={(e) => set({ ytdlpChannel: e.target.value as "stable" | "nightly" })}>
          <option value="stable">stable (ổn định)</option>
          <option value="nightly">nightly (bản sửa lỗi mới nhất)</option>
        </select>
        <div className="row" style={{ flexWrap: "wrap", marginTop: 10 }}>
          <button className="btn secondary" disabled={busy} onClick={() => backend("health")}>Kiểm tra backend</button>
          <button className="btn secondary" disabled={busy} onClick={() => backend("reload")}>Áp dụng cấu hình ngay</button>
          <button className="btn" disabled={busy} onClick={() => backend("update")}>Cập nhật yt-dlp</button>
        </div>
        {backendOut && <pre>{backendOut}</pre>}
      </section>

      <section className="card">
        <h3>Đổi mật khẩu admin</h3>
        <div className="grid2">
          <input type="password" placeholder="Mật khẩu hiện tại" autoComplete="current-password" value={pwCur} onChange={(e) => setPwCur(e.target.value)} />
          <input type="password" placeholder="Mật khẩu mới (ít nhất 8 ký tự)" autoComplete="new-password" value={pwNew} onChange={(e) => setPwNew(e.target.value)} />
        </div>
        <button className="btn secondary full" onClick={changePw}>Đổi mật khẩu</button>
      </section>
    </main>
  );
}
