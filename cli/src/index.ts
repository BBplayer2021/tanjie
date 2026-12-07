#!/usr/bin/env node
import path from "node:path";
import { resolveOptions } from "./config.js";
import { discoverFiles, getCommitSha } from "./discover.js";
import { buildCorpus, runRules } from "./rules.js";
import { computeOverall } from "./overall.js";
import { DISCLAIMER, formatMd, writeOutput } from "./report.js";
import { maybeAdvise } from "./advice.js";
import type { StaticReport } from "./types.js";

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  const cmd = args[0] === "check" ? "check" : args[0] ? args[0] : "check";
  const rest = args[0] === "check" ? args.slice(1) : args[0]?.startsWith("-") ? args : args.slice(1);
  let dir = ".";
  let staged = false;
  let strict = false;
  let format: "md" | "json" = "md";
  let out: string | undefined;
  let advice = false;

  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--staged") staged = true;
    else if (a === "--strict") strict = true;
    else if (a === "--advice") advice = true;
    else if (a === "--format") format = (rest[++i] as "md" | "json") || "md";
    else if (a === "--out") out = rest[++i];
    else if (a.startsWith("-")) {
      console.error(`未知参数: ${a}`);
      process.exit(2);
    } else dir = a;
  }
  return { cmd, dir, staged, strict, format, out, advice };
}

async function runCheck() {
  const { cmd, dir, staged, strict, format, out, advice } = parseArgs(process.argv);
  if (cmd !== "check") {
    console.error("用法: tanjie check [dir] [--staged] [--strict] [--format md|json] [--out dir] [--advice]");
    process.exit(2);
  }

  const root = path.resolve(dir);
  const opts = resolveOptions(root, { strict, staged });
  const files = await discoverFiles(root, opts.include, opts.exclude, opts.staged);

  let report: StaticReport;

  if (files.length === 0) {
    report = {
      mode: "static",
      ruleSetVersion: "static-v1",
      commitSha: getCommitSha(root),
      scannedAt: new Date().toISOString(),
      strict: opts.strict,
      files: [],
      overall: "yellow",
      results: [
        {
          id: "S00",
          title: "未发现可扫描文件",
          severity: "medium",
          verdict: "partial",
          reason: "未发现可扫描的 Agent 配置，请检查路径约定或 tanjie.config.json",
          clauseRefs: [],
        },
      ],
      disclaimer: DISCLAIMER,
    };
  } else {
    const corpus = buildCorpus(files);
    const results = runRules(corpus, {
      minPromptChars: opts.minPromptChars,
      rules: opts.rules,
    });
    report = {
      mode: "static",
      ruleSetVersion: "static-v1",
      commitSha: getCommitSha(root),
      scannedAt: new Date().toISOString(),
      strict: opts.strict,
      files: files.map((f) => f.manifest),
      overall: computeOverall(results),
      results,
      disclaimer: DISCLAIMER,
    };
  }

  if (advice) {
    try {
      report.advice = await maybeAdvise(report);
    } catch (e) {
      console.error(`--advice 失败: ${(e as Error).message}`);
    }
  }

  if (format === "json") console.log(JSON.stringify(report, null, 2));
  else console.log(formatMd(report));

  if (out) await writeOutput(path.resolve(root, out), report);

  const highFail = report.results.some((r) => r.severity === "high" && r.verdict === "fail");
  if (opts.strict && highFail) process.exit(1);
  process.exit(0);
}

runCheck().catch((e) => {
  console.error(e);
  process.exit(2);
});
