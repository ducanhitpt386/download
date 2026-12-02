export type PlatformKey = "youtube" | "tiktok" | "facebook";
export type FormatKey = "4k" | "4k_noaudio" | "2k" | "mp3";

export interface PlatformConfig {
  enabled: boolean;
  /** Cookies định dạng Netscape (xuất bằng tiện ích "Get cookies.txt"). */
  cookies: string;
  /** Tham số yt-dlp thêm riêng cho nền tảng, vd ["--extractor-args", "youtube:player_client=web"] */
  args: string[];
  /** Proxy riêng cho nền tảng (ưu tiên hơn proxy chung). */
  proxy: string;
  /** Giả lập trình duyệt (--impersonate), vd "chrome". */
  impersonate: string;
  /** Chỉ YouTube: danh sách player client, vd "tv,web_safari". */
  playerClient?: string;
  /** Chỉ YouTube: PO Token, vd "web.gvs+XXXX". */
  poToken?: string;
  /** Giới hạn chất lượng tối đa (0 = không giới hạn), vd 720 để tiết kiệm dung lượng proxy. */
  maxHeight?: number;
}

export interface FormatConfig {
  label: string;
  format: string;
  sort: string[];
}

export interface SiteTexts {
  title: string;
  by: string;
  tagline: string;
  badge: string;
  /** Dòng chữ cuối trang. Xuống dòng bằng Enter. */
  footer: string;
}

export const DEFAULT_TEXTS: SiteTexts = {
  title: "Tải Video Đa Nền Tảng",
  by: "By DucAnhIT",
  tagline: "TikTok · Facebook · YouTube. Chất lượng cao nhất: MP4 4K, 2K, MP3.",
  badge: "Không Quảng Cáo",
  footer: "Chỉ tải nội dung bạn có quyền sử dụng.\nFile được xoá khỏi máy chủ sau 30 phút.",
};

export interface YoutubeSite {
  /** Trang ngoài dùng để tải YouTube, vd https://app.ytsave.to/vi2/ */
  url: string;
  /** "link": mở trong tab mới. "embed": nhúng ngay trong trang (chỉ chạy nếu trang đó cho phép nhúng). */
  mode: "link" | "embed";
  /** Dòng giải thích hiện trên tab YouTube. */
  text: string;
}

export const DEFAULT_YOUTUBE_SITE: YoutubeSite = {
  url: "https://app.ytsave.to/vi2/",
  mode: "link",
  text: "Video YouTube được tải qua trang ytsave.to. Dán link vào ô bên dưới rồi bấm nút, link sẽ được chép sẵn để bạn dán ở trang mới.",
};

export interface AppConfig {
  /** Chữ hiển thị trên trang tải. */
  texts: SiteTexts;
  /** Tab YouTube mở trang tải bên ngoài. */
  youtubeSite: YoutubeSite;
  /** Địa chỉ backend (yt-dlp + ffmpeg), vd https://downloader.onrender.com */
  backendUrl: string;
  notice: string;
  maintenance: boolean;
  maxDurationSeconds: number;
  proxy: string;
  userAgent: string;
  globalArgs: string[];
  forceIpv4: boolean;
  retries: number;
  sleepRequests: number;
  impersonate: string;
  geoBypassCountry: string;
  /** Tải nhiều luồng song song bằng aria2c (nhanh hơn). */
  fastDownload: boolean;
  /** Số kết nối song song khi tải. */
  connections: number;
  /** Tự thử nhiều cách kết nối khi bị chặn. */
  autoBypass: boolean;
  /** Dùng Cloudflare WARP (chạy sẵn trong máy chủ tải) làm đường mạng dự phòng. */
  useWarp: boolean;
  /** Khi có proxy, vẫn thử thêm kết nối trực tiếp. */
  tryDirect: boolean;
  maxAttempts: number;
  /** Danh sách player client YouTube để thử lần lượt. */
  youtubeClients: string[];
  /** Dự phòng YouTube qua máy chủ Invidious công khai. */
  invidiousEnabled: boolean;
  /** Tự lấy danh sách máy chủ Invidious từ api.invidious.io. */
  invidiousAuto: boolean;
  invidiousInstances: string[];
  invidiousMaxTries: number;
  /** Máy chủ dự phòng cobalt (tuỳ chọn), vd https://cobalt.example.com */
  cobaltUrl: string;
  cobaltKey: string;
  /** Cho phép dùng cookies đã dán (chỉ thử sau cùng). Mặc định tắt cho an toàn. */
  useCookies: boolean;
  ytdlpChannel: "stable" | "nightly";
  ytdlpUpdateToken: number;
  mp3Bitrate: string;
  platforms: Record<PlatformKey, PlatformConfig>;
  formats: Record<FormatKey, FormatConfig>;
}

export const DEFAULT_CONFIG: AppConfig = {
  texts: DEFAULT_TEXTS,
  youtubeSite: DEFAULT_YOUTUBE_SITE,
  backendUrl: "",
  notice: "",
  maintenance: false,
  maxDurationSeconds: 3 * 60 * 60,
  proxy: "",
  userAgent: "",
  globalArgs: [],
  forceIpv4: false,
  retries: 3,
  sleepRequests: 0,
  impersonate: "",
  geoBypassCountry: "",
  fastDownload: true,
  connections: 8,
  autoBypass: true,
  useWarp: true,
  tryDirect: true,
  maxAttempts: 8,
  youtubeClients: ["default", "tv_simply", "tv,web_safari", "android_vr", "mweb", "web_embedded"],
  invidiousEnabled: true,
  invidiousAuto: true,
  invidiousInstances: [],
  invidiousMaxTries: 6,
  cobaltUrl: "",
  cobaltKey: "",
  useCookies: false,
  ytdlpChannel: "stable",
  ytdlpUpdateToken: 0,
  mp3Bitrate: "320",
  platforms: {
    youtube: { enabled: true, cookies: "", args: [], proxy: "", impersonate: "", playerClient: "", poToken: "", maxHeight: 0 },
    tiktok: { enabled: true, cookies: "", args: [], proxy: "", impersonate: "" },
    facebook: { enabled: true, cookies: "", args: [], proxy: "", impersonate: "" },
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
    texts: c.texts,
    youtubeSite: c.youtubeSite,
    notice: c.notice,
    maintenance: c.maintenance,
    platforms: Object.fromEntries(Object.entries(c.platforms).map(([k, p]) => [k, { enabled: p.enabled }])),
    formats: Object.fromEntries(Object.entries(c.formats).map(([k, f]) => [k, { label: f.label }])),
  };
}
