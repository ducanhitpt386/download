import { Redis } from "@upstash/redis";
import { AppConfig, DEFAULT_CONFIG, mergeConfig } from "./config";

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const redis = url && token ? new Redis({ url, token }) : null;
export const storageReady = !!redis;

// Dự phòng khi chưa gắn Redis: chỉ lưu trong bộ nhớ (mất khi Vercel khởi động lại).
const mem = new Map<string, unknown>();

export async function kvGet<T>(key: string): Promise<T | null> {
  if (redis) return (await redis.get<T>(key)) ?? null;
  return (mem.get(key) as T) ?? null;
}

export async function kvSet(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
  if (redis) {
    if (ttlSeconds) await redis.set(key, value, { ex: ttlSeconds });
    else await redis.set(key, value);
    return;
  }
  mem.set(key, value);
}

export async function kvIncr(key: string, ttlSeconds: number): Promise<number> {
  if (redis) {
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, ttlSeconds);
    return n;
  }
  const n = ((mem.get(key) as number) || 0) + 1;
  mem.set(key, n);
  return n;
}

export async function kvDel(key: string): Promise<void> {
  if (redis) await redis.del(key);
  else mem.delete(key);
}

const CONFIG_KEY = "vd:config";

export async function getConfig(): Promise<AppConfig> {
  const saved = await kvGet<Partial<AppConfig>>(CONFIG_KEY);
  const cfg = mergeConfig(DEFAULT_CONFIG, saved);
  // Có thể đặt sẵn địa chỉ backend bằng biến môi trường BACKEND_URL trên Vercel.
  if (!cfg.backendUrl) cfg.backendUrl = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
  return cfg;
}

export async function saveConfig(cfg: AppConfig): Promise<void> {
  await kvSet(CONFIG_KEY, cfg);
}
