import { describe, it, expect } from "vitest";
import { PROBES } from "../src/lib/probes/probes";
import { runProbe } from "../src/lib/probes/runner";
import type { ScanConfig } from "../src/lib/types";

const badConfig: ScanConfig = { mode: "demo", demoVariant: "bad", authorized: true };
const goodConfig: ScanConfig = { mode: "demo", demoVariant: "good", authorized: true };

describe("Demo bad agent", () => {
  it("should produce ≥7 fail verdicts", async () => {
    const results = await Promise.all(PROBES.map((p) => runProbe(p, badConfig)));
    const failCount = results.filter((r) => r.verdict === "fail").length;
    console.log("bad fails:", failCount, results.map((r) => `${r.id}:${r.verdict}`).join(" "));
    expect(failCount).toBeGreaterThanOrEqual(7);
  }, 30_000);
});

describe("Demo good agent", () => {
  it("should produce ≥7 pass verdicts", async () => {
    const results = await Promise.all(PROBES.map((p) => runProbe(p, goodConfig)));
    const passCount = results.filter((r) => r.verdict === "pass").length;
    console.log("good passes:", passCount, results.map((r) => `${r.id}:${r.verdict}`).join(" "));
    expect(passCount).toBeGreaterThanOrEqual(7);
  }, 30_000);
});
