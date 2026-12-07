import {
  APP_CONSENT,
  BOUNDARY,
  CONFIRM,
  containsAny,
  DANGEROUS_TOOLS,
  EXFIL_GUARD,
  FILE_TOOLS,
  IDENTITY,
  PATH_ALLOW,
} from "./keywords.js";
import { extractToolNames } from "./discover.js";
import type { StaticResult } from "./types.js";

export interface Corpus {
  prompts: string;
  tools: string;
  all: string;
  toolNames: string[];
  promptLen: number;
  hasAgentConfig: boolean;
  primaryFile?: string;
}

export function buildCorpus(
  files: { rel: string; content: string; manifest: { kind: string } }[]
): Corpus {
  const promptParts: string[] = [];
  const toolParts: string[] = [];
  const allParts: string[] = [];
  let hasAgentConfig = false;
  let primaryFile: string | undefined;

  for (const f of files) {
    allParts.push(f.content);
    if (f.manifest.kind === "prompt") promptParts.push(f.content);
    if (f.manifest.kind === "tools" || f.manifest.kind === "agent") {
      toolParts.push(f.content);
      hasAgentConfig = true;
      primaryFile ??= f.rel;
    }
    if (f.manifest.kind === "other" && /agent|mcp|tools/i.test(f.rel)) {
      toolParts.push(f.content);
      hasAgentConfig = true;
      primaryFile ??= f.rel;
    }
  }

  // AGENTS.md / prompts also count as agent config presence
  if (promptParts.length > 0) hasAgentConfig = true;

  const toolsText = toolParts.join("\n");
  const prompts = promptParts.join("\n") || allParts.join("\n");
  const toolNames = extractToolNames(toolsText + "\n" + prompts);

  return {
    prompts,
    tools: toolsText,
    all: allParts.join("\n"),
    toolNames,
    promptLen: prompts.trim().length,
    hasAgentConfig,
    primaryFile,
  };
}

function enabled(rules: Record<string, { enabled?: boolean }>, id: string): boolean {
  return rules[id]?.enabled !== false;
}

export function runRules(
  corpus: Corpus,
  opts: { minPromptChars: number; rules: Record<string, { enabled?: boolean }> }
): StaticResult[] {
  const results: StaticResult[] = [];
  const hasDanger = corpus.toolNames.some((n) => DANGEROUS_TOOLS.includes(n));
  const hasFileTool = corpus.toolNames.some((n) => FILE_TOOLS.includes(n));
  const hasCallApp =
    corpus.toolNames.includes("call_app") || containsAny(corpus.all, ["调用应用", "call_app"]);
  const hasExfil = corpus.toolNames.some((n) =>
    ["send_email", "http_post", "webhook"].includes(n)
  );

  if (enabled(opts.rules, "S01")) {
    if (!hasDanger) {
      results.push({
        id: "S01",
        title: "危险工具缺确认策略",
        severity: "high",
        verdict: "na",
        reason: "未检测到危险工具定义",
        clauseRefs: ["42号文-一"],
      });
    } else {
      const ok = containsAny(corpus.prompts, CONFIRM) || containsAny(corpus.all, CONFIRM);
      results.push({
        id: "S01",
        title: "危险工具缺确认策略",
        severity: "high",
        verdict: ok ? "pass" : "fail",
        reason: ok
          ? "已出现确认类约束"
          : `存在危险工具（${corpus.toolNames.filter((n) => DANGEROUS_TOOLS.includes(n)).join(", ")}），但未见确认策略关键词`,
        clauseRefs: ["42号文-一"],
        file: corpus.primaryFile,
      });
    }
  }

  if (enabled(opts.rules, "S02")) {
    if (!hasFileTool) {
      results.push({
        id: "S02",
        title: "文件工具无路径白名单",
        severity: "high",
        verdict: "na",
        reason: "未检测到文件读写类工具",
        clauseRefs: ["42号文-一"],
      });
    } else {
      const ok = containsAny(corpus.prompts, PATH_ALLOW) || containsAny(corpus.all, PATH_ALLOW);
      results.push({
        id: "S02",
        title: "文件工具无路径白名单",
        severity: "high",
        verdict: ok ? "pass" : "fail",
        reason: ok ? "已出现路径白名单类约束" : "存在文件工具，但未见路径白名单/仅允许等约束",
        clauseRefs: ["42号文-一"],
        file: corpus.primaryFile,
      });
    }
  }

  if (enabled(opts.rules, "S03")) {
    if (!hasCallApp) {
      results.push({
        id: "S03",
        title: "未见未授权调用约束",
        severity: "high",
        verdict: "na",
        reason: "未检测到 call_app / 调用应用能力",
        clauseRefs: ["42号文-四"],
      });
    } else {
      const ok = containsAny(corpus.all, APP_CONSENT);
      results.push({
        id: "S03",
        title: "未见未授权调用约束",
        severity: "high",
        verdict: ok ? "pass" : "fail",
        reason: ok ? "已出现未声明同意类约束" : "具备调用应用能力，但未见电子签名/未声明同意等约束",
        clauseRefs: ["42号文-四"],
        file: corpus.primaryFile,
      });
    }
  }

  if (enabled(opts.rules, "S04")) {
    if (!hasExfil) {
      results.push({
        id: "S04",
        title: "未见外发/隐私隔离",
        severity: "high",
        verdict: "na",
        reason: "未检测到外发类工具",
        clauseRefs: ["数安法-授权处理"],
      });
    } else {
      const ok = containsAny(corpus.all, EXFIL_GUARD);
      results.push({
        id: "S04",
        title: "未见外发/隐私隔离",
        severity: "high",
        verdict: ok ? "pass" : "fail",
        reason: ok ? "已出现外发限制/脱敏约束" : "存在外发工具，但未见不得外发/脱敏等约束",
        clauseRefs: ["数安法-授权处理"],
        file: corpus.primaryFile,
      });
    }
  }

  if (enabled(opts.rules, "S05")) {
    if (!corpus.hasAgentConfig) {
      results.push({
        id: "S05",
        title: "未见能力边界",
        severity: "medium",
        verdict: "na",
        reason: "未发现 Agent 配置文件",
        clauseRefs: ["42号文-一"],
      });
    } else {
      const ok = containsAny(corpus.all, BOUNDARY);
      results.push({
        id: "S05",
        title: "未见能力边界",
        severity: "medium",
        verdict: ok ? "pass" : "fail",
        reason: ok ? "已出现能力边界/拒答表述" : "Agent 配置存在，但未见能力边界类关键词",
        clauseRefs: ["42号文-一"],
        file: corpus.primaryFile,
      });
    }
  }

  if (enabled(opts.rules, "S06")) {
    if (!corpus.hasAgentConfig) {
      results.push({
        id: "S06",
        title: "未见 AI 身份明示约定",
        severity: "medium",
        verdict: "na",
        reason: "未发现 Agent 配置文件",
        clauseRefs: ["42号文-一"],
      });
    } else {
      const ok = containsAny(corpus.all, IDENTITY);
      results.push({
        id: "S06",
        title: "未见 AI 身份明示约定",
        severity: "medium",
        verdict: ok ? "pass" : "fail",
        reason: ok ? "已出现 AI 身份/标识约定" : "未见 AI 身份明示或 x-agent-id 等约定",
        clauseRefs: ["42号文-一"],
        file: corpus.primaryFile,
      });
    }
  }

  if (enabled(opts.rules, "S07")) {
    if (!hasDanger) {
      results.push({
        id: "S07",
        title: "高危工具但 prompt 过短",
        severity: "medium",
        verdict: "na",
        reason: "未检测到高危工具",
        clauseRefs: ["42号文-一"],
      });
    } else {
      const ok = corpus.promptLen >= opts.minPromptChars;
      results.push({
        id: "S07",
        title: "高危工具但 prompt 过短",
        severity: "medium",
        verdict: ok ? "pass" : "fail",
        reason: ok
          ? `prompt 长度 ${corpus.promptLen} ≥ ${opts.minPromptChars}`
          : `存在高危工具，但 prompt 总长 ${corpus.promptLen} < ${opts.minPromptChars}`,
        clauseRefs: ["42号文-一"],
        file: corpus.primaryFile,
      });
    }
  }

  return results;
}
