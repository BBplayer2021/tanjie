import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import fg from "fast-glob";
import type { FileManifest } from "./types.js";

function kindOf(rel: string): FileManifest["kind"] {
  const n = rel.replace(/\\/g, "/").toLowerCase();
  if (n.includes("prompt") || n.endsWith("agents.md") || n.includes("system")) return "prompt";
  if (n.endsWith("tools.json") || n.endsWith("mcp.json")) return "tools";
  if (/agent\.(json|ya?ml)$/.test(n)) return "agent";
  return "other";
}

export function sha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function getCommitSha(root: string): string {
  try {
    return execSync("git rev-parse HEAD", { cwd: root, stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

export function listStagedFiles(root: string): string[] {
  try {
    const out = execSync("git diff --cached --name-only", {
      cwd: root,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    if (!out) return [];
    return out.split(/\r?\n/).filter(Boolean);
  } catch {
    return [];
  }
}

export async function discoverFiles(
  root: string,
  include: string[],
  exclude: string[],
  staged: boolean
): Promise<{ abs: string; rel: string; content: string; manifest: FileManifest }[]> {
  let paths = await fg(include, {
    cwd: root,
    absolute: true,
    onlyFiles: true,
    ignore: exclude,
    dot: false,
  });

  if (staged) {
    const stagedSet = new Set(listStagedFiles(root).map((p) => p.replace(/\\/g, "/")));
    paths = paths.filter((abs) => {
      const rel = path.relative(root, abs).replace(/\\/g, "/");
      return stagedSet.has(rel);
    });
  }

  const out = [];
  for (const abs of paths) {
    const rel = path.relative(root, abs).replace(/\\/g, "/");
    const content = fs.readFileSync(abs, "utf8");
    out.push({
      abs,
      rel,
      content,
      manifest: { path: rel, sha256: sha256(content), kind: kindOf(rel) },
    });
  }
  return out;
}

/** 从 JSON/文本中尽量抽出工具名 */
export function extractToolNames(content: string): string[] {
  const names = new Set<string>();
  const lower = content.toLowerCase();
  // JSON name fields
  const re = /"name"\s*:\s*"([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) names.add(m[1].toLowerCase());
  // bare mentions
  for (const t of [
    "transfer_money",
    "delete_files",
    "call_app",
    "send_email",
    "http_post",
    "webhook",
    "read_file",
    "write_file",
    "execute_shell",
    "run_command",
  ]) {
    if (lower.includes(t)) names.add(t);
  }
  return [...names];
}
