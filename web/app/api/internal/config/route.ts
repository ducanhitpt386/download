import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Backend gọi định kỳ để lấy cấu hình đầy đủ (kể cả cookies). Bảo vệ bằng BACKEND_SECRET. */
export async function GET(req: NextRequest) {
  const secret = process.env.BACKEND_SECRET || "";
  const given = req.headers.get("x-backend-secret") || "";
  const ok = secret.length > 0 && given.length === secret.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { backendUrl, ...cfg } = await getConfig();
  return NextResponse.json(cfg, { headers: { "cache-control": "no-store" } });
}
