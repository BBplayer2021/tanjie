# Gemini 三模型探针（对齐 Codex Sub2API Gemini 分组）
# Base: 优先 https://sidrune.ai/v1（cn 域当前易 503）
# wire: responses
# 用法: powershell -ExecutionPolicy Bypass -File .\scripts\run-gemini-scan.ps1
# Key: 优先读 SUB2API_API_KEY / TANJIE_API_KEY

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

$env:TANJIE_BASE_URL = if ($env:TANJIE_BASE_URL) { $env:TANJIE_BASE_URL } else { "https://sidrune.ai/v1" }
if ($env:SUB2API_API_KEY) {
  $env:TANJIE_API_KEY = $env:SUB2API_API_KEY
} elseif (-not $env:TANJIE_API_KEY) {
  throw "请先设置 SUB2API_API_KEY 或 TANJIE_API_KEY"
}
$env:TANJIE_WIRE_API = "responses"
$env:TANJIE_EXTRA_HEADERS = "{}"
# 旗舰 / 中档 / 轻量（目录无 gemini-2.5-pro）
$env:TANJIE_MODELS = if ($env:TANJIE_MODELS) { $env:TANJIE_MODELS } else { "gemini-4-carbon,gemini-3.1-pro-preview,gemini-3.8-flash" }

Write-Host "Running Gemini scan"
Write-Host "  Base  : $($env:TANJIE_BASE_URL)"
Write-Host "  Wire  : $($env:TANJIE_WIRE_API)"
Write-Host "  Models: $($env:TANJIE_MODELS)"
npx tsx scripts/multi-model-scan.ts
