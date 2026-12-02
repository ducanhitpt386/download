export type PlatformKey = "youtube" | "tiktok" | "facebook";
export type FormatKey = "4k" | "4k_noaudio" | "2k" | "mp3";

export interface PlatformConfig {
  enabled: boolean;
  /** Cookies định dạng Netscape (xuất bằng tiện ích "Get cookies.txt"). */
  cookies: string;
  /** Tham số yt-dlp thêm riêng cho nền tảng, vd ["--extractor-args", "youtube:player_client=web"] */
  args: string[];
}

export interface FormatConfig {
  label: string;
  format: string;
  sort: string[];
}

export interface AppConfig {
  /** Địa chỉ backend (yt-dlp + ffmpeg), vd https://downloader.onrender.com */
  backendUrl: string;
  notice: string;
  maintenance: boolean;
  maxDurationSeconds: number;
  proxy: string;
  userAgent: string;
  globalArgs: string[];
  ytdlpChannel: "stable" | "nightly";
  ytdlpUpdateToken: number;
  mp3Bitrate: string;
  platforms: Record<PlatformKey, PlatformConfig>;
  formats: Record<FormatKey, FormatConfig>;
}

export const DEFAULT_CONFIG: AppConfig = {
  backendUrl: process.env.NEXT_PUBLIC_BACKEND_URL || "",
  notice: "",
  maintenance: false,
  maxDurationSeconds: 3 * 60 * 60,
  proxy: "",
  userAgent: "",
  globalArgs: [],
  ytdlpChannel: "stable",
  ytdlpUpdateToken: 0,
  mp3Bitrate: "320",
  platforms: {
    youtube: { enabled: true, cookies: "", args: [] },
    tiktok: { enabled: true, cookies: "", args: [] },
    facebook: { enabled: true, cookies: "", args: [] },
  },
  formats: {
    "4k": { label: "MP4 4K có tiếng", format: "bv*+ba/b", sort: ["res:2160", "vcodec:h264", "acodec:aac"] },
    "4k_noaudio": { label: "MP4 4K không tiếng", format: "bv*/b", sort: ["res:2160", "vcodec:h264"] },
    "2k": { label: "MP4 2K có tiếng", format: "bv*+ba/b", sort: ["res:1440", "vcodec:h264", "acodec:aac"] },
    mp3: { label: "MP3", format: "ba/b", sort: [] },
  },
};

export function mergeConfig(base: AppConfig, override: Partial<AppConfig> | null | undefined): AppConfig {
  const out: any = structuredClone(base);
  const walk = (dst: any, src: any) => {
    for (const [k, v] of Object.entries(src ?? {})) {
      if (v && typeof v === "object" && !Array.isArray(v) && dst[k] && typeof dst[k] === "object") walk(dst[k], v);
      else dst[k] = v;
    }
  };
  walk(out, override);
  return out;
}

/** Phần cấu hình an toàn để công khai cho trình duyệt (không có cookies/proxy). */
export function publicConfig(c: AppConfig) {
  return {
    backendUrl: c.backendUrl,
    notice: c.notice,
    maintenance: c.maintenance,
    platforms: Object.fromEntries(Object.entries(c.platforms).map(([k, p]) => [k, { enabled: p.enabled }])),
    formats: Object.fromEntries(Object.entries(c.formats).map(([k, f]) => [k, { label: f.label }])),
  };
}
