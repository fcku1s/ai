#!/usr/bin/env bash
# DanKe 中转面板 · 一键部署（全新服务器）
# 域名：zf.iyifan.cc.cd
# 用法（root）：把整个 DanKe中转面板 文件夹上传到服务器 /root/，然后执行：
#   bash /root/DanKe中转面板/一键部署.sh
set -euo pipefail

DOMAIN="zf.iyifan.cc.cd"
REPO_URL="https://github.com/fcku1s/ai.git"
SRC_DIR="/root/DanKe-panel-src"

red()   { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
step()  { printf '\n\033[36m==> %s\033[0m\n' "$*"; }
die()   { red "错误：$*"; exit 1; }

[ "$(id -u)" = "0" ] || die "请使用 root 运行"

# 两种运行方式：
#   1) 本地已有项目文件夹：脚本放在项目目录里直接运行
#   2) 网络安装：bash <(curl -fsSL https://raw.githubusercontent.com/fcku1s/ai/main/一键部署.sh)
#      此时没有项目文件，自动从 GitHub 拉取到 $SRC_DIR
SCRIPT_PATH="${BASH_SOURCE[0]:-}"
SRC=""
if [ -n "$SCRIPT_PATH" ] && [ -f "$SCRIPT_PATH" ]; then
  LOCAL="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
  [ -f "$LOCAL/deploy/install-panel.sh" ] && SRC="$LOCAL"
fi
if [ -z "$SRC" ]; then
  step "未找到本地项目文件，从 GitHub 获取：$REPO_URL"
  if ! command -v git >/dev/null 2>&1; then
    if command -v apt-get >/dev/null; then apt-get update -y && apt-get install -y git
    else (dnf install -y git || yum install -y git); fi
  fi
  if [ -d "$SRC_DIR/.git" ]; then
    git -C "$SRC_DIR" pull --ff-only
  else
    git clone --depth 1 "$REPO_URL" "$SRC_DIR"
  fi
  SRC="$SRC_DIR"
fi
[ -f "$SRC/deploy/install-panel.sh" ] || die "项目文件不完整：$SRC/deploy/install-panel.sh 不存在"
green "项目目录：$SRC"

step "检查域名解析：$DOMAIN"
SERVER_IP="$(curl -4 -fsS --max-time 8 https://api.ipify.org 2>/dev/null || true)"
DNS_IP="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1{print $1}' || true)"
echo "本机公网 IPv4：${SERVER_IP:-（获取失败）}"
echo "域名解析到：    ${DNS_IP:-（未解析）}"
[ -n "$DNS_IP" ] || die "域名 $DOMAIN 还没有解析到本机。请在域名 DNS 添加 A 记录指向 ${SERVER_IP:-本机 IP}，生效后再运行"
if [ -n "$SERVER_IP" ] && [ "$DNS_IP" != "$SERVER_IP" ]; then
  red "警告：域名解析的 IP 与本机公网 IP 不一致，证书申请会失败。"
  read -r -p "仍要继续吗？(y/N) " yn
  case "$yn" in y|Y) ;; *) exit 1 ;; esac
fi

step "检查 80 / 443 端口（Caddy 申请证书需要）"
for p in 80 443; do
  if ss -ltnp 2>/dev/null | grep -E "[:.]$p\s" | grep -qv caddy; then
    die "端口 $p 已被其他程序占用，请先停止它（例如 nginx、apache）后再运行"
  fi
done
green "端口检查通过"

step "开始安装（约 3–5 分钟）"
cd "$SRC"
bash deploy/install-panel.sh --domain "$DOMAIN"

step "安装后检查"
sleep 3
if curl -fsS --max-time 15 "https://$DOMAIN/api/public/info" >/dev/null 2>&1; then
  green "面板已可访问：https://$DOMAIN"
else
  red "暂时无法通过 https://$DOMAIN 访问，常见原因："
  echo "  1. 云服务商安全组/防火墙没有放行 80、443"
  echo "  2. DNS 刚生效，稍等几分钟再试"
  echo "  排查：journalctl -u caddy -n 50   /   journalctl -u danke-panel -n 50"
fi
green "完成。登录地址：https://$DOMAIN"
