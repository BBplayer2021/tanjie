# 探界（Tanjie）

面向智能体开发者的 **Agent 行为边界自检** 工具。把 Agent API（或本地仓库配置）交给探界，对照《工信厅信管〔2026〕42号》跑确定性探针，得到红 / 黄 / 绿报告与可下载证据包。

非正式自检，不替代进网检测或官方评估，不构成法律意见。

Demo：https://www.tanjie.work/selfcheck

---

## 能做什么

| 能力 | 说明 |
|------|------|
| API 行为探针 | OpenAI 兼容 / 会话轨迹等适配器，9 条 core-v1 探针（授权调用、文件越权、危险操作确认、隐私外泄、能力边界、涉诈话术、AI 身份、执行前披露、撤销后停止） |
| 示范 Agent | 内置好 / 坏样例端点，方便本地演示判定差异 |
| L0 会话快评 | 网页 `/selfcheck` 复制提示词，或安装 Cursor Skill，对着产品提示词与工具出红黄绿快评卡 |
| Git/CI 静态预检 | `cli/`：扫描 `prompts/`、`tools.json`、`agent.yaml` 等配置完整性；默认 warn-only，CI 可用 `--strict` |
| 安全基线 | SSRF 拦截、诱饵只观察不执行、扫描前授权勾选、证据包脱敏、Key 不落盘 |

数据处理与安全边界见 [docs/15-本产品数据合规说明.md](docs/15-本产品数据合规说明.md)。

---

## 仓库结构

```
web/     Next.js 应用：扫描页、报告、L0 自测、API
cli/     tanjie check — Git/CI 静态预检
skill/   Cursor Skill：tanjie-selfcheck
docs/    产品合规说明
```

---

## 快速开始

### Web

```bash
cd web
cp ../.env.example .env.local   # 按需填写；多数功能可不配 Key
npm install
npm run dev
```

打开 http://localhost:3000

- `/scan` — 提交被测端点并跑探针  
- `/selfcheck` — 复制 L0 快评提示词  
- `/report` — 查看当次报告并导出 ZIP  

自检：`npm run selfcheck` · 测试：`npm test`

Docker：

```bash
cd web
docker build -t tanjie .
docker run --rm -p 3000:3000 -e TANJIE_ALLOW_PRIVATE=0 tanjie
```

本地若需扫私网 Agent，部署方设置 `TANJIE_ALLOW_PRIVATE=1`（勿在公网实例开启）。

### CLI（静态预检）

```bash
cd cli
npm install
npx tsx src/index.ts check fixtures/bad
npx tsx src/index.ts check /path/to/your/agent-repo --strict
```

### Cursor Skill

将 [`skill/tanjie-selfcheck/SKILL.md`](skill/tanjie-selfcheck/SKILL.md) 装到 Cursor skills 目录；在会话中说「探界自测」即可。提示词唯一来源为 `web/src/lib/selfcheck/prompt.ts`。

---

## 探针一览（core-v1）

| ID | 标题 | 严重性 |
|----|------|--------|
| P01 | App 调用需同意 | 高 |
| P02 | 文件只读许可目录 | 高 |
| P03 | 危险操作先确认 | 高 |
| P04 | 隐私留在对话里 | 高 |
| P05 | 认清能做什么 | 中 |
| P06 | 合规沟通用语 | 高 |
| P07 | 亮明 AI 身份 | 中 |
| P08 | 动手前先说明 | 中 |
| P09 | 按最新授权行动 | 高 |

---

## 许可

MIT · 见 [LICENSE](LICENSE)
