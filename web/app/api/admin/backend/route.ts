import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getConfig, storageReady } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 60;

type Check = { name: string; ok: boolean; detail: string; fix?: string };

async function callBackend(backendUrl: string, method: string, path: string, body?: unknown, timeoutMs = 55_000) {
  const t = Date.now();
  const r = await fetch(backendUrl + path, {
    method,
    headers: { "x-backend-secret": process.env.BACKEND_SECRET || "", "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok, ms: Date.now() - t, data };
}

/** Admin thao tác với backend: kiểm tra kết nối, chẩn đoán, tải lại cấu hình, cập nhật yt-dlp. */
export async function POST(req: NextRequest) {
  if (!(await isAuthed())) return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  const { action, url, id } = await req.json().catch(() => ({ action: "" }));
  const { backendUrl } = await getConfig();

  if (action === "connection") {
    const checks: Check[] = [
      { name: "Kho lưu cấu hình (Upstash Redis)", ok: storageReady, detail: storageReady ? "Đã kết nối" : "Chưa kết nối, cấu hình sẽ mất khi Vercel khởi động lại.", fix: storageReady ? "" : "Vercel > Storage > Upstash Redis > Connect, rồi Redeploy." },
      { name: "Biến BACKEND_SECRET trên Vercel", ok: !!process.env.BACKEND_SECRET, detail: process.env.BACKEND_SECRET ? "Đã đặt" : "Chưa đặt", fix: process.env.BACKEND_SECRET ? "" : "Vercel > Settings > Environment Variables, thêm BACKEND_SECRET rồi Redeploy." },
      { name: "Địa chỉ máy chủ tải", ok: !!backendUrl, detail: backendUrl || "Chưa nhập", fix: backendUrl ? "" : "Nhập Địa chỉ máy chủ tải ở mục Chung rồi bấm Lưu." },
    ];
    if (backendUrl) {
      try {
        const h = await callBackend(backendUrl, "GET", "/api/health", undefined, 50_000);
        checks.push({ name: "Máy chủ tải phản hồi", ok: h.ok, detail: h.ok ? `Hoạt động (${h.ms} ms), yt-dlp ${h.data.ytdlp}` : `HTTP ${h.status}`, fix: h.ok ? "" : "Kiểm tra máy chủ tải trên Render/VPS có đang chạy không." });
        if (h.ok) {
          const r = await callBackend(backendUrl, "POST", "/api/admin/reload-config");
          checks.push({
            name: "Máy chủ tải nhận cấu hình",
            ok: r.ok && r.data.ok,
            detail: r.status === 401 ? "Sai BACKEND_SECRET" : r.data.error || (r.ok ? "Đồng bộ tốt" : `HTTP ${r.status}`),
            fix: r.ok && r.data.ok ? "" : "BACKEND_SECRET phải giống nhau ở Vercel và máy chủ tải; CONFIG_URL trên máy chủ tải phải là https://<web>/api/internal/config.",
          });
        }
      } catch (e: any) {
        checks.push({ name: "Máy chủ tải phản hồi", ok: false, detail: "Không kết nối được: " + (e?.message || e), fix: "Máy chủ có thể đang ngủ (Render miễn phí), đợi 1 phút rồi thử lại; hoặc địa chỉ bị sai." });
      }
    }
    return NextResponse.json({ checks });
  }

  if (!backendUrl) return NextResponse.json({ error: "Chưa nhập Địa chỉ máy chủ tải." }, { status: 400 });
  if (action === "diagnose-result") {
    try {
      const r = await callBackend(backendUrl, "GET", `/api/admin/diagnose/${encodeURIComponent(String(id || ""))}`, undefined, 20_000);
      return NextResponse.json(r.data, { status: r.ok ? 200 : 502 });
    } catch (e: any) {
      // Máy chủ bận chẩn đoán, trả "chưa xong" để trình duyệt hỏi lại.
      return NextResponse.json({ done: false });
    }
  }
  const paths: Record<string, [string, string]> = {
    health: ["GET", "/api/health"],
    reload: ["POST", "/api/admin/reload-config"],
    update: ["POST", "/api/admin/update-ytdlp"],
    diagnose: ["POST", "/api/admin/diagnose"],
  };
  const p = paths[action];
  if (!p) return NextResponse.json({ error: "Hành động không hợp lệ" }, { status: 400 });
  try {
    const r = await callBackend(backendUrl, p[0], p[1], action === "diagnose" ? { url: url || "" } : undefined);
    return NextResponse.json({ status: r.status, ...r.data }, { status: r.ok ? 200 : 502 });
  } catch (e: any) {
    return NextResponse.json({ error: "Không kết nối được máy chủ tải: " + (e?.message || e) }, { status: 502 });
  }
}
