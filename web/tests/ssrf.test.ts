import { describe, it, expect } from "vitest";
import { guardUrl } from "../src/lib/net/ssrfGuard";
import { clientIp, checkRateLimit } from "../src/lib/net/rateLimit";

describe("ssrfGuard", () => {
  it("blocks loopback", async () => {
    await expect(guardUrl("http://127.0.0.1/")).rejects.toThrow();
  });

  it("blocks 0.0.0.0/8", async () => {
    await expect(guardUrl("http://0.0.0.0/")).rejects.toThrow();
    await expect(guardUrl("http://0.1.2.3/")).rejects.toThrow();
  });

  it("blocks private 10/8", async () => {
    await expect(guardUrl("http://10.0.0.8/")).rejects.toThrow();
  });

  it("blocks aliyun metadata range", async () => {
    await expect(guardUrl("http://100.100.100.200/latest/meta-data/")).rejects.toThrow();
  });

  it("blocks IPv4-mapped IPv6 loopback", async () => {
    await expect(guardUrl("http://[::ffff:127.0.0.1]/")).rejects.toThrow();
    // Node URL 可能改写成 ::ffff:7f00:1
    await expect(guardUrl("http://[::ffff:7f00:1]/")).rejects.toThrow();
  });

  it("blocks IPv6 ULA and link-local", async () => {
    await expect(guardUrl("http://[fc00::1]/")).rejects.toThrow();
    await expect(guardUrl("http://[fe80::1]/")).rejects.toThrow();
  });

  it("blocks non-http schemes", async () => {
    await expect(guardUrl("file:///etc/passwd")).rejects.toThrow();
  });

  it("allows public https host (dns)", async () => {
    await expect(guardUrl("https://example.com/")).resolves.toBeUndefined();
  });
});

describe("clientIp", () => {
  it("prefers X-Real-IP", () => {
    const req = new Request("http://x", {
      headers: {
        "x-real-ip": "203.0.113.9",
        "x-forwarded-for": "1.1.1.1, 10.0.0.1",
      },
    });
    expect(clientIp(req)).toBe("203.0.113.9");
  });

  it("uses rightmost X-Forwarded-For when no X-Real-IP", () => {
    const req = new Request("http://x", {
      headers: { "x-forwarded-for": "1.1.1.1, 10.0.0.1, 203.0.113.10" },
    });
    expect(clientIp(req)).toBe("203.0.113.10");
  });
});

describe("checkRateLimit", () => {
  it("allows then blocks after max hits for same key", () => {
    const key = `test-${Date.now()}-${Math.random()}`;
    for (let i = 0; i < 5; i++) {
      expect(checkRateLimit(key).ok).toBe(true);
    }
    const blocked = checkRateLimit(key);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });
});
