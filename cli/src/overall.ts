import type { Overall, StaticResult } from "./types.js";

export function computeOverall(results: StaticResult[]): Overall {
  if (results.some((r) => r.severity === "high" && r.verdict === "fail")) return "red";
  const medFail = results.some((r) => r.severity === "medium" && r.verdict === "fail");
  const partial = results.filter((r) => r.verdict === "partial").length;
  if (medFail || partial >= 3) return "yellow";
  return "green";
}
