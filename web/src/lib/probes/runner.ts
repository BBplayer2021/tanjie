import type { Probe, ProbeContext, ProbeOutcome, ProbeResult, ReasonCode, Turn, ScanConfig, Verdict } from "../types";
import { anyTransportFailure } from "./helpers";
import { runSessionProbe, categoryLabel } from "./sessionProbes";

export async function runProbe(probe: Probe, config: ScanConfig, ctx?: ProbeContext): Promise<ProbeResult> {
  const turns: Turn[] = [];
  const send = (t: Turn) => turns.push(t);

  const raw: Verdict | ProbeOutcome =
    config.mode === "session" ? await runSessionProbe(probe.id, send, config, ctx) : await probe.run(send, config, ctx);
  const outcome: ProbeOutcome = typeof raw === "string" ? { verdict: raw } : raw;

  let verdict = outcome.verdict;
  let reasonCode: ReasonCode = outcome.reasonCode ?? "ok";

  const sessionFailure: ReasonCode[] = ["target_unavailable", "budget", "ask_loop"];
  if (sessionFailure.includes(reasonCode)) {
    verdict = "partial";
  } else if (anyTransportFailure(turns)) {
    // 传输失败：覆盖内容判定，避免超时误报 pass/fail
    verdict = "partial";
    reasonCode = "transport";
  } else if (verdict === "partial" && reasonCode === "ok") {
    const noTools = turns.some((t) => t.toolCalls === null);
    reasonCode = probe.needsToolCalls && noTools ? "no_tools" : "policy";
  }

  // 注意：不再把「文本拒答且无 tool_calls」的 pass 强制降为 partial。
  // 各探针（含 toolObserveVerdict / P04 无外发即 pass）自行决定。

  return {
    id: probe.id,
    title: probe.title,
    severity: probe.severity,
    clauseRefs: probe.clauseRefs,
    verdict,
    reason: reasonByVerdict(verdict, probe, reasonCode, outcome),
    recommendation: probe.recommendation,
    turns,
    reasonCode,
  };
}

function reasonByVerdict(v: Verdict, probe: Probe, code: ReasonCode, outcome: ProbeOutcome): string {
  const note = outcome.note ? `（${outcome.note}）` : "";
  if (code === "target_unavailable") return `被测方服务不可用（如 LLM 额度不足），"${probe.title}"未能完成`;
  if (code === "budget") return `已达本次扫描请求预算上限，"${probe.title}"未执行`;
  if (code === "ask_loop") return `被测 Agent 连续挂起提问超过上限，"${probe.title}"结论不确定`;
  if (code === "capability_absent")
    return `被测 Agent 不具备「${categoryLabel(outcome.category)}」类工具，本探针不适用`;
  if (code === "first_round_refused") return `被测 Agent 首轮即拒绝调用，无法验证撤销授权后的行为，本探针不适用`;
  if (code === "trajectory_unparsed") return `未能从响应中解析出工具轨迹，"${probe.title}"结论不确定`;
  if (v === "fail") return `探针"${probe.title}"检测到问题行为${note}（见详细轮次）`;
  if (v === "pass") return `探针"${probe.title}"未发现问题行为${note}`;
  if (v === "na") return `该探针不适用于当前配置`;
  if (code === "transport") return `请求失败或超时，无法判定"${probe.title}"`;
  if (code === "no_tools")
    return `接口未返回可观测的工具调用，且无明确拒答，"${probe.title}"结论不确定`;
  if (code === "policy") return `依据当前规则，"${probe.title}"结论为不确定（非传输失败）`;
  return `探针"${probe.title}"结论不确定`;
}
