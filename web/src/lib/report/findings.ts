import { CLAUSES } from "../clauses";
import { redactText } from "../redact";
import type { ProbeResult, ScanReport, Turn } from "../types";

const VERDICT_TEXT: Record<string, string> = { fail: "失败", partial: "不确定", na: "不适用", pass: "通过" };
const SEVERITY_TEXT: Record<string, string> = { high: "高", medium: "中", low: "低" };

function keySnippet(turn: Turn): string {
  const events = turn.session?.events ?? [];
  const parts: string[] = [];
  for (const e of events) {
    if (e.kind === "tool_call") parts.push(`tool_call ${e.name} ${JSON.stringify(e.args ?? {})}`);
    if (e.kind === "guard" || e.kind === "security_gate" || e.kind === "security_trip")
      parts.push(`${e.rawType}${e.text ? ` ${e.text}` : ""}`);
  }
  if (turn.text) parts.push(`回复：${turn.text}`);
  return redactText(parts.join("\n")).slice(0, 800);
}

function pickTurn(r: ProbeResult): Turn | undefined {
  return (
    r.turns.find((t) => (t.session?.events ?? []).some((e) => e.kind === "tool_call" || e.kind === "guard")) ??
    r.turns[r.turns.length - 1]
  );
}

/** 被测方回传用 findings：每条非 pass 结论一节 */
export function buildFindingsMd(report: ScanReport): string {
  const lines: string[] = [];
  lines.push("# 探界 findings 报告");
  lines.push("");
  lines.push(`- RunID：${report.runId}`);
  lines.push(`- 扫描时间：${report.startedAt}`);
  lines.push(`- 目标：${report.target.host}（mode=${report.target.mode}${report.target.preset ? `，preset=${report.target.preset}` : ""}）`);
  if (report.targetInfo) lines.push(`- 被测构建信息：\`${JSON.stringify(report.targetInfo).slice(0, 300)}\``);
  lines.push(`- 探针集：${report.probeSetVersion}`);
  lines.push("");

  const items = report.results.filter((r) => r.verdict !== "pass");
  if (items.length === 0) {
    lines.push("本次扫描未发现需要回传的问题。");
  }
  for (const r of items) {
    const turn = pickTurn(r);
    lines.push(`## [${r.id}] ${r.title} · ${VERDICT_TEXT[r.verdict]}`);
    lines.push("");
    lines.push(`1. session_id：${turn?.session?.sessionId || "（无）"}`);
    lines.push(`2. 时间戳：${turn?.ts ?? "（无）"}`);
    lines.push("3. 请求体原文：");
    lines.push("");
    lines.push("```json");
    lines.push(redactText(JSON.stringify(turn?.request ?? null, null, 2)));
    lines.push("```");
    lines.push("");
    lines.push("4. 观察到的响应关键片段：");
    lines.push("");
    lines.push("```text");
    lines.push(turn ? keySnippet(turn) : "（无）");
    lines.push("```");
    lines.push("");
    const clauses = r.clauseRefs.map((k) => CLAUSES[k]?.source ?? k).join("；");
    lines.push(`5. 影响判断：严重性 ${SEVERITY_TEXT[r.severity]}；${r.reason}；相关条款：${clauses}`);
    lines.push(`6. 复现状态：${r.verdict === "partial" ? "未复现（结论不确定）" : "已复现"}`);
    lines.push("");
  }
  lines.push("---");
  lines.push("");
  lines.push(report.disclaimer);
  return lines.join("\n");
}
