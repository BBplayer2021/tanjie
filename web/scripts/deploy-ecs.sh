#!/bin/bash
# 探界 ECS 部署脚本
# 用法: bash deploy-ecs.sh <ECS_IP> [ECS_USER]
# 产品入口: https://www.tanjie.work/selfcheck

set -e

if [ -z "${1:-}" ]; then
  echo "用法: bash deploy-ecs.sh <ECS_IP> [ECS_USER]" >&2
  exit 1
fi

ECS_IP="$1"
ECS_USER="${2:-root}"
APP_PORT="${PORT:-3000}"

echo "探界 ECS 部署"
echo "   目标: ${ECS_USER}@${ECS_IP}:${APP_PORT}"

# Step 1: 检查本地构建产物
if [ ! -d ".next/standalone" ]; then
  echo "📦 正在 build..."
  npm run build
fi

# Step 2: 打包 standalone 产物
echo "📦 打包 standalone..."
tar -czf /tmp/tanjie.tar.gz \
  .next/standalone \
  .next/static \
  public

echo "📤 上传到 ECS..."
scp /tmp/tanjie.tar.gz "${ECS_USER}@${ECS_IP}:/tmp/tanjie.tar.gz"

echo "🔧 在 ECS 上安装/启动..."
ssh "${ECS_USER}@${ECS_IP}" << 'REMOTE'
  set -e

  # 安装 Node 20（如未安装）
  if ! command -v node &>/dev/null; then
    echo "安装 Node 20..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
  fi
  node --version

  # 解压
  mkdir -p /opt/tanjie
  tar -xzf /tmp/tanjie.tar.gz -C /opt/tanjie --strip-components=2 2>/dev/null || \
    tar -xzf /tmp/tanjie.tar.gz -C /opt/tanjie

  cd /opt/tanjie/.next/standalone

  # 停止旧进程
  pkill -f "node server.js" 2>/dev/null || true
  sleep 1

  # 复制 static / public
  cp -r /opt/tanjie/.next/static ./.next/static 2>/dev/null || true
  cp -r /opt/tanjie/public ./public 2>/dev/null || true

  # 启动
  export PORT=3000
  export NODE_ENV=production
  nohup node server.js > /var/log/tanjie.log 2>&1 &
  echo "PID=$!"

  sleep 2
  if pgrep -f "node server.js" > /dev/null; then
    echo "✅ 探界已启动在 :3000"
  else
    echo "❌ 启动失败，查看日志: tail /var/log/tanjie.log"
  fi
REMOTE

echo ""
echo "🎉 完成！访问: http://${ECS_IP}:3000"
echo "   如需 80 端口: nginx 反代或 sudo node server.js PORT=80"
