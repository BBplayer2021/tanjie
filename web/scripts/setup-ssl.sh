#!/bin/bash
# 在 ECS 上执行：bash /opt/setup-ssl.sh
# 前提：tanjie.work / www.tanjie.work 的 DNS A 记录已指向本机公网 IP
set -e
certbot --nginx \
  -d tanjie.work \
  -d www.tanjie.work \
  --non-interactive \
  --agree-tos \
  -m admin@tanjie.work \
  --redirect
echo "SSL 配置完成！"
echo "访问: https://tanjie.work"
