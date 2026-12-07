#!/bin/bash
set -e
pkill -f next-server || true
pkill -f "node server.js" || true
sleep 2
cd /opt/tanjie
export PORT=3000
export NODE_ENV=production
export HOSTNAME=0.0.0.0
nohup node server.js >> /var/log/tanjie.log 2>&1 &
sleep 4
ss -tlnp | grep 3000 || true
curl -fsS http://127.0.0.1:3000/ | tr '"' '\n' | grep -E '执行前披露|能力边界拒答|bg-black|拒绝后不绕路' | sort -u
curl -fsS -o /dev/null -w "HTTP:%{http_code}\n" http://127.0.0.1:3000/
