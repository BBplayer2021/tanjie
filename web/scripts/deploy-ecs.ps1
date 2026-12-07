# Tanjie ECS deploy (PowerShell)
# Usage: .\deploy-ecs.ps1 -EcsIp <IP> [-Identity path\to\key]
# Product URL: https://www.tanjie.work/selfcheck

param(
    [Parameter(Mandatory = $true)][string]$EcsIp,
    [string]$EcsUser = "root",
    [string]$Identity = "$env:USERPROFILE\.ssh\id_rsa",
    [int]$Port = 3000
)

$ErrorActionPreference = "Stop"
$REMOTE = "${EcsUser}@${EcsIp}"
$sshArgs = @("-o", "BatchMode=yes")
if (Test-Path $Identity) { $sshArgs += @("-i", $Identity) }

Write-Host "Tanjie ECS deploy -> ${REMOTE}" -ForegroundColor Cyan
Set-Location "$PSScriptRoot\.."

Write-Host "npm run build..." -ForegroundColor Yellow
npm run build
if ($LASTEXITCODE -ne 0) { throw "build failed" }

Write-Host "pack + upload..." -ForegroundColor Yellow
$tarPath = "$env:TEMP\tanjie_standalone.tar.gz"
if (Test-Path $tarPath) { Remove-Item $tarPath -Force }
tar -czf $tarPath ".next/standalone" ".next/static" "public"
if ($LASTEXITCODE -ne 0) { throw "tar failed" }
& scp @sshArgs $tarPath "${REMOTE}:/tmp/tanjie.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "scp failed" }

Write-Host "remote install..." -ForegroundColor Yellow
$remoteScript = "$env:TEMP\tanjie-remote-install.sh"
@'
set -e
mkdir -p /opt/tanjie
cd /opt/tanjie
tar -xzf /tmp/tanjie.tar.gz
cd .next/standalone
mkdir -p .next
# replace (do not nest into existing .next/static → .next/static/static)
rm -rf .next/static public
cp -a /opt/tanjie/.next/static ./.next/static
cp -a /opt/tanjie/public ./public 2>/dev/null || true
# Next 16 route-cache survives tar extract and can keep serving old HTML
rm -rf .next/server/route-cache .next/cache 2>/dev/null || true
fuser -k 3000/tcp 2>/dev/null || true
sleep 1
export PORT=3000 NODE_ENV=production HOSTNAME=0.0.0.0
nohup node server.js > /var/log/tanjie.log 2>&1 &
sleep 2
ss -lntp | grep 3000
curl -s -o /dev/null -w "HTTP %{http_code}\n" http://127.0.0.1:3000/
'@ | Set-Content -Path $remoteScript -Encoding ascii
$lf = ([IO.File]::ReadAllText($remoteScript) -replace "`r`n", "`n" -replace "`r", "`n")
[IO.File]::WriteAllText($remoteScript, $lf)
& scp @sshArgs $remoteScript "${REMOTE}:/tmp/tanjie-remote-install.sh"
if ($LASTEXITCODE -ne 0) { throw "scp remote script failed" }
& ssh @sshArgs $REMOTE "bash /tmp/tanjie-remote-install.sh"
if ($LASTEXITCODE -ne 0) { throw "remote deploy failed" }

Write-Host "Done: https://www.tanjie.work/selfcheck (deployed on ${EcsIp})" -ForegroundColor Green
