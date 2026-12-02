import { NextRequest, NextResponse } from "next/server";
import { checkPassword, createSessionValue, isAuthed, sessionMaxAge, setPassword, SESSION_COOKIE } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!(await isAuthed())) return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  const { current, next } = await req.json().catch(() => ({}));
  if (typeof current !== "string" || !(await checkPassword(current)))
    return NextResponse.json({ error: "Mật khẩu hiện tại không đúng." }, { status: 400 });
  if (typeof next !== "string" || next.length < 8)
    return NextResponse.json({ error: "Mật khẩu mới cần ít nhất 8 ký tự." }, { status: 400 });
  await setPassword(next);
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
