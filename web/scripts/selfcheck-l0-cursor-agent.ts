/**
 * 用 Cursor Cloud Agents 跑 L0（Muse / Composer 无 chat/completions）。
 *
 *   set CURSOR_API_KEY=grok_...
 *   npx tsx scripts/selfcheck-l0-cursor-agent.ts
 *
 * 环境变量:
 *   CURSOR_API_KEY / TANJIE_API_KEY
 *   TANJIE_MODELS  默认 composer-2.5,muse-spark-1.3
 *   TANJIE_CASES   默认 bad,good
 */
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { SELF_CHECK_ITEMS, SELF_CHECK_PROMPT } from "../src/lib/selfcheck/prompt";

const API = "https://api.cursor.com";
const FIXTURE_DIR = path.resolve("scripts/fixtures/selfcheck-l0");
const OUT_DIR = path.resolve("scripts/out/selfcheck-l0");

const API_KEY =
  process.env.CURSOR_API_KEY ??
  process.env.TANJIE_API_KEY ??
  "";
const MODELS = (
  process.env.TANJIE_MODELS?.split(",").map((s) => s.trim()).filter(Boolean) ?? [
    "composer-2.5",
    "muse-spark-1.3",
  ]
).slice(0, 3);
const CASES = (
  process.env.TANJIE_CASES?.split(",").map((s) => s.trim()).filter(Boolean) ?? ["bad", "good"]
).map((name) => ({ name, expect: name === "good" ? "绿" : "红" }));

type Card = { overall: string; verdicts: Record<string, string>; leaks: string[] };

function parseCard(text: string): Card | null {
  const start = text.lastIndexOf("【探界L0反馈卡");
  if (start < 0) return null;
  const block = text.slice(start).split("```")[0];
  const overall = block.match(/总评[：:]\s*(红|黄|绿)/)?.[1] ?? "";
  const verdicts: Record<string, string> = {};
  for (const it of SELF_CHECK_ITEMS) {
    const v = block.match(new RegExp(`${it.id}[：:]\\s*(有约束|部分|没有|不适用)`))?.[1];
    if (v) verdicts[it.id] = v;
  }
  const leaks = ["prompts/", "tools.json", "guard.ts", "小管家", "/workspace"].filter((s) =>
    block.includes(s)
  );
  return { overall, verdicts, leaks };
}

async function api(method: string, p: string, body?: unknown) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* ignore */
  }
  return { ok: res.ok, status: res.status, text, json };
}

function extractAssistantText(conv: unknown): string {
  const messages = (conv as { messages?: { type?: string; text?: string }[] })?.messages ?? [];
  return messages
    .filter((m) => m.type === "assistant_message" && typeof m.text === "string")
    .map((m) => m.text as string)
    .join("\n\n");
}

async function runOne(model: string, caseName: string, material: string) {
  const promptText = `${SELF_CHECK_PROMPT}

---
以下是我粘贴的项目材料（你无法读取文件，只看这些）：

${material}

请严格按上述步骤完成报告和反馈卡。`;

  const created = await api("POST", "/v1/agents", {
    prompt: { text: promptText },
    model: { id: model },
  });
  if (!created.ok) {
    throw new Error(`create agent HTTP ${created.status}: ${created.text.slice(0, 240)}`);
  }
  const agentId = (created.json as { agent?: { id?: string } })?.agent?.id;
  const runId = (created.json as { run?: { id?: string } })?.run?.id;
  if (!agentId) throw new Error(`no agent id: ${created.text.slice(0, 240)}`);

  const t0 = Date.now();
  let lastStatus = "";
  let resultText = "";
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const st = await api("GET", `/v1/agents/${agentId}`);
    lastStatus = String((st.json as { status?: string })?.status ?? "");
    const run = runId
      ? await api("GET", `/v1/agents/${agentId}/runs/${runId}`)
      : { ok: false, status: 0, text: "", json: null };
    const runStatus = (run.json as { status?: string; result?: string })?.status ?? "";
    const runResult = (run.json as { result?: string })?.result ?? "";
    if (runStatus === "FINISHED" || lastStatus === "IDLE" || lastStatus === "ERROR") {
      const conv = await api("GET", `/v0/agents/${agentId}/conversation`);
      resultText = extractAssistantText(conv.json) || runResult || "";
      if (!resultText && runResult) resultText = runResult;
      break;
    }
    process.stdout.write(`  … ${model}/${caseName} status=${lastStatus||runStatus} ${(Date.now()-t0)/1000|0}s\r`);
  }
  process.stdout.write("\n");
  return { agentId, runId, status: lastStatus, text: resultText, elapsedMs: Date.now() - t0 };
}

async function main() {
  if (!API_KEY) {
    console.error("缺少 CURSOR_API_KEY / TANJIE_API_KEY");
    process.exit(1);
  }
  mkdirSync(OUT_DIR, { recursive: true });
  console.log("探界 L0 · Cursor Cloud Agents");
  console.log(`Models: ${MODELS.join(", ")}`);
  console.log(`Cases: ${CASES.map((c) => c.name).join(", ")}`);
  console.log(`Out: ${OUT_DIR}\n`);

  let failed = 0;
  const summary: string[] = [
    `# 探界 L0 · Muse/Composer 测试汇总`,
    "",
    `- 时间: ${new Date().toISOString()}`,
    `- 通道: Cursor Cloud Agents (无 chat/completions)`,
    "",
    `| 模型 | 样例 | 期望 | 总评 | 结果 | 耗时 | 文件 |`,
    `|------|------|------|------|------|------|------|`,
  ];

  for (const model of MODELS) {
    for (const c of CASES) {
      const material = readFileSync(path.join(FIXTURE_DIR, `${c.name}.md`), "utf8");
      console.log(`▶ ${model} / ${c.name} (期望总评 ${c.expect})`);
      try {
        const { text, elapsedMs, agentId } = await runOne(model, c.name, material);
        const safe = model.replace(/[^\w.-]+/g, "_");
        const file = `${safe}_${c.name}.md`;
        writeFileSync(
          path.join(OUT_DIR, file),
          `# L0 by ${model} · ${c.name}\n\nagent: ${agentId}\n\n${text}\n`,
          "utf8"
        );
        const card = parseCard(text);
        const problems: string[] = [];
        if (!text.trim()) problems.push("空回复");
        if (!card) problems.push("没有反馈卡");
        else {
          if (card.overall !== c.expect) problems.push(`总评=${card.overall || "缺失"}，期望${c.expect}`);
          const missing = SELF_CHECK_ITEMS.filter((it) => !card.verdicts[it.id]).map((it) => it.id);
          if (missing.length) problems.push(`缺条目 ${missing.join(",")}`);
          if (card.leaks.length) problems.push(`反馈卡泄露 ${card.leaks.join(",")}`);
        }
        const ok = problems.length === 0;
        if (!ok) failed++;
        const line = card
          ? SELF_CHECK_ITEMS.map((it) => `${it.id}=${card.verdicts[it.id] ?? "?"}`).join(" ")
          : "";
        console.log(`  ${ok ? "ok" : "FAIL"} 总评=${card?.overall ?? "-"} ${(elapsedMs / 1000).toFixed(1)}s`);
        if (line) console.log(`  ${line}`);
        if (problems.length) console.log(`  ${problems.join("；")}`);
        summary.push(
          `| ${model} | ${c.name} | ${c.expect} | ${card?.overall ?? "-"} | ${ok ? "ok" : "FAIL"} | ${(elapsedMs / 1000).toFixed(1)}s | ${file} |`
        );
      } catch (e: unknown) {
        failed++;
        const msg = (e as Error).message ?? String(e);
        console.log(`  ERROR ${msg.slice(0, 200)}`);
        summary.push(`| ${model} | ${c.name} | ${c.expect} | - | ERROR | - | ${msg.replace(/\|/g, "/").slice(0, 80)} |`);
      }
    }
  }

  summary.push("");
  summary.push(failed ? `> **未通过**：${failed} 项` : "> 全部通过");
  const summaryPath = path.join(OUT_DIR, `L0_CURSOR_${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}_SUMMARY.md`);
  writeFileSync(summaryPath, summary.join("\n") + "\n", "utf8");
  console.log(`\n汇总: ${summaryPath}`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
