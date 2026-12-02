"use client";

import { useEffect, useState } from "react";

const s = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

export const Icon = {
  download: () => (<svg viewBox="0 0 24 24" {...s}><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></svg>),
  link: () => (<svg viewBox="0 0 24 24" {...s}><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></svg>),
  sun: () => (<svg viewBox="0 0 24 24" {...s}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>),
  moon: () => (<svg viewBox="0 0 24 24" {...s}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>),
  auto: () => (<svg viewBox="0 0 24 24" {...s}><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" /></svg>),
  user: () => (<svg viewBox="0 0 24 24" {...s}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>),
  back: () => (<svg viewBox="0 0 24 24" {...s}><path d="m15 18-6-6 6-6" /></svg>),
  chev: () => (<svg viewBox="0 0 24 24" {...s} className="chev"><path d="m9 18 6-6-6-6" /></svg>),
  film: () => (<svg viewBox="0 0 24 24" {...s}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="m10 9 5 3-5 3z" fill="currentColor" /></svg>),
  mute: () => (<svg viewBox="0 0 24 24" {...s}><path d="M11 5 6 9H3v6h3l5 4z" /><path d="m22 9-6 6M16 9l6 6" /></svg>),
  hd: () => (<svg viewBox="0 0 24 24" {...s}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M7 9v6M7 12h3M10 9v6M14 9v6h1.5a3 3 0 0 0 0-6z" /></svg>),
  music: () => (<svg viewBox="0 0 24 24" {...s}><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>),
  alert: () => (<svg viewBox="0 0 24 24" {...s}><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></svg>),
  check: () => (<svg viewBox="0 0 24 24" {...s}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></svg>),
  photo: () => (<svg viewBox="0 0 24 24" {...s}><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="9" cy="9" r="2" /><path d="m21 15-5-5L5 21" /></svg>),
  youtube: () => (<svg viewBox="0 0 24 24"><path fill="currentColor" d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15.1V8.9l5.8 3.1z" /></svg>),
  tiktok: () => (<svg viewBox="0 0 24 24"><path fill="currentColor" d="M16.6 2h-3.4v13.4a2.9 2.9 0 1 1-2-2.8V9.1a6.4 6.4 0 1 0 5.4 6.3V8.6a8 8 0 0 0 4.8 1.6V6.8a4.8 4.8 0 0 1-4.8-4.8z" /></svg>),
  facebook: () => (<svg viewBox="0 0 24 24"><path fill="currentColor" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4h-3V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z" /></svg>),
};

type Theme = "light" | "dark" | "auto";

export function ThemeToggle({ glass = true }: { glass?: boolean }) {
  const [theme, setTheme] = useState<Theme>("auto");
  useEffect(() => {
    try { setTheme((localStorage.getItem("theme") as Theme) || "auto"); } catch {}
  }, []);
  const pick = (t: Theme) => {
    setTheme(t);
    try { localStorage.setItem("theme", t); } catch {}
    if (t === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", t);
  };
  const opts: [Theme, string, () => React.ReactElement][] = [["light", "Sáng", Icon.sun], ["dark", "Tối", Icon.moon], ["auto", "Tự động", Icon.auto]];
  return (
    <div className={"seg" + (glass ? " glass" : "")} role="group" aria-label="Giao diện">
      {opts.map(([k, label, I]) => (
        <button key={k} aria-pressed={theme === k} onClick={() => pick(k)} title={label}>
          <I /><span className="lbl">{label}</span>
        </button>
      ))}
    </div>
  );
}

export function Background() {
  return <div className="bg" aria-hidden><i /><i /><i /><i /></div>;
}
