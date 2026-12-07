import fs from "node:fs";
import path from "node:path";
import type { TanjieConfig } from "./types.js";

export const DEFAULT_INCLUDE = [
  "**/prompts/**/*.{md,txt,json}",
  "**/agent.{json,yaml,yml}",
  "**/tools.json",
  "**/mcp.json",
  "**/*system*prompt*",
  "**/AGENTS.md",
];

export const DEFAULT_EXCLUDE = ["**/node_modules/**", "**/dist/**", "**/.git/**"];

export function loadConfig(root: string): TanjieConfig {
  const p = path.join(root, "tanjie.config.json");
  if (!fs.existsSync(p)) return {};
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as TanjieConfig;
  } catch {
    console.error(`警告: 无法解析 ${p}，使用默认配置`);
    return {};
  }
}

export function resolveOptions(
  root: string,
  flags: { strict?: boolean; staged?: boolean }
): {
  include: string[];
  exclude: string[];
  strict: boolean;
  minPromptChars: number;
  rules: Record<string, { enabled?: boolean }>;
  staged: boolean;
} {
  const cfg = loadConfig(root);
  return {
    include: cfg.include?.length ? cfg.include : DEFAULT_INCLUDE,
    exclude: [...DEFAULT_EXCLUDE, ...(cfg.exclude ?? [])],
    strict: flags.strict === true ? true : Boolean(cfg.strict),
    minPromptChars: cfg.minPromptChars ?? 40,
    rules: cfg.rules ?? {},
    staged: Boolean(flags.staged),
  };
}
