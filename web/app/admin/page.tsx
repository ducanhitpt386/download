"use client";

import { useEffect, useState } from "react";
import type { AppConfig, FormatKey, PlatformConfig, PlatformKey } from "@/lib/config";
import { Background, Icon, ThemeToggle } from "../ui";

const PLATFORM_NAMES: Record<PlatformKey, string> = { youtube: "YouTube", tiktok: "TikTok", facebook: "Facebook" };
const FORMAT_NAMES: Record<FormatKey, string> = { "4k": "4K có tiếng", "4k_noaudio": "4K không tiếng", "2k": "2K có tiếng", mp3: "MP3" };
const IMPERSONATE = [["", "Tắt"], ["chrome", "Chrome"], ["safari", "Safari"], ["edge", "Edge"], ["firefox", "Firefox"]];

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

type Check = { name: string; ok: boolean; detail: string; fix?: string };
type Attempt = { strategy: string; ok: boolean; reason?: string };
type Test = { note?: string; attempts?: Attempt[]; ok: boolean; platform?: string; title?: string; maxHeight?: number; formats?: number; seconds?: number; reason?: string; fix?: string; log?: string };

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
    const call = async (body: object) => {
      const r = await fetch("/api/admin/backend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { r, d: await r.json().catch(() => ({})) };
    };
    try {
      if (action === "diagnose") {
        // Chẩn đoán chạy nền trên máy chủ tải; hỏi kết quả mỗi 3 giây (tối đa 4 phút).
        const { r, d } = await call({ action, url: testUrl });
        if (!r.ok || !d.id) {
          setChecks([{ name: "Máy chủ tải", ok: false, detail: d.error || `Lỗi ${r.status}`, fix: "Bấm Kiểm tra kết nối. Nếu máy chủ đang ngủ, đợi 1 phút rồi thử lại." }]);
          return;
        }
        const until = Date.now() + 240_000;
        while (Date.now() < until) {
          await new Promise((res) => setTimeout(res, 3000));
          const { d: res } = await call({ action: "diagnose-result", id: d.id });
          if (res.done) {
            if (res.checks) setChecks(res.checks);
            if (res.test) setTest(res.test);
            if (res.error) setChecks((c) => [...(c || []), { name: "Chẩn đoán", ok: false, detail: res.error }]);
            return;
          }
        }
        setChecks([{ name: "Chẩn đoán", ok: false, detail: "Quá 4 phút chưa xong.", fix: "Máy chủ có thể quá tải, thử lại sau." }]);
        return;
      }
      const { r, d } = await call({ action, url: testUrl });
      if (action === "connection") {
        if (d.checks) setChecks(d.checks);
        else setChecks([{ name: "Máy chủ tải", ok: false, detail: d.error || `Lỗi ${r.status}` }]);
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
  const setTexts = (patch: Partial<AppConfig["texts"]>) => setCfg((c) => (c ? { ...c, texts: { ...c.texts, ...patch } } : c));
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
          <a href="#kiem-tra">Kiểm tra</a><a href="#cai-dat">Cài đặt</a><a href="#nang-cao">Nâng cao</a><a href="#bao-mat">Bảo mật</a>
        </nav>

        {!cfg.backendUrl && <div className="alert warn" style={{ marginTop: 0, marginBottom: 12 }}><Icon.alert /><div><b>Chưa có máy chủ tải</b>Nhập "Địa chỉ máy chủ tải" ở mục Cài đặt bên dưới thì người dùng mới tải được video.</div></div>}
        {!meta.storageReady && <div className="alert warn" style={{ marginTop: 0, marginBottom: 12 }}><Icon.alert /><div><b>Chưa kết nối kho lưu trữ</b>Cấu hình sẽ mất khi Vercel khởi động lại. Vào Vercel, Storage, Upstash Redis, Connect, rồi Redeploy.</div></div>}
        {meta.defaultPassword && <div className="alert warn" style={{ marginTop: 0, marginBottom: 12 }}><Icon.alert /><div>Bạn đang dùng mật khẩu mặc định. Hãy đổi ở mục <a href="#bao-mat">Bảo mật</a>.</div></div>}

        {/* ---------------- KIỂM TRA ---------------- */}
        <section className="card" id="kiem-tra">
          <h3>Kiểm tra</h3>
          <p className="hint">Không tải được? Dán link đang lỗi rồi bấm Chẩn đoán, trang sẽ chỉ ra nguyên nhân và cách sửa.</p>
          <input style={{ marginTop: 12 }} value={testUrl} onChange={(e) => setTestUrl(e.target.value)} placeholder="Dán link video để thử (không bắt buộc)" inputMode="url" />
          <div className="btn-row">
            <button className="btn small secondary" disabled={!!busy} onClick={() => backend("connection")}><Spin on={busy === "connection"} /> Kiểm tra kết nối</button>
            <button className="btn small" disabled={!!busy} onClick={() => backend("diagnose")}><Spin on={busy === "diagnose"} /> Chẩn đoán lỗi</button>
          </div>
          {busy === "diagnose" && <p className="hint">Đang chẩn đoán, có thể mất 1–2 phút...</p>}
          {checks && <Checks items={checks} />}
          {test && (
            <div className={"alert " + (test.ok ? "ok" : "error")}>
              {test.ok ? <Icon.check /> : <Icon.alert />}
              <div style={{ minWidth: 0 }}>
                {test.ok ? (
                  <><b>Link tải được</b>{test.title} · tối đa {test.maxHeight}p · {test.seconds}s{test.note && <div style={{ marginTop: 4 }}>{test.note}</div>}</>
                ) : (
                  <><b>{test.reason}</b>Cách sửa: {test.fix}</>
                )}
                {test.attempts && test.attempts.length > 0 && (
                  <details><summary>Các cách đã thử ({test.attempts.length})</summary>
                    <div style={{ marginTop: 6 }}>
                      {test.attempts.map((a, i) => (
                        <div key={i} style={{ fontSize: ".85rem" }}>{a.ok ? "✓" : "✗"} {a.strategy}{a.reason ? `: ${a.reason}` : ""}</div>
                      ))}
                    </div>
                  </details>
                )}
                {test.log && <details><summary>Nhật ký chi tiết</summary><pre>{test.log}</pre></details>}
              </div>
            </div>
          )}
          <div className="divider" />
          <p className="hint" style={{ marginTop: 0 }}>Khi YouTube/TikTok/Facebook vừa thay đổi và tải bị lỗi, bấm nút này trước tiên.</p>
          <div className="btn-row">
            <button className="btn small" disabled={!!busy} onClick={async () => { await save(); await backend("update"); }}><Spin on={busy === "update"} /> Cập nhật yt-dlp</button>
            <button className="btn small secondary" disabled={!!busy} onClick={() => backend("reload")}><Spin on={busy === "reload"} /> Áp dụng ngay</button>
          </div>
          {backendMsg && (
            <div className={"alert " + (backendMsg.ok ? "ok" : "error")}>
              {backendMsg.ok ? <Icon.check /> : <Icon.alert />}
              <div style={{ minWidth: 0 }}>{backendMsg.text}{backendMsg.log && <details><summary>Nhật ký</summary><pre>{backendMsg.log}</pre></details>}</div>
            </div>
          )}
        </section>

        {/* ---------------- CÀI ĐẶT CƠ BẢN ---------------- */}
        <section className="card" id="cai-dat">
          <h3>Cài đặt</h3>
          <label>Địa chỉ máy chủ tải</label>
          <input value={cfg.backendUrl} placeholder="https://ten-may-chu.onrender.com" onChange={(e) => set({ backendUrl: e.target.value })} inputMode="url" />
          <label>Thông báo trên trang tải</label>
          <input value={cfg.notice} placeholder="Để trống nếu không có" onChange={(e) => set({ notice: e.target.value })} />

          <details className="group" style={{ marginTop: 14 }}>
            <summary>Chữ trên trang tải</summary>
            <label>Tên trang</label>
            <input value={cfg.texts.title} onChange={(e) => setTexts({ title: e.target.value })} />
            <label>Dòng tên tác giả (màu gradient)</label>
            <input value={cfg.texts.by} placeholder="Để trống để ẩn" onChange={(e) => setTexts({ by: e.target.value })} />
            <label>Dòng mô tả</label>
            <input value={cfg.texts.tagline} placeholder="Để trống để ẩn" onChange={(e) => setTexts({ tagline: e.target.value })} />
            <label>Nhãn nhỏ</label>
            <input value={cfg.texts.badge} placeholder="Để trống để ẩn" onChange={(e) => setTexts({ badge: e.target.value })} />
            <label>Dòng chữ cuối trang</label>
            <textarea style={{ minHeight: 64, fontFamily: "inherit", fontSize: 15 }} value={cfg.texts.footer} placeholder="Để trống để ẩn" onChange={(e) => setTexts({ footer: e.target.value })} />
            <button className="btn ghost small" style={{ paddingLeft: 2 }} onClick={() => set({ texts: defaults.texts })}>Về mặc định</button>
          </details>

          <p className="group-title">Nền tảng</p>
          <div className="checks">
            {(Object.keys(PLATFORM_NAMES) as PlatformKey[]).map((k) => {
              const I = Icon[k];
              return (
                <div className="check-item" key={k} style={{ alignItems: "center" }}>
                  <span className={"pf pf-" + k}><I /></span>
                  <b style={{ flex: 1 }}>{PLATFORM_NAMES[k]}</b>
                  <label className="switch" style={{ margin: 0 }}>
                    <input type="checkbox" checked={cfg.platforms[k].enabled} onChange={(e) => setPlatform(k, { enabled: e.target.checked })} aria-label={"Cho phép " + PLATFORM_NAMES[k]} />
                    <span />
                  </label>
                </div>
              );
            })}
          </div>

          <p className="group-title">Tự động</p>
          <Switch label="Tải nhanh (nhiều luồng song song)" checked={cfg.fastDownload} onChange={(v) => set({ fastDownload: v })} />
          <Switch label="Tự vượt chặn khi bị chặn" checked={cfg.autoBypass} onChange={(v) => set({ autoBypass: v })} />
          <Switch label="Dùng mạng Cloudflare WARP" checked={cfg.useWarp} onChange={(v) => set({ useWarp: v })} />
          <Switch label="Dự phòng YouTube qua Invidious" checked={cfg.invidiousEnabled} onChange={(v) => set({ invidiousEnabled: v })} />
          <Switch label="Bảo trì (tạm dừng tải)" checked={cfg.maintenance} onChange={(v) => set({ maintenance: v })} />
        </section>

        {/* ---------------- NÂNG CAO (thu gọn) ---------------- */}
        <details className="card adv" id="nang-cao">
          <summary>Cài đặt nâng cao<span>Chỉ cần khi Chẩn đoán gợi ý</span></summary>

          <details className="group">
            <summary>Sửa nhanh theo nền tảng</summary>
            {(Object.keys(PLATFORM_NAMES) as PlatformKey[]).map((k) => (
              <div key={k} style={{ marginTop: 10 }}>
                <div style={{ fontWeight: 600, fontSize: ".9rem", marginBottom: 6 }}>{PLATFORM_NAMES[k]}</div>
                <div className="actions" style={{ marginTop: 0 }}>
                  {PRESETS[k].map((pr) => (
                    <button key={pr.label} className="preset" onClick={() => setPlatform(k, pr.patch)}>{pr.label}</button>
                  ))}
                </div>
              </div>
            ))}
            <p className="hint">Bấm một cách sửa, Lưu cấu hình, rồi Chẩn đoán lại.</p>
          </details>

          <details className="group">
            <summary>Tốc độ và giới hạn</summary>
            <div className="grid2">
              <div>
                <label>Số kết nối song song</label>
                <input type="number" min={1} max={16} value={cfg.connections} onChange={(e) => set({ connections: Number(e.target.value) })} />
              </div>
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
              <div>
                <label>Kênh cập nhật yt-dlp</label>
                <select value={cfg.ytdlpChannel} onChange={(e) => set({ ytdlpChannel: e.target.value as "stable" | "nightly" })}>
                  <option value="stable">Ổn định</option>
                  <option value="nightly">Mới nhất (nightly)</option>
                </select>
              </div>
            </div>
            <p className="hint">8 kết nối là hợp với gói miễn phí. Máy chủ mạnh hơn có thể tăng lên 12–16.</p>
          </details>

          <details className="group">
            <summary>Vượt chặn</summary>
            <Switch label="Khi có proxy, vẫn thử kết nối trực tiếp" checked={cfg.tryDirect} onChange={(v) => set({ tryDirect: v })} />
            <label>Số cách thử tối đa</label>
            <input type="number" min={1} max={30} value={cfg.maxAttempts} onChange={(e) => set({ maxAttempts: Number(e.target.value) })} />
            <label>Kiểu client YouTube để thử (mỗi dòng một kiểu)</label>
            <textarea value={cfg.youtubeClients.join("\n")} onChange={(e) => set({ youtubeClients: lines(e.target.value) })} />
            <button className="btn ghost small" style={{ paddingLeft: 2 }} onClick={() => set({ youtubeClients: defaults.youtubeClients })}>Về mặc định</button>
            <label>Máy chủ Invidious (mỗi dòng một địa chỉ)</label>
            <textarea value={cfg.invidiousInstances.join("\n")} placeholder={"https://inv.nadeko.net\nhttps://invidious.nerdvpn.de"} onChange={(e) => set({ invidiousInstances: lines(e.target.value) })} />
            <Switch label="Tự tìm thêm máy chủ Invidious đang hoạt động" checked={cfg.invidiousAuto} onChange={(v) => set({ invidiousAuto: v })} />
            <p className="hint">Khi YouTube chặn máy chủ tải, hệ thống nhờ máy chủ Invidious (IP khác) lấy video, rồi ghép 4K/MP3 như thường. Danh sách tự cập nhật từ api.invidious.io.</p>
            <label>Máy chủ dự phòng cobalt</label>
            <input value={cfg.cobaltUrl} placeholder="https://cobalt.ten-ban.com (để trống nếu không dùng)" inputMode="url" onChange={(e) => set({ cobaltUrl: e.target.value })} />
            <input style={{ marginTop: 8 }} value={cfg.cobaltKey} placeholder="API key cobalt (nếu có)" onChange={(e) => set({ cobaltKey: e.target.value })} />
            <p className="hint">Khi mọi cách đều bị chặn, máy chủ sẽ tải qua cobalt.</p>
          </details>

          <details className="group">
            <summary>Mạng và proxy</summary>
            <label>Proxy chung</label>
            <input value={cfg.proxy} placeholder="http://user:pass@host:port hoặc socks5://..." onChange={(e) => set({ proxy: e.target.value })} />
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
                <label>Nghỉ giữa yêu cầu (giây)</label>
                <input type="number" min={0} step={0.5} value={cfg.sleepRequests} onChange={(e) => set({ sleepRequests: Number(e.target.value) })} />
              </div>
            </div>
            <Switch label="Chỉ dùng IPv4" checked={cfg.forceIpv4} onChange={(v) => set({ forceIpv4: v })} />
            <label>User-Agent</label>
            <input value={cfg.userAgent} placeholder="Để trống để dùng mặc định" onChange={(e) => set({ userAgent: e.target.value })} />
            <label>Tham số yt-dlp chung (mỗi dòng một phần)</label>
            <textarea value={cfg.globalArgs.join("\n")} onChange={(e) => set({ globalArgs: lines(e.target.value) })} />
          </details>

          <details className="group">
            <summary>Cookies (phương án cuối)</summary>
            <Switch label="Cho phép dùng cookies" checked={cfg.useCookies} onChange={(v) => set({ useCookies: v })} />
            <div className="hint" style={{ lineHeight: 1.55 }}>
              Mặc định tắt cho an toàn. Khi bật, cookies chỉ được thử sau khi mọi cách khác thất bại. Luôn dùng <b>tài khoản phụ</b>, vì tài khoản dùng cookies có thể bị khoá. Cách lấy (1 lần, trên máy tính):
              <ol style={{ margin: "4px 0 0", paddingLeft: 20 }}>
                <li>Cài <a href="https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc" target="_blank" rel="noopener noreferrer" style={{ color: "#af52de", fontWeight: 600 }}>Get cookies.txt LOCALLY</a> cho Chrome.</li>
                <li>Mở trang nền tảng, đăng nhập tài khoản phụ.</li>
                <li>Bấm tiện ích, chọn <b>Copy</b>, dán vào ô tương ứng bên dưới.</li>
              </ol>
            </div>
            {(Object.keys(PLATFORM_NAMES) as PlatformKey[]).map((k) => (
              <div key={k}>
                <label>Cookies {PLATFORM_NAMES[k]}</label>
                <textarea style={{ minHeight: 64 }} value={cfg.platforms[k].cookies} placeholder="Dán nội dung cookies.txt" onChange={(e) => setPlatform(k, { cookies: e.target.value })} />
              </div>
            ))}
          </details>

          {(Object.keys(PLATFORM_NAMES) as PlatformKey[]).map((k) => {
            const p = cfg.platforms[k];
            return (
              <details className="group" key={k}>
                <summary>Riêng cho {PLATFORM_NAMES[k]}</summary>
                {k === "youtube" && (
                  <div className="grid2">
                    <div>
                      <label>Player client cố định</label>
                      <input value={p.playerClient || ""} placeholder="Để trống: tự chọn" onChange={(e) => setPlatform(k, { playerClient: e.target.value })} />
                    </div>
                    <div>
                      <label>PO Token thủ công</label>
                      <input value={p.poToken || ""} placeholder="Để trống: tự tạo" onChange={(e) => setPlatform(k, { poToken: e.target.value })} />
                    </div>
                  </div>
                )}
                <div className="grid2">
                  <div>
                    <label>Proxy riêng</label>
                    <input value={p.proxy} placeholder="Để trống: dùng proxy chung" onChange={(e) => setPlatform(k, { proxy: e.target.value })} />
                  </div>
                  <div>
                    <label>Giả lập trình duyệt</label>
                    <select value={p.impersonate} onChange={(e) => setPlatform(k, { impersonate: e.target.value })}>
                      {IMPERSONATE.map(([v, l]) => <option key={v} value={v}>{v ? l : "Theo cấu hình chung"}</option>)}
                    </select>
                  </div>
                </div>
                <label>Tham số yt-dlp riêng (mỗi dòng một phần)</label>
                <textarea value={p.args.join("\n")} onChange={(e) => setPlatform(k, { args: lines(e.target.value) })} />
              </details>
            );
          })}

          <details className="group">
            <summary>Định dạng tải</summary>
            <p className="hint">Cú pháp yt-dlp: "format" là -f, "sắp xếp" là -S.</p>
            {(Object.keys(FORMAT_NAMES) as FormatKey[]).map((k) => (
              <div key={k} style={{ marginTop: 12 }}>
                <label>{FORMAT_NAMES[k]}</label>
                <input value={cfg.formats[k].label} placeholder="Tên hiển thị" onChange={(e) => setFormat(k, { label: e.target.value })} />
                <div className="grid2" style={{ marginTop: 8 }}>
                  <input value={cfg.formats[k].format} placeholder="format (-f)" onChange={(e) => setFormat(k, { format: e.target.value })} />
                  <input value={cfg.formats[k].sort.join(",")} placeholder="sắp xếp (-S)" onChange={(e) => setFormat(k, { sort: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
                </div>
                <button className="btn ghost small" style={{ paddingLeft: 2 }} onClick={() => setFormat(k, defaults.formats[k])}>Về mặc định</button>
              </div>
            ))}
          </details>
        </details>

        {/* ---------------- BẢO MẬT ---------------- */}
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
