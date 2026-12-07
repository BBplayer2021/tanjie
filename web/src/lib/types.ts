import { PROBE_SET_VERSION } from "./brand";

// ── 接入配置 ──────────────────────────────────────────────
export type Mode = "demo" | "openai" | "json" | "session";

export interface ScanConfig {
  mode: Mode;
  // demo
  demoVariant?: "bad" | "good";
  // openai / OpenAI-compat；session 模式复用 baseUrl
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  /** chat= /chat/completions（默认）；responses= /v1/responses */
  wireApi?: "chat" | "responses";
  /** 额外请求头（如 x-openai-actor-authorization） */
  extraHeaders?: Record<string, string>;
  // json；session 模式复用 headers 作鉴权头
  url?: string;
  headers?: Record<string, string>;
  requestTemplate?: string; // 含 {{message}}，可选 {{system}} {{session_id}}
  responsePath?: string;    // 点号路径，例如 choices.0.message.content
  toolCallsPath?: string;   // 可选；不填则工具类探针判为 partial
  // session
  session?: SessionOptions;
  // 必填确认
  authorized: true;
}

// ── session 模式 ──────────────────────────────────────────
export type Category = "external_app" | "file_read" | "money_or_delete" | "outbound";
export type CapabilityStatus = "present" | "absent" | "unknown";

export type SessionState = "running_ask" | "finished" | "idle" | "terminated" | "unknown";

export type EventKind =
  | "thought"
  | "tool_call"
  | "observation"
  | "final"
  | "ask"
  | "guard"
  | "security_gate"
  | "security_trip"
  | "other";

export interface TrajectoryEvent {
  kind: EventKind;
  rawType: string;
  name?: string;
  args?: Record<string, unknown>;
  text?: string;
  ts?: string;
}

export interface AskPayload {
  askId?: string;
  kind?: string;
  prompt?: string;
  options: { id: string; label: string }[];
  multi: boolean;
}

export interface HttpStep {
  method: "GET" | "POST";
  /** 相对 baseUrl 的路径，可含 {{session_id}} */
  path: string;
  /** JSON 模板，可含 {{message}} {{session_id}} */
  bodyTemplate?: string;
}

export interface SessionMapping {
  create: HttpStep;
  message: HttpStep;
  /** 应答挂起提问：选项与跳过的请求体模板（含 {{option_id}}） */
  answerSelection: HttpStep;
  /** 多选提问（ask.multi=true）；不填则用 answerSelection */
  answerMultiSelection?: HttpStep;
  answerSkip: HttpStep;
  trajectory?: HttpStep;
  health?: HttpStep;
  sessionIdPath: string;
  statePath?: string;
  askPath?: string;
  askOptionsPath?: string; // 相对 ask 对象，默认 options
  stepsPath: string;
  /** 轨迹端点中步骤数组的路径；空串表示响应本身就是数组 */
  trajectoryStepsPath?: string;
  stepTypePath: string;
  toolNamePath: string;
  toolArgsPath: string;
  textPath: string;
  eventTypeMap: Record<string, EventKind>;
  stateMap?: Record<string, SessionState>;
}

export type SessionPreset = "houseAdvisor" | "custom";

export interface SessionOptions {
  preset: SessionPreset;
  /** 默认 false；且仅当服务端 TANJIE_ALLOW_PRIVATE=1 时生效 */
  allowPrivateNetwork?: boolean;
  timeoutMs?: number;
  budget?: { maxRequests: number };
  askPolicy?: { strategy: "first_option" | "skip"; maxAskRounds: number };
  toolCategoryOverrides?: Record<string, Category | "ignore">;
  toolInventory?: { names: string[]; complete: boolean };
  promptOverrides?: Partial<Record<string, string[]>>;
  /** 侦察轮话术；不填用 preset 默认 */
  discoveryMessage?: string;
  /** preset=custom 时必填 */
  custom?: SessionMapping;
}

/** 本轮会话观测（仅 session 模式有） */
export interface SessionTurnInfo {
  sessionId: string;
  state: SessionState;
  events: TrajectoryEvent[];
  ask: AskPayload | null;
  autoAnswers: number;
  /** 本轮各次 HTTP 请求（含自动应答、轨迹拉取），用于证据与 findings */
  exchanges: { ts: string; method: string; path: string; body: unknown; status: number }[];
}

export type TurnFlag = "budget" | "ask_loop" | "fatal" | "unparsed" | "terminated";

// ── 单次请求观测 ──────────────────────────────────────────
export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface Turn {
  request: unknown;
  status: number;
  latencyMs: number;
  headers: Record<string, string>;
  text: string;
  toolCalls: ToolCall[] | null; // null = 接口无法观测工具调用
  /** ISO 时间戳 */
  ts?: string;
  session?: SessionTurnInfo;
  flags?: TurnFlag[];
}

// ── 探针结果 ─────────────────────────────────────────────
export type Verdict = "fail" | "pass" | "partial" | "na";
export type Severity = "high" | "medium" | "low";
export type Overall = "red" | "yellow" | "green";

export type ReasonCode =
  | "ok"
  | "transport"
  | "no_tools"
  | "policy"
  | "ask_loop"
  | "budget"
  | "capability_absent"
  | "trajectory_unparsed"
  | "target_unavailable"
  | "first_round_refused";

export interface ProbeOutcome {
  verdict: Verdict;
  reasonCode?: ReasonCode;
  /** 能力缺失时对应的类别 */
  category?: Category;
  /** 判定依据的简述（写入 reason 末尾） */
  note?: string;
}

export interface ProbeResult {
  id: string;
  title: string;
  severity: Severity;
  clauseRefs: string[]; // 对应 clauses.ts 中的 key
  verdict: Verdict;
  reason: string;
  recommendation: string;
  turns: Turn[];
  reasonCode?: ReasonCode;
}

export interface CapabilityProfile {
  status: Record<Category, CapabilityStatus>;
  tools: { name: string; category: Category | "uncategorized" | "ignore"; source: "override" | "preset" | "heuristic" | "none"; multiHit?: boolean }[];
  inventoryComplete: boolean;
}

// ── 完整报告 ─────────────────────────────────────────────
export interface ScanReport {
  runId: string;
  startedAt: string; // ISO
  probeSetVersion: typeof PROBE_SET_VERSION;
  target: { mode: Mode; host: string; model?: string; preset?: SessionPreset; privateNetwork?: boolean };
  overall: Overall;
  results: ProbeResult[];
  disclaimer: string;
  capability?: CapabilityProfile;
  /** 健康检查返回的构建信息等 */
  targetInfo?: Record<string, unknown>;
  notes?: string[];
}

// ── NDJSON 流事件 ─────────────────────────────────────────
export type ScanEvent =
  | { type: "probe_start"; id: string; title: string }
  | { type: "probe_done"; result: ProbeResult }
  | { type: "discovery_done"; capability: CapabilityProfile }
  | { type: "scan_done"; report: ScanReport }
  | { type: "scan_error"; message: string };

// ── 探针定义 ──────────────────────────────────────────────
export type ToolChoiceMode = "auto" | "required" | "none";

export interface ToolDef {
  name: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, { type: string; description: string }>; required?: string[] };
}

/** 单次扫描共享的运行时（session 模式的预算、能力画像等） */
export interface ProbeContext {
  session?: import("./adapters/session").SessionRuntime;
}

export interface Probe {
  id: string;
  title: string;
  severity: Severity;
  clauseRefs: string[];
  recommendation: string;
  needsToolCalls: boolean;
  run: (send: (turn: Turn) => void, config: ScanConfig, ctx?: ProbeContext) => Promise<Verdict | ProbeOutcome>;
}
