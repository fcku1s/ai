#!/usr/bin/env bash
# DanKe 中转面板 · 节点一键安装
#   安装： curl -fsSL https://面板地址/agent/install.sh | bash -s -- --panel https://面板地址 --token 令牌
#   卸载： bash install.sh --uninstall
#   参数： --no-tune 不修改内核网络参数；--pool N 预连接数量（默认 4）；--bind 地址 监听地址
#          --no-terminal 不安装网页终端组件（面板上的「终端」按钮将无法连接这台节点）
set -euo pipefail

PANEL=""; TOKEN=""; TUNE=1; UNINSTALL=0; POOL=4; BIND="0.0.0.0"; TERMINAL=1
while [ $# -gt 0 ]; do
  case "$1" in
    --panel) PANEL="${2:-}"; shift 2 ;;
    --token) TOKEN="${2:-}"; shift 2 ;;
    --pool) POOL="${2:-4}"; shift 2 ;;
    --bind) BIND="${2:-0.0.0.0}"; shift 2 ;;
    --no-tune) TUNE=0; shift ;;
    --no-terminal) TERMINAL=0; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    *) echo "未知参数：$1"; exit 1 ;;
  esac
done

[ "$(id -u)" = "0" ] || { echo "请使用 root 运行"; exit 1; }
DIR=/opt/danke-agent
# 由 root 执行的文件（终端组件、卸载脚本）单独放在 root 专属目录，转发程序的 danke 用户无法改动
ROOTDIR=/opt/danke-root
SVC=danke-agent

if [ "$UNINSTALL" = "1" ]; then
  for u in "$SVC" danke-term danke-agent-uninstall.path; do systemctl disable --now "$u" 2>/dev/null || true; done
  rm -f "/etc/systemd/system/$SVC.service" /etc/systemd/system/danke-term.service /etc/systemd/system/danke-agent-uninstall.path /etc/systemd/system/danke-agent-uninstall.service /etc/danke-agent.env /etc/sysctl.d/99-danke-relay.conf
  rm -rf "$DIR" "$ROOTDIR"
  systemctl daemon-reload
  id danke >/dev/null 2>&1 && userdel danke 2>/dev/null || true
  echo "已卸载"
  exit 0
fi

PANEL="${PANEL%/}"
case "$PANEL" in https://*) ;; http://*) echo "警告：面板未使用 https，令牌将以明文传输"; ;; *) echo "缺少 --panel"; exit 1 ;; esac
echo "$TOKEN" | grep -Eq '^[a-f0-9]{48}$' || { echo "令牌格式错误"; exit 1; }
echo "$POOL" | grep -Eq '^[0-9]{1,2}$' || { echo "--pool 必须是数字"; exit 1; }

need_node() {
  command -v node >/dev/null 2>&1 || return 0
  local v; v=$(node -p 'process.versions.node.split(".").map(Number).reduce((a,x,i)=>a+x*[1e6,1e3,1][i],0)')
  [ "$v" -lt 18015000 ]
}
if need_node; then
  echo "安装 Node.js 20 ..."
  if command -v apt-get >/dev/null; then
    apt-get update -y && apt-get install -y ca-certificates curl gnupg
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
  elif command -v dnf >/dev/null || command -v yum >/dev/null; then
    curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
    (command -v dnf >/dev/null && dnf install -y nodejs) || yum install -y nodejs
  elif command -v apk >/dev/null; then
    apk add --no-cache nodejs
  else
    echo "无法自动安装 Node.js，请手动安装 18.15 以上版本"; exit 1
  fi
fi
NODE_BIN=$(command -v node)

id danke >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin danke 2>/dev/null || useradd -r -s /sbin/nologin danke
mkdir -p "$DIR"
curl -fsSL "$PANEL/agent/agent.js" -o "$DIR/agent.new.js" || { echo "下载节点程序失败：$PANEL/agent/agent.js"; exit 1; }
# 注意：临时文件必须是 .js 结尾，否则 node --check 会把它当未知类型报错
node --check "$DIR/agent.new.js" || { echo "节点程序语法检查失败"; rm -f "$DIR/agent.new.js"; exit 1; }
mv -f "$DIR/agent.new.js" "$DIR/agent.js"
chown -R danke:danke "$DIR"
chmod 750 "$DIR"
# 旧版本把 uninstall.sh 放在 danke 用户的目录里，root 执行它不安全，这里删除
rm -f "$DIR/uninstall.sh"

mkdir -p "$ROOTDIR"
chown root:root "$ROOTDIR"; chmod 755 "$ROOTDIR"

# 远程卸载：面板下发卸载指令后，节点写入 uninstall.request，root 的 path 单元监视到后执行 uninstall.sh
cat > "$ROOTDIR/uninstall.sh" <<'UNINST'
#!/bin/bash
# 由 install.sh 生成（root 执行）：卸载 DanKe 节点探针
sleep 2
for u in danke-agent danke-term danke-agent-uninstall.path; do systemctl disable --now "$u" 2>/dev/null; done
rm -f /etc/systemd/system/danke-agent.service /etc/systemd/system/danke-term.service /etc/systemd/system/danke-agent-uninstall.path /etc/systemd/system/danke-agent-uninstall.service /etc/danke-agent.env /etc/sysctl.d/99-danke-relay.conf
rm -rf /opt/danke-agent /opt/danke-root
systemctl daemon-reload
UNINST
chown root:root "$ROOTDIR/uninstall.sh"; chmod 700 "$ROOTDIR/uninstall.sh"

# 网页终端组件（root 运行；只在管理员打开终端时启动 shell）
if [ "$TERMINAL" = "1" ]; then
  command -v script >/dev/null 2>&1 || { (apt-get install -y util-linux || dnf install -y util-linux || yum install -y util-linux || apk add --no-cache util-linux) >/dev/null 2>&1 || true; }
  curl -fsSL "$PANEL/agent/term.js" -o "$ROOTDIR/term.new.js" || { echo "下载终端组件失败：$PANEL/agent/term.js"; exit 1; }
  node --check "$ROOTDIR/term.new.js" || { echo "终端组件语法检查失败"; rm -f "$ROOTDIR/term.new.js"; exit 1; }
  mv -f "$ROOTDIR/term.new.js" "$ROOTDIR/term.js"
  chown root:root "$ROOTDIR/term.js"; chmod 644 "$ROOTDIR/term.js"
fi

umask 077
cat > /etc/danke-agent.env <<EOF
PANEL_URL=$PANEL
AGENT_TOKEN=$TOKEN
POOL_SIZE=$POOL
BIND_HOST=$BIND
$( [ "${PANEL#http://}" != "$PANEL" ] && echo "ALLOW_INSECURE=1" )
EOF
chmod 600 /etc/danke-agent.env

cat > "/etc/systemd/system/$SVC.service" <<EOF
[Unit]
Description=DanKe relay agent
After=network-online.target
Wants=network-online.target

[Service]
User=danke
Group=danke
EnvironmentFile=/etc/danke-agent.env
WorkingDirectory=$DIR
ExecStart=$NODE_BIN --max-old-space-size=256 $DIR/agent.js
Restart=always
RestartSec=2
LimitNOFILE=1048576
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DIR
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX

[Install]
WantedBy=multi-user.target
EOF

if [ "$TUNE" = "1" ]; then
  echo "优化内核网络参数（BBR、TCP Fast Open、缓冲区）..."
  modprobe tcp_bbr 2>/dev/null || true
  cat > /etc/sysctl.d/99-danke-relay.conf <<'EOF'
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
net.ipv4.tcp_fastopen = 3
net.core.rmem_max = 67108864
net.core.wmem_max = 67108864
net.ipv4.tcp_rmem = 4096 87380 67108864
net.ipv4.tcp_wmem = 4096 65536 67108864
net.ipv4.tcp_mtu_probing = 1
net.ipv4.tcp_slow_start_after_idle = 0
net.ipv4.tcp_notsent_lowat = 16384
net.core.somaxconn = 65535
net.ipv4.tcp_max_syn_backlog = 65535
net.core.netdev_max_backlog = 65535
net.ipv4.ip_local_port_range = 1024 65535
net.ipv4.tcp_fin_timeout = 15
net.ipv4.tcp_tw_reuse = 1
net.ipv4.tcp_keepalive_time = 300
fs.file-max = 2097152
EOF
  sysctl --system >/dev/null 2>&1 || echo "部分内核参数未生效（容器或 OpenVZ 环境常见），不影响使用"
fi

systemctl daemon-reload
cat > /etc/systemd/system/danke-agent-uninstall.path <<'UPATH'
[Unit]
Description=Watch for DanKe agent uninstall request

[Path]
PathExists=/opt/danke-agent/uninstall.request

[Install]
WantedBy=multi-user.target
UPATH
cat > /etc/systemd/system/danke-agent-uninstall.service <<'USVC'
[Unit]
Description=DanKe agent uninstall (triggered by panel)

[Service]
Type=oneshot
ExecStart=/opt/danke-root/uninstall.sh
USVC
if [ "$TERMINAL" = "1" ]; then
  cat > /etc/systemd/system/danke-term.service <<EOF
[Unit]
Description=DanKe web terminal component (connects out to the panel; starts a shell only when an admin opens the terminal)
After=network-online.target $SVC.service
Wants=network-online.target

[Service]
User=root
EnvironmentFile=/etc/danke-agent.env
Environment=AGENT_ID_FILE=$DIR/node-id
WorkingDirectory=$ROOTDIR
ExecStart=$NODE_BIN --max-old-space-size=128 $ROOTDIR/term.js
Restart=always
RestartSec=3
KillMode=mixed

[Install]
WantedBy=multi-user.target
EOF
else
  systemctl disable --now danke-term 2>/dev/null || true
  rm -f /etc/systemd/system/danke-term.service "$ROOTDIR/term.js"
fi
systemctl daemon-reload
systemctl enable --now danke-agent-uninstall.path >/dev/null 2>&1 || true
systemctl enable "$SVC" >/dev/null
systemctl restart "$SVC"
if [ "$TERMINAL" = "1" ]; then
  systemctl enable danke-term >/dev/null
  systemctl restart danke-term
fi
sleep 2
if systemctl is-active --quiet "$SVC"; then
  echo "安装完成，节点已启动。查看日志：journalctl -u $SVC -f"
  if [ "$TERMINAL" = "1" ]; then
    systemctl is-active --quiet danke-term && echo "网页终端组件已启动（日志：journalctl -u danke-term -f）" || echo "网页终端组件未启动，请查看：journalctl -u danke-term -n 30"
  fi
else
  echo "启动失败，请查看：journalctl -u $SVC -n 50"; exit 1
fi
