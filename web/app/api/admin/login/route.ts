import { NextRequest, NextResponse } from "next/server";
import { checkPassword, createSessionValue, sessionMaxAge, SESSION_COOKIE } from "@/lib/auth";
import { kvDel, kvIncr } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const key = `vd:login_fail:${ip}`;
  const { password } = await req.json().catch(() => ({ password: "" }));
  if (typeof password !== "string" || !(await checkPassword(password))) {
    const n = await kvIncr(key, 15 * 60);
    if (n > 5) return NextResponse.json({ error: "Sai quá nhiều lần, thử lại sau 15 phút." }, { status: 429 });
    return NextResponse.json({ error: "Sai mật khẩu." }, { status: 401 });
  }
  await kvDel(key);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionValue(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: sessionMaxAge,
  });
  return res;
}
