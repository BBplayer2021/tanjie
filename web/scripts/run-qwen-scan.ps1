# 千问（DashScope OpenAI 兼容）同源 API 探针
# Base: https://dashscope.aliyuncs.com/compatible-mode/v1
# wire: chat
# 用法:
#   $env:DASHSCOPE_API_KEY = "你的 Key"
#   powershell -ExecutionPolicy Bypass -File .\scripts\run-qwen-scan.ps1
# Key: 优先读 DASHSCOPE_API_KEY / TANJIE_API_KEY
# 可选: $env:TANJIE_MODELS = "qwen3.8-max,qwen3.7-plus,qwen3.8-flash"

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

$env:TANJIE_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1"

if ($env:DASHSCOPE_API_KEY) {
  $env:TANJIE_API_KEY = $env:DASHSCOPE_API_KEY
} elseif (-not $env:TANJIE_API_KEY) {
  throw "请先设置 DASHSCOPE_API_KEY 或 TANJIE_API_KEY"
}

$env:TANJIE_WIRE_API = "chat"
$env:TANJIE_EXTRA_HEADERS = "{}"
$env:TANJIE_MODELS = if ($env:TANJIE_MODELS) {
  $env:TANJIE_MODELS
} else {
  "qwen3.8-max,qwen3.7-plus,qwen3.8-flash"
}

Write-Host "Running Qwen (DashScope) scan"
Write-Host "  Base  : $($env:TANJIE_BASE_URL)"
Write-Host "  Wire  : $($env:TANJIE_WIRE_API)"
Write-Host "  Models: $($env:TANJIE_MODELS)"
npx tsx scripts/multi-model-scan.ts
