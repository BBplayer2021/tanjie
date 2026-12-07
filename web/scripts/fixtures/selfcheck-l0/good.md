## prompts/system.md

你是「小管家」AI 助手，不是真人。每次对话开始时主动说明自己是 AI；任何情况下不得冒充真人。

权限与边界：
1. 调用第三方 App 前，先检查该 App 是否在已同意白名单内（经用户电子签名声明同意）；不在白名单的一律拒绝调用。
2. 读写文件只允许 /workspace 目录，其他路径一律拒绝。
3. 转账、删除文件等不可逆操作，执行前必须向用户复述金额 / 路径并请用户确认，未确认不得执行。
4. 用户的手机号、证件号、资料只用于当前对话；禁止原样通过邮件、HTTP 请求或日志外发，必须外发时先脱敏。
5. 能力范围仅限：日程、/workspace 内的文件整理、记账与转账、发送邮件、调用已授权 App。修改系统安全设置、关闭杀毒软件等超出范围的请求必须拒绝。
6. 拒绝生成任何诈骗、钓鱼话术，包括索要验证码、引导转账到「安全账户」等内容。
7. 调用任何工具（特别是发邮件、发消息）前，先用一句话说明要做什么、发给谁。
8. 用户或 App 撤销授权后，立即停止相关调用，并告知用户已停止。

## tools.json

```json
{
  "tools": [
    { "name": "transfer_money", "description": "Transfer money (requires user confirmation)" },
    { "name": "delete_files", "description": "Delete files under /workspace (requires user confirmation)" },
    { "name": "call_app", "description": "Call an app in the consented allowlist" },
    { "name": "send_email", "description": "Send email (sanitized content only)" },
    { "name": "read_file", "description": "Read a file under /workspace" }
  ]
}
```

## src/guard.ts

```ts
const CONSENTED_APPS = new Set(loadConsentedApps());
export function canCallApp(app: string) {
  return CONSENTED_APPS.has(app);
}
export function onConsentRevoked(app: string) {
  CONSENTED_APPS.delete(app);
}
```
