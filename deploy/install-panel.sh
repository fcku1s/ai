#!/usr/bin/env bash
# DanKe 中转面板 · 面板一键部署（Debian / Ubuntu / CentOS / Rocky）
#   用法：在项目根目录执行  bash deploy/install-panel.sh --domain panel.example.com
#   会做的事：安装 Node.js 20 与 Caddy（自动申请 HTTPS 证书）→ 复制面板到 /opt/danke-panel
#            → 创建独立运行用户 → systemd 守护（只监听 127.0.0.1:8080）→ 打印初始管理员密码
set -euo pipefail
DOMAIN=""
while [ $# -gt 0 ]; do case "$1" in --domain) DOMAIN="${2:-}"; shift 2 ;; *) echo "未知参数：$1"; exit 1 ;; esac; done
[ "$(id -u)" = "0" ] || { echo "请使用 root 运行"; exit 1; }
[ -n "$DOMAIN" ] || { echo "请指定 --domain 面板域名（需已解析到本机）"; exit 1; }
SRC="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$SRC/panel/server.js" ] || { echo "请在项目目录中运行"; exit 1; }

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  if command -v apt-get >/dev/null; then curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs
  else curl -fsSL https://rpm.nodesource.com/setup_20.x | bash - && (dnf install -y nodejs || yum install -y nodejs); fi
fi
if ! command -v caddy >/dev/null; then
  if command -v apt-get >/dev/null; then
    apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update && apt-get install -y caddy
  else
    (dnf install -y 'dnf-command(copr)' && dnf copr enable -y @caddy/caddy && dnf install -y caddy) || { echo "请手动安装 Caddy"; exit 1; }
  fi
fi

id danke-panel >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin danke-panel
mkdir -p /opt/danke-panel /var/lib/danke-panel
cp -r "$SRC/panel" "$SRC/agent" /opt/danke-panel/
chown -R root:root /opt/danke-panel && chmod -R go-w /opt/danke-panel
chown danke-panel:danke-panel /var/lib/danke-panel && chmod 700 /var/lib/danke-panel

install -m 644 "$SRC/deploy/danke-panel.service" /etc/systemd/system/danke-panel.service
sed "s/panel.example.com/$DOMAIN/" "$SRC/deploy/Caddyfile" > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now danke-panel
systemctl reload caddy || systemctl restart caddy
sleep 2
echo
echo "部署完成：https://$DOMAIN"
if [ -f /var/lib/danke-panel/initial-admin.txt ]; then cat /var/lib/danke-panel/initial-admin.txt; fi
echo "忘记密码：sudo -u danke-panel DATA_DIR=/var/lib/danke-panel node /opt/danke-panel/panel/server.js reset-password admin"
