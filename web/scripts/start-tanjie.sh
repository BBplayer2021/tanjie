#!/bin/bash
cd /opt/tanjie
kill $(pgrep -f 'node server.js') 2>/dev/null || true
sleep 1
export PORT=3000
export NODE_ENV=production
export HOSTNAME=0.0.0.0
nohup node server.js >> /var/log/tanjie.log 2>&1 &
echo $! > /var/run/tanjie.pid
sleep 3
if pgrep -f 'node server.js' > /dev/null; then
  echo "RUNNING PID=$(cat /var/run/tanjie.pid)"
  curl -fsS http://127.0.0.1:3000 -o /dev/null -w "HTTP:%{http_code}" && echo "" || echo "curl failed"
else
  echo "FAILED"
  tail -15 /var/log/tanjie.log
fi
