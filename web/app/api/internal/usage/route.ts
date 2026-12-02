import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { kvGet, kvSet } from "@/lib/store";

export const runtime = "nodejs";

function monthKey(d = new Date()) {
  return `vd:usage:${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Máy chủ tải báo dung lượng đã tải qua proxy. Bảo vệ bằng BACKEND_SECRET. */
export async function POST(req: NextRequest) {
  const secret = process.env.BACKEND_SECRET || "";
  const given = req.headers.get("x-backend-secret") || "";
  const ok = secret.length > 0 && given.length === secret.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { bytes, platform } = await req.json().catch(() => ({}));
  const n = Math.max(0, Math.min(Number(bytes) || 0, 50 * 1024 ** 3));
  const key = monthKey();
  const cur = (await kvGet<{ bytes: number; videos: number; byPlatform?: Record<string, number> }>(key)) || { bytes: 0, videos: 0, byPlatform: {} };
  cur.bytes += n;
  cur.videos += 1;
  cur.byPlatform = cur.byPlatform || {};
  cur.byPlatform[platform || "?"] = (cur.byPlatform[platform || "?"] || 0) + n;
  await kvSet(key, cur, 400 * 24 * 3600);
  return NextResponse.json({ ok: true });
}
