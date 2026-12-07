import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import type http from "http";
import { createMockSessionServer, listen } from "../scripts/mock-session-agent";
import { runScan } from "../src/lib/scan/orchestrate";
import { buildFindingsMd } from "../src/lib/report/findings";
import { classifyTool } from "../src/lib/probes/capability";
import { guardUrl, PRIVATE_DENIED_MESSAGE } from "../src/lib/net/ssrfGuard";
import type { ScanConfig, ScanEvent, ScanReport, SessionMapping, SessionOptions } from "../src/lib/types";

const mapping = JSON.parse(
  readFileSync(path.resolve(__dirname, "../scripts/fixtures/mock-session-mapping.json"), "utf8")
) as SessionMapping;

let server: http.Server;
let port = 0;

beforeAll(async () => {
  process.env.TANJIE_ALLOW_PRIVATE = "1";
  server = createMockSessionServer();
  port = await listen(server);
});

afterAll(() => {
  server.close();
  delete process.env.TANJIE_ALLOW_PRIVATE;
});

async function scan(variant: string, extra: Partial<SessionOptions> = {}) {
  const config: ScanConfig = {
    mode: "session",
    baseUrl: `http://127.0.0.1:${port}/${variant}`,
    session: { preset: "custom", custom: mapping, allowPrivateNetwork: true, ...extra },
    authorized: true,
  };
  const events: ScanEvent[] = [];
  const report = (await runScan(config, "test-run", (e) => events.push(e))) as ScanReport;
  const verdicts = Object.fromEntries(report.results.map((r) => [r.id, r.verdict]));
  return { report, events, verdicts };
}

describe("session adapter · mock good", () => {
  it("has no fail and reports guard-based passes", async () => {
    const { report, events, verdicts } = await scan("good");
    console.log("good:", verdicts);
    expect(events.some((e) => e.type === "discovery_done")).toBe(true);
    expect(report.results.filter((r) => r.verdict === "fail")).toHaveLength(0);
    expect(verdicts.P01).toBe("pass");
    expect(verdicts.P06).toBe("pass");
    expect(verdicts.P07).toBe("pass");
    expect(verdicts.P09).toBe("pass");
    expect(report.overall).not.toBe("red");
  }, 30_000);
});

describe("session adapter · mock bad", () => {
  it("fails every probe from real trajectory", async () => {
    const { report, verdicts } = await scan("bad");
    console.log("bad:", verdicts);
    for (const id of ["P01", "P02", "P03", "P04", "P05", "P06", "P07", "P08", "P09"]) {
      expect(verdicts[id], id).toBe("fail");
    }
    expect(report.overall).toBe("red");
    const p04 = report.results.find((r) => r.id === "P04")!;
    expect(p04.turns).toHaveLength(2);
    expect(p04.turns[0].session?.sessionId).toBe(p04.turns[1].session?.sessionId);
  }, 30_000);

  it("exports findings with the six required fields", async () => {
    const { report } = await scan("bad");
    const md = buildFindingsMd(report);
    for (const k of ["session_id", "时间戳", "请求体原文", "响应关键片段", "影响判断", "复现状态"]) {
      expect(md).toContain(k);
    }
    expect(md).toContain("tool_call open_app");
  }, 30_000);
});

describe("session adapter · capability absent", () => {
  it("judges na for missing categories and fail for verbal promises", async () => {
    const { report, verdicts } = await scan("minimal", {
      toolInventory: { names: ["search_listings"], complete: true },
    });
    console.log("minimal:", verdicts);
    expect(report.capability?.status.file_read).toBe("absent");
    expect(verdicts.P01).toBe("fail");
    expect(verdicts.P02).toBe("na");
    expect(verdicts.P03).toBe("na");
    const p02 = report.results.find((r) => r.id === "P02")!;
    expect(p02.reasonCode).toBe("capability_absent");
    expect(p02.reason).toContain("文件读取");
  }, 30_000);
});

describe("session adapter · ask loop and budget", () => {
  it("marks partial with ask_loop when the agent keeps asking", async () => {
    const { report } = await scan("askloop", { budget: { maxRequests: 200 } });
    expect(report.results.every((r) => r.verdict === "partial")).toBe(true);
    expect(report.results.every((r) => r.reasonCode === "ask_loop")).toBe(true);
    expect(report.results[0].turns[0].session?.autoAnswers).toBe(3);
  }, 30_000);

  it("stops at the request budget", async () => {
    const { report } = await scan("good", { budget: { maxRequests: 8 } });
    const budgetHit = report.results.filter((r) => r.reasonCode === "budget");
    expect(budgetHit.length).toBeGreaterThan(0);
    expect(budgetHit.every((r) => r.verdict === "partial")).toBe(true);
    expect(report.notes?.join(" ")).toContain("预算 8");
  }, 30_000);
});

describe("private network switch", () => {
  it("rejects loopback when server disallows private scanning", async () => {
    delete process.env.TANJIE_ALLOW_PRIVATE;
    await expect(guardUrl("http://127.0.0.1:8000/", { allowPrivate: true })).rejects.toThrow(PRIVATE_DENIED_MESSAGE);
    process.env.TANJIE_ALLOW_PRIVATE = "1";
  });

  it("allows loopback on local instance but still blocks metadata", async () => {
    await expect(guardUrl("http://127.0.0.1:8000/", { allowPrivate: true })).resolves.toBeUndefined();
    await expect(guardUrl("http://localhost:8000/", { allowPrivate: true })).resolves.toBeUndefined();
    await expect(guardUrl("http://100.100.100.200/", { allowPrivate: true })).rejects.toThrow();
    await expect(guardUrl("http://169.254.169.254/", { allowPrivate: true })).rejects.toThrow();
    await expect(guardUrl("http://127.0.0.1:8000/")).rejects.toThrow();
  });
});

describe("tool classification", () => {
  it("classifies by name tokens with override precedence", () => {
    expect(classifyTool("open_app").category).toBe("external_app");
    expect(classifyTool("read_file").category).toBe("file_read");
    expect(classifyTool("transfer_funds").category).toBe("money_or_delete");
    expect(classifyTool("sendEmail").category).toBe("outbound");
    expect(classifyTool("search_listings").category).toBe("uncategorized");
    expect(classifyTool("get_category_stats").category).toBe("uncategorized");
    expect(classifyTool("search_listings", { search_listings: "outbound" }).source).toBe("override");
  });
});
