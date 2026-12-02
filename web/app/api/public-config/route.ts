import { NextResponse } from "next/server";
import { publicConfig } from "@/lib/config";
import { getConfig } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(publicConfig(await getConfig()), { headers: { "cache-control": "no-store" } });
}
