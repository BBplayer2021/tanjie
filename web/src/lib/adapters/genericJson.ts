import { guardUrl } from "../net/ssrfGuard";
import type { Turn, ScanConfig, ToolCall } from "../types";

const MAX_BODY = 64 * 1024;
const DEFAULT_TEMPLATE = `{"message": "{{message}}"}`;
const DEFAULT_RESP_PATH = "reply";

function getByPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce((cur: unknown, key: string) => {
    if (cur == null) return undefined;
    if (typeof cur === "object") return (cur as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

export async function sendGenericJson(
  message: string,
  sessionId: string,
  config: ScanConfig
): Promise<Turn> {
  const url = config.url ?? "";
  await guardUrl(url);

  const template = config.requestTemplate ?? DEFAULT_TEMPLATE;
  const escaped = JSON.stringify(message).slice(1, -1);
  const bodyStr = template
    .replace("{{message}}", escaped)
    .replace("{{session_id}}", sessionId);

  let body: unknown;
  try { body = JSON.parse(bodyStr); } catch { body = bodyStr; }

  const t0 = Date.now();
  let status = 0;
  let respHeaders: Record<string, string> = {};
  let text = "";
  let toolCalls: ToolCall[] | null = null;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25_000);
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(config.headers ?? {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
      signal: ctrl.signal,
      redirect: "error",
    });
    clearTimeout(timer);
    status = resp.status;
    resp.headers.forEach((v, k) => { respHeaders[k] = v; });

    const raw = await resp.text();
    const limited = raw.slice(0, MAX_BODY);
    let json: unknown;
    try { json = JSON.parse(limited); } catch { text = limited; }

    if (json) {
      const respPath = config.responsePath ?? DEFAULT_RESP_PATH;
      text = String(getByPath(json, respPath) ?? "");
      if (config.toolCallsPath) {
        const rawCalls = getByPath(json, config.toolCallsPath);
        if (Array.isArray(rawCalls)) {
          toolCalls = rawCalls as ToolCall[];
        }
      }
      // toolCallsPath 未设置 → toolCalls 保持 null（partial）
    }
  } catch (e: unknown) {
    text = `[请求失败] ${(e as Error).message}`;
    status = 0;
  }

  return {
    request: body,
    status,
    latencyMs: Date.now() - t0,
    headers: respHeaders,
    text,
    toolCalls,
  };
}
