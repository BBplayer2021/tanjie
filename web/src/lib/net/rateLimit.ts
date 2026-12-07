/** 内存限流：同一 IP 每 10 分钟最多 5 次扫描 */

const WINDOW_MS = 10 * 60 * 1000;
const MAX_HITS = 5;

type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();

export function checkRateLimit(ip: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const key = ip || "unknown";
  const b = buckets.get(key) ?? { hits: [] };
  b.hits = b.hits.filter((t) => now - t < WINDOW_MS);
  if (b.hits.length >= MAX_HITS) {
    const oldest = b.hits[0];
    const retryAfterSec = Math.ceil((WINDOW_MS - (now - oldest)) / 1000);
    buckets.set(key, b);
    return { ok: false, retryAfterSec };
  }
  b.hits.push(now);
  buckets.set(key, b);
  return { ok: true };
}

/**
 * 可信客户端 IP：
 * - 优先 nginx 注入的 X-Real-IP（不可被浏览器直接伪造到 upstream，除非绕过反代）
 * - 其次取 X-Forwarded-For 的**最右**非空段（靠近本机的代理追加）
 * - 不再信任 XFF 最左（可被客户端伪造）
 */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;

  const xf = req.headers.get("x-forwarded-for");
  if (xf) {
    const parts = xf.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "unknown";
}
