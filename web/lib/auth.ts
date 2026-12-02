import crypto from "node:crypto";
import { cookies } from "next/headers";
import { kvGet, kvSet } from "./store";

/**
 * Mật khẩu admin mặc định là 29081989@. Ở đây chỉ lưu bản băm scrypt, không lưu mật khẩu gốc.
 * Có thể ghi đè bằng biến môi trường ADMIN_PASSWORD_HASH, hoặc đổi ngay trong trang admin.
 */
const DEFAULT_HASH =
  "45f4298de002f0290146be280e457e96:5a8e30917a142cc0753af8ba4031b5dfaf681ef15686f7175104405c5c4b6225407263d6336a2111f8a16919c39cdff61dd1013062b0122ad29769c87d996625";

const PW_KEY = "vd:admin_pw_hash";
export const SESSION_COOKIE = "vd_admin";
const SESSION_HOURS = 12;

export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  return salt.toString("hex") + ":" + crypto.scryptSync(pw, salt, 64).toString("hex");
}

function verifyHash(pw: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(pw, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

async function currentHash(): Promise<string> {
  return (await kvGet<string>(PW_KEY)) || process.env.ADMIN_PASSWORD_HASH || DEFAULT_HASH;
}

export async function isDefaultPassword(): Promise<boolean> {
  return (await currentHash()) === DEFAULT_HASH;
}

export async function checkPassword(pw: string): Promise<boolean> {
  return verifyHash(pw, await currentHash());
}

export async function setPassword(pw: string): Promise<void> {
  await kvSet(PW_KEY, hashPassword(pw));
}

// Phiên đăng nhập ký bằng HMAC; đổi mật khẩu sẽ làm mọi phiên cũ hết hiệu lực.
async function signingKey(): Promise<string> {
  return (process.env.SESSION_SECRET || "") + "|" + (await currentHash());
}

function sign(payload: string, key: string): string {
  return crypto.createHmac("sha256", key).update(payload).digest("hex");
}

export async function createSessionValue(): Promise<string> {
  const exp = Date.now() + SESSION_HOURS * 3600 * 1000;
  return `${exp}.${sign(String(exp), await signingKey())}`;
}

export async function isAuthed(): Promise<boolean> {
  const v = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!v) return false;
  const [exp, sig] = v.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = sign(exp, await signingKey());
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export const sessionMaxAge = SESSION_HOURS * 3600;
