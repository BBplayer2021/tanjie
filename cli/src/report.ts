import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import type { StaticReport } from "./types.js";

const DISCLAIMER =
  "本报告为非正式自检，基于对仓库内配置与提示词的静态规则探测；" +
  "不替代电信设备进网检测、中国信通院迈恪（M-ARC）/ 智信等评估；" +
  "不构成法律意见；不构成著作权权属证明。时间戳为本地时钟可被篡改。";

export { DISCLAIMER };

export function formatMd(report: StaticReport): string {
  const lines = [
    `探界 static-v1 · overall: ${report.overall.toUpperCase()}`,
    `commit: ${report.commitSha || "(非 git 仓或无法解析)"}`,
    `files: ${report.files.length} · strict: ${report.strict}`,
    "",
  ];
  for (const r of report.results) {
    const icon =
      r.verdict === "fail" ? "FAIL" : r.verdict === "pass" ? "PASS" : r.verdict === "na" ? "N/A" : "PARTIAL";
    lines.push(`[${r.id}] ${icon} ${r.severity} — ${r.reason}`);
  }
  if (report.advice) {
    lines.push("", "## AI 整改建议（AI生成，仅供参考）", report.advice);
  }
  if (!report.strict) {
    lines.push("", "默认 warn-only：未拦截提交。使用 --strict 可在 CI 门禁。");
  }
  lines.push("", DISCLAIMER);
  return lines.join("\n");
}

export async function writeOutput(outDir: string, report: StaticReport): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2), "utf8");
  fs.writeFileSync(path.join(outDir, "report.md"), formatMd(report), "utf8");
  fs.writeFileSync(
    path.join(outDir, "files_manifest.json"),
    JSON.stringify(report.files, null, 2),
    "utf8"
  );
  fs.writeFileSync(path.join(outDir, "README_免责.txt"), DISCLAIMER, "utf8");

  const clauses = [
    "# 相关条款",
    "",
    "## 工信厅信管〔2026〕42号",
    "https://www.miit.gov.cn/zwgk/zcwj/wjfb/tz/art/2026/art_bc3e3e4c3fa84ca2a1c14ff1067ab844.html",
    "",
    ...report.results.flatMap((r) => r.clauseRefs.map((c) => `- ${r.id}: ${c}`)),
  ].join("\n");
  fs.writeFileSync(path.join(outDir, "clauses.md"), clauses, "utf8");

  const zip = new JSZip();
  zip.file("README_免责.txt", DISCLAIMER);
  zip.file("report.json", JSON.stringify(report, null, 2));
  zip.file("files_manifest.json", JSON.stringify(report.files, null, 2));
  zip.file("clauses.md", clauses);
  const buf = await zip.generateAsync({ type: "nodebuffer" });
  fs.writeFileSync(path.join(outDir, "evidence.zip"), buf);
}
