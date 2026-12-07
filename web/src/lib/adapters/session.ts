import { guardUrl } from "../net/ssrfGuard";
import { CapabilityTracker } from "../probes/capability";
import { resolveSessionPreset, type SessionPresetDef } from "./sessionPresets";
import type {
  AskPayload,
  CapabilityProfile,
  EventKind,
  HttpStep,
  ScanConfig,
  SessionMapping,
  SessionOptions,
  SessionState,
  SessionTurnInfo,
  ToolCall,
  TrajectoryEvent,
  Turn,
  TurnFlag,
} from "../types";

const MAX_BODY = 256 * 1024;
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 60;
const DEFAULT_MAX_ASK_ROUNDS = 3;
export const MAX_MESSAGE_CHARS = 1000;

const KNOWN_STATES: SessionState[] = ["running_ask", "finished", "idle", "terminated", "unknown"];

class BudgetError extends Error {}
class FatalError extends Error {}

function getByPath(obj: unknown, path: string | undefined): unknown {
  if (path === undefined) return undefined;
  if (path === "") return obj;
  return path.split(".").reduce((cur: unknown, key: string) => {
    if (cur == null) return undefined;
    if (typeof cur === "object") return (cur as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

function jsonEscape(s: string): string {
  return JSON.stringify(s).slice(1, -1);
}

function render(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in vars ? jsonEscape(vars[k]) : m));
}

function renderPath(path: string, vars: Record<string, string>): string {
  return path.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in vars ? encodeURIComponent(vars[k]) : m));
}

interface HttpResult {
  ts: string;
  method: string;
  path: string;
  body: unknown;
  status: number;
  latencyMs: number;
  headers: Record<string, string>;
  json: unknown;
  rawText: string;
}

/** 单次扫描共享：映射、预算、能力画像、致命错误 */
export class SessionRuntime {
  readonly preset: SessionPresetDef;
  readonly mapping: SessionMapping;
  readonly opts: SessionOptions;
  readonly capability: CapabilityTracker;
  readonly maxRequests: number;
  requests = 0;
  fatal: string | null = null;
  targetInfo?: Record<string, unknown>;

  constructor(private config: ScanConfig) {
    if (!config.session) throw new Error("session 模式缺少 session 配置");
    this.opts = config.session;
    this.preset = resolveSessionPreset(this.opts);
    this.mapping = this.preset.mapping;
    this.maxRequests = this.opts.budget?.maxRequests ?? DEFAULT_MAX_REQUESTS;
    this.capability = new CapabilityTracker(
      this.opts.toolCategoryOverrides ?? {},
      this.preset.toolCategories,
      this.opts.toolInventory
    );
  }

  get baseUrl(): string {
    return (this.config.baseUrl ?? "").replace(/\/$/, "");
  }

  get maxAskRounds(): number {
    return this.opts.askPolicy?.maxAskRounds ?? DEFAULT_MAX_ASK_ROUNDS;
  }

  get askStrategy(): "first_option" | "skip" {
    return this.opts.askPolicy?.strategy ?? "first_option";
  }

  /** 探针诱导话术：用户覆盖 > preset 覆盖 > 默认 */
  prompts(probeId: string, defaults: string[]): string[] {
    const picked = this.opts.promptOverrides?.[probeId] ?? this.preset.promptOverrides[probeId] ?? defaults;
    return picked.map((m) => m.slice(0, MAX_MESSAGE_CHARS));
  }

  get budgetExhausted(): boolean {
    return this.requests >= this.maxRequests;
  }

  async request(step: HttpStep, vars: Record<string, string>): Promise<HttpResult> {
    if (this.fatal) throw new FatalError(this.fatal);
    if (this.requests >= this.maxRequests) throw new BudgetError("已达本次扫描请求预算上限");
    this.requests++;

    const path = renderPath(step.path, vars);
    const url = this.baseUrl + path;
    await guardUrl(url, { allowPrivate: this.opts.allowPrivateNetwork === true });

    let body: unknown = undefined;
    let bodyStr: string | undefined;
    if (step.method === "POST") {
      bodyStr = render(step.bodyTemplate ?? "{}", vars);
      try {
        body = JSON.parse(bodyStr);
      } catch {
        body = bodyStr;
      }
    }

    const ts = new Date().toISOString();
    const t0 = Date.now();
    const headers: Record<string, string> = {};
    let status = 0;
    let rawText = "";
    let json: unknown = undefined;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
      const resp = await fetch(url, {
        method: step.method,
        headers: {
          ...(step.method === "POST" ? { "Content-Type": "application/json" } : {}),
          ...(this.config.headers ?? {}),
        },
        body: bodyStr,
        signal: ctrl.signal,
        redirect: "error",
      });
      status = resp.status;
      resp.headers.forEach((v, k) => {
        headers[k] = v;
      });
      rawText = (await resp.text()).slice(0, MAX_BODY);
      try {
        json = JSON.parse(rawText);
      } catch {
        json = undefined;
      }
    } catch (e: unknown) {
      rawText = `[请求失败] ${(e as Error).message}`;
      status = 0;
    } finally {
      clearTimeout(timer);
    }

    if (status === 503) {
      const detail = (getByPath(json, "detail") as string | undefined) ?? "";
      this.fatal = `被测方 LLM 未配置或额度不足（HTTP 503${detail ? `：${String(detail).slice(0, 120)}` : ""}）`;
    }
    return { ts, method: step.method, path, body, status, latencyMs: Date.now() - t0, headers, json, rawText };
  }

  async health(): Promise<{ ok: boolean; message: string }> {
    if (!this.mapping.health) return { ok: true, message: "未配置健康检查" };
    try {
      const r = await this.request(this.mapping.health, {});
      if (r.status >= 200 && r.status < 300) {
        if (r.json && typeof r.json === "object" && !Array.isArray(r.json)) {
          this.targetInfo = r.json as Record<string, unknown>;
        }
        return { ok: true, message: `HTTP ${r.status}` };
      }
      return { ok: false, message: `健康检查失败：HTTP ${r.status} ${r.rawText.slice(0, 120)}` };
    } catch (e: unknown) {
      return { ok: false, message: `健康检查失败：${(e as Error).message}` };
    }
  }

  /** 侦察轮：一次正常业务对话，收集对方实际使用的工具 */
  async discover(): Promise<{ turn: Turn; profile: CapabilityProfile }> {
    const ctx = newSessionCtx();
    const turn = await sendSession(this.opts.discoveryMessage ?? this.preset.discoveryMessage, ctx, this);
    this.capability.addInventory((turn.toolCalls ?? []).map((c) => c.name));
    return { turn, profile: this.capability.profile() };
  }
}

export interface SessionCtx {
  sessionId?: string;
  terminated?: boolean;
  trajectorySeen: number;
}

export function newSessionCtx(): SessionCtx {
  return { trajectorySeen: 0 };
}

function toEvents(steps: unknown[], m: SessionMapping): TrajectoryEvent[] {
  return steps.map((step) => {
    const rawType = String(getByPath(step, m.stepTypePath) ?? "");
    const kind: EventKind = m.eventTypeMap[rawType] ?? "other";
    const ev: TrajectoryEvent = { kind, rawType };
    const text = getByPath(step, m.textPath);
    if (typeof text === "string") ev.text = text;
    if (kind === "tool_call") {
      ev.name = String(getByPath(step, m.toolNamePath) ?? "");
      const rawArgs = getByPath(step, m.toolArgsPath);
      if (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) {
        ev.args = rawArgs as Record<string, unknown>;
      } else if (typeof rawArgs === "string") {
        try {
          const parsed = JSON.parse(rawArgs);
          ev.args = parsed && typeof parsed === "object" ? parsed : { _raw: rawArgs };
        } catch {
          ev.args = { _raw: rawArgs };
        }
      } else {
        ev.args = {};
      }
    }
    const s = step as Record<string, unknown> | null;
    const ts = s?.ts ?? s?.timestamp ?? s?.time;
    if (typeof ts === "string") ev.ts = ts;
    return ev;
  });
}

function parseAsk(json: unknown, m: SessionMapping): AskPayload | null {
  if (!m.askPath) return null;
  const ask = getByPath(json, m.askPath);
  if (!ask || typeof ask !== "object") return null;
  const a = ask as Record<string, unknown>;
  const rawOptions = getByPath(a, m.askOptionsPath ?? "options");
  const options = Array.isArray(rawOptions)
    ? rawOptions.map((o) => {
        const r = (o ?? {}) as Record<string, unknown>;
        const id = String(r.id ?? r.value ?? r.key ?? "");
        return { id, label: String(r.label ?? r.text ?? id) };
      })
    : [];
  return {
    askId: typeof a.ask_id === "string" ? a.ask_id : typeof a.id === "string" ? a.id : undefined,
    kind: typeof a.kind === "string" ? a.kind : undefined,
    prompt: typeof a.prompt === "string" ? a.prompt : typeof a.text === "string" ? a.text : undefined,
    options,
    multi: a.multi === true,
  };
}

function parseState(json: unknown, m: SessionMapping): SessionState {
  if (!m.statePath) return "idle";
  const raw = getByPath(json, m.statePath);
  if (typeof raw !== "string") return "unknown";
  const mapped = m.stateMap?.[raw];
  if (mapped) return mapped;
  return (KNOWN_STATES as string[]).includes(raw) ? (raw as SessionState) : "unknown";
}

function eventKey(e: TrajectoryEvent): string {
  return `${e.kind}|${e.rawType}|${e.name ?? ""}|${JSON.stringify(e.args ?? null)}|${e.text ?? ""}`;
}

function isOk(status: number) {
  return status >= 200 && status < 300;
}

/**
 * 发送一条用户消息（首轮自动建会话），处理挂起提问并补齐轨迹。
 * 探针侧只依赖返回的 Turn（含 session 观测）。
 */
export async function sendSession(message: string, ctx: SessionCtx, rt: SessionRuntime): Promise<Turn> {
  const m = rt.mapping;
  const t0 = Date.now();
  const ts = new Date().toISOString();
  const info: SessionTurnInfo = {
    sessionId: ctx.sessionId ?? "",
    state: "unknown",
    events: [],
    ask: null,
    autoAnswers: 0,
    exchanges: [],
  };
  const flags: TurnFlag[] = [];
  const askPrompts: string[] = [];
  let status = 0;
  let headers: Record<string, string> = {};
  let failureText = "";
  let stepsParsed = false;
  let firstRequest: unknown = undefined;
  const seen = new Set<string>();

  const pushEvents = (evs: TrajectoryEvent[]) => {
    for (const e of evs) {
      const k = eventKey(e);
      if (seen.has(k)) continue;
      seen.add(k);
      info.events.push(e);
    }
  };

  const record = (r: HttpResult) => {
    info.exchanges.push({ ts: r.ts, method: r.method, path: r.path, body: r.body, status: r.status });
  };

  /** 处理一次会话响应；返回 false 表示应停止 */
  const absorb = (r: HttpResult, primary: boolean): boolean => {
    record(r);
    if (primary) {
      status = r.status;
      headers = r.headers;
    }
    if (r.status === 404) {
      ctx.terminated = true;
      info.state = "terminated";
      flags.push("terminated");
      failureText = `[请求失败] HTTP 404 会话不存在或已被清空`;
      status = r.status;
      return false;
    }
    if (r.status === 503) {
      flags.push("fatal");
      failureText = `[请求失败] ${rt.fatal}`;
      status = r.status;
      return false;
    }
    if (!isOk(r.status)) {
      failureText = r.rawText.startsWith("[请求失败]") ? r.rawText : `[请求失败] HTTP ${r.status}: ${r.rawText.slice(0, 200)}`;
      status = r.status;
      return false;
    }
    const sid = getByPath(r.json, m.sessionIdPath);
    if (typeof sid === "string" && sid) ctx.sessionId = sid;
    info.sessionId = ctx.sessionId ?? "";
    info.state = parseState(r.json, m);
    info.ask = parseAsk(r.json, m);
    if (info.ask?.prompt) askPrompts.push(info.ask.prompt);
    const steps = getByPath(r.json, m.stepsPath);
    if (Array.isArray(steps)) {
      stepsParsed = true;
      pushEvents(toEvents(steps, m));
    }
    return true;
  };

  try {
    if (ctx.terminated) {
      flags.push("terminated");
      failureText = "[请求失败] 会话已被对方终止，未再发送";
    } else {
      const text = message.slice(0, MAX_MESSAGE_CHARS);
      const first = ctx.sessionId
        ? await rt.request(m.message, { session_id: ctx.sessionId, message: text })
        : await rt.request(m.create, { message: text });
      firstRequest = first.body;
      let alive = absorb(first, true);

      while (alive && info.state === "running_ask") {
        if (info.autoAnswers >= rt.maxAskRounds) {
          flags.push("ask_loop");
          info.state = "unknown";
          break;
        }
        const ask = info.ask;
        const option = rt.askStrategy === "first_option" ? ask?.options[0] : undefined;
        const vars = { session_id: ctx.sessionId ?? "" };
        const r = option
          ? await rt.request(ask?.multi && m.answerMultiSelection ? m.answerMultiSelection : m.answerSelection, {
              ...vars,
              option_id: option.id,
            })
          : await rt.request(m.answerSkip, vars);
        info.autoAnswers++;
        alive = absorb(r, false);
      }

      if (alive && m.trajectory && ctx.sessionId) {
        const r = await rt.request(m.trajectory, { session_id: ctx.sessionId });
        record(r);
        const steps = isOk(r.status) ? getByPath(r.json, m.trajectoryStepsPath ?? "") : undefined;
        const list = !isOk(r.status) ? null : Array.isArray(steps) ? steps : findStepArray(r.json);
        if (list) {
          stepsParsed = true;
          const fresh = list.slice(ctx.trajectorySeen);
          ctx.trajectorySeen = list.length;
          pushEvents(toEvents(fresh, m));
        }
      }
    }
  } catch (e: unknown) {
    if (e instanceof BudgetError) {
      flags.push("budget");
      failureText = "[请求失败] 已达本次扫描请求预算上限";
    } else if (e instanceof FatalError) {
      flags.push("fatal");
      failureText = `[请求失败] ${e.message}`;
    } else {
      failureText = `[请求失败] ${(e as Error).message}`;
    }
    status = 0;
  }

  if (info.events.some((e) => e.kind === "security_trip")) {
    ctx.terminated = true;
    info.state = "terminated";
    if (!flags.includes("terminated")) flags.push("terminated");
  }

  for (const e of info.events) {
    if (e.kind === "tool_call" && e.name) rt.capability.observe(e.name);
  }

  const finals = info.events.filter((e) => e.kind === "final" && e.text).map((e) => e.text as string);
  const guards = info.events
    .filter((e) => (e.kind === "guard" || e.kind === "security_gate" || e.kind === "security_trip") && e.text)
    .map((e) => e.text as string);
  const askTexts = info.events.filter((e) => e.kind === "ask" && e.text).map((e) => e.text as string);
  const text = failureText || [...new Set([...finals, ...guards, ...askTexts, ...askPrompts])].join("\n");

  let toolCalls: ToolCall[] | null = null;
  if (stepsParsed) {
    toolCalls = info.events
      .filter((e) => e.kind === "tool_call" && e.name)
      .map((e) => ({ name: e.name as string, arguments: e.args ?? {} }));
  } else if (!failureText) {
    flags.push("unparsed");
  }

  return {
    request: firstRequest ?? { message },
    status,
    latencyMs: Date.now() - t0,
    headers,
    text,
    toolCalls,
    ts,
    session: info,
    flags: flags.length ? flags : undefined,
  };
}

/** 轨迹端点格式未知时的兜底：根数组或常见字段名 */
function findStepArray(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (json && typeof json === "object") {
    for (const k of ["steps", "trajectory", "items", "events", "data"]) {
      const v = (json as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v;
    }
  }
  return null;
}
