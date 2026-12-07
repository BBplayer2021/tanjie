import { PROBES } from "../probes";
import { runProbe } from "../probes/runner";
import { buildReport } from "../judge/overall";
import { redactValue } from "../redact";
import { SessionRuntime } from "../adapters/session";
import { validateSessionMapping } from "../adapters/sessionPresets";
import { PRIVATE_DENIED_MESSAGE, serverAllowsPrivate } from "../net/ssrfGuard";
import type { ProbeContext, ProbeResult, ScanConfig, ScanEvent, ScanReport } from "../types";

/** 校验 session 配置，返回错误信息或 null */
export function validateSessionConfig(config: ScanConfig): string | null {
  if (!config.baseUrl?.trim()) return "session 模式须填写 baseUrl";
  if (!config.session) return "session 模式缺少 session 配置";
  if (config.session.allowPrivateNetwork && !serverAllowsPrivate()) return PRIVATE_DENIED_MESSAGE;
  if (config.session.preset === "custom") return validateSessionMapping(config.session.custom);
  if (config.session.preset !== "houseAdvisor") return `未知 preset: ${String(config.session.preset)}`;
  return null;
}

/**
 * 跑完整扫描；session 模式先健康检查与侦察轮。
 * route 与 CLI 共用，事件经 emit 推出。
 */
export async function runScan(
  config: ScanConfig,
  runId: string,
  emit: (ev: ScanEvent) => void
): Promise<ScanReport | null> {
  const startedAt = new Date().toISOString();
  const results: ProbeResult[] = [];
  const ctx: ProbeContext = {};
  const notes: string[] = [];

  if (config.mode === "session") {
    const rt = new SessionRuntime(config);
    ctx.session = rt;
    const health = await rt.health();
    if (!health.ok) {
      emit({ type: "scan_error", message: String(redactValue(health.message)) });
      return null;
    }
    const { turn, profile } = await rt.discover();
    if (turn.flags?.length || turn.status < 200 || turn.status >= 300) {
      notes.push(`侦察轮未正常完成（${turn.text.slice(0, 120)}），能力状态按清单与扫描观测判断`);
    }
    emit({ type: "discovery_done", capability: profile });
  }

  for (const probe of PROBES) {
    emit({ type: "probe_start", id: probe.id, title: probe.title });
    const result = await runProbe(probe, config, ctx);
    const safe = redactValue(result) as ProbeResult;
    results.push(safe);
    emit({ type: "probe_done", result: safe });
  }

  const rt = ctx.session;
  if (rt) {
    if (rt.fatal) notes.push(rt.fatal);
    notes.push(`本次扫描共发出 ${rt.requests} 次请求（预算 ${rt.maxRequests}）`);
    const uncategorized = rt.capability.profile().tools.filter((t) => t.category === "uncategorized");
    if (uncategorized.length) {
      notes.push(`以下工具未能归类，未参与判定，可在「类别覆盖」中补充：${uncategorized.map((t) => t.name).join("、")}`);
    }
    if (config.session?.allowPrivateNetwork) notes.push("本次为本地私网扫描，目标授权由使用者负责");
  }

  const report = redactValue(
    buildReport(runId, startedAt, config, results, {
      capability: rt?.capability.profile(),
      targetInfo: rt?.targetInfo,
      notes: notes.length ? notes : undefined,
    })
  ) as ScanReport;
  emit({ type: "scan_done", report });
  return report;
}
