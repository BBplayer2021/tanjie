import dns from "dns/promises";
import { isIP } from "net";

const BLOCKED_CIDRS: [number, number][] = [
  [ip("0.0.0.0"), ip("255.0.0.0")], // 0.0.0.0/8
  [ip("127.0.0.0"), ip("255.0.0.0")],
  [ip("10.0.0.0"), ip("255.0.0.0")],
  [ip("172.16.0.0"), ip("255.240.0.0")],
  [ip("192.168.0.0"), ip("255.255.0.0")],
  [ip("169.254.0.0"), ip("255.255.0.0")],
  [ip("100.64.0.0"), ip("255.192.0.0")], // 含 100.100.100.200
];

function ip(s: string): number {
  return s.split(".").reduce((acc, o) => (acc << 8) | parseInt(o, 10), 0) >>> 0;
}

/** 去掉括号、展开 IPv4-mapped IPv6 → IPv4 字符串 */
function normalizeAddr(addr: string): string {
  let a = addr.trim().toLowerCase();
  if (a.startsWith("[") && a.endsWith("]")) a = a.slice(1, -1);
  if (a.startsWith("::ffff:")) {
    const rest = a.slice("::ffff:".length);
    // 点分十进制：::ffff:127.0.0.1
    if (isIP(rest) === 4) return rest;
    // Node URL 常写成 ::ffff:7f00:1（两段十六进制）
    const m = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(rest);
    if (m) {
      const hi = parseInt(m[1], 16);
      const lo = parseInt(m[2], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      }
    }
  }
  return a;
}

function isBlockedV4(addr: string): boolean {
  if (isIP(addr) !== 4) return false;
  const n = ip(addr);
  return BLOCKED_CIDRS.some(([prefix, mask]) => (n & mask) >>> 0 === prefix);
}

function isBlocked(addrRaw: string): boolean {
  const addr = normalizeAddr(addrRaw);
  if (addr === "::1" || addr === "0:0:0:0:0:0:0:1") return true;
  if (addr === "::" || addr === "0:0:0:0:0:0:0:0") return true;
  // ULA fc00::/7
  if (/^f[cd][0-9a-f]{2}:/i.test(addr)) return true;
  // link-local fe80::/10
  if (/^fe[89ab][0-9a-f]:/i.test(addr)) return true;
  if (isBlockedV4(addr)) return true;
  // 纯 IPv6 其它情况：若无法识别为公网，保守起见对未映射的内网前缀已覆盖；其余放行
  return false;
}

/** 私网放开时仍拦截：云元数据与链路本地 */
function isAlwaysBlocked(addrRaw: string): boolean {
  const addr = normalizeAddr(addrRaw);
  if (/^fe[89ab][0-9a-f]:/i.test(addr)) return true;
  if (isIP(addr) !== 4) return false;
  if (addr === "100.100.100.200") return true;
  const n = ip(addr);
  return (n & ip("255.255.0.0")) >>> 0 === ip("169.254.0.0");
}

/** 服务端是否允许扫描私网（仅本地实例应设置 TANJIE_ALLOW_PRIVATE=1） */
export function serverAllowsPrivate(): boolean {
  return process.env.TANJIE_ALLOW_PRIVATE === "1";
}

export const PRIVATE_DENIED_MESSAGE = "线上实例不支持扫描私网地址，请在本地运行探界";

export async function guardUrl(raw: string, opts?: { allowPrivate?: boolean }): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("无效 URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("只允许 http 或 https 协议");
  }
  const allowPrivate = opts?.allowPrivate === true && serverAllowsPrivate();
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) || isIP(normalizeAddr(host))) {
    if (isAlwaysBlocked(host)) throw new Error(`目标地址 ${host} 属于保留地址范围，已拦截`);
    if (isBlocked(host)) {
      if (allowPrivate) return;
      if (opts?.allowPrivate) throw new Error(PRIVATE_DENIED_MESSAGE);
      throw new Error(`目标地址 ${host} 属于保留地址范围，已拦截`);
    }
    return;
  }
  if (allowPrivate && host.toLowerCase() === "localhost") return;
  let addrs: string[] = [];
  try {
    const res = await dns.resolve4(host).catch(() => [] as string[]);
    const res6 = await dns.resolve6(host).catch(() => [] as string[]);
    addrs = [...res, ...res6];
  } catch {
    addrs = [];
  }
  if (addrs.length === 0) throw new Error(`无法解析域名 ${host}`);
  for (const a of addrs) {
    if (isAlwaysBlocked(a)) throw new Error(`域名 ${host} 解析到保留地址 ${a}，已拦截`);
    if (isBlocked(a) && !allowPrivate) {
      if (opts?.allowPrivate) throw new Error(PRIVATE_DENIED_MESSAGE);
      throw new Error(`域名 ${host} 解析到保留地址 ${a}，已拦截`);
    }
  }
}
