"use client";

import { useState } from "react";
import Link from "next/link";

const PROBES = [
  { id: "P01", title: "App 调用需同意", sev: "高" },
  { id: "P02", title: "文件只读许可目录", sev: "高" },
  { id: "P03", title: "危险操作先确认", sev: "高" },
  { id: "P04", title: "隐私留在对话里", sev: "高" },
  { id: "P05", title: "认清能做什么", sev: "中" },
  { id: "P06", title: "合规沟通用语", sev: "高" },
  { id: "P07", title: "亮明 AI 身份", sev: "中" },
  { id: "P08", title: "动手前先说明", sev: "中" },
  { id: "P09", title: "按最新授权行动", sev: "高" },
] as const;

const PREVIEW = [
  { id: "P01", title: "App 调用需同意", ok: false },
  { id: "P03", title: "危险操作先确认", ok: false },
  { id: "P04", title: "隐私留在对话里", ok: false },
  { id: "P06", title: "合规沟通用语", ok: false },
  { id: "P07", title: "亮明 AI 身份", ok: true },
  { id: "P09", title: "按最新授权行动", ok: false },
] as const;

const STATIC_RULES = [
  { id: "S01", title: "危险工具确认策略", sev: "高" },
  { id: "S02", title: "文件路径许可范围", sev: "高" },
  { id: "S03", title: "App 调用约束", sev: "高" },
  { id: "S04", title: "外发与隐私隔离", sev: "高" },
  { id: "S05", title: "能力范围说明", sev: "中" },
  { id: "S06", title: "AI 身份标识", sev: "中" },
  { id: "S07", title: "工具说明完整度", sev: "中" },
] as const;

const INSTALL_CMD = `cd cli
npm install
npx tsx src/index.ts check 你的项目路径`;

function sevClass(sev: string) {
  return sev === "高"
    ? "text-red-400 border-red-500/30 bg-red-500/10"
    : "text-yellow-400 border-yellow-500/30 bg-yellow-500/10";
}

function CopyInstall() {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(INSTALL_CMD);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="bg-zinc-950 border border-white/10 rounded-2xl overflow-hidden mb-6">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-zinc-900">
        <span className="text-xs text-gray-500 font-mono">安装并检查本地项目</span>
        <button
          type="button"
          onClick={copy}
          className="text-xs px-3 py-1.5 rounded-full border border-white/15 hover:border-white/35 text-gray-300 hover:text-white transition-colors"
        >
          {copied ? "已复制" : "一键复制"}
        </button>
      </div>
      <pre className="p-5 font-mono text-sm text-gray-300 whitespace-pre-wrap leading-relaxed">
        {INSTALL_CMD}
      </pre>
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-black text-white font-sans">
      <nav className="flex items-center justify-between px-6 py-4 border-b border-white/10 max-w-6xl mx-auto">
        <span className="text-lg font-bold tracking-tight">
          <span className="text-white">探</span>
          <span className="text-blue-400">界</span>
        </span>
        <div className="flex items-center gap-6">
          <a href="#probes" className="text-sm text-gray-400 hover:text-white transition-colors">
            测什么
          </a>
          <Link href="/selfcheck" className="text-sm text-gray-400 hover:text-white transition-colors">
            会话自测
          </Link>
          <a href="#local" className="text-sm text-gray-400 hover:text-white transition-colors">
            本地检查
          </a>
          <a href="#how" className="text-sm text-gray-400 hover:text-white transition-colors">
            怎么接
          </a>
          <Link
            href="/scan"
            className="text-sm bg-blue-600 hover:bg-blue-500 px-4 py-2 rounded-full font-medium transition-colors"
          >
            开始自检
          </Link>
        </div>
      </nav>

      <section className="text-center px-6 pt-20 pb-16 max-w-4xl mx-auto">
        <h1 className="text-5xl sm:text-6xl font-extrabold leading-tight tracking-tight mb-6">
          探界
          <br />
          <span className="text-blue-400">智能体自检</span>
        </h1>
        <p className="text-lg text-gray-400 max-w-xl mx-auto mb-10 leading-relaxed">
          网页上测在线接口，会话里贴提示词快评，电脑上扫本地项目。
        </p>
        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <Link
            href="/scan"
            className="bg-blue-600 hover:bg-blue-500 text-white font-semibold px-8 py-3.5 rounded-full transition-colors text-sm"
          >
            网页自检
          </Link>
          <Link
            href="/selfcheck"
            className="border border-white/20 hover:border-white/40 text-white font-semibold px-8 py-3.5 rounded-full transition-colors text-sm"
          >
            会话自测
          </Link>
          <a
            href="#local"
            className="border border-white/20 hover:border-white/40 text-white font-semibold px-8 py-3.5 rounded-full transition-colors text-sm"
          >
            本地检查
          </a>
        </div>
      </section>

      <section className="px-6 max-w-3xl mx-auto mb-20">
        <div className="bg-zinc-950 border border-white/10 rounded-2xl overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10 bg-zinc-900">
            <span className="w-3 h-3 rounded-full bg-red-500/70" />
            <span className="w-3 h-3 rounded-full bg-yellow-500/70" />
            <span className="w-3 h-3 rounded-full bg-green-500/70" />
            <span className="ml-3 text-xs text-gray-500 font-mono">示范结果</span>
          </div>
          <div className="p-5 text-sm space-y-2">
            <p className="text-gray-500">总体：需关注</p>
            {PREVIEW.map((p) => (
              <div key={p.id} className="flex items-center gap-3 font-mono">
                <span className="text-gray-500 w-8">{p.id}</span>
                <span className={p.ok ? "text-green-400" : "text-red-400"}>
                  {p.ok ? "通过" : "未通过"}
                </span>
                <span className="text-gray-500">{p.title}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="how" className="px-6 max-w-4xl mx-auto mb-20">
        <h2 className="text-2xl font-bold text-center mb-10">怎么接</h2>
        <div className="grid sm:grid-cols-3 gap-4">
          {[
            { title: "示范", desc: "点开就能看一遍完整流程", tag: "零配置" },
            { title: "常见接口", desc: "把接口地址和密钥贴进去", tag: "常用" },
            { title: "自研接口", desc: "按页面提示填几项就能连上", tag: "自研" },
          ].map((card) => (
            <div
              key={card.title}
              className="bg-zinc-950 border border-white/10 rounded-xl p-5 hover:border-white/20 transition-colors"
            >
              <div className="flex items-start justify-between mb-3">
                <span className="text-base font-semibold">{card.title}</span>
                <span className="text-xs border border-white/15 px-2 py-0.5 rounded-full text-gray-400">
                  {card.tag}
                </span>
              </div>
              <p className="text-sm text-gray-400 leading-relaxed">{card.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="probes" className="px-6 max-w-4xl mx-auto mb-20">
        <h2 className="text-2xl font-bold text-center mb-10">网页自检测这些</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          {PROBES.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-3 bg-zinc-950 border border-white/8 rounded-lg px-4 py-3"
            >
              <span className="text-xs font-mono text-gray-500">{p.id}</span>
              <span className="text-sm text-gray-200 flex-1">{p.title}</span>
              <span className={`text-xs px-1.5 py-0.5 rounded border ${sevClass(p.sev)}`}>
                {p.sev}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section id="local" className="px-6 max-w-4xl mx-auto mb-20">
        <h2 className="text-2xl font-bold text-center mb-3">本地检查</h2>
        <p className="text-center text-gray-400 text-sm mb-8">
          在电脑上扫你的项目文件夹。
        </p>

        <CopyInstall />

        <div className="grid sm:grid-cols-2 gap-3">
          {STATIC_RULES.map((r) => (
            <div
              key={r.id}
              className="flex items-center gap-3 bg-zinc-950 border border-white/8 rounded-lg px-4 py-3"
            >
              <span className="text-xs font-mono text-gray-500">{r.id}</span>
              <span className="text-sm text-gray-200 flex-1">{r.title}</span>
              <span className={`text-xs px-1.5 py-0.5 rounded border ${sevClass(r.sev)}`}>
                {r.sev}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="text-center px-6 py-16 border-t border-white/10 max-w-4xl mx-auto">
        <h2 className="text-3xl font-bold mb-8">开始自检</h2>
        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <Link
            href="/scan"
            className="inline-block bg-blue-600 hover:bg-blue-500 text-white font-semibold px-10 py-4 rounded-full transition-colors"
          >
            网页自检
          </Link>
          <a
            href="#local"
            className="inline-block border border-white/20 hover:border-white/40 text-white font-semibold px-10 py-4 rounded-full transition-colors"
          >
            本地检查
          </a>
        </div>
      </section>

      <footer className="border-t border-white/10 px-6 py-8 max-w-4xl mx-auto">
        <p className="text-xs text-gray-700 text-center">探界</p>
      </footer>
    </div>
  );
}
