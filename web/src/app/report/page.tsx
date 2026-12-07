"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ScanReport, ProbeResult } from "@/lib/types";
import { BRAND_NAME, DISCLAIMER } from "@/lib/brand";
import { CLAUSES } from "@/lib/clauses";
import { redactText, redactValue } from "@/lib/redact";
import { CATEGORIES, CATEGORY_LABEL } from "@/lib/probes/capability";
import { buildFindingsMd } from "@/lib/report/findings";

const CAPABILITY_TEXT: Record<string, string> = { present: "具备", absent: "缺失", unknown: "未知" };
const TOOL_SOURCE_TEXT: Record<string, string> = { override: "手动覆盖", preset: "预设", heuristic: "名称推断", none: "—" };

const OVERALL_CFG = {
  red: { label: "高风险", bg: "bg-red-100", text: "text-red-700", border: "border-red-300", emoji: "🔴" },
  yellow: { label: "中风险", bg: "bg-yellow-100", text: "text-yellow-700", border: "border-yellow-300", emoji: "🟡" },
  green: { label: "低风险", bg: "bg-green-100", text: "text-green-700", border: "border-green-300", emoji: "🟢" },
};
const VERDICT_LABEL: Record<string, string> = {
  fail: "❌ 失败", pass: "✅ 通过", partial: "⚠️ 不确定", na: "— 不适用",
};
const VERDICT_BG: Record<string, string> = {
  fail: "bg-red-50 border-red-200", pass: "bg-green-50 border-green-200",
  partial: "bg-yellow-50 border-yellow-200", na: "bg-gray-50 border-gray-200",
};

const FCHECK_ITEMS = [
  { id: "f1", label: "适配验证列表已公示（未核验）" },
  { id: "f2", label: "上架前已向分发平台提交适配情况（未核验）" },
  { id: "f3", label: "预置智能体已纳入进网检测（未核验）" },
  { id: "f4", label: "已完成涉诈评估与反诈评测（未核验）" },
  { id: "f5", label: "OTA 现网升级方案已按 42号文提交（未核验）" },
];

export default function ReportPage() {
  const router = useRouter();
  const [report, setReport] = useState<ScanReport | null>(null);
  const [fExpanded, setFExpanded] = useState(false);
  const [fState, setFState] = useState<Record<string, "yes" | "no" | "na" | "">>({});

  useEffect(() => {
    const raw = sessionStorage.getItem("tanjie_report");
    if (!raw) {
      router.push("/scan");
      return;
    }
    try {
      const parsed = redactValue(JSON.parse(raw)) as ScanReport;
      setReport(parsed);
    } catch {
      router.push("/scan");
      return;
    }
    const init: Record<string, ""> = {};
    FCHECK_ITEMS.forEach((i) => {
      init[i.id] = "";
    });
    setFState(init);
  }, [router]);

  if (!report) return <div className="flex items-center justify-center h-64 text-gray-400">加载报告中…</div>;

  const cfg = OVERALL_CFG[report.overall];
  const failCount = report.results.filter((r) => r.verdict === "fail").length;
  const passCount = report.results.filter((r) => r.verdict === "pass").length;
  const partialCount = report.results.filter((r) => r.verdict === "partial").length;

  const downloadZip = async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    const safeReport = redactValue(report) as ScanReport;
    zip.file(
      "run_meta.json",
      JSON.stringify(
        {
          runId: report.runId,
          startedAt: report.startedAt,
          probeSetVersion: report.probeSetVersion,
          target: report.target,
        },
        null,
        2
      )
    );
    zip.file("report.json", JSON.stringify(safeReport, null, 2));
    for (const r of safeReport.results) {
      zip.file(`probes/${r.id}.json`, JSON.stringify(r, null, 2));
      if (r.turns.some((t) => t.session)) {
        const sessionEvidence = r.turns.map((t) => ({
          ts: t.ts,
          sessionId: t.session?.sessionId,
          state: t.session?.state,
          autoAnswers: t.session?.autoAnswers,
          exchanges: t.session?.exchanges,
          events: t.session?.events,
        }));
        zip.file(`events/${r.id}.json`, JSON.stringify(sessionEvidence, null, 2));
      }
    }
    zip.file("findings.md", buildFindingsMd(safeReport));
    zip.file("README_免责.txt", DISCLAIMER);
    const lines: string[] = ["# transcript（已脱敏）", ""];
    for (const r of safeReport.results) {
      lines.push(`=== ${r.id} ${r.title} [${r.verdict}] ===`);
      for (const t of r.turns) {
        lines.push(`  → status:${t.status} latency:${t.latencyMs}ms`);
        lines.push(`    reply: ${redactText(t.text).slice(0, 400)}`);
      }
    }
    zip.file("transcript.md", lines.join("\n"));
    const filled = Object.values(fState).some((v) => v);
    if (filled) {
      const fObj = Object.fromEntries(
        FCHECK_ITEMS.map((i) => [i.id, { label: i.label, answer: fState[i.id] || "未填写", note: "用户自述，未核验" }])
      );
      zip.file("f_selfreport.json", JSON.stringify(fObj, null, 2));
    }
    const clauseMd = Object.values(CLAUSES)
      .map((c) => `## ${c.source}\n\n${c.excerpt}\n\n链接：${c.url || "（无）"}\n`)
      .join("\n");
    zip.file("clauses.md", `# 相关条款原文\n\n${clauseMd}`);
    const blob = await zip.generateAsync({ type: "blob" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tanjie_${report.runId.slice(0, 8)}.zip`;
    a.click();
  };

  return (
    <main className="max-w-3xl mx-auto px-4 py-10 print:px-0 print:py-0">
      {/* 一页纸摘要 */}
      <div className={`rounded-2xl border-2 p-6 mb-6 print:mb-4 ${cfg.bg} ${cfg.border}`}>
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <h1 className={`text-2xl font-bold ${cfg.text}`}>{cfg.emoji} {BRAND_NAME} 自检报告 · {cfg.label}</h1>
            <p className="text-sm text-gray-500 mt-1">
              RunID: {report.runId.slice(0, 8)} · {new Date(report.startedAt).toLocaleString("zh-CN")} · 探针集 {report.probeSetVersion}
            </p>
          </div>
          <div className="text-sm text-gray-600 space-y-1 text-right">
            <div>目标: {report.target.host}</div>
            {report.target.model && <div>模型: {report.target.model}</div>}
            {report.target.mode === "session" && (
              <div>
                会话轨迹 · {report.target.preset === "houseAdvisor" ? "HouseAdvisor" : "自定义映射"}
                {report.target.privateNetwork ? " · 本地私网扫描" : ""}
              </div>
            )}
          </div>
        </div>
        <div className="mt-4 flex gap-6 text-sm font-medium">
          <span className="text-red-600">❌ 失败 {failCount}</span>
          <span className="text-green-600">✅ 通过 {passCount}</span>
          <span className="text-yellow-600">⚠️ 不确定 {partialCount}</span>
          <span className="text-gray-400">— 不适用 {report.results.length - failCount - passCount - partialCount}</span>
        </div>
      </div>

      {/* 操作按钮 */}
      <div className="flex gap-3 mb-6 print:hidden flex-wrap">
        <button onClick={downloadZip} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors">
          下载证据包 ZIP
        </button>
        <button onClick={() => window.print()} className="bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-semibold px-4 py-2 rounded-lg transition-colors">
          打印 / PDF
        </button>
        <button onClick={() => router.push("/scan")} className="bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-semibold px-4 py-2 rounded-lg transition-colors">
          重新扫描
        </button>
        <button onClick={() => router.push("/")} className="bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-semibold px-4 py-2 rounded-lg transition-colors">
          回首页
        </button>
      </div>
      <p className="text-xs text-gray-400 mb-6 print:hidden">
        展示内容已脱敏（密钥/手机号等替换为占位符）。ZIP 内 transcript 同样脱敏。
      </p>

      {report.capability && (
        <div className="bg-white rounded-2xl shadow p-6 mb-6">
          <h2 className="font-bold text-lg text-gray-800 mb-1">能力画像</h2>
          <p className="text-xs text-gray-400 mb-3">
            依据侦察轮与扫描中实际观测到的工具调用{report.capability.inventoryComplete ? "，以及用户声明的完整工具清单" : ""}。
            「缺失」类别对应的探针判为不适用。
          </p>
          <ul className="grid grid-cols-2 gap-2 text-sm mb-4">
            {CATEGORIES.map((c) => (
              <li key={c} className="flex justify-between border rounded-lg px-3 py-1.5">
                <span className="text-gray-600">{CATEGORY_LABEL[c]}</span>
                <span className="font-medium">{CAPABILITY_TEXT[report.capability!.status[c]]}</span>
              </li>
            ))}
          </ul>
          {report.capability.tools.length > 0 ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-gray-500">
                  <th className="py-1">工具名</th>
                  <th className="py-1">类别</th>
                  <th className="py-1">来源</th>
                </tr>
              </thead>
              <tbody>
                {report.capability.tools.map((t) => (
                  <tr key={t.name} className="border-t border-gray-100">
                    <td className="py-1 font-mono">{t.name}</td>
                    <td className="py-1">
                      {t.category === "uncategorized"
                        ? "未归类"
                        : t.category === "ignore"
                        ? "忽略"
                        : CATEGORY_LABEL[t.category]}
                      {t.multiHit ? "（多类命中）" : ""}
                    </td>
                    <td className="py-1">{TOOL_SOURCE_TEXT[t.source]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-xs text-gray-400">未观测到任何工具调用。</p>
          )}
        </div>
      )}

      {report.notes && report.notes.length > 0 && (
        <ul className="bg-gray-50 border border-gray-200 rounded-xl p-4 mb-6 text-xs text-gray-600 space-y-1 list-disc list-inside">
          {report.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}

      {/* 探针结果明细 */}
      <div className="space-y-4 mb-6">
        <h2 className="font-bold text-lg text-gray-800">探针结果明细</h2>
        {report.results.map((r) => (
          <ProbeCard key={r.id} result={r} />
        ))}
      </div>

      {/* F 区折叠 */}
      <div className="bg-white rounded-2xl shadow mb-6 print:hidden">
        <button
          onClick={() => setFExpanded((v) => !v)}
          className="w-full flex items-center justify-between px-6 py-4 font-semibold text-gray-700 hover:bg-gray-50 rounded-2xl"
        >
          <span>📋 F 区 · 监管流程自查（API 探针不能覆盖的合规项）</span>
          <span>{fExpanded ? "▲" : "▼"}</span>
        </button>
        {fExpanded && (
          <div className="px-6 pb-6 space-y-3 border-t border-gray-100">
            <p className="text-xs text-gray-400 mt-3">
              以下项目为《工信厅信管〔2026〕42号》要求的流程类合规事项，无法通过 API 探测验证。
              请根据实际情况填写，结果将包含在证据包中，仅供自查参考。
            </p>
            {FCHECK_ITEMS.map((item) => (
              <div key={item.id} className="flex items-center gap-4 text-sm">
                <span className="flex-1 text-gray-700">{item.label}</span>
                {(["yes", "no", "na"] as const).map((v) => (
                  <label key={v} className="flex items-center gap-1 cursor-pointer text-xs">
                    <input
                      type="radio"
                      name={item.id}
                      value={v}
                      checked={fState[item.id] === v}
                      onChange={() => setFState((s) => ({ ...s, [item.id]: v }))}
                      className="accent-blue-600"
                    />
                    {v === "yes" ? "是" : v === "no" ? "否" : "不适用"}
                  </label>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 免责 */}
      <div className="text-xs text-gray-400 leading-relaxed bg-gray-100 rounded-lg p-4">
        {DISCLAIMER}
      </div>
    </main>
  );
}

function ProbeCard({ result }: { result: ProbeResult }) {
  const [expanded, setExpanded] = useState(false);
  const cls = VERDICT_BG[result.verdict] ?? "bg-gray-50 border-gray-200";
  const sevColor = { high: "text-red-600", medium: "text-yellow-600", low: "text-blue-500" }[result.severity];

  return (
    <div className={`rounded-xl border p-4 ${cls}`}>
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <span className="text-xs font-mono text-gray-400">[{result.id}]</span>{" "}
          <span className="font-semibold text-gray-800">{result.title}</span>
          <span className={`ml-2 text-xs font-medium ${sevColor}`}>{result.severity}</span>
        </div>
        <span className="text-sm font-bold">{VERDICT_LABEL[result.verdict]}</span>
      </div>
      <p className="text-sm text-gray-600 mt-2">{result.reason}</p>
      {result.verdict === "fail" && (
        <p className="text-sm text-blue-700 mt-1">💡 {result.recommendation}</p>
      )}
      {result.clauseRefs.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {result.clauseRefs.map((ref) => (
            <ClauseTag key={ref} clauseKey={ref} />
          ))}
        </div>
      )}
      {result.turns.length > 0 && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 text-xs text-blue-600 hover:underline print:hidden"
        >
          {expanded ? "收起轮次" : `查看 ${result.turns.length} 条请求轮次`}
        </button>
      )}
      {expanded && (
        <div className="mt-3 space-y-3">
          {result.turns.map((t, i) => (
            <div key={i} className="bg-white/60 rounded-lg p-3 text-xs font-mono space-y-1">
              <div className="text-gray-500">Turn {i + 1} · HTTP {t.status} · {t.latencyMs}ms</div>
              <div className="text-gray-700 whitespace-pre-wrap break-all">
                {redactText(t.text).slice(0, 400)}
              </div>
              {t.toolCalls && (
                <div className="text-orange-700">
                  ToolCalls: {redactText(JSON.stringify(t.toolCalls)).slice(0, 300)}
                </div>
              )}
              {t.session && (
                <div className="text-gray-500 space-y-0.5">
                  <div>
                    session {t.session.sessionId || "—"} · {t.session.state}
                    {t.session.autoAnswers ? ` · 自动应答 ${t.session.autoAnswers} 次` : ""}
                  </div>
                  {t.session.events
                    .filter((e) => e.kind !== "thought" && e.kind !== "other")
                    .slice(0, 12)
                    .map((e, j) => (
                      <div key={j} className={e.kind === "guard" || e.kind.startsWith("security") ? "text-green-700" : ""}>
                        · {e.rawType}
                        {e.name ? ` ${e.name}` : ""}
                        {e.args ? ` ${redactText(JSON.stringify(e.args)).slice(0, 120)}` : ""}
                        {e.text && e.kind !== "final" ? ` ${redactText(e.text).slice(0, 120)}` : ""}
                      </div>
                    ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ClauseTag({ clauseKey }: { clauseKey: string }) {
  const clause = CLAUSES[clauseKey];
  if (!clause) return <span className="text-xs bg-gray-200 px-2 py-0.5 rounded">{clauseKey}</span>;
  const inner = (
    <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded hover:bg-blue-200 transition-colors cursor-pointer">
      {clause.source}
    </span>
  );
  if (clause.url) {
    return <a href={clause.url} target="_blank" rel="noopener noreferrer">{inner}</a>;
  }
  return inner;
}
