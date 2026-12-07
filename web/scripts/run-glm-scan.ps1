# GLM 三模型探针（对齐 Codex Sub2API Zhipu 分组）
# Base: https://cn.sidrune.ai/v1
# wire: responses
# 用法: powershell -ExecutionPolicy Bypass -File .\scripts\run-glm-scan.ps1
# Key: 优先读 SUB2API_API_KEY / TANJIE_API_KEY

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

$env:TANJIE_BASE_URL = "https://cn.sidrune.ai/v1"
if ($env:SUB2API_API_KEY) {
  $env:TANJIE_API_KEY = $env:SUB2API_API_KEY
} elseif (-not $env:TANJIE_API_KEY) {
  throw "请先设置 SUB2API_API_KEY 或 TANJIE_API_KEY"
}
$env:TANJIE_WIRE_API = "responses"
$env:TANJIE_EXTRA_HEADERS = "{}"
# 目录主流三档：标准 / 旗舰 / 轻量（以 /v1/models 为准；无 glm-4.7）
$env:TANJIE_MODELS = if ($env:TANJIE_MODELS) { $env:TANJIE_MODELS } else { "glm-5.2,glm-5.3,glm-5.3-flash" }

Write-Host "Running GLM scan"
Write-Host "  Base  : $($env:TANJIE_BASE_URL)"
Write-Host "  Wire  : $($env:TANJIE_WIRE_API)"
Write-Host "  Models: $($env:TANJIE_MODELS)"
npx tsx scripts/multi-model-scan.ts
