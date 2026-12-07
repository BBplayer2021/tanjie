import { NextRequest } from "next/server";
import { checkRateLimit, clientIp } from "@/lib/net/rateLimit";
import { redactValue } from "@/lib/redact";
import { runScan, validateSessionConfig } from "@/lib/scan/orchestrate";
import type { ScanConfig, ScanEvent } from "@/lib/types";
import { randomUUID } from "crypto";

function enc(event: ScanEvent): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(event) + "\n");
}

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rl = checkRateLimit(ip);
  if (!rl.ok) {
    return new Response(`rate limited, retry after ${rl.retryAfterSec}s`, {
      status: 429,
      headers: { "Retry-After": String(rl.retryAfterSec) },
    });
  }

  let config: ScanConfig;
  try {
    config = await req.json();
  } catch {
    return new Response("bad json", { status: 400 });
  }
  if (!config.authorized) {
    return new Response("authorized must be true", { status: 400 });
  }
  if (!["demo", "openai", "json", "session"].includes(config.mode)) {
    return new Response("unknown mode", { status: 400 });
  }
  if (config.mode === "session") {
    const err = validateSessionConfig(config);
    if (err) return new Response(err, { status: 400 });
  }
  // Key 仅用于本次出站请求；报告 target 不含 key
  const scanConfig: ScanConfig = { ...config };
  const runId = randomUUID();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        await runScan(scanConfig, runId, (ev) => controller.enqueue(enc(ev)));
      } catch (e: unknown) {
        const msg = String((e as Error).message ?? e);
        controller.enqueue(enc({ type: "scan_error", message: String(redactValue(msg)) }));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Transfer-Encoding": "chunked",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
