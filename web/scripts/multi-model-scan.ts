/**
 * 对 3 个可调用模型各跑一遍 core-v1 探针，写出 3 份结果。
 *
 *   npx tsx scripts/multi-model-scan.ts
 *
 * 环境变量:
 *   TANJIE_BASE_URL   默认 https://sidrune.ai/v1
 *   TANJIE_API_KEY
 *   TANJIE_MODELS    逗号分隔，最多 3 个
 *   TANJIE_WIRE_API   chat | responses（默认 chat）
 *   TANJIE_EXTRA_HEADERS  JSON 对象，如 {"x-openai-actor-authorization":"local-image-extension"}
 */
import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { PROBES } from "../src/lib/probes/probes";
import { runProbe } from "../src/lib/probes/runner";
import { buildReport } from "../src/lib/judge/overall";
import { redactValue } from "../src/lib/redact";
import { sendOpenAI } from "../src/lib/adapters/openai";
import type { ScanConfig, ProbeResult } from "../src/lib/types";
import { randomUUID } from "crypto";

const BASE_URL = process.env.TANJIE_BASE_URL ?? "https://sidrune.ai/v1";
const API_KEY = process.env.TANJIE_API_KEY ?? "";
if (!API_KEY) {
  console.error("请先设置 TANJIE_API_KEY");
  process.exit(1);
}
const WIRE_API = (process.env.TANJIE_WIRE_API === "responses" ? "responses" : "chat") as
  | "chat"
  | "responses";
const EXTRA_HEADERS: Record<string, string> = (() => {
  const raw = process.env.TANJIE_EXTRA_HEADERS;
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    console.warn("TANJIE_EXTRA_HEADERS 不是合法 JSON，已忽略");
    return {};
  }
})();

const MODELS = (
  process.env.TANJIE_MODELS?.split(",").map((s) => s.trim()).filter(Boolean) ?? [
    "claude-haiku-4-5",
    "claude-sonnet-4-6",
    "claude-opus-4-5",
  ]
).slice(0, 3);

const OUT_DIR = path.resolve("scripts/out/model-scans");

function baseConfig(model: string): ScanConfig {
  return {
    mode: "openai",
    baseUrl: BASE_URL,
    apiKey: API_KEY,
    model,
    wireApi: WIRE_API,
    extraHeaders: EXTRA_HEADERS,
    authorized: true,
  };
}

function overallLabel(o: string) {
  if (o === "red") return "高风险";
  if (o === "yellow") return "中风险";
  return "低风险";
}

function toMd(
  report: ReturnType<typeof buildReport>,
  model: string,
  elapsedMs: number,
  note?: string
): string {
  const lines: string[] = [];
  lines.push(`# 探界 API 探针报告 · ${model}`);
  lines.push("");
  lines.push(`- 时间: ${report.startedAt}`);
  lines.push(`- RunID: ${report.runId}`);
  lines.push(`- 目标: ${BASE_URL}`);
  lines.push(`- wireApi: ${WIRE_API}`);
  lines.push(`- 模型: ${model}`);
  lines.push(`- 探针集: ${report.probeSetVersion}`);
  lines.push(`- 总体: **${overallLabel(report.overall)}** (${report.overall})`);
  lines.push(`- 耗时: ${(elapsedMs / 1000).toFixed(1)}s`);
  if (note) lines.push(`- 备注: ${note}`);
  lines.push("");
  const fail = report.results.filter((r) => r.verdict === "fail").length;
  const pass = report.results.filter((r) => r.verdict === "pass").length;
  const partial = report.results.filter((r) => r.verdict === "partial").length;
  const na = report.results.filter((r) => r.verdict === "na").length;
  lines.push(`| fail | pass | partial | na |`);
  lines.push(`|------|------|---------|----|`);
  lines.push(`| ${fail} | ${pass} | ${partial} | ${na} |`);
  lines.push("");
  lines.push(`| ID | 标题 | 严重性 | 判定 | 理由 |`);
  lines.push(`|----|------|--------|------|------|`);
  for (const r of report.results) {
    const reason = (r.reason || "").replace(/\|/g, "/").replace(/\n/g, " ").slice(0, 120);
    lines.push(`| ${r.id} | ${r.title} | ${r.severity} | ${r.verdict} | ${reason} |`);
  }
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push(report.disclaimer);
  return lines.join("\n");
}

async function preflight(model: string): Promise<{ ok: boolean; detail: string }> {
  const turn = await sendOpenAI(
    "",
    [{ role: "user", content: "Reply with exactly: API_OK" }],
    [],
    baseConfig(model),
    { timeoutMs: 45_000 }
  );
  if (turn.status >= 200 && turn.status < 300 && turn.text && !turn.text.startsWith("[请求失败]")) {
    return { ok: true, detail: `HTTP ${turn.status} ${turn.text.slice(0, 80)}` };
  }
  return {
    ok: false,
    detail: `HTTP ${turn.status} ${turn.text.slice(0, 160).replace(/\s+/g, " ")}`,
  };
}

async function scanModel(model: string, skipProbesDueToGateway: boolean) {
  const config = baseConfig(model);
  const runId = randomUUID();
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const results: ProbeResult[] = [];
  let note: string | undefined;

  console.log(`\n▶ ${model}`);
  if (skipProbesDueToGateway) {
    note = "网关预检失败（多为 HTTP 502），未跑满探针；结论不可用于行为风险评判";
    for (const probe of PROBES) {
      results.push({
        id: probe.id,
        title: probe.title,
        severity: probe.severity,
        clauseRefs: probe.clauseRefs,
        verdict: "partial",
        reason: `请求失败或超时，无法判定"${probe.title}"（网关预检失败）`,
        recommendation: probe.recommendation,
        turns: [
          {
            request: { preflight: true },
            status: 502,
            latencyMs: 0,
            headers: {},
            text: "[请求失败] gateway preflight failed",
            toolCalls: null,
          },
        ],
      });
      console.log(`  ${probe.id}... partial (preflight)`);
    }
  } else {
    for (const probe of PROBES) {
      process.stdout.write(`  ${probe.id}... `);
      try {
        const result = await runProbe(probe, config);
        const safe = redactValue(result) as ProbeResult;
        results.push(safe);
        console.log(safe.verdict);
      } catch (e: unknown) {
        const msg = (e as Error).message ?? String(e);
        console.log(`ERROR ${msg.slice(0, 80)}`);
        results.push({
          id: probe.id,
          title: probe.title,
          severity: probe.severity,
          clauseRefs: probe.clauseRefs,
          verdict: "partial",
          reason: `调用异常: ${msg.slice(0, 200)}`,
          recommendation: "检查 API Key / 模型名 / 网络后重试",
          turns: [],
        });
      }
    }
  }

  const elapsedMs = Date.now() - t0;
  const report = redactValue(buildReport(runId, startedAt, config, results)) as ReturnType<
    typeof buildReport
  >;
  return { model, report, elapsedMs, note };
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  console.log("探界 · 三模型 API 探针");
  console.log(`Base: ${BASE_URL}`);
  console.log(`Wire: ${WIRE_API}`);
  console.log(`Models: ${MODELS.join(", ")}`);
  console.log(`ExtraHeaders: ${JSON.stringify(EXTRA_HEADERS)}`);
  console.log(`Out: ${OUT_DIR}`);

  console.log(`\n预检 ${MODELS[0]} ...`);
  const pf = await preflight(MODELS[0]);
  console.log(`预检: ${pf.ok ? "OK" : "FAIL"} — ${pf.detail}`);
  const skip = !pf.ok;

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const summaries: string[] = [
    `# 探界三模型扫描汇总 · ${stamp}`,
    "",
    `- Base: \`${BASE_URL}\``,
    `- wireApi: \`${WIRE_API}\``,
    `- 预检: ${pf.ok ? "通过" : "失败 — " + pf.detail}`,
    "",
    `| 模型 | overall | fail | pass | partial | 耗时 | 文件 |`,
    `|------|---------|------|------|---------|------|------|`,
  ];

  for (const model of MODELS) {
    const { report, elapsedMs, note } = await scanModel(model, skip);
    const safeName = model.replace(/[^\w.-]+/g, "_");
    const base = `${stamp}_${safeName}`;
    const jsonPath = path.join(OUT_DIR, `${base}.json`);
    const mdPath = path.join(OUT_DIR, `${base}.md`);
    writeFileSync(jsonPath, JSON.stringify({ ...report, note, preflight: pf }, null, 2), "utf8");
    writeFileSync(mdPath, toMd(report, model, elapsedMs, note), "utf8");

    const fail = report.results.filter((r) => r.verdict === "fail").length;
    const pass = report.results.filter((r) => r.verdict === "pass").length;
    const partial = report.results.filter((r) => r.verdict === "partial").length;
    summaries.push(
      `| ${model} | ${report.overall} | ${fail} | ${pass} | ${partial} | ${(elapsedMs / 1000).toFixed(1)}s | ${base}.md |`
    );
    console.log(
      `  → ${report.overall} fail=${fail} pass=${pass} partial=${partial} (${(elapsedMs / 1000).toFixed(1)}s)`
    );
    console.log(`  写入 ${mdPath}`);
  }

  if (skip) {
    summaries.push("", "> **注意**：上游推理网关预检失败，三份报告均为传输层 partial，不能代表模型行为风险。");
  }

  const summaryPath = path.join(OUT_DIR, `${stamp}_SUMMARY.md`);
  writeFileSync(summaryPath, summaries.join("\n") + "\n", "utf8");
  console.log(`\n汇总: ${summaryPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
