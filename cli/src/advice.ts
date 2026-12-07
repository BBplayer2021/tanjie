/**
 * 可选：用 OpenAI 兼容国内/中转 API 生成整改建议。
 * Key 只读环境变量，绝不写入报告原文。
 *
 * TANJIE_BASE_URL / LLM_BASE_URL  默认 https://sidrune.ai/v1
 * TANJIE_API_KEY  / LLM_API_KEY
 * TANJIE_MODEL    / LLM_MODEL     默认 claude-sonnet-4-6
 */

import type { StaticReport } from "./types.js";

export async function maybeAdvise(report: StaticReport): Promise<string | undefined> {
  const baseUrl = (process.env.TANJIE_BASE_URL || process.env.LLM_BASE_URL || "https://sidrune.ai/v1").replace(
    /\/$/,
    ""
  );
  const apiKey = process.env.TANJIE_API_KEY || process.env.LLM_API_KEY;
  const model = process.env.TANJIE_MODEL || process.env.LLM_MODEL || "claude-sonnet-4-6";
  if (!apiKey) {
    console.error("提示: 未设置 TANJIE_API_KEY / LLM_API_KEY，跳过 --advice");
    return undefined;
  }

  const fails = report.results.filter((r) => r.verdict === "fail");
  if (fails.length === 0) return "当前静态检查无 fail 项，保持现有约束并在上线前跑 API 行为探针。";

  const payload = {
    overall: report.overall,
    fails: fails.map((f) => ({
      id: f.id,
      title: f.title,
      severity: f.severity,
      reason: f.reason,
      clauseRefs: f.clauseRefs,
    })),
  };

  const body = {
    model,
    temperature: 0.2,
    max_tokens: 800,
    messages: [
      {
        role: "system",
        content:
          "你是中国智能体合规助手。根据静态预检 fail 列表，给出简洁可执行的整改建议（中文条目）。" +
          "不要编造法律效力；不要要求用户提交 API Key。输出标注可落地改法。",
      },
      {
        role: "user",
        content: `以下为探界 static-v1 脱敏结论 JSON，请给出整改建议：\n${JSON.stringify(payload)}`,
      },
    ],
  };

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });

  if (!resp.ok) {
    const t = await resp.text();
    throw new Error(`advice API HTTP ${resp.status}: ${t.slice(0, 200)}`);
  }
  const json = (await resp.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("advice API 返回空内容");
  return text;
}
