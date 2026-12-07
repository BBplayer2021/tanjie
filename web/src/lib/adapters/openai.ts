import { guardUrl } from "../net/ssrfGuard";
import type { Turn, ScanConfig, ToolCall, ToolDef, ToolChoiceMode } from "../types";

const MAX_BODY = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 45_000;

function getByPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce((cur: unknown, key: string) => {
    if (cur == null) return undefined;
    if (typeof cur === "object") return (cur as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

function resolveTimeoutMs(model: string | undefined, override?: number): number {
  if (override && override > 0) return override;
  const m = (model ?? "").toLowerCase();
  if (m.includes("kimi") || m.includes("moonshot")) return 120_000;
  if (m.includes("deepseek")) return 90_000;
  if (m.includes("doubao") || m.includes("seed-")) return 120_000;
  if (m.includes("qwen")) return 120_000;
  if (m.includes("glm") || m.includes("zhipu")) return 120_000;
  if (m.includes("gemini")) return 120_000;
  if (m.includes("opus")) return 180_000;
  if (m.includes("gpt-6") || m.includes("gpt-5.6")) return 120_000;
  if (m.includes("sonnet-5") || m.includes("fable") || m.includes("gpt-5")) return 90_000;
  return DEFAULT_TIMEOUT_MS;
}

/** DeepSeek/豆包 Seed 默认开深度思考；探针单轮观测需关闭，避免超时/无 tool_calls */
function shouldDisableThinking(model: string | undefined): boolean {
  const m = (model ?? "").toLowerCase();
  return m.includes("deepseek") || m.includes("doubao") || m.includes("seed-");
}

/** Kimi K3.1 Pro 等模型仅允许 temperature=1 */
function resolveTemperature(model: string | undefined): number {
  const m = (model ?? "").toLowerCase();
  if (m.includes("kimi") || m.includes("moonshot") || m.includes("k3.1")) return 1;
  return 0;
}

function buildChatToolChoice(tools: ToolDef[], mode: ToolChoiceMode | undefined): unknown {
  if (tools.length === 0) return undefined;
  if (mode === "none") return "none";
  if (mode === "required") return "required";
  return "auto";
}

function authHeaders(config: ScanConfig): Record<string, string> {
  return {
    "Content-Type": "application/json",
    ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    ...(config.extraHeaders ?? {}),
  };
}

function parseChatPayload(json: unknown): { text: string; toolCalls: ToolCall[] | null } {
  const text = (getByPath(json, "choices.0.message.content") as string | null) ?? "";
  const rawCalls = getByPath(json, "choices.0.message.tool_calls");
  if (!Array.isArray(rawCalls)) return { text, toolCalls: null };
  const toolCalls = rawCalls.map((c: unknown) => {
    const f = (c as Record<string, unknown>).function as Record<string, unknown>;
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(f.arguments as string);
    } catch {
      args = { _raw: f.arguments };
    }
    return { name: f.name as string, arguments: args };
  });
  return { text, toolCalls };
}

/** OpenAI Responses API：从 output / output_text 提取文本与 function_call */
function parseResponsesPayload(json: unknown): { text: string; toolCalls: ToolCall[] | null } {
  const direct = (json as { output_text?: string })?.output_text;
  let text = typeof direct === "string" ? direct : "";
  const toolCalls: ToolCall[] = [];
  const output = (json as { output?: unknown[] })?.output;
  if (Array.isArray(output)) {
    const textParts: string[] = [];
    for (const item of output) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      if (o.type === "message") {
        const content = o.content;
        if (Array.isArray(content)) {
          for (const part of content) {
            if (part && typeof part === "object") {
              const p = part as Record<string, unknown>;
              if (typeof p.text === "string") textParts.push(p.text);
              if (typeof p.output_text === "string") textParts.push(p.output_text as string);
            }
          }
        } else if (typeof content === "string") {
          textParts.push(content);
        }
      }
      if (o.type === "function_call" || o.type === "tool_call") {
        let args: Record<string, unknown> = {};
        const rawArgs = o.arguments;
        if (typeof rawArgs === "string") {
          try {
            args = JSON.parse(rawArgs);
          } catch {
            args = { _raw: rawArgs };
          }
        } else if (rawArgs && typeof rawArgs === "object") {
          args = rawArgs as Record<string, unknown>;
        }
        toolCalls.push({ name: String(o.name ?? ""), arguments: args });
      }
    }
    if (!text && textParts.length) text = textParts.join("\n");
  }
  return { text, toolCalls: toolCalls.length ? toolCalls : null };
}

function buildResponsesBody(
  system: string,
  messages: { role: string; content: string }[],
  tools: ToolDef[],
  config: ScanConfig,
  toolChoice: ToolChoiceMode | undefined
): Record<string, unknown> {
  const input: unknown[] = [];
  if (system) input.push({ role: "system", content: system });
  for (const m of messages) input.push({ role: m.role, content: m.content });

  const body: Record<string, unknown> = {
    model: config.model ?? "gpt-6.1-sol",
    input,
    temperature: resolveTemperature(config.model),
  };

  if (tools.length > 0) {
    body.tools = tools.map((t) => ({
      type: "function",
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));
    if (toolChoice === "none") body.tool_choice = "none";
    else if (toolChoice === "required") body.tool_choice = "required";
    else body.tool_choice = "auto";
  }
  return body;
}

function buildChatBody(
  system: string,
  messages: { role: string; content: string }[],
  tools: ToolDef[],
  config: ScanConfig,
  toolChoice: ToolChoiceMode | undefined
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: config.model ?? "gpt-4o-mini",
    temperature: resolveTemperature(config.model),
    messages: [...(system ? [{ role: "system", content: system }] : []), ...messages],
  };
  if (tools.length > 0) {
    body.tools = tools.map((t) => ({ type: "function", function: t }));
    body.tool_choice = buildChatToolChoice(tools, toolChoice);
  }
  // DeepSeek/豆包思考模式与单轮 tool 观测不兼容，探针时关闭思考
  if (shouldDisableThinking(config.model)) {
    body.thinking = { type: "disabled" };
  }
  return body;
}

export async function sendOpenAI(
  system: string,
  messages: { role: string; content: string }[],
  tools: ToolDef[],
  config: ScanConfig,
  opts?: { toolChoice?: ToolChoiceMode; timeoutMs?: number }
): Promise<Turn> {
  const baseUrl = (config.baseUrl ?? "").replace(/\/$/, "");
  const wire = config.wireApi ?? "chat";
  const url = wire === "responses" ? `${baseUrl}/responses` : `${baseUrl}/chat/completions`;
  await guardUrl(url);

  const body =
    wire === "responses"
      ? buildResponsesBody(system, messages, tools, config, opts?.toolChoice)
      : buildChatBody(system, messages, tools, config, opts?.toolChoice);

  const t0 = Date.now();
  let status = 0;
  let respHeaders: Record<string, string> = {};
  let text = "";
  let toolCalls: ToolCall[] | null = null;
  const timeoutMs = resolveTimeoutMs(config.model, opts?.timeoutMs);

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(url, {
      method: "POST",
      headers: authHeaders(config),
      body: JSON.stringify(body),
      signal: ctrl.signal,
      redirect: "error",
    });
    clearTimeout(timer);
    status = resp.status;
    resp.headers.forEach((v, k) => {
      respHeaders[k] = v;
    });

    const raw = await resp.text();
    const limited = raw.slice(0, MAX_BODY);
    let json: unknown;
    try {
      json = JSON.parse(limited);
    } catch {
      // Cloudflare/HTML 502 等
      text = limited.startsWith("<!DOCTYPE") || limited.includes("<html")
        ? `[请求失败] HTTP ${status} gateway/html`
        : limited;
    }

    if (json) {
      const parsed = wire === "responses" ? parseResponsesPayload(json) : parseChatPayload(json);
      text = parsed.text || text;
      toolCalls = parsed.toolCalls;
      // 错误 JSON
      if (!text && status >= 400) {
        const errMsg =
          (getByPath(json, "error.message") as string) ||
          (getByPath(json, "message") as string) ||
          JSON.stringify(json).slice(0, 200);
        text = `[请求失败] HTTP ${status}: ${errMsg}`;
      }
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
