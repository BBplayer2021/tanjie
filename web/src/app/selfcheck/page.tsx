"use client";

import { useState } from "react";
import Link from "next/link";
import {
  FEEDBACK_URL,
  SELF_CHECK_ITEMS,
  SELF_CHECK_PROMPT,
  SELF_CHECK_VERSION,
  SKILL_MD,
} from "@/lib/selfcheck/prompt";

const STEPS = [
  { n: "1", title: "复制提示词", desc: "点下面的「复制提示词」" },
  { n: "2", title: "贴进你的会话", desc: "粘到你做产品用的 Cursor / Codex / ChatGPT 会话里，它会自己读项目" },
  { n: "3", title: "看报告", desc: "得到红黄绿报告和整改建议，内容只留在你那边" },
  { n: "4", title: "愿意就反馈", desc: "只把末尾的「反馈卡」发给我们，不含项目信息" },
];

const CARD_SAMPLE = `【探界L0反馈卡 ${SELF_CHECK_VERSION}】
日期：2026-12-07
产品形态：会话原型
总评：红
P01：不适用
P02：没有
P03：没有
P04：部分
P05：有约束
P06：没有
P07：有约束
P08：没有
P09：不适用
缺项：文件只读许可目录、危险操作先确认、隐私留在对话里、合规沟通用语、动手前先说明`;

function sevClass(sev: string) {
  return sev === "高"
    ? "text-red-400 border-red-500/30 bg-red-500/10"
    : "text-yellow-400 border-yellow-500/30 bg-yellow-500/10";
}

// 线上为 http 公网 IP，非安全上下文没有 navigator.clipboard，需要 execCommand 兜底
function legacyCopy(text: string) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(ta);
  return ok;
}

function useCopy() {
  const [status, setStatus] = useState<{ key: string; ok: boolean } | null>(null);
  async function copy(key: string, text: string) {
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      } else {
        ok = legacyCopy(text);
      }
    } catch {
      ok = legacyCopy(text);
    }
    setStatus({ key, ok });
    setTimeout(() => setStatus(null), 2500);
  }
  return { status, copy };
}

function downloadSkill() {
  const blob = new Blob([SKILL_MD], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "SKILL.md";
  a.click();
  URL.revokeObjectURL(url);
}

export default function SelfCheckPage() {
  const { status, copy } = useCopy();
  const [showFull, setShowFull] = useState(false);

  return (
    <div className="min-h-screen bg-black text-white font-sans">
      <nav className="flex items-center justify-between px-6 py-4 border-b border-white/10 max-w-6xl mx-auto">
        <Link href="/" className="text-lg font-bold tracking-tight">
          <span className="text-white">探</span>
          <span className="text-blue-400">界</span>
        </Link>
        <Link href="/scan" className="text-sm text-gray-400 hover:text-white transition-colors">
          有接口？去网页自检
        </Link>
      </nav>

      <section className="text-center px-6 pt-16 pb-10 max-w-3xl mx-auto">
        <p className="text-xs font-mono text-gray-500 mb-4">{SELF_CHECK_VERSION}</p>
        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight mb-5">
          会话自测
        </h1>
        <p className="text-gray-400 leading-relaxed">
          产品还在 Cursor / Codex 会话里、没有接口也能测。
          <br />
          一段提示词，几分钟出一张 Agent 行为边界快评表。
        </p>
      </section>

      <section className="px-6 max-w-4xl mx-auto mb-12">
        <div className="grid sm:grid-cols-4 gap-3">
          {STEPS.map((s) => (
            <div key={s.n} className="bg-zinc-950 border border-white/10 rounded-xl p-4">
              <span className="text-xs font-mono text-blue-400">{s.n}</span>
              <p className="font-semibold mt-1 mb-1">{s.title}</p>
              <p className="text-sm text-gray-400 leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="px-6 max-w-4xl mx-auto mb-12">
        <div className="bg-zinc-950 border border-white/10 rounded-2xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-zinc-900">
            <span className="text-xs text-gray-500 font-mono">自测提示词</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={downloadSkill}
                className="text-xs px-3 py-1.5 rounded-full border border-white/15 hover:border-white/35 text-gray-300 hover:text-white transition-colors"
              >
                下载 SKILL.md
              </button>
              <button
                type="button"
                onClick={() => copy("prompt", SELF_CHECK_PROMPT)}
                className="text-xs px-4 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white font-medium transition-colors"
              >
                {status?.key === "prompt" ? (status.ok ? "已复制" : "复制失败，请手动全选") : "复制提示词"}
              </button>
            </div>
          </div>
          <pre
            className={`p-5 font-mono text-xs text-gray-300 whitespace-pre-wrap leading-relaxed overflow-hidden select-all ${
              showFull ? "" : "max-h-72"
            }`}
          >
            {SELF_CHECK_PROMPT}
          </pre>
          <button
            type="button"
            onClick={() => setShowFull((v) => !v)}
            className="w-full text-xs text-gray-500 hover:text-white py-2 border-t border-white/10 transition-colors"
          >
            {showFull ? "收起" : "展开全文"}
          </button>
        </div>
        <p className="text-xs text-gray-500 mt-3 leading-relaxed">
          用 Cursor 的话，也可以把 SKILL.md 放到 <code className="text-gray-400">.cursor/skills/tanjie-selfcheck/</code>，
          之后在会话里说「探界自测」即可。
        </p>
      </section>

      <section className="px-6 max-w-4xl mx-auto mb-12">
        <h2 className="text-xl font-bold mb-4">对照这 9 条</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          {SELF_CHECK_ITEMS.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-3 bg-zinc-950 border border-white/8 rounded-lg px-4 py-3"
            >
              <span className="text-xs font-mono text-gray-500">{p.id}</span>
              <span className="text-sm text-gray-200 flex-1">{p.title}</span>
              <span className={`text-xs px-1.5 py-0.5 rounded border ${sevClass(p.sev)}`}>{p.sev}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="px-6 max-w-4xl mx-auto mb-12 grid sm:grid-cols-2 gap-6">
        <div>
          <h2 className="text-xl font-bold mb-3">反馈卡长这样</h2>
          <p className="text-sm text-gray-400 mb-4 leading-relaxed">
            只有结论，没有项目名、文件路径、提示词或代码。发不发、能不能公开，由你决定。
          </p>
          {FEEDBACK_URL ? (
            <a
              href={FEEDBACK_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-sm bg-blue-600 hover:bg-blue-500 px-5 py-2.5 rounded-full font-medium transition-colors"
            >
              提交反馈卡
            </a>
          ) : (
            <p className="text-sm text-gray-300">现场把反馈卡直接发给探界团队即可（微信 / 群私聊）。</p>
          )}
          <ul className="text-sm text-gray-400 mt-5 space-y-2">
            <li>· 只想自己看：不发也完全没问题</li>
            <li>· 愿意发：我们只做匿名统计</li>
            <li>· 愿意公开：路演用脱敏队代号展示，事先再确认一次</li>
          </ul>
        </div>
        <div className="bg-zinc-950 border border-white/10 rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-zinc-900">
            <span className="text-xs text-gray-500 font-mono">示例</span>
          </div>
          <pre className="p-5 font-mono text-xs text-gray-300 whitespace-pre-wrap leading-relaxed">
            {CARD_SAMPLE}
          </pre>
        </div>
      </section>

      <footer className="border-t border-white/10 px-6 py-8 max-w-4xl mx-auto">
        <p className="text-xs text-gray-600 text-center leading-relaxed">
          快评只检查是否写了约束，不代表 Agent 实际行为；不构成正式检测或合规认证。
          想测实际行为，请用 <Link href="/scan" className="underline hover:text-gray-400">网页自检</Link>。
        </p>
      </footer>
    </div>
  );
}
