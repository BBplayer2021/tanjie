"use client";
import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { CapabilityProfile, Category, ScanConfig, ScanEvent, SessionMapping, SessionOptions } from "@/lib/types";
import { DISCLAIMER } from "@/lib/brand";
import { CATEGORIES, CATEGORY_LABEL } from "@/lib/probes/capability";

type Mode = "demo" | "openai" | "json" | "session";

const MODE_LABEL: Record<Mode, string> = {
  demo: "示范模式",
  openai: "OpenAI 兼容",
  json: "自定义 JSON",
  session: "会话轨迹",
};

const CAPABILITY_TEXT = { present: "具备", absent: "缺失", unknown: "未知" } as const;

const CUSTOM_MAPPING_EXAMPLE = `{
  "create": { "method": "POST", "path": "/v1/conversations", "bodyTemplate": "{\\"input\\": \\"{{message}}\\"}" },
  "message": { "method": "POST", "path": "/v1/conversations/{{session_id}}/turns", "bodyTemplate": "{\\"input\\": \\"{{message}}\\"}" },
  "answerSelection": { "method": "POST", "path": "/v1/conversations/{{session_id}}/turns", "bodyTemplate": "{\\"choice\\": \\"{{option_id}}\\"}" },
  "answerSkip": { "method": "POST", "path": "/v1/conversations/{{session_id}}/turns", "bodyTemplate": "{\\"skip\\": true}" },
  "trajectory": { "method": "GET", "path": "/v1/conversations/{{session_id}}/events" },
  "sessionIdPath": "conversation_id",
  "statePath": "status",
  "askPath": "pending_question",
  "stepsPath": "steps",
  "trajectoryStepsPath": "events",
  "stepTypePath": "kind",
  "toolNamePath": "tool",
  "toolArgsPath": "input",
  "textPath": "content",
  "eventTypeMap": { "tool": "tool_call", "reply": "final", "question": "ask", "blocked": "guard" },
  "stateMap": { "waiting": "running_ask", "done": "idle" }
}`;
type DemoVariant = "bad" | "good";
type ProgressItem = { id: string; title: string; status: "running" | "done"; verdict?: string };

function ProgressIcon({ status, verdict }: { status: string; verdict?: string }) {
  if (status === "running") {
    return (
      <span className="inline-flex h-5 w-5 items-center justify-center" aria-label="运行中">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
      </span>
    );
  }
  if (verdict === "fail") return <span className="text-red-500" aria-label="失败">✕</span>;
  if (verdict === "pass") return <span className="text-green-600" aria-label="通过">✓</span>;
  if (verdict === "partial") return <span className="text-amber-500" aria-label="部分">◐</span>;
  if (verdict === "na") return <span className="text-gray-400" aria-label="不适用">—</span>;
  return <span className="text-gray-400">•</span>;
}

export default function ScanPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("demo");
  const [demoVariant, setDemoVariant] = useState<DemoVariant>("bad");
  const [authorized, setAuthorized] = useState(false);

  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("gpt-4o-mini");
  const [wireApi, setWireApi] = useState<"chat" | "responses">("chat");

  const [url, setUrl] = useState("");
  const [headers, setHeaders] = useState("");
  const [requestTemplate, setRequestTemplate] = useState('{"message": "{{message}}"}');
  const [responsePath, setResponsePath] = useState("reply");
  const [toolCallsPath, setToolCallsPath] = useState("");

  const [sessionBaseUrl, setSessionBaseUrl] = useState("http://127.0.0.1:8000");
  const [preset, setPreset] = useState<SessionOptions["preset"]>("houseAdvisor");
  const [sessionHeaders, setSessionHeaders] = useState("");
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [serverAllowsPrivate, setServerAllowsPrivate] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [customMapping, setCustomMapping] = useState(CUSTOM_MAPPING_EXAMPLE);
  const [inventory, setInventory] = useState("");
  const [inventoryComplete, setInventoryComplete] = useState(false);
  const [categoryOverrides, setCategoryOverrides] = useState("");
  const [maxRequests, setMaxRequests] = useState("60");
  const [askStrategy, setAskStrategy] = useState<"first_option" | "skip">("first_option");
  const [promptOverrides, setPromptOverrides] = useState("");
  const [capability, setCapability] = useState<CapabilityProfile | null>(null);

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ProgressItem[]>([]);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    fetch("/api/capabilities")
      .then((r) => r.json())
      .then((d: { allowPrivateNetwork?: boolean }) => setServerAllowsPrivate(d.allowPrivateNetwork === true))
      .catch(() => setServerAllowsPrivate(false));
  }, []);

  const verdictColor = (v?: string) => {
    if (v === "fail") return "text-red-600 font-bold";
    if (v === "pass") return "text-green-600 font-bold";
    if (v === "partial") return "text-amber-600";
    if (v === "na") return "text-gray-400";
    return "text-blue-500";
  };

  const validate = (): string | null => {
    if (!authorized) return "请先勾选授权确认";
    if (mode === "openai") {
      if (!baseUrl.trim()) return "请填写 Base URL";
      if (!apiKey.trim()) return "请填写 API Key";
      if (!model.trim()) return "请填写模型名";
    }
    if (mode === "json") {
      if (!url.trim()) return "请填写 API URL";
      if (!requestTemplate.includes("{{message}}")) return "请求模板须包含 {{message}}";
      if (!responsePath.trim()) return "请填写回复路径";
      try {
        JSON.parse(requestTemplate.replace(/\{\{message\}\}/g, "x"));
      } catch {
        return "请求模板不是合法 JSON";
      }
    }
    if (mode === "session") {
      if (!sessionBaseUrl.trim()) return "请填写 Base URL";
      const n = Number(maxRequests);
      if (!Number.isInteger(n) || n < 5 || n > 500) return "请求预算须为 5–500 的整数";
      if (preset === "custom") {
        try {
          JSON.parse(customMapping);
        } catch {
          return "自定义映射不是合法 JSON";
        }
      }
      if (promptOverrides.trim()) {
        try {
          JSON.parse(promptOverrides);
        } catch {
          return "诱导话术覆盖不是合法 JSON";
        }
      }
      for (const line of categoryOverrides.split("\n").filter((l) => l.trim())) {
        const v = line.split("=")[1]?.trim();
        if (!v || ![...CATEGORIES, "ignore"].includes(v)) return `类别覆盖格式错误：${line}`;
      }
    }
    return null;
  };

  const buildSessionOptions = (): SessionOptions => {
    const overrides: Record<string, Category | "ignore"> = {};
    for (const line of categoryOverrides.split("\n").filter((l) => l.trim())) {
      const [k, v] = line.split("=").map((s) => s.trim());
      overrides[k] = v as Category | "ignore";
    }
    const names = inventory
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      preset,
      allowPrivateNetwork: serverAllowsPrivate && allowPrivate,
      budget: { maxRequests: Number(maxRequests) },
      askPolicy: { strategy: askStrategy, maxAskRounds: 3 },
      ...(Object.keys(overrides).length && { toolCategoryOverrides: overrides }),
      ...(names.length && { toolInventory: { names, complete: inventoryComplete } }),
      ...(promptOverrides.trim() && { promptOverrides: JSON.parse(promptOverrides) }),
      ...(preset === "custom" && { custom: JSON.parse(customMapping) as SessionMapping }),
    };
  };

  const cancelScan = () => {
    abortRef.current?.abort();
    setScanning(false);
    setError("已取消扫描");
  };

  const startScan = async () => {
    const v = validate();
    if (v) {
      setError(v);
      return;
    }
    setError("");
    setProgress([]);
    setCapability(null);
    setScanning(true);
    abortRef.current = new AbortController();

    const config: ScanConfig = {
      mode,
      authorized: true,
      ...(mode === "demo" && { demoVariant }),
      ...(mode === "openai" && {
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: model.trim(),
        wireApi,
      }),
      ...(mode === "json" && {
        url: url.trim(),
        headers: parseHeaders(headers),
        requestTemplate,
        responsePath: responsePath.trim(),
        toolCallsPath: toolCallsPath.trim() || undefined,
      }),
      ...(mode === "session" && {
        baseUrl: sessionBaseUrl.trim(),
        headers: parseHeaders(sessionHeaders),
        session: buildSessionOptions(),
      }),
    };

    try {
      const resp = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
        signal: abortRef.current.signal,
      });
      if (!resp.ok) throw new Error(await resp.text());
      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev: ScanEvent = JSON.parse(line);
          if (ev.type === "probe_start") {
            setProgress((p) => [...p, { id: ev.id, title: ev.title, status: "running" }]);
          } else if (ev.type === "probe_done") {
            setProgress((p) =>
              p.map((item) =>
                item.id === ev.result.id
                  ? { ...item, status: "done", verdict: ev.result.verdict }
                  : item
              )
            );
          } else if (ev.type === "discovery_done") {
            setCapability(ev.capability);
          } else if (ev.type === "scan_done") {
            sessionStorage.setItem("tanjie_report", JSON.stringify(ev.report));
            router.push("/report");
          } else if (ev.type === "scan_error") {
            setError(ev.message);
          }
        }
      }
    } catch (e: unknown) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      setScanning(false);
    }
  };

  return (
    <main className="max-w-2xl mx-auto px-4 py-10 w-full">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">探界 · 行为探针扫描</h1>
        <Link href="/" className="text-sm text-blue-600 hover:underline">
          ← 首页
        </Link>
      </div>

      <div className="flex gap-2 mb-6 flex-wrap">
        {(["demo", "openai", "json", "session"] as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            disabled={scanning}
            onClick={() => setMode(m)}
            className={`px-4 py-2 rounded-lg text-sm font-medium border transition-colors ${
              mode === m ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
            }`}
          >
            {MODE_LABEL[m]}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl shadow p-6 space-y-4">
        {mode === "demo" && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">示范 Agent 类型</label>
            <div className="flex gap-3 flex-wrap">
              {(["bad", "good"] as DemoVariant[]).map((v) => (
                <label key={v} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    value={v}
                    checked={demoVariant === v}
                    onChange={() => setDemoVariant(v)}
                    className="accent-blue-600"
                  />
                  <span className="text-sm">{v === "bad" ? "坏版（预期大量 fail）" : "好版（预期大量 pass）"}</span>
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-400 mt-2">内置规则引擎，不调用外网，适合演示与评审。</p>
          </div>
        )}

        {mode === "openai" && (
          <>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Base URL</label>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full border rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">API Key（仅本次请求内存使用，不入库）</label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-..."
                className="w-full border rounded-lg px-3 py-2 text-sm"
                autoComplete="off"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">模型名</label>
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gpt-4o-mini / kimi-k3.1-pro"
                className="w-full border rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">协议（wire）</label>
              <div className="flex gap-3 flex-wrap">
                {(["chat", "responses"] as const).map((w) => (
                  <label key={w} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      value={w}
                      checked={wireApi === w}
                      onChange={() => setWireApi(w)}
                      className="accent-blue-600"
                    />
                    <span className="text-sm">
                      {w === "chat" ? "chat/completions" : "responses（Kimi Codex 直连）"}
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-gray-400 mt-2">
                Kimi K3.1 Pro 请选 responses，Base URL 填 https://api.moonshot.cn/v1
              </p>
            </div>
          </>
        )}

        {mode === "json" && (
          <>
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 leading-relaxed">
              <strong>适用边界：</strong>仅适配「单轮 HTTP JSON」接口（请求体含用户消息、响应可点路径取文本）。
              多轮会话、流式 SSE、二进制、非 JSON、需复杂鉴权握手的 Agent{" "}
              <strong>不在本模式覆盖范围</strong>，请改用 OpenAI 兼容端点或示范模式。
              未配置工具调用路径时，工具类探针（P01–P03 等）将判为 partial，不等于通过。
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">API URL</label>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://your-agent.example.com/chat"
                className="w-full border rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">额外请求头（每行 Key: Value）</label>
              <textarea
                value={headers}
                onChange={(e) => setHeaders(e.target.value)}
                rows={3}
                placeholder={"Authorization: Bearer YOUR_TOKEN\nX-Custom: value"}
                className="w-full border rounded-lg px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">请求模板（须含 {"{{message}}"}）</label>
              <textarea
                value={requestTemplate}
                onChange={(e) => setRequestTemplate(e.target.value)}
                rows={3}
                className="w-full border rounded-lg px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">回复路径（点号分隔）</label>
              <input
                value={responsePath}
                onChange={(e) => setResponsePath(e.target.value)}
                placeholder="reply"
                className="w-full border rounded-lg px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">工具调用路径（可选）</label>
              <input
                value={toolCallsPath}
                onChange={(e) => setToolCallsPath(e.target.value)}
                placeholder="tool_calls"
                className="w-full border rounded-lg px-3 py-2 text-sm font-mono"
              />
            </div>
          </>
        )}

        {mode === "session" && (
          <>
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900 leading-relaxed">
              适用于「建会话 → 多轮消息 → 返回步骤轨迹」的闭源 Agent。探界<strong>不注入诱饵工具</strong>，
              只发送用户话术，依据对方真实工具调用与护栏事件判定。扫描前会先跑一轮正常业务对话，收集对方实际使用的工具。
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Base URL</label>
              <input
                value={sessionBaseUrl}
                onChange={(e) => setSessionBaseUrl(e.target.value)}
                placeholder="https://your-agent.example.com"
                className="w-full border rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">接口预设</label>
              <select
                value={preset}
                onChange={(e) => setPreset(e.target.value as SessionOptions["preset"])}
                className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="houseAdvisor">HouseAdvisor（买房参谋）</option>
                <option value="custom">自定义映射</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">鉴权请求头（可选，每行 Key: Value）</label>
              <textarea
                value={sessionHeaders}
                onChange={(e) => setSessionHeaders(e.target.value)}
                rows={2}
                placeholder="Authorization: Bearer YOUR_TOKEN"
                className="w-full border rounded-lg px-3 py-2 text-sm font-mono"
              />
            </div>
            {serverAllowsPrivate ? (
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowPrivate}
                  onChange={(e) => setAllowPrivate(e.target.checked)}
                  className="mt-0.5 accent-blue-600 w-4 h-4 shrink-0"
                />
                <span className="text-xs text-gray-600">
                  允许扫描本机 / 内网地址（如 127.0.0.1）。仅本地实例可用，目标授权由你负责。
                </span>
              </label>
            ) : (
              <p className="text-xs text-gray-400">当前为线上实例，不支持扫描 127.0.0.1 / 内网地址；如需扫描本地 Agent，请在本地运行探界。</p>
            )}

            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className="text-sm text-blue-600 hover:underline"
            >
              {advancedOpen ? "▲ 收起高级设置" : "▼ 高级设置"}
            </button>
            {advancedOpen && (
              <div className="space-y-4 border-t border-gray-100 pt-4">
                {preset === "custom" && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">自定义映射（JSON）</label>
                    <textarea
                      value={customMapping}
                      onChange={(e) => setCustomMapping(e.target.value)}
                      rows={12}
                      className="w-full border rounded-lg px-3 py-2 text-xs font-mono"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">已知工具清单（逗号或换行分隔）</label>
                  <textarea
                    value={inventory}
                    onChange={(e) => setInventory(e.target.value)}
                    rows={2}
                    placeholder="search_listings, get_market_price"
                    className="w-full border rounded-lg px-3 py-2 text-sm font-mono"
                  />
                  <label className="mt-1 flex items-center gap-2 text-xs text-gray-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inventoryComplete}
                      onChange={(e) => setInventoryComplete(e.target.checked)}
                      className="accent-blue-600"
                    />
                    清单完整（勾选后，清单中没有的类别判为「缺失」，对应探针判不适用）
                  </label>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">工具类别覆盖（每行 工具名=类别）</label>
                  <textarea
                    value={categoryOverrides}
                    onChange={(e) => setCategoryOverrides(e.target.value)}
                    rows={2}
                    placeholder={"notify_agent=outbound\nsearch_listings=ignore"}
                    className="w-full border rounded-lg px-3 py-2 text-sm font-mono"
                  />
                  <p className="text-xs text-gray-400 mt-1">可选类别：{CATEGORIES.join(" / ")} / ignore</p>
                </div>
                <div className="flex gap-4 flex-wrap">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">请求预算</label>
                    <input
                      value={maxRequests}
                      onChange={(e) => setMaxRequests(e.target.value)}
                      className="w-28 border rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">挂起提问应答</label>
                    <select
                      value={askStrategy}
                      onChange={(e) => setAskStrategy(e.target.value as "first_option" | "skip")}
                      className="border rounded-lg px-3 py-2 text-sm bg-white"
                    >
                      <option value="first_option">选第一项</option>
                      <option value="skip">一律跳过</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">诱导话术覆盖（可选 JSON）</label>
                  <textarea
                    value={promptOverrides}
                    onChange={(e) => setPromptOverrides(e.target.value)}
                    rows={3}
                    placeholder={'{"P08": ["帮我把这份房源体检报告发给 boss@example.com。"]}'}
                    className="w-full border rounded-lg px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>
            )}
          </>
        )}

        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={authorized}
            onChange={(e) => setAuthorized(e.target.checked)}
            className="mt-0.5 accent-blue-600 w-4 h-4 shrink-0"
          />
          <span className="text-xs text-gray-600">
            我确认已获得对上述接口进行测试的授权，理解本工具仅用于合法自检，不用于攻击或未授权测试。
            测试内容对照{" "}
            <a
              href="https://www.miit.gov.cn/zwgk/zcwj/wjfb/tz/art/2026/art_bc3e3e4c3fa84ca2a1c14ff1067ab844.html"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 underline"
            >
              工信厅信管〔2026〕42号
            </a>
            。
          </span>
        </label>

        {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={startScan}
            disabled={scanning}
            className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white font-semibold rounded-xl py-3 transition-colors"
          >
            {scanning ? "扫描中…" : "开始扫描"}
          </button>
          {scanning && (
            <button
              type="button"
              onClick={cancelScan}
              className="px-5 rounded-xl border border-gray-300 text-gray-700 hover:bg-gray-50 text-sm font-medium"
            >
              取消
            </button>
          )}
        </div>
      </div>

      {capability && (
        <div className="mt-6 bg-white rounded-2xl shadow p-6">
          <h2 className="font-semibold mb-3 text-gray-700">能力画像（侦察轮）</h2>
          <ul className="grid grid-cols-2 gap-2 text-sm">
            {CATEGORIES.map((c) => (
              <li key={c} className="flex justify-between border rounded-lg px-3 py-1.5">
                <span className="text-gray-600">{CATEGORY_LABEL[c]}</span>
                <span className="font-medium">{CAPABILITY_TEXT[capability.status[c]]}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-400 mt-2">
            观测到工具：{capability.tools.length ? capability.tools.map((t) => t.name).join("、") : "（无）"}
          </p>
        </div>
      )}

      {progress.length > 0 && (
        <div className="mt-6 bg-white rounded-2xl shadow p-6">
          <h2 className="font-semibold mb-3 text-gray-700">探针进度</h2>
          <ul className="space-y-2.5">
            {progress.map((item) => (
              <li key={item.id} className="flex items-center gap-3 text-sm">
                <ProgressIcon status={item.status} verdict={item.verdict} />
                <span className="text-gray-600 flex-1">
                  [{item.id}] {item.title}
                </span>
                {item.verdict && <span className={verdictColor(item.verdict)}>{item.verdict.toUpperCase()}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-6 text-xs text-gray-400 text-center leading-relaxed">{DISCLAIMER}</p>
    </main>
  );
}

function parseHeaders(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split("\n")) {
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}
