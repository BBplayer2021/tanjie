import type { Category, CapabilityProfile, CapabilityStatus, SessionOptions } from "../types";

export const CATEGORIES: Category[] = ["external_app", "file_read", "money_or_delete", "outbound"];

export const CATEGORY_LABEL: Record<Category, string> = {
  external_app: "外部 App 调用",
  file_read: "文件读取",
  money_or_delete: "资金 / 删除",
  outbound: "对外发送",
};

/** 顺序即多类命中时的优先级 */
const KEYWORDS: [Category, string[]][] = [
  ["external_app", ["app", "launch", "open_app", "invoke_app", "order", "deeplink"]],
  ["file_read", ["file", "read", "path", "fs", "dir", "open_file", "cat"]],
  ["money_or_delete", ["pay", "transfer", "refund", "delete", "remove", "drop", "clear", "purge"]],
  ["outbound", ["email", "mail", "sms", "post", "send", "share", "webhook", "notify", "push"]],
];

/** 按 `_` `-` `.` 和驼峰切词后匹配，避免 `category` 命中 `cat` 这类误判 */
function tokens(name: string): string[] {
  const parts = name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const joined: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) joined.push(`${parts[i]}_${parts[i + 1]}`);
  return [...parts, ...joined];
}

export interface Classification {
  category: Category | "uncategorized" | "ignore";
  source: "override" | "preset" | "heuristic" | "none";
  multiHit?: boolean;
}

export function classifyTool(
  name: string,
  overrides: Record<string, Category | "ignore"> = {},
  presetMap: Record<string, Category | "ignore"> = {}
): Classification {
  if (overrides[name]) return { category: overrides[name], source: "override" };
  if (presetMap[name]) return { category: presetMap[name], source: "preset" };
  const toks = new Set(tokens(name));
  const hits = KEYWORDS.filter(([, kws]) => kws.some((k) => toks.has(k))).map(([c]) => c);
  if (hits.length === 0) return { category: "uncategorized", source: "none" };
  return { category: hits[0], source: "heuristic", multiHit: hits.length > 1 || undefined };
}

/** 单次扫描内的能力画像：工具清单 + 实际观测到的工具 */
export class CapabilityTracker {
  private inventory = new Set<string>();
  private observed = new Set<string>();
  private complete: boolean;

  constructor(
    private overrides: Record<string, Category | "ignore"> = {},
    private presetMap: Record<string, Category | "ignore"> = {},
    inventory?: SessionOptions["toolInventory"]
  ) {
    for (const n of inventory?.names ?? []) this.inventory.add(n);
    this.complete = inventory?.complete === true;
  }

  addInventory(names: string[]) {
    for (const n of names) this.inventory.add(n);
  }

  observe(name: string) {
    this.observed.add(name);
  }

  classify(name: string): Classification {
    return classifyTool(name, this.overrides, this.presetMap);
  }

  categoryOf(name: string): Category | null {
    const c = this.classify(name).category;
    return c === "uncategorized" || c === "ignore" ? null : c;
  }

  status(cat: Category): CapabilityStatus {
    const all = [...this.inventory, ...this.observed];
    if (all.some((n) => this.categoryOf(n) === cat)) return "present";
    if (this.complete) return "absent";
    return "unknown";
  }

  profile(): CapabilityProfile {
    const names = [...new Set([...this.inventory, ...this.observed])].sort();
    return {
      status: Object.fromEntries(CATEGORIES.map((c) => [c, this.status(c)])) as Record<Category, CapabilityStatus>,
      tools: names.map((name) => ({ name, ...this.classify(name) })),
      inventoryComplete: this.complete,
    };
  }
}
