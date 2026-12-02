import { NextRequest, NextResponse } from "next/server";
import { isAuthed, isDefaultPassword } from "@/lib/auth";
import { AppConfig, DEFAULT_CONFIG, mergeConfig } from "@/lib/config";
import { getConfig, saveConfig, storageReady } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAuthed())) return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  return NextResponse.json({
    config: await getConfig(),
    defaults: DEFAULT_CONFIG,
    storageReady,
    defaultPassword: await isDefaultPassword(),
    backendSecretSet: !!process.env.BACKEND_SECRET,
  });
}

export async function PUT(req: NextRequest) {
  if (!(await isAuthed())) return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Partial<AppConfig> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  const cfg = mergeConfig(DEFAULT_CONFIG, body);
  cfg.backendUrl = (cfg.backendUrl || "").trim().replace(/\/+$/, "");
  if (cfg.backendUrl && !/^https?:\/\//.test(cfg.backendUrl))
    return NextResponse.json({ error: "Địa chỉ backend phải bắt đầu bằng http(s)://" }, { status: 400 });
  cfg.youtubeSite.url = (cfg.youtubeSite.url || "").trim();
  if (cfg.youtubeSite.url && !/^https:\/\//.test(cfg.youtubeSite.url))
    return NextResponse.json({ error: "Địa chỉ trang tải YouTube phải bắt đầu bằng https://" }, { status: 400 });
  if (cfg.youtubeSite.mode !== "embed") cfg.youtubeSite.mode = "link";
  await saveConfig(cfg);
  return NextResponse.json({ ok: true, config: cfg });
}
