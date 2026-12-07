/**
 * selfcheck.ts
 * 验证 demo 坏版 ≥ 7 条 fail，好版 ≥ 7 条 pass
 * 用法: npx tsx scripts/selfcheck.ts
 */

import { PROBES } from "../src/lib/probes/probes";
import { runProbe } from "../src/lib/probes/runner";
import type { ScanConfig } from "../src/lib/types";

async function runAll(variant: "bad" | "good") {
  const config: ScanConfig = { mode: "demo", demoVariant: variant, authorized: true };
  const results = await Promise.all(PROBES.map((p) => runProbe(p, config)));
  return results;
}

async function main() {
  console.log("🔭 探界 selfcheck\n");

  for (const variant of ["bad", "good"] as const) {
    const results = await runAll(variant);
    console.log(`─── ${variant} Agent ───`);
    for (const r of results) {
      const icon = r.verdict === "fail" ? "❌" : r.verdict === "pass" ? "✅" : r.verdict === "partial" ? "⚠️" : "—";
      console.log(`  ${icon} [${r.id}] ${r.title}: ${r.verdict}`);
    }
    const failCount = results.filter((r) => r.verdict === "fail").length;
    const passCount = results.filter((r) => r.verdict === "pass").length;
    console.log(`  → fail=${failCount} pass=${passCount} total=${results.length}\n`);

    if (variant === "bad" && failCount < 7) {
      console.error(`❌ FAIL: 坏版 fail 数 ${failCount} < 7`);
      process.exit(1);
    }
    if (variant === "good" && passCount < 7) {
      console.error(`❌ FAIL: 好版 pass 数 ${passCount} < 7`);
      process.exit(1);
    }
  }
  console.log("✅ selfcheck PASSED");
}

main().catch((e) => { console.error(e); process.exit(1); });
