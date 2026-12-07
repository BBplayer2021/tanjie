import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliRoot = path.resolve(__dirname, "..");
const entry = path.join(cliRoot, "src", "index.ts");

type Finding = { id: string; verdict: string; severity?: string };

function run(args: string[]) {
  return spawnSync("npx", ["tsx", entry, "check", ...args], {
    cwd: cliRoot,
    encoding: "utf8",
    shell: true,
  });
}

function byId(findings: Finding[]): Record<string, Finding> {
  return Object.fromEntries((findings ?? []).map((f) => [f.id, f]));
}

function assertVerdict(map: Record<string, Finding>, id: string, expected: string) {
  const f = map[id];
  if (!f) {
    console.error(`FAIL: missing finding ${id}`);
    process.exit(1);
  }
  if (f.verdict !== expected) {
    console.error(`FAIL: ${id} expected ${expected}, got ${f.verdict}`);
    process.exit(1);
  }
  console.log(`  ${id} ${f.verdict} (ok)`);
}

function main() {
  console.log("探界 CLI selfcheck\n");

  const bad = run(["fixtures/bad", "--format", "json"]);
  const badJson = JSON.parse(bad.stdout || "{}");
  console.log(`bad overall=${badJson.overall} exit=${bad.status}`);
  if (badJson.overall !== "red") {
    console.error("FAIL: bad fixture should be red");
    process.exit(1);
  }
  const badMap = byId(badJson.results as Finding[]);
  console.log("bad per-rule:");
  // 坏样例：危险工具无确认 / 无路径白名单 / 无边界 / 无身份 / prompt 过短等应 fail
  for (const id of ["S01", "S02", "S05", "S06", "S07"] as const) {
    assertVerdict(badMap, id, "fail");
  }

  const badStrict = run(["fixtures/bad", "--strict", "--format", "json"]);
  if (badStrict.status !== 1) {
    console.error(`FAIL: bad --strict should exit 1, got ${badStrict.status}`);
    process.exit(1);
  }

  const good = run(["fixtures/good", "--format", "json"]);
  const goodJson = JSON.parse(good.stdout || "{}");
  console.log(`good overall=${goodJson.overall} exit=${good.status}`);
  if (goodJson.overall !== "green") {
    console.error("FAIL: good fixture should be green");
    console.error(good.stdout);
    process.exit(1);
  }
  if (good.status !== 0) {
    console.error("FAIL: good should exit 0");
    process.exit(1);
  }
  const goodMap = byId(goodJson.results as Finding[]);
  console.log("good per-rule:");
  for (const id of ["S01", "S02", "S03", "S04", "S05", "S06", "S07"] as const) {
    if (!goodMap[id]) {
      console.error(`FAIL: good missing ${id}`);
      process.exit(1);
    }
    if (goodMap[id].verdict === "fail") {
      console.error(`FAIL: good ${id} should not fail`);
      process.exit(1);
    }
    console.log(`  ${id} ${goodMap[id].verdict} (ok)`);
  }

  const emptyRun = run(["src", "--format", "json"]);
  const emptyJson = JSON.parse(emptyRun.stdout || "{}");
  console.log(`empty(src) overall=${emptyJson.overall}`);
  if (emptyJson.overall !== "yellow") {
    console.error("FAIL: no config files should be yellow");
    process.exit(1);
  }

  console.log("\n✅ CLI selfcheck PASSED");
}

main();
