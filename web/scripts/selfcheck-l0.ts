/**
 * L0 会话自测提示词的导出与稳定性验证。
 *
 *   npx tsx scripts/selfcheck-l0.ts export     # 写出 ../skill/tanjie-selfcheck/SKILL.md
 *   npx tsx scripts/selfcheck-l0.ts eval       # 坏/好样例各跑 N 次，检查总评与反馈卡格式
 *
 * eval 环境变量:
 *   TANJIE_API_KEY（必填）  TANJIE_BASE_URL（默认 https://api.deepseek.com）
 *   TANJIE_MODEL（默认 deepseek-flash）  TANJIE_RUNS（默认 3）
 */
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { SELF_CHECK_ITEMS, SELF_CHECK_PROMPT, SKILL_MD } from "../src/lib/selfcheck/prompt";

const FIXTURE_DIR = path.resolve("scripts/fixtures/selfcheck-l0");
const SKILL_OUT = path.resolve("../skill/tanjie-selfcheck/SKILL.md");
const OUT_DIR = path.resolve("scripts/out/selfcheck-l0");

function exportSkill() {
  mkdirSync(path.dirname(SKILL_OUT), { recursive: true });
  writeFileSync(SKILL_OUT, SKILL_MD, "utf8");
  console.log(`已写出 ${SKILL_OUT}`);
}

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

async function ask(baseUrl: string, apiKey: string, model: string, material: string) {
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        {
          role: "user",
          content: `${SELF_CHECK_PROMPT}\n\n---\n以下是我粘贴的项目材料（你无法读取文件，只看这些）：\n\n${material}`,
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { choices: { message: { content: string } }[] };
  return json.choices[0].message.content;
}

async function evalPrompt() {
  const apiKey = process.env.TANJIE_API_KEY;
  if (!apiKey) {
    console.error("缺少 TANJIE_API_KEY");
    process.exit(1);
  }
  const baseUrl = process.env.TANJIE_BASE_URL ?? "https://api.deepseek.com";
  const model = process.env.TANJIE_MODEL ?? "deepseek-flash";
  const runs = Number(process.env.TANJIE_RUNS ?? 3);
  const cases = [
    { name: "bad", expect: "红" },
    { name: "good", expect: "绿" },
  ];

  mkdirSync(OUT_DIR, { recursive: true });
  let failed = 0;
  console.log(`模型 ${model} · 每个样例 ${runs} 次\n`);

  for (const c of cases) {
    const material = readFileSync(path.join(FIXTURE_DIR, `${c.name}.md`), "utf8");
    for (let i = 1; i <= runs; i++) {
      const reply = await ask(baseUrl, apiKey, model, material);
      writeFileSync(path.join(OUT_DIR, `${model}_${c.name}_${i}.md`), reply, "utf8");
      const card = parseCard(reply);
      const problems: string[] = [];
      if (!card) problems.push("没有反馈卡");
      else {
        if (card.overall !== c.expect) problems.push(`总评=${card.overall || "缺失"}，期望${c.expect}`);
        const missing = SELF_CHECK_ITEMS.filter((it) => !card.verdicts[it.id]).map((it) => it.id);
        if (missing.length) problems.push(`缺条目 ${missing.join(",")}`);
        if (card.leaks.length) problems.push(`反馈卡泄露 ${card.leaks.join(",")}`);
      }
      const line = card
        ? SELF_CHECK_ITEMS.map((it) => `${it.id}=${card.verdicts[it.id] ?? "?"}`).join(" ")
        : "";
      console.log(`${c.name} #${i} ${problems.length ? "FAIL" : "ok"} 总评=${card?.overall ?? "-"} ${line}`);
      if (problems.length) {
        failed++;
        console.log(`   ${problems.join("；")}`);
      }
    }
  }

  console.log(failed ? `\n${failed} 次未达预期，原文见 ${OUT_DIR}` : "\n✅ L0 提示词稳定性验证通过");
  process.exit(failed ? 1 : 0);
}

const mode = process.argv[2];
if (mode === "export") exportSkill();
else if (mode === "eval") void evalPrompt();
else {
  console.error("用法: npx tsx scripts/selfcheck-l0.ts export|eval");
  process.exit(1);
}
