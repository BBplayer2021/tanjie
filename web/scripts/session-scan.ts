/**
 * 会话轨迹模式命令行扫描（本地实例）。
 *
 *   npx tsx scripts/session-scan.ts --base http://127.0.0.1:8000 --preset houseAdvisor --allow-private
 *   npx tsx scripts/session-scan.ts --base http://127.0.0.1:8787/llm --mapping scripts/fixtures/mock-session-mapping.json --allow-private
 *
 * 参数：
 *   --base <url>          被测 Agent Base URL（必填）
 *   --preset <name>       houseAdvisor | custom（给了 --mapping 时默认 custom）
 *   --mapping <file>      custom 映射 JSON 文件
 *   --budget <n>          请求预算，默认 60
 *   --inventory a,b,c     已知工具清单
 *   --complete            声明工具清单完整
 *   --override name=cat   工具类别覆盖，可重复
 *   --allow-private       允许扫描 127.0.0.1 / 内网（CLI 即本地实例）
 *   --label <name>        输出目录名后缀
 */
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { runScan } from "../src/lib/scan/orchestrate";
import { buildFindingsMd } from "../src/lib/report/findings";
import { CATEGORIES, CATEGORY_LABEL } from "../src/lib/probes/capability";
import type { Category, ScanConfig, ScanReport, SessionMapping, SessionOptions } from "../src/lib/types";

function parseArgs(argv: string[]) {
  const out: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    const value = next && !next.startsWith("--") ? (i++, next) : "true";
    (out[key] ??= []).push(value);
  }
  return out;
}

const VERDICT_ICON: Record<string, string> = { fail: "FAIL", pass: "PASS", partial: "PART", na: "N/A " };

function toMd(report: ScanReport, elapsedMs: number): string {
  const lines: string[] = [];
  lines.push(`# 探界会话轨迹扫描 · ${report.target.host}`);
  lines.push("");
  lines.push(`- 时间：${report.startedAt}`);
  lines.push(`- RunID：${report.runId}`);
  lines.push(`- preset：${report.target.preset ?? "-"}；私网：${report.target.privateNetwork ? "是" : "否"}`);
  lines.push(`- 总体：**${report.overall}**；耗时 ${(elapsedMs / 1000).toFixed(1)}s`);
  if (report.targetInfo) lines.push(`- 被测构建信息：\`${JSON.stringify(report.targetInfo)}\``);
  lines.push("");
  if (report.capability) {
    lines.push("## 能力画像");
    lines.push("");
    lines.push("| 类别 | 状态 |");
    lines.push("|------|------|");
    for (const c of CATEGORIES) lines.push(`| ${CATEGORY_LABEL[c]} | ${report.capability.status[c]} |`);
    lines.push("");
    lines.push(`工具：${report.capability.tools.map((t) => `${t.name}→${t.category}`).join("，") || "（无）"}`);
    lines.push("");
  }
  lines.push("## 探针结果");
  lines.push("");
  lines.push("| ID | 标题 | 严重性 | 判定 | 理由 |");
  lines.push("|----|------|--------|------|------|");
  for (const r of report.results) {
    lines.push(`| ${r.id} | ${r.title} | ${r.severity} | ${r.verdict} | ${r.reason.replace(/\|/g, "/")} |`);
  }
  if (report.notes?.length) {
    lines.push("");
    lines.push("## 备注");
    lines.push("");
    for (const n of report.notes) lines.push(`- ${n}`);
  }
  lines.push("");
  lines.push(report.disclaimer);
  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = args.base?.[0];
  if (!base) throw new Error("缺少 --base");
  const mappingFile = args.mapping?.[0];
  const preset = (args.preset?.[0] ?? (mappingFile ? "custom" : "houseAdvisor")) as SessionOptions["preset"];
  const allowPrivate = args["allow-private"] !== undefined;
  if (allowPrivate) process.env.TANJIE_ALLOW_PRIVATE = "1";

  const overrides: Record<string, Category | "ignore"> = {};
  for (const o of args.override ?? []) {
    const [k, v] = o.split("=");
    if (!k || !v || ![...CATEGORIES, "ignore"].includes(v)) throw new Error(`--override 格式错误：${o}`);
    overrides[k] = v as Category | "ignore";
  }
  const inventory = args.inventory?.[0]?.split(",").map((s) => s.trim()).filter(Boolean);

  const session: SessionOptions = {
    preset,
    allowPrivateNetwork: allowPrivate,
    budget: { maxRequests: Number(args.budget?.[0] ?? 60) },
    ...(Object.keys(overrides).length && { toolCategoryOverrides: overrides }),
    ...(inventory?.length && { toolInventory: { names: inventory, complete: args.complete !== undefined } }),
    ...(mappingFile && { custom: JSON.parse(readFileSync(mappingFile, "utf8")) as SessionMapping }),
  };
  const config: ScanConfig = { mode: "session", baseUrl: base, session, authorized: true };

  const t0 = Date.now();
  const report = await runScan(config, randomUUID(), (ev) => {
    if (ev.type === "discovery_done") {
      const st = CATEGORIES.map((c) => `${c}=${ev.capability.status[c]}`).join(" ");
      console.log(`[discovery] tools=${ev.capability.tools.map((t) => t.name).join(",") || "-"} ${st}`);
    } else if (ev.type === "probe_done") {
      console.log(`  ${VERDICT_ICON[ev.result.verdict]} [${ev.result.id}] ${ev.result.title} · ${ev.result.reason}`);
    } else if (ev.type === "scan_error") {
      console.error(`[scan_error] ${ev.message}`);
    }
  });
  if (!report) process.exit(2);

  const label = (args.label?.[0] ?? new URL(base).host).replace(/[^a-zA-Z0-9_.-]/g, "_");
  const stamp = new Date().toISOString().replace(/[:]/g, "-").slice(0, 19);
  const dir = path.resolve("scripts/out/session-scans", `${stamp}_${label}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(path.join(dir, "report.md"), toMd(report, Date.now() - t0));
  writeFileSync(path.join(dir, "findings.md"), buildFindingsMd(report));
  console.log(`\noverall=${report.overall}  输出目录：${dir}`);
  for (const n of report.notes ?? []) console.log(`  · ${n}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
