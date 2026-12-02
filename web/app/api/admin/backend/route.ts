import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getConfig } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Admin thao tác với backend: xem tình trạng, tải lại cấu hình, cập nhật yt-dlp. */
export async function POST(req: NextRequest) {
  if (!(await isAuthed())) return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  const { action } = await req.json().catch(() => ({ action: "" }));
  const { backendUrl } = await getConfig();
  if (!backendUrl) return NextResponse.json({ error: "Chưa nhập địa chỉ backend." }, { status: 400 });
  const paths: Record<string, [string, string]> = {
    health: ["GET", "/api/health"],
    reload: ["POST", "/api/admin/reload-config"],
    update: ["POST", "/api/admin/update-ytdlp"],
  };
  const p = paths[action];
  if (!p) return NextResponse.json({ error: "Hành động không hợp lệ" }, { status: 400 });
  try {
    const r = await fetch(backendUrl + p[1], {
      method: p[0],
      headers: { "x-backend-secret": process.env.BACKEND_SECRET || "" },
      signal: AbortSignal.timeout(55_000),
      cache: "no-store",
    });
    const data = await r.json().catch(() => ({}));
    return NextResponse.json({ status: r.status, ...data }, { status: r.ok ? 200 : 502 });
  } catch (e: any) {
    return NextResponse.json({ error: "Không kết nối được backend: " + (e?.message || e) }, { status: 502 });
  }
}
