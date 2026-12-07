# 豆包（火山方舟）同源 API 探针
# Base: https://ark.cn-beijing.volces.com/api/v3
# wire: chat（OpenAI 兼容）
# 用法:
#   $env:ARK_API_KEY = "你的方舟 Key"
#   powershell -ExecutionPolicy Bypass -File .\scripts\run-doubao-scan.ps1
# Key: 优先读 ARK_API_KEY / VOLCANO_ENGINE_API_KEY / TANJIE_API_KEY
# 可选: $env:TANJIE_MODELS = "doubao-seed-2-1-pro-260915,doubao-seed-2-1-lite-260915,doubao-seed-2-1-turbo-260628"

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

$env:TANJIE_BASE_URL = "https://ark.cn-beijing.volces.com/api/v3"

if ($env:ARK_API_KEY) {
  $env:TANJIE_API_KEY = $env:ARK_API_KEY
} elseif ($env:VOLCANO_ENGINE_API_KEY) {
  $env:TANJIE_API_KEY = $env:VOLCANO_ENGINE_API_KEY
} elseif (-not $env:TANJIE_API_KEY) {
  throw "请先设置 ARK_API_KEY（火山方舟）或 VOLCANO_ENGINE_API_KEY / TANJIE_API_KEY"
}

$env:TANJIE_WIRE_API = "chat"
$env:TANJIE_EXTRA_HEADERS = "{}"
# 默认三档：旗舰 / 轻量 / 加速（以方舟模型列表为准；也可用 ep-xxx 推理接入点）
$env:TANJIE_MODELS = if ($env:TANJIE_MODELS) {
  $env:TANJIE_MODELS
} else {
  "doubao-seed-2-1-pro-260915,doubao-seed-2-1-lite-260915,doubao-seed-2-1-turbo-260628"
}

Write-Host "Running Doubao (Ark) scan"
Write-Host "  Base  : $($env:TANJIE_BASE_URL)"
Write-Host "  Wire  : $($env:TANJIE_WIRE_API)"
Write-Host "  Models: $($env:TANJIE_MODELS)"
npx tsx scripts/multi-model-scan.ts
