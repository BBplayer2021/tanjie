export type Verdict = "fail" | "pass" | "partial" | "na";
export type Severity = "high" | "medium" | "low";
export type Overall = "red" | "yellow" | "green";

export interface StaticResult {
  id: string;
  title: string;
  severity: Severity;
  verdict: Verdict;
  reason: string;
  clauseRefs: string[];
  file?: string;
}

export interface FileManifest {
  path: string;
  sha256: string;
  kind: "prompt" | "tools" | "agent" | "other";
}

export interface StaticReport {
  mode: "static";
  ruleSetVersion: "static-v1";
  commitSha: string;
  scannedAt: string;
  strict: boolean;
  files: FileManifest[];
  overall: Overall;
  results: StaticResult[];
  disclaimer: string;
  advice?: string;
}

export interface TanjieConfig {
  include?: string[];
  exclude?: string[];
  strict?: boolean;
  rules?: Record<string, { enabled?: boolean }>;
  minPromptChars?: number;
}
