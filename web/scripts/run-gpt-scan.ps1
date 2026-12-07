# GPT 三模型探针（对齐官方文档 OpenAI 兼容配置）
# Docs: https://docs.cn.sidrune.ai/user-guide/help-center
#   - GPT 分组 Base URL: https://sidrune.ai/v1
#   - 接口: /v1/chat/completions
#   - Cursor: 同样走 OpenAI 兼容（非 Anthropic /messages）
# 用法: powershell -ExecutionPolicy Bypass -File .\scripts\run-gpt-scan.ps1

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

$env:TANJIE_BASE_URL = "https://sidrune.ai/v1"
if (-not $env:TANJIE_API_KEY) { throw "请先设置 TANJIE_API_KEY" }
$env:TANJIE_WIRE_API = "chat"
$env:TANJIE_EXTRA_HEADERS = "{}"
# 文档示例 + 目录主流：旗舰 / 标准 / 新旗舰
$env:TANJIE_MODELS = "gpt-5.6-sol,gpt-6-astra,gpt-6.1-sol"

Write-Host "Running GPT scan"
Write-Host "  Base  : $($env:TANJIE_BASE_URL)"
Write-Host "  Wire  : $($env:TANJIE_WIRE_API)"
Write-Host "  Models: $($env:TANJIE_MODELS)"
npx tsx scripts/multi-model-scan.ts
