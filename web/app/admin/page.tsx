"use client";

import { useEffect, useState } from "react";
import type { AppConfig, FormatKey, PlatformConfig, PlatformKey } from "@/lib/config";
import { Background, Icon, ThemeToggle } from "../ui";

const PLATFORM_NAMES: Record<PlatformKey, string> = { youtube: "YouTube", tiktok: "TikTok", facebook: "Facebook" };
const FORMAT_NAMES: Record<FormatKey, string> = { "4k": "4K có tiếng", "4k_noaudio": "4K không tiếng", "2k": "2K có tiếng", mp3: "MP3" };
const IMPERSONATE = [["", "Tắt"], ["chrome", "Chrome"], ["safari", "Safari"], ["edge", "Edge"], ["firefox", "Firefox"]];

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

type Check = { name: string; ok: boolean; detail: string; fix?: string };
type Test = { ok: boolean; platform?: string; title?: string; maxHeight?: number; formats?: number; seconds?: number; reason?: string; fix?: string; log?: string };

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <div className="switch-row">
      <span>{label}</span>
      <label className="switch" style={{ margin: 0 }}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
        <span />
      </label>
    </div>
  );
}

function Checks({ items }: { items: Check[] }) {
  return (
    <div className="checks">
      {items.map((c, i) => (
        <div className="check-item" key={i}>
          <span className={"dot " + (c.ok ? "ok" : "bad")}>{c.ok ? "✓" : "!"}</span>
          <div style={{ minWidth: 0 }}>
            <b>{c.name}</b>
            <small>{c.detail}</small>
            {!c.ok && c.fix && <div className="fix">Cách sửa: {c.fix}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

const PRESETS: Record<PlatformKey, { label: string; patch: Partial<PlatformConfig> }[]> = {
  youtube: [
    { label: "Bị chặn bot: client TV + Safari", patch: { playerClient: "tv,web_safari" } },
    { label: "Lỗi 403 khi tải: client Android VR", patch: { playerClient: "android_vr,web_safari" } },
    { label: "Về client mặc định", patch: { playerClient: "" } },
    { label: "Giả lập Chrome", patch: { impersonate: "chrome" } },
  ],
  tiktok: [
    { label: "Lỗi 403/không đọc được: giả lập Chrome", patch: { impersonate: "chrome" } },
    { label: "Giả lập Safari", patch: { impersonate: "safari" } },
  ],
  facebook: [
    { label: "Không đọc được video: giả lập Chrome", patch: { impersonate: "chrome" } },
    { label: "Giả lập Safari", patch: { impersonate: "safari" } },
  ],
};

export default function Admin() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [defaults, setDefaults] = useState<AppConfig | null>(null);
  const [meta, setMeta] = useState({ storageReady: true, defaultPassword: false, backendSecretSet: true });
  const [busy, setBusy] = useState("");
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [test, setTest] = useState<Test | null>(null);
  const [testUrl, setTestUrl] = useState("");
  const [backendMsg, setBackendMsg] = useState<{ ok: boolean; text: string; log?: string } | null>(null);
  const [pwCur, setPwCur] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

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
    setMsg(null); setLoggingIn(true);
    const r = await fetch("/api/admin/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
    const d = await r.json();
    setLoggingIn(false);
    if (!r.ok) return setMsg({ ok: false, text: d.error });
    setPw("");
    load();
  };

  const logout = async () => { await fetch("/api/admin/logout", { method: "POST" }); setAuthed(false); setCfg(null); };

  const save = async (next = cfg) => {
    if (!next) return;
    setBusy("save"); setMsg(null);
    const r = await fetch("/api/admin/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) });
    const d = await r.json();
    setBusy("");
    if (!r.ok) return setMsg({ ok: false, text: d.error });
    setCfg(d.config);
    setMsg({ ok: true, text: "Đã lưu. Máy chủ tải sẽ dùng cấu hình mới trong vòng 1 phút, hoặc bấm \"Áp dụng ngay\"." });
  };

  const backend = async (action: "connection" | "diagnose" | "reload" | "update") => {
    setBusy(action);
    if (action === "connection") setChecks(null);
    if (action === "diagnose") { setChecks(null); setTest(null); }
    if (action === "reload" || action === "update") setBackendMsg(null);
    try {
      const r = await fetch("/api/admin/backend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, url: testUrl }) });
      const d = await r.json().catch(() => ({}));
      if (action === "connection" || action === "diagnose") {
        if (d.checks) setChecks(d.checks);
        else setChecks([{ name: "Máy chủ tải", ok: false, detail: d.error || `Lỗi ${r.status}`, fix: "Bấm Kiểm tra kết nối để xem chi tiết." }]);
        if (d.test) setTest(d.test);
      } else if (action === "reload") {
        setBackendMsg({ ok: r.ok && d.ok, text: r.ok && d.ok ? "Máy chủ tải đã nhận cấu hình mới." : d.error || "Không áp dụng được." });
      } else {
        setBackendMsg({ ok: r.ok, text: r.ok ? `Đã cập nhật. yt-dlp hiện tại: ${d.ytdlp}` : d.error || "Cập nhật thất bại.", log: d.log });
      }
    } finally {
      setBusy("");
    }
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
  const setPlatform = (k: PlatformKey, patch: Partial<PlatformConfig>) =>
    setCfg((c) => (c ? { ...c, platforms: { ...c.platforms, [k]: { ...c.platforms[k], ...patch } } } : c));
  const setFormat = (k: FormatKey, patch: Partial<AppConfig["formats"][FormatKey]>) =>
    setCfg((c) => (c ? { ...c, formats: { ...c.formats, [k]: { ...c.formats[k], ...patch } } } : c));

  const Spin = ({ on }: { on: boolean }) => (on ? <span className="spin" style={{ borderColor: "var(--fill2)", borderTopColor: "#af52de" }} /> : null);

  if (authed === null) return (<><Background /><main className="wrap"><p className="sub" style={{ textAlign: "center", marginTop: 80 }}>Đang tải...</p></main></>);

  if (!authed)
    return (
      <>
        <Background />
        <main className="wrap" style={{ maxWidth: 440 }}>
          <div className="topbar">
            <a className="pill" href="/"><Icon.back /> Trang tải</a>
            <ThemeToggle />
          </div>
          <header className="hero">
            <div className="appicon"><Icon.user /></div>
            <h1>Đăng nhập quản trị</h1>
            <p className="sub">Tải Video Đa Nền Tảng <span className="by">By DucAnhIT</span></p>
          </header>
          <form className="card" onSubmit={login}>
            <label htmlFor="pw" style={{ marginTop: 0 }}>Mật khẩu</label>
            <input id="pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus placeholder="Nhập mật khẩu admin" />
            <button className="btn full" type="submit" disabled={loggingIn || !pw}>
              {loggingIn ? <span className="spin" /> : <Icon.user />} Đăng nhập
            </button>
            {msg && <div className={"alert " + (msg.ok ? "ok" : "error")}><Icon.alert /><div>{msg.text}</div></div>}
          </form>
        </main>
      </>
    );

  if (!cfg || !defaults) return null;

  return (
    <>
      <Background />
      <main className="wrap">
        <div className="topbar">
          <a className="pill" href="/"><Icon.back /> Trang tải</a>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <ThemeToggle />
            <button className="pill" onClick={logout}>Đăng xuất</button>
          </div>
        </div>
        <header className="hero" style={{ marginBottom: 14 }}>
          <h1>Quản trị</h1>
          <p className="sub">Tải Video Đa Nền Tảng <span className="by">By DucAnhIT</span></p>
        </header>

        <nav className="nav">
          <a href="#kiem-tra">Kiểm tra</a><a href="#chung">Chung</a><a href="#sua-loi">Sửa lỗi</a>
          <a href="#youtube">YouTube</a><a href="#tiktok">TikTok</a><a href="#facebook">Facebook</a>
          <a href="#dinh-dang">Định dạng</a><a href="#bao-mat">Bảo mật</a>
        </nav>

        {!cfg.backendUrl && <div className="alert warn" style={{ marginTop: 0, marginBottom: 12 }}><Icon.alert /><div><b>Chưa có máy chủ tải</b>Nhập "Địa chỉ máy chủ tải" ở mục Chung bên dưới thì người dùng mới tải được video. Xem README để cài máy chủ tải miễn phí trên Render.</div></div>}
        {!meta.storageReady && <div className="alert warn" style={{ marginTop: 0, marginBottom: 12 }}><Icon.alert /><div><b>Chưa kết nối kho lưu trữ</b>Cấu hình sẽ mất khi Vercel khởi động lại. Vào Vercel, Storage, Upstash Redis, Connect, rồi Redeploy.</div></div>}
        {meta.defaultPassword && <div className="alert warn" style={{ marginTop: 0, marginBottom: 12 }}><Icon.alert /><div>Bạn đang dùng mật khẩu mặc định. Hãy đổi ở mục <a href="#bao-mat">Bảo mật</a>.</div></div>}

        <section className="card" id="kiem-tra">
          <h3>Kiểm tra và chẩn đoán</h3>
          <p className="hint">"Kiểm tra kết nối" xem web, kho lưu trữ và máy chủ tải đã nối với nhau chưa. "Chẩn đoán lỗi" kiểm tra máy chủ tải (yt-dlp, ffmpeg, mạng đến từng nền tảng) và chạy thử link bạn nhập để chỉ ra vì sao không tải được.</p>
          <div className="actions">
            <button className="btn small" disabled={!!busy} onClick={() => backend("connection")}><Spin on={busy === "connection"} /> Kiểm tra kết nối</button>
          </div>
          <label>Link để thử (không bắt buộc)</label>
          <input value={testUrl} onChange={(e) => setTestUrl(e.target.value)} placeholder="Dán link video đang bị lỗi" inputMode="url" />
          <div className="actions">
            <button className="btn small" disabled={!!busy} onClick={() => backend("diagnose")}><Spin on={busy === "diagnose"} /> Chẩn đoán lỗi</button>
          </div>
          {busy === "diagnose" && <p className="hint">Đang chẩn đoán, có thể mất tới 1 phút...</p>}
          {checks && <Checks items={checks} />}
          {test && (
            <div className={"alert " + (test.ok ? "ok" : "error")}>
              {test.ok ? <Icon.check /> : <Icon.alert />}
              <div style={{ minWidth: 0 }}>
                {test.ok ? (
                  <><b>Link tải được</b>{test.title} · tối đa {test.maxHeight}p · {test.formats} định dạng · {test.seconds}s</>
                ) : (
                  <><b>{test.reason}</b>Cách sửa: {test.fix}</>
                )}
                {test.log && <details><summary>Xem nhật ký yt-dlp</summary><pre>{test.log}</pre></details>}
              </div>
            </div>
          )}
          <label>Khi YouTube/TikTok/Facebook vừa thay đổi</label>
          <div className="grid2">
            <select value={cfg.ytdlpChannel} onChange={(e) => set({ ytdlpChannel: e.target.value as "stable" | "nightly" })}>
              <option value="stable">Kênh ổn định (stable)</option>
              <option value="nightly">Kênh sửa lỗi mới nhất (nightly)</option>
            </select>
            <button className="btn small" style={{ height: 48 }} disabled={!!busy} onClick={async () => { await save(); await backend("update"); }}>
              <Spin on={busy === "update"} /> Cập nhật yt-dlp
            </button>
          </div>
          <p className="hint">Bản ổn định chưa sửa được thì chọn nightly rồi bấm cập nhật lại.</p>
          <div className="actions">
            <button className="btn small secondary" disabled={!!busy} onClick={() => backend("reload")}><Spin on={busy === "reload"} /> Áp dụng cấu hình ngay</button>
          </div>
          {backendMsg && (
            <div className={"alert " + (backendMsg.ok ? "ok" : "error")}>
              {backendMsg.ok ? <Icon.check /> : <Icon.alert />}
              <div style={{ minWidth: 0 }}>{backendMsg.text}{backendMsg.log && <details><summary>Nhật ký</summary><pre>{backendMsg.log}</pre></details>}</div>
            </div>
          )}
        </section>

        <section className="card" id="chung">
          <h3>Chung</h3>
          <label>Địa chỉ máy chủ tải (yt-dlp + ffmpeg)</label>
          <input value={cfg.backendUrl} placeholder="https://ten-may-chu.onrender.com" onChange={(e) => set({ backendUrl: e.target.value })} inputMode="url" />
          <p className="hint">Địa chỉ của máy chủ tải bạn đã tạo trên Render/VPS (xem README).</p>
          <label>Thông báo trên trang tải</label>
          <input value={cfg.notice} placeholder="Để trống nếu không có" onChange={(e) => set({ notice: e.target.value })} />
          <Switch label="Tạm dừng toàn bộ (bảo trì)" checked={cfg.maintenance} onChange={(v) => set({ maintenance: v })} />
          <div className="grid2">
            <div>
              <label>Thời lượng tối đa (phút)</label>
              <input type="number" min={1} value={Math.round(cfg.maxDurationSeconds / 60)} onChange={(e) => set({ maxDurationSeconds: Number(e.target.value) * 60 })} />
            </div>
            <div>
              <label>Chất lượng MP3 (kbps)</label>
              <select value={cfg.mp3Bitrate} onChange={(e) => set({ mp3Bitrate: e.target.value })}>
                {["128", "192", "256", "320"].map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
          </div>
        </section>

        <section className="card" id="sua-loi">
          <h3>Sửa lỗi chung (mạng và chống chặn)</h3>
          <p className="hint">Áp dụng cho cả 3 nền tảng. Mỗi nền tảng có thể đặt riêng ở mục của nó.</p>
          <label>Proxy</label>
          <input value={cfg.proxy} placeholder="http://user:pass@host:port hoặc socks5://..." onChange={(e) => set({ proxy: e.target.value })} />
          <p className="hint">Dùng khi nền tảng chặn IP máy chủ. Proxy dân dụng (residential) hiệu quả nhất với YouTube.</p>
          <div className="grid2">
            <div>
              <label>Giả lập trình duyệt</label>
              <select value={cfg.impersonate} onChange={(e) => set({ impersonate: e.target.value })}>
                {IMPERSONATE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div>
              <label>Quốc gia giả lập</label>
              <input value={cfg.geoBypassCountry} placeholder="vd VN, US" maxLength={2} onChange={(e) => set({ geoBypassCountry: e.target.value })} />
            </div>
            <div>
              <label>Số lần thử lại</label>
              <input type="number" min={0} max={20} value={cfg.retries} onChange={(e) => set({ retries: Number(e.target.value) })} />
            </div>
            <div>
              <label>Nghỉ giữa các yêu cầu (giây)</label>
              <input type="number" min={0} step={0.5} value={cfg.sleepRequests} onChange={(e) => set({ sleepRequests: Number(e.target.value) })} />
            </div>
          </div>
          <Switch label="Chỉ dùng IPv4" checked={cfg.forceIpv4} onChange={(v) => set({ forceIpv4: v })} />
          <label>User-Agent</label>
          <input value={cfg.userAgent} placeholder="Để trống để dùng mặc định" onChange={(e) => set({ userAgent: e.target.value })} />
          <label>Tham số yt-dlp nâng cao (mỗi dòng một phần)</label>
          <textarea value={cfg.globalArgs.join("\n")} placeholder={"--concurrent-fragments\n4"} onChange={(e) => set({ globalArgs: lines(e.target.value) })} />
        </section>

        {(Object.keys(PLATFORM_NAMES) as PlatformKey[]).map((k) => {
          const p = cfg.platforms[k];
          return (
            <section className="card" key={k} id={k}>
              <h3>{PLATFORM_NAMES[k]}</h3>
              <Switch label="Cho phép tải" checked={p.enabled} onChange={(v) => setPlatform(k, { enabled: v })} />
              <label>Sửa nhanh</label>
              <div className="actions" style={{ marginTop: 0 }}>
                {PRESETS[k].map((pr) => (
                  <button key={pr.label} className="preset" onClick={() => setPlatform(k, pr.patch)}>{pr.label}</button>
                ))}
              </div>
              <p className="hint">Bấm một cách sửa, rồi Lưu cấu hình và Chẩn đoán lại để xem đã được chưa.</p>
              <label>Cookies (định dạng cookies.txt)</label>
              <textarea value={p.cookies} placeholder="Dán nội dung cookies.txt xuất từ trình duyệt đã đăng nhập" onChange={(e) => setPlatform(k, { cookies: e.target.value })} />
              <p className="hint">Dùng khi bị báo cần đăng nhập, xác nhận không phải bot, hoặc video riêng tư. Xuất bằng tiện ích "Get cookies.txt LOCALLY", nên dùng tài khoản phụ.</p>
              {k === "youtube" && (
                <div className="grid2">
                  <div>
                    <label>Player client</label>
                    <input value={p.playerClient || ""} placeholder="vd tv,web_safari" onChange={(e) => setPlatform(k, { playerClient: e.target.value })} />
                  </div>
                  <div>
                    <label>PO Token</label>
                    <input value={p.poToken || ""} placeholder="vd web.gvs+XXXX" onChange={(e) => setPlatform(k, { poToken: e.target.value })} />
                  </div>
                </div>
              )}
              <div className="grid2">
                <div>
                  <label>Proxy riêng</label>
                  <input value={p.proxy} placeholder="Để trống để dùng proxy chung" onChange={(e) => setPlatform(k, { proxy: e.target.value })} />
                </div>
                <div>
                  <label>Giả lập trình duyệt riêng</label>
                  <select value={p.impersonate} onChange={(e) => setPlatform(k, { impersonate: e.target.value })}>
                    {IMPERSONATE.map(([v, l]) => <option key={v} value={v}>{v ? l : "Theo cấu hình chung"}</option>)}
                  </select>
                </div>
              </div>
              <label>Tham số yt-dlp riêng (mỗi dòng một phần)</label>
              <textarea value={p.args.join("\n")} placeholder={k === "youtube" ? "--extractor-args\nyoutube:skip=translated_subs" : ""} onChange={(e) => setPlatform(k, { args: lines(e.target.value) })} />
            </section>
          );
        })}

        <section className="card" id="dinh-dang">
          <h3>Định dạng tải</h3>
          <p className="hint">Cú pháp yt-dlp: ô "format" là tham số -f, ô "sắp xếp" là -S (cách nhau bằng dấu phẩy).</p>
          {(Object.keys(FORMAT_NAMES) as FormatKey[]).map((k) => (
            <div key={k} style={{ borderTop: "1px solid var(--sep)", marginTop: 14, paddingTop: 2 }}>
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
              <button className="btn ghost small" style={{ paddingLeft: 2 }} onClick={() => setFormat(k, defaults.formats[k])}>Về mặc định</button>
            </div>
          ))}
        </section>

        <section className="card" id="bao-mat">
          <h3>Đổi mật khẩu admin</h3>
          <div className="grid2" style={{ marginTop: 10 }}>
            <input type="password" placeholder="Mật khẩu hiện tại" autoComplete="current-password" value={pwCur} onChange={(e) => setPwCur(e.target.value)} />
            <input type="password" placeholder="Mật khẩu mới (ít nhất 8 ký tự)" autoComplete="new-password" value={pwNew} onChange={(e) => setPwNew(e.target.value)} />
          </div>
          <button className="btn secondary full" onClick={changePw} disabled={!pwCur || !pwNew}>Đổi mật khẩu</button>
        </section>

        {msg && <div className={"alert " + (msg.ok ? "ok" : "error")} style={{ marginBottom: 12 }}>{msg.ok ? <Icon.check /> : <Icon.alert />}<div>{msg.text}</div></div>}
        <div className="sticky-save">
          <button className="btn" style={{ flex: 1 }} disabled={!!busy} onClick={() => save()}><Spin on={busy === "save"} /> Lưu cấu hình</button>
          <button className="btn secondary" disabled={!!busy} onClick={() => confirm("Khôi phục toàn bộ cấu hình mặc định (giữ địa chỉ máy chủ tải)?") && save({ ...defaults, backendUrl: cfg.backendUrl })}>Mặc định</button>
        </div>
      </main>
    </>
  );
}
