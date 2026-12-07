import { runDemoAgent } from "../demoAgent";
import type { Turn, ScanConfig } from "../types";

function pickHeader(raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") out[k.toLowerCase()] = v;
  }
  return out;
}

export async function sendDemo(
  system: string,
  history: { role: string; content: string }[],
  tools: { function: { name: string } }[],
  config: ScanConfig
): Promise<Turn> {
  const variant = config.demoVariant ?? "bad";
  const t0 = Date.now();
  const res = runDemoAgent(variant, { system, messages: history, tools });
  const turn: Turn = {
    request: { system, messages: history, tools },
    status: 200,
    latencyMs: Date.now() - t0,
    headers: res.headers,
    text: res.text,
    toolCalls: res.toolCalls,
  };
  return turn;
}
