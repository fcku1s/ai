'use strict';
/* DanKe 中转面板 · 前端（原生 JS，无依赖） */
(() => {
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
const S = { me: null, info: { siteName: 'Danke', publicProbe: false }, page: '', es: null, timers: [], probeView: localGet('probeView') || 'card', probeGroup: 'all', connTimer: null, connHide: null, visFn: null };
// 独立全屏探针页面（/probe.html）：没有侧边栏，从控制台「节点探针」跳转过去
const FULL = location.pathname === '/probe.html';

function localGet(k) { try { return localStorage.getItem('dk_' + k); } catch { return null; } }
function localSet(k, v) { try { localStorage.setItem('dk_' + k, v); } catch {} }

/* 主题：默认跟随系统，可手动切换 */
const qs = new URLSearchParams(location.search);
function applyTheme(t) { document.documentElement.dataset.theme = t; }
applyTheme(qs.get('theme') || localGet('theme_v2') || 'dark'); // 默认深色（Danke 面板主题），可在右上角切换
function toggleTheme() {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(t); localSet('theme_v2', t);
  window.onresize?.();
  $$('.theme-btn').forEach(b => b.innerHTML = icon(t === 'dark' ? 'sun' : 'moon'));
}
const C = n => getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim();

/* ---------------- 语言（中文 / English） ---------------- */
let LANG = localGet('lang') === 'en' ? 'en' : 'zh';
document.documentElement.lang = LANG === 'en' ? 'en' : 'zh-CN';
const EN = {
  '总览': 'Overview', '转发规则': 'Forwarding Rules', '个人中心': 'Account', '探针': 'Probe',
  '管理': 'Management', '设备组': 'Device Groups', '节点': 'Nodes', '用户': 'Users', '用户组': 'User Groups',
  '套餐与兑换码': 'Plans & Codes', '系统设置': 'Settings', '审计日志': 'Audit Log',
  '流量与账户概览': 'Traffic & account overview', '端口转发与隧道': 'Port forwarding & tunnels',
  '入口 / 出口节点分组与对接': 'Entry / exit node groups & onboarding', '已接入的服务器': 'Connected servers',
  '账号、额度与限速': 'Accounts, quotas & limits', '控制用户可用的设备组': 'Control which device groups users can access',
  '账户安全与套餐': 'Account security & plans', '最近 500 条操作记录': 'Latest 500 operations',
  '管理员': 'Admin', '普通用户': 'User', '所有用户': 'All users', '不限': 'Unlimited', '永久': 'Never',
  '登录': 'Sign in', '登录控制台': 'Sign in to console', '欢迎回来，请输入账号信息': 'Welcome back. Enter your account details.',
  '用户名': 'Username', '密码': 'Password', '两步验证码': 'Two-factor code',
  '未登录': 'Signed out', '请输入账号信息': 'Enter your account details', '显示密码': 'Show password', '隐藏密码': 'Hide password',
  '6 位数字': '6 digits', '端到端加密隧道 · 实时节点探针 · 24 小时在线监控': 'Encrypted tunnels · Live node probe · 24h monitoring',
  '请打开身份验证器 App 查看': 'Open your authenticator app to view the code', '6 位数字': '6-digit code',
  '查看公开探针': 'View public probe', '更快的中转，': 'Faster relay,', '看得见': 'visible', '的带宽。': ' bandwidth.',
  '端到端加密隧道、实时节点探针与 24 小时在线监控。每一次转发都清晰可见。': 'End-to-end encrypted tunnels, real-time node probes, and 24/7 uptime monitoring. Every byte is visible.',
  '预连接隧道': 'Preconnected tunnel', '端到端加密': 'End-to-end encrypted', '在线监控': 'Uptime monitoring',
  '首页': 'Home', '设置': 'Settings', '切换深浅主题': 'Toggle theme', '退出登录': 'Sign out', '切换浅色 / 深色': 'Toggle light / dark theme',
  'Language / 语言': 'Language',
  '今日流量': "Today's traffic", '（全站）': ' (site-wide)', '昨日流量': "Yesterday's traffic",
  '今日 00:00 至今': 'Today since 00:00', '昨日全天': 'Full day yesterday', '已用流量': 'Used traffic', '额度': 'Quota',
  'IP 更换次数': 'IP changes', '节点出口 IP 变动次数': 'Node egress IP changes', '补机次数': 'Replacements',
  '同地区新节点替换旧节点': 'Same-region replacement', '平均补机时长': 'Avg. replacement time',
  '从离线到补机上线': 'Offline → online', '节点 24 小时在线情况': '24-hour node uptime',
  '每格 30 分钟 · 绿色为在线 · 红色为掉线': '30 min per cell · green online · red offline',
  '每格 30 分钟 · 绿色为在线': '30 min per cell · green online', '暂无节点': 'No nodes', '暂无': 'None',
  '节点日常高峰期': 'Daily peak hours', '峰值时段': 'Peak hours', '24 小时平均速度': '24h average speed', '持续': 'Duration', '暂无数据': 'No data', '近 24 小时': 'Last 24 hours', '今日流量排行': "Today's traffic ranking",
  '近 30 天流量': '30-day traffic', '全站每日流量': 'Site-wide daily traffic', '账户每日流量': 'Account daily traffic',
  '近 30 天占比': 'Share of 30 days', '无数据': 'No data', '在线': 'Online', '部分在线': 'Partial', '掉线': 'Offline',
  '当前离线': 'Offline now', '当前在线': 'Online now', '离线': 'Offline', '暂无流量数据': 'No traffic data',
  '分组': 'Group', '所有': 'All', '所有分组': 'All groups', '状态': 'Status', 'v4 地区': 'IPv4', 'v6 地区': 'IPv6',
  '出口 IP': 'Egress IP', '速率': 'Speed', '开机时长': 'Uptime', '流量': 'Traffic', '存储': 'Storage', '操作': 'Actions',
  '重试': 'Retry', '连接成功': 'Connected', '连接失败，请检查网络': 'Connection failed. Check your network.',
  '正在连接…': 'Connecting…', '终端（直接进入服务器）': 'Terminal (direct server access)', '节点离线，无法打开终端': 'Node offline; terminal unavailable',
  '24 小时曲线': '24-hour chart', '详情': 'Details', '卸载探针': 'Uninstall probe', '删除所有离线服务器': 'Delete all offline nodes',
  '节点离线': 'Node offline', '实时上传 ↑': 'Live upload ↑', '实时下载 ↓': 'Live download ↓', '累计上传': 'Total upload', '累计下载': 'Total download',
  '近 1 小时在线情况': 'Last 1 hour uptime', '无掉线': 'No drops', '60 分钟前': '60 min ago', '现在': 'Now',
  '平均速度': 'Average speed', '峰值速度': 'Peak speed', '时间范围': 'Time range', '个数据点': 'samples', '平均上传 ↑': 'Avg upload ↑', '平均下载 ↓': 'Avg download ↓', '在线率': 'Uptime',
  '数据积累中…': 'Collecting data…', '核': 'cores', '个服务器在线': 'nodes online', '个服务器离线': 'nodes offline',
  '共': 'Total', '个服务器': 'nodes', '该分组没有服务器': 'No nodes in this group',
  '还没有节点接入。在「设备组 → 对接」复制安装命令到服务器执行即可。': 'No nodes connected yet. Copy the install command from "Device Groups → Connect" and run it on your server.',
  '已掉线': 'Disconnected', '登录已过期，请重新登录后继续使用': 'Your session has expired. Please sign in again.',
  '重新登录': 'Sign in again', '已复制': 'Copied', '保存': 'Save', '取消': 'Cancel', '确定': 'Confirm', '删除': 'Delete',
  '创建': 'Create', '编辑': 'Edit', '更多 ▾': 'More ▾', '诊断': 'Diagnose', '暂停规则': 'Pause rule', '启用规则': 'Enable rule',
  '删除规则': 'Delete rule', '新建规则': 'New rule', '批量导入': 'Batch import', '导出所选': 'Export selected',
  '启用': 'Enable', '暂停': 'Pause', '清零流量': 'Reset traffic', '流量统计': 'Traffic stats', '显示所有用户': 'Show all users',
  '搜索名称 / 端口 / 目标': 'Search name / port / target', '名称': 'Name', '入口': 'Entry', '出口': 'Exit', '目标': 'Target',
  '已用': 'Used', '规则': 'Rules', '限速': 'Speed limit', '到期': 'Expires', '正常': 'Active', '今日': 'Today', '昨日': 'Yesterday',
  '没有匹配的规则': 'No matching rules', '还没有转发规则，点击右上角「新建规则」': 'No forwarding rules yet. Click "New rule" in the top right.',
  '复制': 'Copy', '导出': 'Export', '导入': 'Import', '规则已创建，约 3 秒内生效': 'Rule created. It takes effect in about 3 seconds.',
  '已保存，约 3 秒内生效': 'Saved. It takes effect in about 3 seconds.', '可用范围': 'Available range', '留空随机': 'Random if empty',
  '监听端口': 'Listen port', '目标地址': 'Target addresses',
  '多个目标时按下方的负载均衡策略分配，不可用的目标会自动跳过': 'Multiple targets are balanced by the policy below; unavailable targets are skipped automatically.',
  '高级选项': 'Advanced options', '协议': 'Protocol', '负载均衡': 'Load balancing', '主备（按顺序故障转移）': 'Failover (in order)',
  '轮询': 'Round robin', '随机': 'Random', '最少连接': 'Least connections',
  '向目标发送 PROXY protocol v1（传递客户端真实 IP）': 'Send PROXY protocol v1 to targets (pass real client IP)',
  '允许转发到内网 / 本机地址（仅管理员）': 'Allow forwarding to private / local addresses (admin only)',
  '所属用户': 'Owner', '编辑规则': 'Edit rule', '例如：香港 IPLC 01': 'e.g. Hong Kong IPLC 01',
  '规则（每行一条）': 'Rules (one per line)', '失败': 'Failed', '等待首次测试': 'Waiting for first test',
  '测试于': 'Tested', '连通性诊断': 'Connectivity diagnosis', '正在重新测试…': 'Re-testing…', '实时结果': 'Live result',
  '节点每 60 秒测试一次，请稍候': 'Nodes test every 60 seconds. Please wait.',
  '入口 / 出口设备组中还没有节点': 'No nodes in the entry / exit device groups', '加载中…': 'Loading…',
  '新建设备组': 'New device group', '类型': 'Type', '倍率': 'Multiplier', '可用用户组': 'User groups', '端口范围': 'Port range',
  '隧道': 'Tunnel', '已转发': 'Forwarded', '对接 ▾': 'Connect ▾', '探针隐藏': 'Hidden in probe', '探针不显示 IP': 'Hide IP in probe',
  '不加密': 'Plain', '不加密（仅认证）': 'Plain (auth only)',
  '还没有设备组。先创建一个「入口」组，再把服务器对接进来。': 'No device groups yet. Create an entry group first, then connect your servers.',
  '复制在线安装命令': 'Copy online install command', '离线部署': 'Offline deployment', '查看节点配置': 'View node config',
  '重置令牌': 'Reset token', '清零转发统计': 'Reset forwarding stats', '一键安装命令（root 执行）': 'One-line install command (run as root)',
  '面板地址': 'Panel URL', '设备组令牌': 'Device group token',
  '令牌等同于该组节点的登录凭据，泄露后请立即「重置令牌」': "The token is the login credential for this group's nodes. Reset it immediately if leaked.",
  '端口': 'Port', '请在防火墙放行该端口': 'Allow this port in your firewall', '卸载': 'Uninstall',
  '编辑设备组': 'Edit device group', '流量倍率': 'Traffic multiplier', '连接地址': 'Connect address',
  '可留空，默认使用节点公网 IP': 'Optional; defaults to node public IP', '端口下限': 'Port min', '端口上限': 'Port max',
  '隧道端口': 'Tunnel port', '隧道加密': 'Tunnel encryption', 'AES-256-GCM（推荐，有 AES-NI 时最快）': 'AES-256-GCM (recommended; fastest with AES-NI)',
  '故障转移出口组': 'Failover exit group', '不设置': 'None', '本组节点全部不可用时，入口自动改走该组': 'If all nodes in this group are unavailable, the entry switches to this group',
  '在探针中隐藏（普通用户与公开探针看不到）': 'Hide in probe (invisible to users and public probe)',
  '探针显示 IP（仅管理员可见，普通用户看不到 IP）': 'Show IP in probe (admin only; users never see IPs)',
  '备注': 'Note', '已创建，点击「对接」复制安装命令': 'Created. Click "Connect" to copy the install command.', '已保存': 'Saved',
  '删除设备组': 'Delete device group', '节点配置': 'Node config', '新建用户': 'New user', '编辑用户': 'Edit user',
  '重置密码': 'Reset password', '角色': 'Role', '无': 'None', '流量额度（GB）': 'Traffic quota (GB)', '到期日期': 'Expiry date',
  '留空 = 永久': 'Empty = never expires', '限速（Mbps）': 'Speed limit (Mbps)', '该用户所有规则共享，0 = 不限': 'Shared by all rules; 0 = unlimited',
  '规则数上限': 'Max rules', '单节点连接数上限': 'Max connections per node', '每月 1 日自动清零已用流量': 'Reset used traffic on the 1st of each month',
  '启用账号': 'Enable account', '开通套餐': 'Apply plan', '清零已用流量': 'Reset used traffic', '关闭两步验证': 'Disable 2FA',
  '删除用户': 'Delete user', '套餐': 'Plan', '不限流量': 'Unlimited', '开通': 'Apply', '已开通': 'Plan applied',
  '新建用户组': 'New user group', '编辑用户组': 'Edit user group',
  '用户组用来控制「谁能用哪些设备组」：在设备组里勾选允许的用户组；没有勾选任何用户组的设备组对所有用户开放。': 'User groups control who can access which device groups. Select allowed user groups on a device group; if none are selected, it is open to all users.',
  '新建套餐': 'New plan', '生成兑换码': 'Generate codes', '兑换码': 'Redeem codes', '未使用': 'Unused', '已使用': 'Used',
  '使用者': 'Used by', '生成时间': 'Created', '点击复制': 'Click to copy', '编辑套餐': 'Edit plan', '流量（GB）': 'Traffic (GB)',
  '有效天数': 'Valid days', '0 = 永久': '0 = never expires', '连接数上限': 'Max connections', '开通后加入用户组': 'Add to user group after activation',
  '不变': 'Unchanged', '每月 1 日重置流量': 'Reset traffic on the 1st of each month', '删除套餐': 'Delete plan', '数量': 'Count',
  '一次最多 500 个': 'Up to 500 at a time', '全部复制': 'Copy all', '请先创建套餐': 'Create a plan first',
  '账户信息': 'Account info', '兑换套餐': 'Redeem plan', '兑换': 'Redeem', '修改密码': 'Change password', '原密码': 'Current password',
  '新密码': 'New password', '两步验证': 'Two-factor authentication', '已开启': 'Enabled', '未开启': 'Disabled',
  '开启后登录需要输入身份验证器（Google Authenticator、Microsoft Authenticator、1Password 等）生成的 6 位动态码，即使密码泄露也无法登录。': 'After enabling, sign-in requires a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, etc.), even if your password is leaked.',
  '开启两步验证': 'Enable 2FA', '密码已修改': 'Password changed',
  '1. 在验证器 App 中选择「手动输入密钥」，填入：': '1. In your authenticator app, choose "Enter setup key manually" and enter:',
  '2. 输入 App 显示的 6 位验证码': '2. Enter the 6-digit code from the app', '确认开启': 'Confirm', '两步验证已开启': '2FA enabled',
  '已关闭': 'Disabled', '登录密码': 'Login password', '当前验证码': 'Current code', '关闭': 'Disable', '站点': 'Site', '站点名称': 'Site name',
  '默认端口下限': 'Default port min', '默认端口上限': 'Default port max',
  '公开探针（未登录也能查看节点状态，不显示 IP）': 'Public probe (anyone can view node status; IPs hidden)',
  '节点端自动更新（面板升级后节点自动拉取新版本并校验 SHA-256）': 'Auto-update nodes (pull new version and verify SHA-256 after panel upgrade)',
  '保存设置': 'Save settings', '当前节点端 SHA-256': 'Current agent SHA-256', '安全': 'Security', '时间': 'Time', '系统': 'System',
  '探针排序方式': 'Probe sort order', '决定探针页服务器与分组的排列顺序': 'Controls the order of nodes and groups on the probe page.',
  '设备组排序': 'Group order', '节点排序': 'Node order', '决定探针页设备组和组内节点的排列顺序': 'Controls the order of device groups and nodes within each group on the probe page.',
  '上移': 'Move up', '下移': 'Move down', '顺序已保存': 'Order saved',
  '点击 ↑ ↓ 调整设备组在探针页的显示顺序，调整后自动保存': 'Use ↑ ↓ to reorder device groups on the probe page. Changes save automatically.',
  '点击 ↑ ↓ 调整节点在探针页及本列表中的显示顺序，调整后自动保存': 'Use ↑ ↓ to reorder nodes on the probe page and in this list. Changes save automatically.',
  '设备组 / 节点顺序': 'Device group / node order',
  '在「设备组」和「节点」页面点击 ↑ ↓ 即可手动调整探针页的显示顺序，调整后自动保存，无需在这里设置。': 'Use ↑ ↓ on the Device Groups and Nodes pages to manually reorder the probe page. Changes save automatically; no setting needed here.',
  '名称（默认）': 'Name (default)', '按 ID': 'By ID', '在线节点多 → 少': 'Most online nodes first', '总速率高 → 低': 'Highest total speed first', '总流量高 → 低': 'Highest total traffic first',
  '实时速率高 → 低': 'Highest live speed first', '累计流量高 → 低': 'Highest total traffic first', 'CPU 使用率高 → 低': 'Highest CPU usage first',
  '默认（ID）': 'Default (ID)', '节点数多 → 少': 'Most nodes first', '流量高 → 低': 'Highest traffic first', '类型（入口在前）': 'Type (entries first)',
  '在线优先（默认）': 'Online first (default)', '设备组 → 名称': 'Group → name', '最新接入': 'Newest first', '最早接入': 'Oldest first', '排序': 'Sort',
  '分组 → 名称（默认）': 'Group → name (default)', '在线优先': 'Online first', '实时速率从高到低': 'Live speed, high to low',
  '累计流量从高到低': 'Total traffic, high to low', 'CPU 使用率从高到低': 'CPU usage, high to low', '名称 A → Z': 'Name A → Z',
  '暂无记录': 'No records', '已暂停': 'Paused', '已启用': 'Enabled', '已删除': 'Deleted', '请先勾选规则': 'Select rules first',
  '请先勾选要导出的规则': 'Select rules to export first', '批量': 'Batch', '请先在「设备组」中创建入口组': 'Create an entry group in "Device Groups" first',
  '暂无可用入口，请联系管理员': 'No entry group available. Contact an administrator.', '地区': 'Region', '地区代码': 'Region code',
  '公网 IP': 'Public IP', '版本': 'Version', '接入时间': 'Connected at', '编辑节点': 'Edit node', '留空使用公网 IP': 'Empty uses public IP',
  '出口节点：入口通过此地址连接隧道（例如内网 / 专线 IP）': 'Exit node: entry connects to the tunnel via this address (e.g. LAN / private IP)',
  '删除节点': 'Delete node', '例如：香港': 'e.g. Hong Kong', '节点': 'Nodes', '用户': 'Users', '规则': 'Rules',
};
Object.assign(EN, {
  '今日流量（全站）': "Today's traffic (site-wide)", '昨日流量（全站）': "Yesterday's traffic (site-wide)",
  '批量导入规则': 'Batch import rules',
  '支持两种格式：JSON（与导出格式相同，listen_port 为 0 表示随机端口）或「名称#监听端口#目标地址#目标端口」': 'Two formats: JSON (same as export; listen_port 0 = random port) or "name#listenPort#targetHost#targetPort" per line.',
  '按 UTC+8 自然日统计，已按入口与出口倍率计费。': 'Counted by UTC+8 calendar day; entry and exit multipliers applied.',
  '入口（用户连接的服务器）': 'Entry (server users connect to)', '出口（隧道落地服务器）': 'Exit (tunnel landing server)',
  '域名或 IP，显示给用户 / 用户连接时使用': 'Domain or IP shown to users for connections',
  '出口组：入口通过此地址连接隧道（例如内网 / 专线 IP）': 'Exit group: entry connects to the tunnel via this address (e.g. LAN / private IP)',
  '重置后该组所有节点会立即断开，需用新命令重新安装。出口组的隧道密钥也会同时更换。确定吗？': 'All nodes in this group will disconnect and must be reinstalled with the new command. Tunnel keys will also rotate. Continue?',
  '令牌已重置': 'Token reset', '服务器需已安装 Node.js 18.15 以上版本': 'Node.js 18.15+ must be installed on the server',
  '修改 install.sh 中下载 agent.js 的一行为复制本地文件，或直接按下方方式运行：': 'Edit install.sh so it copies the local agent.js instead of downloading, or run it as shown below:',
  '在能联网的电脑下载': 'Download', '，上传到服务器同一目录': ' on a computer with internet access and upload both files to the same directory on the server',
  '用户丢失验证器时使用。': 'Use this when the user has lost their authenticator.',
  '还没有用户组': 'No user groups yet', '用户数': 'Users', '还没有套餐': 'No plans yet', '暂无兑换码': 'No redeem codes',
  '不限速': 'Unlimited speed', '每月重置': 'Resets monthly', '到期时间': 'Expires', '规则数': 'Rules',
  '至少 8 位，需同时包含字母和数字；修改后其他设备会自动下线': 'At least 8 characters with letters and numbers; other devices will be signed out',
  '开启后登录需要输入身份验证器（Google Authenticator、Microsoft Authenticator、1Password 等）生成的 6 位动态码，即使密码泄露也无法登录。': 'After enabling, sign-in requires a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, etc.), even if your password is leaked.',
  '· 密码使用 scrypt 加盐哈希存储；登录失败 10 次锁定 IP 15 分钟': '· Passwords are stored as salted scrypt hashes; 10 failed logins lock the IP for 15 minutes',
  '· 会话 Cookie：HttpOnly + SameSite=Strict（HTTPS 下启用 __Host- 前缀与 Secure）': '· Session cookie: HttpOnly + SameSite=Strict (__Host- prefix and Secure over HTTPS)',
  '· 所有写操作校验来源，防 CSRF；严格 CSP 禁止内联脚本': '· All writes validate origin (CSRF protection); strict CSP blocks inline scripts',
  '· 普通用户无法转发到内网 / 本机地址（防 SSRF）': '· Regular users cannot forward to private / local addresses (SSRF protection)',
  '· 节点令牌只保存哈希索引，可随时重置': '· Node tokens are stored as hash indexes and can be reset anytime',
  '开启后登录需要输入身份验证器': 'After enabling, sign-in requires an authenticator code',
  '系统': 'System', '登录失败': 'Login failed', '登录': 'Sign in', '新建规则': 'New rule', '修改规则': 'Edit rule',
  '删除规则': 'Delete rule', '新建用户': 'New user', '修改用户': 'Edit user', '删除用户': 'Delete user',
  '修改密码': 'Change password', '开启两步验证': 'Enable 2FA', '关闭两步验证': 'Disable 2FA', '兑换套餐': 'Redeem plan',
  '修改设置': 'Update settings', '重置令牌': 'Reset token', '新建设备组': 'New device group', '修改设备组': 'Edit device group',
  '删除设备组': 'Delete device group', '新建套餐': 'New plan', '修改套餐': 'Edit plan', '删除套餐': 'Delete plan',
  '生成兑换码': 'Generate codes', '删除兑换码': 'Delete code', '修改节点': 'Edit node', '删除节点': 'Delete node',
  '下发卸载': 'Uninstall requested', '删除离线节点': 'Delete offline nodes', '批量操作': 'Batch operation',
  '正常': 'Active', '停用': 'Disabled', '已过期': 'Expired', '流量用尽': 'Quota exhausted', '已暂停': 'Paused',
});

function tr(s) {
  if (LANG !== 'en' || !s) return s;
  const m = String(s).match(/^(\s*)([\s\S]*?)(\s*)$/);
  const lead = m[1], core = m[2], trail = m[3];
  if (!core) return s;
  if (EN[core]) return lead + EN[core] + trail;
  let x;
  if ((x = core.match(/^(\d+) 秒前$/))) return lead + x[1] + 's ago' + trail;
  if ((x = core.match(/^(\d+) 分钟前$/))) return lead + x[1] + 'm ago' + trail;
  if ((x = core.match(/^(\d+) 小时前$/))) return lead + x[1] + 'h ago' + trail;
  if ((x = core.match(/^(\d+) 天前$/))) return lead + x[1] + 'd ago' + trail;
  if ((x = core.match(/^(\d+) 天 (\d+) 时$/))) return lead + x[1] + 'd ' + x[2] + 'h' + trail;
  if ((x = core.match(/^(\d+) 时 (\d+) 分$/))) return lead + x[1] + 'h ' + x[2] + 'm' + trail;
  if ((x = core.match(/^(\d+) 分$/))) return lead + x[1] + 'm' + trail;
  if ((x = core.match(/^(\d+) 天$/))) return lead + x[1] + 'd' + trail;
  if ((x = core.match(/^(\d+)% 在线$/))) return lead + x[1] + '% online' + trail;
  if ((x = core.match(/^正在连接…（第 (\d+)\/3 次）$/))) return lead + 'Connecting… (attempt ' + x[1] + '/3)' + trail;
  if ((x = core.match(/^在线 · 近 1 小时掉线 (\d+) 次$/))) return lead + 'Online · ' + x[1] + ' drops in the last hour' + trail;
  if ((x = core.match(/^每格 2 分钟 · 掉线 (\d+) 次$/))) return lead + 'Every 2 min · ' + x[1] + ' drops' + trail;
  if ((x = core.match(/^IP 更换次数：(\d+) 次(.*)$/))) return lead + 'IP changes: ' + x[1] + (x[2] ? x[2].replace('（最近 ', ' (last ').replace('）', ')') : '') + trail;
  if ((x = core.match(/^节点 (\d+) 个 · 在线 (\d+)$/))) return lead + 'Nodes ' + x[1] + ' · online ' + x[2] + trail;
  if ((x = core.match(/^规则 (\d+) \/ (.+)$/))) return lead + 'Rules ' + x[1] + ' / ' + x[2] + trail;
  const en = v => EN[v] || v;
  if ((x = core.match(/^额度 (.+)$/))) return lead + 'Quota ' + en(x[1]) + trail;
  if ((x = core.match(/^已用 (.+)$/))) return lead + 'Used ' + en(x[1]) + trail;
  if ((x = core.match(/^可用范围 (.+)$/))) return lead + 'Available range ' + en(x[1]) + trail;
  if ((x = core.match(/^测试于 (.+)$/))) return lead + 'Tested ' + en(x[1]) + trail;
  if ((x = core.match(/^在线会话（(\d+)）$/))) return lead + 'Active sessions (' + x[1] + ')' + trail;
  if ((x = core.match(/^为 (.+) 开通套餐$/))) return lead + 'Apply plan for ' + x[1] + trail;
  if ((x = core.match(/^兑换成功：(.+)$/))) return lead + 'Redeemed: ' + x[1] + trail;
  if ((x = core.match(/^已生成 (\d+) 个兑换码$/))) return lead + 'Generated ' + x[1] + ' codes' + trail;
  if ((x = core.match(/^已导入 (\d+) 条，失败 (\d+) 条$/))) return lead + 'Imported ' + x[1] + ', failed ' + x[2] + trail;
  if ((x = core.match(/^已导入 (\d+) 条$/))) return lead + 'Imported ' + x[1] + ' rules' + trail;
  if ((x = core.match(/^已删除 (\d+) 台离线服务器$/))) return lead + 'Deleted ' + x[1] + ' offline nodes' + trail;
  if ((x = core.match(/^已删除 (\d+) 台，失败 (\d+) 台$/))) return lead + 'Deleted ' + x[1] + ', failed ' + x[2] + trail;
  if ((x = core.match(/^已(启用|暂停|删除|清零流量) (\d+) 条$/))) {
    const mp = { 启用: 'Enabled', 暂停: 'Paused', 删除: 'Deleted', 清零流量: 'Reset' };
    return lead + mp[x[1]] + ' ' + x[2] + ' rules' + trail;
  }
  if ((x = core.match(/^确定删除规则「(.+)」（端口 (\d+)）吗？$/))) return lead + 'Delete rule "' + x[1] + '" (port ' + x[2] + ')?' + trail;
  if ((x = core.match(/^确定删除「(.+)」吗？组内节点记录也会删除。$/))) return lead + 'Delete "' + x[1] + '"? Node records in this group will also be deleted.' + trail;
  if ((x = core.match(/^确定删除「(.+)」吗？组内的用户会变为无用户组。$/))) return lead + 'Delete "' + x[1] + '"? Users in this group will have no user group.' + trail;
  if ((x = core.match(/^确定删除「(.+)」吗？对应的未使用兑换码将无法兑换。$/))) return lead + 'Delete "' + x[1] + '"? Unused codes for this plan will become invalid.' + trail;
  if ((x = core.match(/^确定删除「(.+)」吗？若服务器上的节点端仍在运行，它会自动重新接入；要彻底移除请先在服务器上卸载。$/))) return lead + 'Delete "' + x[1] + '"? If the agent is still running, it will reconnect automatically. Uninstall it first to remove completely.' + trail;
  if ((x = core.match(/^确定删除 (.+) 吗？其全部转发规则会一并删除，无法恢复。$/))) return lead + 'Delete ' + x[1] + '? All forwarding rules will also be deleted permanently.' + trail;
  if ((x = core.match(/^确定清零 (.+) 的已用流量吗？$/))) return lead + 'Reset used traffic for ' + x[1] + '?' + trail;
  if ((x = core.match(/^确定关闭 (.+) 的两步验证吗？$/))) return lead + 'Disable two-factor authentication for ' + x[1] + '?' + trail;
  if ((x = core.match(/^将对 (\d+) 条规则执行「(.+)」，确定吗？$/))) return lead + 'Apply "' + x[2] + '" to ' + x[1] + ' rules?' + trail;
  if ((x = core.match(/^导出 (\d+) 条规则$/))) return lead + 'Export ' + x[1] + ' rules' + trail;
  if ((x = core.match(/^已生成 (\d+) 个兑换码$/))) return lead + 'Generated ' + x[1] + ' codes' + trail;
  if ((x = core.match(/^限速 (.+)$/))) return lead + 'Speed limit ' + en(x[1]) + trail;
  if ((x = core.match(/^到期 (.+)$/))) return lead + 'Expires ' + en(x[1]) + trail;
  if ((x = core.match(/^入口 (.+)$/))) return lead + 'Entry ' + x[1] + trail;
  if ((x = core.match(/^出口 (.+)$/))) return lead + 'Exit ' + x[1] + trail;
  if ((x = core.match(/^编辑规则 #(\d+)$/))) return lead + 'Edit rule #' + x[1] + trail;
  if ((x = core.match(/^编辑用户 · (.+)$/))) return lead + 'Edit user · ' + x[1] + trail;
  if ((x = core.match(/^编辑设备组 · (.+)$/))) return lead + 'Edit device group · ' + x[1] + trail;
  if ((x = core.match(/^节点配置 · (.+)$/))) return lead + 'Node config · ' + x[1] + trail;
  if ((x = core.match(/^连接地址 (.+)$/))) return lead + 'Connect address ' + x[1] + trail;
  if ((x = core.match(/^(.+)（(.+)x）· 加密隧道$/))) return lead + x[1] + ' (' + x[2] + 'x) · encrypted tunnel' + trail;
  if ((x = core.match(/^(.+)（(.+)x）$/))) return lead + x[1] + ' (' + x[2] + 'x)' + trail;
  if ((x = core.match(/^#0 不使用隧道，直接转发$/))) return lead + '#0 Direct forwarding (no tunnel)' + trail;
  if ((x = core.match(/^(.+) 天 · (.+) Mbps · (.+) 条规则( · 每月重置)?$/))) return lead + x[1] + ' · ' + x[2] + ' Mbps · ' + x[3] + ' rules' + (x[4] ? ' · resets monthly' : '') + trail;
  if ((x = core.match(/^(\d+) 天 · (.+) Mbps$/))) return lead + x[1] + 'd · ' + x[2] + ' Mbps' + trail;
  if ((x = core.match(/^(.+) 天 · (.+) Mbps$/))) return lead + x[1] + ' · ' + x[2] + ' Mbps' + trail;
  if ((x = core.match(/^已用 (.+) \/ (.+)$/))) return lead + 'Used ' + x[1] + ' / ' + x[2] + trail;
  if ((x = core.match(/^(.+) · (\d+) 条规则$/))) return lead + x[1] + ' · ' + x[2] + ' rules' + trail;
  return s;
}
let langObserver = null, langBusy = false;
function translateDom(root = document.body) {
  if (LANG !== 'en' || !root || langBusy) return;
  langBusy = true;
  try {
    const walkText = node => {
      if (!node || node.nodeType !== 3) return;
      const v = node.nodeValue;
      if (!v || !/[\u4e00-\u9fff]/.test(v)) return;
      const t = tr(v);
      if (t !== v) node.nodeValue = t;
    };
    if (root.nodeType === 3) walkText(root);
    else if (root.nodeType === 1) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) walkText(n);
      const els = [root, ...root.querySelectorAll('[title],[placeholder],[aria-label],[data-tip]')];
      for (const el of els) {
        for (const a of ['title', 'placeholder', 'aria-label', 'data-tip']) {
          const v = el.getAttribute?.(a);
          if (v && /[\u4e00-\u9fff]/.test(v)) { const t = tr(v); if (t !== v) el.setAttribute(a, t); }
        }
      }
    }
  } finally { langBusy = false; }
}
function startLangObserver() {
  if (langObserver) { langObserver.disconnect(); langObserver = null; }
  if (LANG !== 'en' || !document.body) return;
  langObserver = new MutationObserver(muts => {
    if (langBusy) return;
    for (const m of muts) {
      if (m.type === 'childList') m.addedNodes.forEach(n => translateDom(n));
      else if (m.type === 'characterData') translateDom(m.target);
      else if (m.type === 'attributes' && m.target?.getAttribute) {
        const v = m.target.getAttribute(m.attributeName);
        if (v && /[\u4e00-\u9fff]/.test(v)) {
          const t = tr(v);
          if (t !== v) { langBusy = true; try { m.target.setAttribute(m.attributeName, t); } finally { langBusy = false; } }
        }
      }
    }
  });
  langObserver.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder', 'aria-label', 'data-tip'] });
}
function refreshLang() {
  if (LANG === 'en') { translateDom(document.body); startLangObserver(); }
  else if (langObserver) { langObserver.disconnect(); langObserver = null; }
}
function toggleLang() {
  LANG = LANG === 'en' ? 'zh' : 'en';
  localSet('lang', LANG);
  document.documentElement.lang = LANG === 'en' ? 'en' : 'zh-CN';
  if (langObserver) { langObserver.disconnect(); langObserver = null; }
  route();
  refreshLang();
}

/* ---------------- 工具 ---------------- */
async function api(path, method = 'GET', body) {
  const opt = { method, headers: { 'x-dk': '1' }, credentials: 'same-origin' };
  if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const r = await fetch(path, opt);
  let j = null;
  try { j = await r.json(); } catch {}
  if (!r.ok) {
    const err = new Error(j?.error || '请求失败（HTTP ' + r.status + '）');
    err.status = r.status;
    // 登录过期：不直接跳走，把当前页面模糊变黑并弹出「已掉线 · 重新登录」
    if (r.status === 401 && S.me && !path.startsWith('/api/auth')) showExpired();
    throw err;
  }
  return j;
}

/* 登录过期遮罩：黑屏 + 模糊盖住管理页面，提示重新登录 */
function showExpired() {
  if ($('#exp-ov')) return;
  if (S.es) { S.es.close(); S.es = null; }
  clearTimeout(S.connTimer); S.connTimer = null;
  clearTimeout(S.connHide); S.connHide = null;
  S.timers.forEach(clearInterval); S.timers = []; // 停掉后台轮询，避免继续报 401
  const ov = document.createElement('div');
  ov.id = 'exp-ov';
  ov.className = 'exp-ov';
  ov.innerHTML = `<div class="exp-card"><div class="exp-ic">${icon('out')}</div><h3>已掉线</h3><p>登录已过期，请重新登录后继续使用</p><button class="btn pri exp-btn" type="button">重新登录</button></div>`;
  document.body.append(ov);
  $('.exp-btn', ov).onclick = relogin;
  requestAnimationFrame(() => ov.classList.add('show'));
}
function hideExpired() { $('#exp-ov')?.remove(); }
function relogin() {
  hideExpired();
  S.me = null;
  if (FULL) { location.replace('/probe.html'); return; }
  if (location.hash && location.hash !== '#/login') location.hash = '#/login';
  else route();
}
function rateParts(Bps) {
  let v = (Bps || 0) * 8;
  const u = ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps'];
  let i = 0;
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return [v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : v.toFixed(0), u[i]];
}
const fmtRate = b => rateParts(b).join(' ');
function fmtBytes(b) {
  b = b || 0;
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return (i === 0 ? b.toFixed(0) : b < 10 ? b.toFixed(2) : b < 100 ? b.toFixed(1) : b.toFixed(0)) + ' ' + u[i];
}
function fmtDur(s) {
  s = Math.floor(s || 0);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (LANG === 'en') return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  return d ? `${d} 天 ${h} 时` : h ? `${h} 时 ${m} 分` : `${m} 分`;
}
const pad = n => String(n).padStart(2, '0');
function fmtTime(t, withDate = true) {
  if (!t) return '—';
  const d = new Date(t);
  return (withDate ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` : '') + `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fmtDate = t => (t ? fmtTime(t).slice(0, 10) : (LANG === 'en' ? 'Never' : '永久'));
function fmtSlot(t, dur = 30 * 60e3) {
  const d = new Date(t), e = new Date(t + dur);
  const day = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const same = d.toDateString() === e.toDateString();
  return `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}–${same ? '' : pad(e.getMonth() + 1) + '-' + pad(e.getDate()) + ' '}${pad(e.getHours())}:${pad(e.getMinutes())}`;
}
function ago(t) {
  if (!t) return LANG === 'en' ? 'Never' : '从未';
  const s = Math.floor((Date.now() - t) / 1000);
  if (LANG === 'en') return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
  return s < 60 ? `${s} 秒前` : s < 3600 ? `${Math.floor(s / 60)} 分钟前` : s < 86400 ? `${Math.floor(s / 3600)} 小时前` : `${Math.floor(s / 86400)} 天前`;
}
function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = tr(msg);
  $('#toasts').append(el);
  setTimeout(() => el.remove(), type === 'err' ? 4200 : 2400);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = document.createElement('textarea');
    t.value = text; document.body.append(t); t.select();
    try { document.execCommand('copy'); } catch {}
    t.remove();
  }
  toast('已复制');
}
const levelCls = p => (p >= 90 ? 'c' : p >= 70 ? 'w' : '');
const flag = n => `<span class="flag">${esc((n.regionCode || '').slice(0, 3) || '··')}</span>`;

/* ---------------- 图标 ---------------- */
const I = {
  probe: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  dash: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  rules: '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
  groups: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  nodes: '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  ug: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  plan: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>',
  me: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  set: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  audit: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="m3 3 18 18"/><path d="M10.6 5.2A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7a10.4 10.4 0 0 0 4.3-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  logo: '<path d="M7 15V5m0 0L3.5 8.5M7 5l3.5 3.5M17 9v10m0 0-3.5-3.5M17 19l3.5-3.5" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
};
const icon = (n, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${I[n]}</svg>`;

/* ---------------- 弹窗 ---------------- */
function modal({ title, body, ok = '保存', cancel = '取消', wide = false, onOk, foot = true }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog"><div class="modal-h"><h2>${esc(title)}</h2><button class="btn ghost icon-btn" data-x>${icon('x')}</button></div>
    <div class="modal-b">${body}</div>${foot ? `<div class="modal-f"><button class="btn" data-x>${esc(cancel)}</button>${onOk ? `<button class="btn pri" data-ok>${esc(ok)}</button>` : ''}</div>` : ''}</div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); m.onClose?.(); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  $$('[data-x]', bg).forEach(b => b.onclick = close);
  const m = { el: bg, close, body: $('.modal-b', bg) };
  const okBtn = $('[data-ok]', bg);
  if (okBtn) okBtn.onclick = async () => {
    okBtn.disabled = true;
    try { if ((await onOk(m)) !== false) close(); }
    catch (e) { toast(e.message, 'err'); }
    finally { okBtn.disabled = false; }
  };
  document.body.append(bg);
  setTimeout(() => $('input,textarea,select', bg)?.focus(), 30);
  return m;
}
function confirmBox(title, text, okText = '确定', danger = true) {
  return new Promise(res => {
    let done = false;
    const m = modal({ title, body: `<div class="sub">${text}</div>`, ok: okText, onOk: () => { done = true; res(true); } });
    if (danger) $('[data-ok]', m.el).className = 'btn danger';
    m.onClose = () => { if (!done) res(false); };
  });
}
function formData(root) {
  const o = {};
  for (const el of $$('[name]', root)) {
    if (el.type === 'checkbox') { if (el.dataset.multi) (o[el.name] ||= []), el.checked && o[el.name].push(el.value); else o[el.name] = el.checked; }
    else o[el.name] = el.value.trim();
  }
  return o;
}
const field = (label, input, hint = '') => `<div class="field"><label>${esc(label)}</label>${input}${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
const inp = (name, val = '', attrs = '') => `<input class="inp" name="${name}" value="${esc(val)}" ${attrs}>`;
const sel = (name, opts, val) => `<select class="inp" name="${name}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(val ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
const chk = (name, label, on) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}> ${esc(label)}</label>`;
// 下拉菜单：items = [[文字, 键, 是否危险]]
function popMenu(btn, items, onPick) {
  $('.menu')?.remove();
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map(([t, k, d]) => `<button data-m="${esc(k)}" ${d ? 'style="color:var(--bad)"' : ''}>${esc(t)}</button>`).join('');
  document.body.append(m);
  const r = btn.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.right + scrollX - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = r.bottom + scrollY + 6 + 'px';
  const off = ev => { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('mousedown', off); } };
  setTimeout(() => document.addEventListener('mousedown', off));
  m.onclick = ev => { const k = ev.target.closest('[data-m]')?.dataset.m; if (!k) return; m.remove(); document.removeEventListener('mousedown', off); onPick(k); };
}

/* ---------------- 图表（Canvas，平滑曲线 + 渐变填充） ---------------- */
function setupCanvas(cv) {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
function smoothPath(ctx, pts) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[Math.max(0, i - 1)], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], [x3, y3] = pts[Math.min(pts.length - 1, i + 2)];
    const t = 0.18;
    let c1y = y1 + (y2 - y0) * t, c2y = y2 - (y3 - y1) * t;
    const lo = Math.min(y1, y2), hi = Math.max(y1, y2);
    c1y = Math.min(Math.max(c1y, lo), hi); c2y = Math.min(Math.max(c2y, lo), hi); // 防止曲线越过数据点（不出现负值）
    ctx.bezierCurveTo(x1 + (x2 - x0) * t, c1y, x2 - (x3 - x1) * t, c2y, x2, y2);
  }
}
// series: [{data:[num], color, glow}], opt: {times, yFmt, grid, pad, max, hoverIdx}
function drawChart(cv, series, opt = {}) {
  const { ctx, w, h } = setupCanvas(cv);
  const P = opt.pad || { l: 0, r: 0, t: 8, b: 0 };
  const n = Math.max(...series.map(s => s.data.length), 0);
  if (n < 2) return null;
  const max = opt.max || niceMax(Math.max(...series.flatMap(s => s.data), 0) * 1.12);
  const cw = w - P.l - P.r, ch = h - P.t - P.b;
  const timeAxis = !!(opt.timeAxis && Array.isArray(opt.times) && opt.times.length > 1);
  const t0 = timeAxis ? opt.times[0] : 0, t1 = timeAxis ? opt.times[opt.times.length - 1] : 0;
  const X = i => timeAxis ? P.l + ((opt.times[i] - t0) / Math.max(1, t1 - t0)) * cw : P.l + (i / (n - 1)) * cw;
  const Y = v => P.t + ch - (Math.max(0, v) / max) * ch;
  if (opt.grid) {
    const gridC = C('grid'), axisC = C('axis');
    ctx.font = '11.5px Cambria, Georgia, serif';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const y = P.t + (ch * i) / 4;
      ctx.strokeStyle = gridC; ctx.lineWidth = 1;
      ctx.setLineDash(i === 4 ? [] : [2, 4]);
      ctx.beginPath(); ctx.moveTo(P.l, Math.round(y) + .5); ctx.lineTo(w - P.r, Math.round(y) + .5); ctx.stroke();
      ctx.setLineDash([]);
      if (opt.yFmt && i < 4) { ctx.fillStyle = axisC; ctx.textAlign = 'right'; ctx.fillText(opt.yFmt(max * (1 - i / 4)), P.l - 10, y); }
    }
    if (opt.times) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = axisC;
      const k = Math.max(2, Math.min(6, Math.floor(cw / 110)));
      for (let j = 0; j <= k; j++) {
        let i;
        if (timeAxis) {
          const target = t0 + (j / k) * (t1 - t0);
          i = 0;
          let best = Infinity;
          for (let q = 0; q < opt.times.length; q++) { const dd = Math.abs(opt.times[q] - target); if (dd < best) { best = dd; i = q; } }
        } else i = Math.round((j / k) * (n - 1));
        const t = opt.times[i];
        if (!t) continue;
        const d = new Date(t);
        const lab = opt.timeFmt ? opt.timeFmt(d) : `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        ctx.textAlign = j === 0 ? 'left' : j === k ? 'right' : 'center';
        ctx.fillText(lab, X(i), h - P.b + 8);
      }
    }
  }
  for (const s of series) {
    const off = n - s.data.length;
    const pts = timeAxis ? s.data.map((v, i) => [X(i), Y(v)]) : s.data.map((v, i) => [X(i + off), Y(v)]);
    if (pts.length < 2) continue;
    const g = ctx.createLinearGradient(0, P.t, 0, P.t + ch);
    g.addColorStop(0, s.color + (s.fillA || '55'));
    g.addColorStop(1, s.color + '00');
    ctx.beginPath(); smoothPath(ctx, pts);
    ctx.lineTo(pts[pts.length - 1][0], P.t + ch); ctx.lineTo(pts[0][0], P.t + ch); ctx.closePath();
    ctx.fillStyle = g; ctx.fill();
    ctx.beginPath(); smoothPath(ctx, pts);
    ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 2;
    if (s.glow) { ctx.shadowColor = s.color; ctx.shadowBlur = s.glow; }
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (opt.endDot) {
      const [ex, ey] = pts[pts.length - 1];
      ctx.beginPath(); ctx.arc(ex, ey, 7, 0, 7); ctx.fillStyle = s.color + '33'; ctx.fill();
      ctx.beginPath(); ctx.arc(ex, ey, 3.2, 0, 7); ctx.fillStyle = s.color; ctx.fill();
    }
  }
  if (opt.hoverIdx != null && opt.hoverIdx >= 0) {
    const x = X(opt.hoverIdx), panelC = C('panel');
    ctx.strokeStyle = C('axis'); ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, P.t); ctx.lineTo(Math.round(x) + .5, P.t + ch); ctx.stroke();
    ctx.setLineDash([]);
    for (const s of series) {
      const off = n - s.data.length, v = timeAxis ? s.data[opt.hoverIdx] : s.data[opt.hoverIdx - off];
      if (v == null) continue;
      ctx.beginPath(); ctx.arc(x, Y(v), 4.5, 0, 7); ctx.fillStyle = panelC; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = s.color; ctx.stroke();
    }
  }
  return { n, X, P, cw, timeAxis, times: opt.times, t0, t1 };
}
// 给图表加悬停提示
function hoverable(wrap, draw, tipHtml) {
  const tip = document.createElement('div');
  tip.className = 'tip';
  wrap.append(tip);
  const cv = $('canvas', wrap);
  const onMove = e => {
    const g = wrap._geo;
    if (!g) return;
    const r = cv.getBoundingClientRect();
    const x = e.clientX - r.left;
    let i;
    if (g.timeAxis && g.times) {
      const target = g.t0 + Math.max(0, Math.min(1, (x - g.P.l) / g.cw)) * (g.t1 - g.t0);
      i = 0;
      let best = Infinity;
      for (let q = 0; q < g.times.length; q++) { const dd = Math.abs(g.times[q] - target); if (dd < best) { best = dd; i = q; } }
    } else i = Math.max(0, Math.min(g.n - 1, Math.round(((x - g.P.l) / g.cw) * (g.n - 1))));
    wrap._hover = i;
    draw();
    tip.innerHTML = tipHtml(i);
    tip.classList.add('show');
    const tx = g.X(i) + 14, tw = tip.offsetWidth;
    tip.style.left = (tx + tw > r.width ? g.X(i) - tw - 14 : tx) + 'px';
    tip.style.top = '8px';
  };
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerdown', onMove);
  cv.addEventListener('pointerleave', () => { wrap._hover = null; tip.classList.remove('show'); draw(); });
  cv.addEventListener('pointercancel', () => { wrap._hover = null; tip.classList.remove('show'); draw(); });
}

/* ---------------- 数字滚动动画 ---------------- */
function tweenRate(el, to) {
  const from = el._v ?? 0;
  el._v = to;
  cancelAnimationFrame(el._raf);
  const t0 = performance.now(), D = 700;
  const step = now => {
    const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3);
    const [v, u] = rateParts(from + (to - from) * e);
    el.innerHTML = `${v}<small>${u}</small>`;
    if (k < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}

/* ---------------- 布局与路由 ---------------- */
const NAV = [
  ['', [['dashboard', '总览', 'dash'], ['rules', '转发规则', 'rules'], ['me', '个人中心', 'me'], ['probe', '探针', 'probe']]],
  ['管理', [['groups', '设备组', 'groups'], ['nodes', '节点', 'nodes'], ['users', '用户', 'users'], ['user-groups', '用户组', 'ug'], ['plans', '套餐与兑换码', 'plan'], ['settings', '系统设置', 'set'], ['audit', '审计日志', 'audit']], true],
];
// 管理权限页面（侧边栏只显示「用户」，其余页面仍可直接通过 #/ 地址访问，权限判断用这个集合）
const ADMIN_PAGES = new Set(['groups', 'nodes', 'users', 'user-groups', 'plans', 'settings', 'audit']);
const PAGES = {};
const TITLES = {
  probe: ['探针', ''], dashboard: ['总览', '流量与账户概览'], rules: ['转发规则', '端口转发与隧道'],
  groups: ['设备组', '入口 / 出口节点分组与对接'], nodes: ['节点', '已接入的服务器'], users: ['用户', '账号、额度与限速'],
  'user-groups': ['用户组', '控制用户可用的设备组'], plans: ['套餐与兑换码', ''], me: ['个人中心', '账户安全与套餐'],
  settings: ['系统设置', ''], audit: ['审计日志', '最近 500 条操作记录'],
};
function cleanup() {
  S.timers.forEach(clearInterval); S.timers = [];
  clearTimeout(S.connTimer); S.connTimer = null;
  clearTimeout(S.connHide); S.connHide = null;
  if (S.es) { S.es.close(); S.es = null; }
  if (S.visFn) { document.removeEventListener('visibilitychange', S.visFn); S.visFn = null; }
  if (S.tipCleanup) { try { S.tipCleanup(); } catch {} S.tipCleanup = null; }
  window.onresize = null;
  document.documentElement.classList.remove('nav-open', 'lg-lock');
  document.body.classList.remove('nav-open');
  $$('.modal-bg, .menu, .ptip, .on-tip, #exp-ov, #cbar').forEach(el => el.remove());
}
function layout(page) {
  if (FULL) {
    app.innerHTML = `<div class="pfull"><div class="pfull-top"><a class="pfull-title" href="/#/dashboard">首页</a>
        <div class="pfull-set"><button class="btn ghost" id="pset">${icon('set')}设置</button>
          <div class="pfull-menu hide" id="pmenu"><button data-k="theme">切换深浅主题</button><button data-k="lang">${LANG === 'en' ? '中文' : 'English'}</button>${S.me ? '<button data-k="logout">退出登录</button>' : ''}</div></div></div>
      <div id="view"></div></div>`;
    $('#pset').onclick = () => $('#pmenu').classList.toggle('hide');
    $('#pmenu').onclick = async e => {
      const k = e.target.dataset.k;
      if (k === 'theme') toggleTheme();
      if (k === 'lang') toggleLang();
      if (k === 'logout') { try { await api('/api/auth/logout', 'POST', {}); } catch {} S.me = null; location.reload(); }
    };
    return $('#view');
  }
  const isAdmin = S.me?.role === 'admin';
  const nav = S.me ? NAV.filter(([, , adm]) => !adm || isAdmin).map(([sec, items]) => (sec ? `<div class="nav-sec">${sec}</div>` : '') +
    items.map(([k, t, ic]) => `<a href="${k === 'probe' ? '/probe.html' : '#/' + k}"${k === 'probe' ? ' target="_blank" rel="noopener"' : ''} class="${k === page ? 'on' : ''}">${icon(ic)}${t}</a>`).join('')).join('') :
    `<a href="/probe.html" target="_blank" rel="noopener" class="on">${icon('probe')}探针</a>`;
  const [title, desc] = TITLES[page] || ['', ''];
  app.innerHTML = `<div class="shell" id="shell"><aside class="side">
      <div class="brand"><img class="logo" src="/logo.png" alt=""><div class="bname">${esc(S.info.siteName)}</div></div>
      <nav class="nav">${nav}</nav>
      <div class="side-foot">${S.me ? `<div class="avatar">${esc(S.me.username[0].toUpperCase())}</div><div class="who"><b>${esc(S.me.username)}</b><span class="muted" style="font-size:12px">${isAdmin ? '管理员' : '用户'}</span></div>
        <button class="btn ghost icon-btn" id="logout" title="退出登录">${icon('out')}</button>` : `<a class="btn pri" style="width:100%" href="#/login">登录</a>`}</div>
    </aside><div class="mask" id="mask"></div>
    <main class="main"><div class="top"><button class="btn ghost icon-btn burger" id="burger">${icon('menu')}</button><h1>${esc(title)}</h1><span class="desc">${esc(desc)}</span><span class="sp"></span><div id="top-r"></div><button class="btn ghost lang-btn" id="lang-btn" title="Language / 语言">${LANG === 'en' ? '中' : 'EN'}</button><button class="btn ghost icon-btn theme-btn" title="切换浅色 / 深色">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button></div><div id="view"></div></main></div>`;
  $('.theme-btn').onclick = toggleTheme;
  $('#lang-btn').onclick = toggleLang;
  const setNavOpen = open => {
    $('#shell').classList.toggle('open', open);
    document.documentElement.classList.toggle('nav-open', open);
    document.body.classList.toggle('nav-open', open);
  };
  $('#burger').onclick = () => setNavOpen(!$('#shell').classList.contains('open'));
  $('#mask').onclick = () => setNavOpen(false);
  const lo = $('#logout');
  if (lo) lo.onclick = async () => { try { await api('/api/auth/logout', 'POST', {}); } catch {} S.me = null; location.hash = '#/login'; };
  return $('#view');
}
async function route() {
  cleanup();
  const page = FULL ? 'probe' : ((location.hash.replace(/^#\/?/, '').split('?')[0]) || '');
  if (!S.me && page !== 'login' && !(page === 'probe' && S.info.publicProbe)) return renderLogin();
  if (page === 'login') return S.me ? (location.hash = '#/dashboard') : renderLogin();
  // 节点探针是独立页面：控制台里不直接显示，而是新开一个探针标签页，控制台保持不动
  if (!FULL && page === 'probe') {
    if (!S.me) return location.replace('/probe.html');
    window.open('/probe.html', '_blank', 'noopener');
    return (location.hash = '#/dashboard');
  }
  const key = PAGES[page] ? page : 'probe';
  if (TITLES[key] && ADMIN_PAGES.has(key) && S.me?.role !== 'admin') return (location.hash = '#/probe');
  S.page = key;
  document.body.dataset.page = key;
  const pageTitle = TITLES[key][0];
  document.title = `${LANG === 'en' ? (EN[pageTitle] || pageTitle) : pageTitle} · ${S.info.siteName}`;
  const view = layout(key);
  try { await PAGES[key](view); }
  catch (e) { view.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);

/* ---------------- 登录 ---------------- */
function renderLogin() {
  document.title = `${LANG === 'en' ? 'Sign in' : '登录'} · ${S.info.siteName}`;
  document.body.dataset.page = 'login';
  document.documentElement.classList.add('lg-lock');
  app.innerHTML = `<div class="lg">
    <div class="lg-bg" aria-hidden="true"><i class="g1"></i><i class="g2"></i><i class="g3"></i><i class="g4"></i></div>
    <header class="lg-top">
      <b class="lg-brand"><img src="/logo.png" alt=""><span>${esc(S.info.siteName)}</span></b>
      <div class="lg-top-r">
        <span class="lg-status"><i></i>${tr('未登录')}</span>
        <button class="lg-ib lg-lang" title="Language / 语言">${LANG === 'en' ? '中' : 'EN'}</button>
        <button class="lg-ib lg-theme" title="切换浅色 / 深色">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button>
      </div>
    </header>
    <main class="lg-stage">
      <section class="lg-card">
        <div class="lg-card-h"><h2>${tr('登录')}</h2></div>
        <form id="lf" autocomplete="on">
          <div id="step1">
            <div class="lg-field"><span class="lg-ico">${icon('me')}</span><input class="lg-inp" name="username" autocomplete="username" required maxlength="64" placeholder="${tr('用户名')}" aria-label="${tr('用户名')}"></div>
            <div class="lg-field"><span class="lg-ico">${icon('lock')}</span><input class="lg-inp" name="password" type="password" autocomplete="current-password" required maxlength="128" placeholder="${tr('密码')}" aria-label="${tr('密码')}"><button type="button" class="lg-eye" id="eye" title="${tr('显示密码')}" aria-label="${tr('显示密码')}">${icon('eye')}</button></div>
          </div>
          <div id="step2" class="hide">
            <div class="lg-field"><span class="lg-ico">${icon('lock')}</span><input class="lg-inp" name="totp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="${tr('两步验证码')}" aria-label="${tr('两步验证码')}"></div>
            <div class="lg-hint">${tr('请打开身份验证器 App 查看')}</div>
          </div>
          <div class="lg-actions">
            <button class="lg-submit" type="submit">${tr('登录')}</button>
            ${S.info.publicProbe ? `<a class="lg-link" href="/probe.html">${tr('查看公开探针')}</a>` : `<span class="lg-note">${tr('请输入账号信息')}</span>`}
          </div>
        </form>
        <div class="lg-card-f">${tr('端到端加密隧道 · 实时节点探针 · 24 小时在线监控')}</div>
      </section>
    </main>
  </div>`;
  $('.lg-theme').onclick = toggleTheme;
  $('.lg-lang').onclick = toggleLang;
  const pwd = $('[name=password]', app), eye = $('#eye', app);
  eye.onclick = () => {
    const show = pwd.type === 'password';
    pwd.type = show ? 'text' : 'password';
    eye.innerHTML = icon(show ? 'eyeOff' : 'eye');
    eye.title = tr(show ? '隐藏密码' : '显示密码');
    pwd.focus();
  };

  const f = $('#lf');
  f.onsubmit = async e => {
    e.preventDefault();
    const b = formData(f), btn = $('.lg-submit', f);
    btn.disabled = true;
    try {
      const r = await api('/api/auth/login', 'POST', b);
      if (r.needTotp) {
        $('#step2').classList.remove('hide');
        const t = $('[name=totp]', f); t.required = true; t.focus();
        return;
      }
      await loadMe();
      location.hash = '#/dashboard';
      route();
    } catch (err) { toast(err.message, 'err'); }
    finally { btn.disabled = false; }
  };
}
function artAnim(cv) {
  if (!cv) return;
  // 缓慢流动的两组曲线：陶土色代表上传，雾蓝色代表下载
  const t0 = performance.now();
  const tick = now => {
    if (!cv.isConnected) return;
    const { ctx, w, h } = setupCanvas(cv);
    const t = ((now || t0) - t0) / 1000;
    const up = C('up'), down = C('down');
    for (let k = 0; k < 14; k++) {
      const isUp = k % 2 === 0, col = isUp ? up : down;
      const base = h * (0.52 + (k - 7) * 0.018), amp = 26 + k * 3, ph = t * (isUp ? 0.35 : -0.28) + k * 0.45;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const y = base + Math.sin(x / 190 + ph) * amp + Math.sin(x / 70 + ph * 1.7) * 6;
        x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.strokeStyle = col + (k < 4 || k > 10 ? '22' : '44');
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    requestAnimationFrame(tick);
  };
  tick();
}

/* ================= 探针 ================= */
/* 国旗（Windows 不显示国旗表情，这里用简化 SVG 绘制常见地区） */
function star(cx, cy, r, fill, rot = -90) {
  const p = [];
  for (let i = 0; i < 10; i++) { const a = ((rot + i * 36) * Math.PI) / 180, rr = i % 2 ? r * 0.4 : r; p.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`); }
  return `<polygon points="${p.join(' ')}" fill="${fill}"/>`;
}
const hs = cols => cols.map((c, i, a) => `<rect y="${(20 / a.length) * i}" width="30" height="${20 / a.length + .2}" fill="${c}"/>`).join('');
const vs = cols => cols.map((c, i, a) => `<rect x="${(30 / a.length) * i}" width="${30 / a.length + .2}" height="20" fill="${c}"/>`).join('');
const FLAGS = {
  CN: `<rect width="30" height="20" fill="#de2910"/>${star(6, 6, 3.6, '#ffde00')}${star(11.5, 2.6, 1.1, '#ffde00')}${star(13.5, 5, 1.1, '#ffde00')}${star(13.5, 8.2, 1.1, '#ffde00')}${star(11.5, 10.4, 1.1, '#ffde00')}`,
  HK: `<rect width="30" height="20" fill="#de2910"/>${[0, 72, 144, 216, 288].map(a => `<ellipse cx="15" cy="6.6" rx="1.9" ry="3.4" fill="#fff" transform="rotate(${a} 15 10)"/>`).join('')}`,
  MO: `<rect width="30" height="20" fill="#00785e"/><circle cx="15" cy="11" r="4" fill="#fff"/>${star(15, 4.5, 1.6, '#fbd116')}`,
  TW: `<rect width="30" height="20" fill="#fe0000"/><rect width="15" height="10" fill="#000095"/><circle cx="7.5" cy="5" r="2.6" fill="#fff"/>`,
  JP: `<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="6" fill="#bc002d"/>`,
  KR: `<rect width="30" height="20" fill="#fff"/><path d="M10.5 10a4.5 4.5 0 0 1 9 0z" fill="#cd2e3a"/><path d="M10.5 10a4.5 4.5 0 0 0 9 0z" fill="#0047a0"/>`,
  SG: `${hs(['#ef3340', '#fff'])}<circle cx="6.5" cy="5" r="3.4" fill="#fff"/><circle cx="8" cy="5" r="3.2" fill="#ef3340"/>${[[9.5, 3], [11.6, 4.4], [10.8, 6.8], [8.4, 6.8], [7.8, 4.4]].map(([x, y]) => star(x, y, .75, '#fff')).join('')}`,
  US: `${hs(['#b22234', '#fff', '#b22234', '#fff', '#b22234', '#fff', '#b22234'])}<rect width="13" height="10.8" fill="#3c3b6e"/>${[2, 5, 8, 11].flatMap(x => [2.3, 5.4, 8.5].map(y => `<circle cx="${x + .5}" cy="${y}" r=".6" fill="#fff"/>`)).join('')}`,
  CA: `${vs(['#d52b1e', '#fff', '#fff', '#d52b1e'])}${star(15, 10, 4.2, '#d52b1e')}`,
  GB: `<rect width="30" height="20" fill="#012169"/><path d="M0 0l30 20M30 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0l30 20M30 0L0 20" stroke="#c8102e" stroke-width="1.4"/><path d="M15 0v20M0 10h30" stroke="#fff" stroke-width="6"/><path d="M15 0v20M0 10h30" stroke="#c8102e" stroke-width="3.4"/>`,
  DE: hs(['#000', '#dd0000', '#ffce00']), FR: vs(['#0055a4', '#fff', '#ef4135']), IT: vs(['#009246', '#fff', '#ce2b37']), NL: hs(['#ae1c28', '#fff', '#21468b']),
  RU: hs(['#fff', '#0039a6', '#d52b1e']), ID: hs(['#ce1126', '#fff']), PL: hs(['#fff', '#dc143c']), UA: hs(['#0057b7', '#ffd700']), FI: `<rect width="30" height="20" fill="#fff"/><path d="M11 0v20M0 10h30" stroke="#002f6c" stroke-width="4.5"/>`,
  SE: `<rect width="30" height="20" fill="#006aa7"/><path d="M11 0v20M0 10h30" stroke="#fecc00" stroke-width="4"/>`, CH: `<rect width="30" height="20" fill="#d52b1e"/><path d="M15 4.5v11M9.5 10h11" stroke="#fff" stroke-width="3.4"/>`,
  VN: `<rect width="30" height="20" fill="#da251d"/>${star(15, 10.4, 6, '#ffcd00')}`, TR: `<rect width="30" height="20" fill="#e30a17"/><circle cx="11" cy="10" r="5" fill="#fff"/><circle cx="12.3" cy="10" r="4" fill="#e30a17"/>${star(17.5, 10, 2.2, '#fff', 0)}`,
  TH: hs(['#a51931', '#f4f5f8', '#2d2a4a', '#2d2a4a', '#f4f5f8', '#a51931']), IN: `${hs(['#ff9933', '#fff', '#138808'])}<circle cx="15" cy="10" r="2.6" fill="none" stroke="#000080" stroke-width=".8"/>`,
  MY: `${hs(['#cc0001', '#fff', '#cc0001', '#fff', '#cc0001', '#fff', '#cc0001'])}<rect width="15" height="11.4" fill="#010066"/><circle cx="6" cy="5.7" r="3.6" fill="#fc0"/><circle cx="7.2" cy="5.7" r="3" fill="#010066"/>${star(11, 5.7, 2, '#fc0')}`,
  PH: `${hs(['#0038a8', '#ce1126'])}<path d="M0 0l12 10L0 20z" fill="#fff"/><circle cx="4.5" cy="10" r="1.8" fill="#fcd116"/>`,
  AU: `<rect width="30" height="20" fill="#012169"/>${star(7, 15, 2.2, '#fff')}${star(23, 5, 1.2, '#fff')}${star(20, 10, 1.2, '#fff')}${star(23, 16, 1.2, '#fff')}${star(26, 9, 1, '#fff')}`,
  BR: `<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.5L27 10 15 17.5 3 10z" fill="#ffdf00"/><circle cx="15" cy="10" r="4" fill="#002776"/>`,
  AE: `${hs(['#00732f', '#fff', '#000'])}<rect width="8" height="20" fill="#ff0000"/>`, KZ: `<rect width="30" height="20" fill="#00afca"/><circle cx="15" cy="9" r="3.2" fill="#fec50c"/>`,
  MN: `${vs(['#c4272f', '#015197', '#c4272f'])}`, KH: `${hs(['#032ea1', '#e00025', '#e00025', '#032ea1'])}<rect x="11" y="7.5" width="8" height="5" fill="#fff"/>`,
  ES: `${hs(['#aa151b', '#f1bf00', '#f1bf00', '#aa151b'])}`, IE: vs(['#169b62', '#fff', '#ff883e']), AT: hs(['#ed2939', '#fff', '#ed2939']), BE: vs(['#000', '#fae042', '#ed2939']),
};
function flagHtml(code) {
  code = String(code || '').toUpperCase();
  if (code === 'UK') code = 'GB';
  if (FLAGS[code]) return `<span class="fl" title="${esc(code)}"><svg viewBox="0 0 30 20" preserveAspectRatio="none">${FLAGS[code]}</svg></span>`;
  return `<span class="fl fl-t" title="${esc(code)}">${esc(code.slice(0, 3) || '?')}</span>`;
}
const SVG_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5M5 15v4h14v-4"/></svg>';
const SVG_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 15v4h14v-4"/></svg>';
const ST_ICON = {
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="m8.3 12.2 2.5 2.5 5-5.2"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.4v.1"/></svg>',
  bad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6m0-6-6 6"/></svg>',
};
const nodeState = n => (!n.online ? 'bad' : n.drops ? 'warn' : 'ok');
const stateText = n => {
  if (!n.online) {
    const tail = n.offSince ? ' · ' + ago(n.offSince).replace('前', '').replace(' ago', '') : '';
    return LANG === 'en' ? `Offline${tail}` : `离线${tail}`;
  }
  if (n.drops) return LANG === 'en' ? `Online · ${n.drops} drops in the last hour` : `在线 · 近 1 小时掉线 ${n.drops} 次`;
  return LANG === 'en' ? 'Online' : '在线';
};
const rateLine = (b, dir) => `${rateParts(b).join('')}<i class="${dir}">${dir === 'u' ? '↑' : '↓'}</i>`;

/* ================= 探针（按 nyanpass 节点状态页 1:1 布局） ================= */
// nyanpass 风格数字：速率固定两位小数，如 76.80Mbps；流量如 497.01MB；开机不足 1 天显示 00:42:14
function nyRate(Bps) {
  let v = (Bps || 0) * 8, i = 0;
  const u = ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps'];
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return v.toFixed(2) + u[i];
}
// 速率颜色：黑白灰三段显示。100Mbps 以下正文色，100~400Mbps 灰色，400Mbps 及以上加亮/加粗色
function speedColor(Bps) {
  const mbps = (Bps || 0) * 8 / 1e6;
  if (mbps < 100) return 'var(--ny-text)';
  if (mbps < 400) return '#ff8c00';
  return '#ff2828';
}
function nyBytes(b) {
  b = b || 0;
  let i = 0;
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return b.toFixed(2) + u[i];
}
function nyUptime(s) {
  s = Math.floor(s || 0);
  if (s >= 86400) return Math.floor(s / 86400) + ' 天';
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
const ICON_TERM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="m7 10 3 2.5L7 15M12.5 15H17"/></svg>';
const ICON_INFO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/></svg>';

const ICON_UNINST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 3v8"/><path d="M6.3 6.3a8 8 0 1 0 11.4 0"/></svg>';
const ICON_DEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';

const ICON_CHART = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19h16"/><path d="m5 15 4-5 4 3 6-7"/></svg>';

/* 探针页面底部连接状态条：正在连接（第 N/3 次）→ 连接成功 / 连接失败（可点重试） */
function connBar() {
  let el = $('#cbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cbar';
    el.className = 'conn-bar';
    el.innerHTML = `<i class="cb-dot"></i><span id="cb-txt"></span><button type="button" id="cb-retry" hidden>重试</button>`;
    (app || document.body).append(el);
  }
  return el;
}
function showConn(state, n = 1, onRetry) {
  const el = connBar();
  const txt = $('#cb-txt', el), btn = $('#cb-retry', el);
  el.className = 'conn-bar show ' + state;
  btn.hidden = state !== 'fail';
  btn.onclick = onRetry || null;
  if (state === 'connecting') txt.textContent = `正在连接…（第 ${Math.min(n, 3)}/3 次）`;
  else if (state === 'ok') txt.textContent = '连接成功';
  else if (state === 'fail') txt.textContent = '连接失败，请检查网络';
  clearTimeout(S.connHide); S.connHide = null;
  if (state === 'ok') S.connHide = setTimeout(() => el.classList.remove('show'), 2000);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

PAGES.probe = async view => {
  const admin = S.me?.role === 'admin';
  // 打开探针时底部先显示「正在连接…（第 N/3 次）」，连不上最多试 3 次
  let snap = null;
  for (let i = 1; !snap; i++) {
    showConn('connecting', i);
    try { snap = await api('/api/probe'); }
    catch (e) {
      if (e.status === 401) return; // 登录过期：遮罩已弹出
      if (i >= 3) { showConn('fail', 3, () => route()); throw e; }
      await sleep(1200);
    }
  }
  const groupsOf = s => { const m = new Map(); for (const n of s.nodes) if (!m.has(n.groupId)) m.set(n.groupId, n.group); return [...m]; };
  let groups = groupsOf(snap);
  if (S.probeGroup !== 'all' && !groups.some(([id]) => id === S.probeGroup)) S.probeGroup = 'all';
  const prevOnline = new Map(snap.nodes.map(n => [n.id, n.online]));

  view.innerHTML = `<div class="ny">
    <div class="ny-tabs"><span>分组</span><div id="gtabs"></div></div>
    <div class="ny-sum" id="sum"></div>
    <div id="glist"></div></div>`;

  const visible = () => snap.nodes.filter(n => S.probeGroup === 'all' || n.groupId === S.probeGroup);
  const tabs = () => { $('#gtabs').innerHTML = [['all', '所有'], ...groups].map(([id, name]) => `<button class="${S.probeGroup === id ? 'on' : ''}" data-g="${esc(id)}">${esc(name)}</button>`).join(''); };
  $('#gtabs').onclick = e => { const b = e.target.closest('[data-g]'); if (!b) return; S.probeGroup = b.dataset.g; tabs(); render(true); };

  // IP 更换次数只放在 IP 悬停提示里（不在出口 IP 列直接显示）
  const showIp = n => admin && n.showIp !== false;
  const ipTip = n => {
    const lines = showIp(n) ? [n.ip4 || n.ip, n.ip6].filter(Boolean) : [];
    lines.push(LANG === 'en'
      ? `IP changes: ${n.ipChanges || 0}${n.ipChangedAt ? ' (last ' + ago(n.ipChangedAt) + ')' : ''}`
      : `IP 更换次数：${n.ipChanges || 0} 次${n.ipChangedAt ? '（最近 ' + ago(n.ipChangedAt) + '）' : ''}`);
    return lines.join('\n');
  };
  // 进度条只建一次，之后每帧只改宽度和数字，不重建 DOM，避免卡顿
  const barHtml = cls => `<div class="ny-bar ${cls}"><i style="width:0%"></i><b>0.0%</b></div>`;
  const rowHtml = n => {
    const st = nodeState(n);
    // 出口 IP 列：管理员且设备组允许时看 IPv4 / IPv6；其他人看节点名称
    const ipCell = showIp(n) ? `${esc(n.ip4 || n.ip || '—')}${n.ip6 ? `<br>${esc(n.ip6)}` : ''}` : esc(n.name);
    return `<tr data-id="${esc(n.id)}" class="${n.online ? '' : 'off'}">
      <td><span class="ny-st ${st}" data-tip="${esc(n.name + ' · ' + stateText(n))}">${ST_ICON[st]}</span></td>
      <td>${flagHtml(n.regionCode)}</td>
      <td>${flagHtml(n.regionCode6)}</td>
      ${admin ? `<td class="ny-ip">${ipCell}</td>` : ''}
      <td data-f="rate"></td><td data-f="uptime"></td><td data-f="traffic"></td>
      <td data-f="cpu">${barHtml('cpu')}</td><td data-f="mem">${barHtml('mem')}</td><td data-f="disk">${barHtml('disk')}</td>
      <td><div class="ny-ops">${admin ? `<button data-a="term" title="${n.online ? '终端（直接进入服务器）' : '节点离线，无法打开终端'}"${n.online ? '' : ' disabled'}>${ICON_TERM}</button>` : `<button data-a="chart" title="24 小时曲线">${ICON_CHART}</button>`}<button data-a="info" title="详情">${ICON_INFO}</button>${admin ? `<button data-a="uninst" title="卸载探针" class="warn">${ICON_UNINST}</button>` : ''}${admin ? `<button data-a="del" title="删除所有离线服务器" class="danger"${n.online ? ' hidden' : ''}>${ICON_DEL}</button>` : ''}</div></td></tr>`;
  };
  // 只在内容真正变化时才写 DOM（缓存在元素上比较）
  const setH = (el, k, v) => { const x = $(`[data-f="${k}"]`, el); if (x && x._v !== v) { x._v = v; x.innerHTML = v; } };

  const fmtT = t => t ? new Date(t).toLocaleString('zh-CN', { hour12: false }).replace(/-/g, '/') : '—';
  // 补机状态用的短时间：只显示 月/日 时:分，列宽固定，文字不会忽长忽短
  const shortT = t => t ? new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
  // 每次收到新数据直接显示（不做插值动画），与之前的探针显示方式一致
  const update = n => {
    const el = $(`#glist tr[data-id="${CSS.escape(n.id)}"]`);
    if (!el) return;
    // 离线后继续显示最后关机时的速度、流量、CPU / 内存 / 存储等数据
    setH(el, 'rate', `<span style="color:${speedColor(n.up)}">${nyRate(n.up)}<i class="u">↑</i></span><br><span style="color:${speedColor(n.down)}">${nyRate(n.down)}<i class="d">↓</i></span>`);
    setH(el, 'uptime', n.uptime ? nyUptime(n.uptime) : `<span class="ny-off">${n.online ? '—' : (LANG === 'en' ? 'Offline' : '离线')}</span>`);
    setH(el, 'traffic', `${nyBytes(n.txTotal)}<i class="u">↑</i><br>${nyBytes(n.rxTotal)}<i class="d">↓</i>`);
    const tip = (k, text) => { const x = $(`[data-f="${k}"]`, el); if (x) x.dataset.tip = text; };
    // 鼠标悬停提示：速率看连接数，开机时长看时间，CPU/内存/存储看明细，IP 看完整地址
    const bootAt = n.uptime ? (n.lastSeen || Date.now()) - n.uptime * 1000 : 0;
    if (LANG === 'en') {
      tip('rate', `TCP connections: ${n.tcp ?? 0}\nUDP relay sessions: ${n.udp ?? 0}`);
      tip('uptime', `Boot time: ${bootAt ? fmtT(bootAt) : '—'}\nLast seen: ${fmtT(n.lastSeen)}\nLast sync: ${fmtT(n.lastSeen)}`);
      tip('traffic', `Total upload: ${nyBytes(n.txTotal)}\nTotal download: ${nyBytes(n.rxTotal)}`);
      tip('cpu', `CPU: ${(n.cpu || 0).toFixed(1)}% · ${n.cores || '?'} cores`);
      tip('mem', `Memory: ${nyBytes(n.memUsed)} / ${nyBytes(n.memTotal)}`);
      tip('disk', `Storage: ${nyBytes(n.diskUsed)} / ${nyBytes(n.diskTotal)}`);
    } else {
      tip('rate', `TCP 连接：${n.tcp ?? 0}\nUDP 转发会话：${n.udp ?? 0}`);
      tip('uptime', `开机启动时间：${bootAt ? fmtT(bootAt) : '—'}\n最近在线：${fmtT(n.lastSeen)}\n最近同步：${fmtT(n.lastSeen)}`);
      tip('traffic', `累计上传：${nyBytes(n.txTotal)}\n累计下载：${nyBytes(n.rxTotal)}`);
      tip('cpu', `CPU：${(n.cpu || 0).toFixed(1)}% · ${n.cores || '?'} 核`);
      tip('mem', `内存：${nyBytes(n.memUsed)} / ${nyBytes(n.memTotal)}`);
      tip('disk', `存储：${nyBytes(n.diskUsed)} / ${nyBytes(n.diskTotal)}`);
    }
    const ipCell = el.querySelector('.ny-ip');
    if (ipCell) ipCell.dataset.tip = ipTip(n);
    for (const k of ['cpu', 'mem', 'disk']) {
      const v = n[k] || 0;
      const b = $(`[data-f="${k}"] .ny-bar`, el);
      if (!b) continue;
      b.firstElementChild.style.width = `${Math.min(100, v).toFixed(1)}%`;
      b.lastElementChild.textContent = `${v.toFixed(1)}%`;
    }
    const st = nodeState(n), s = $('.ny-st', el);
    if (!s.classList.contains(st)) { s.className = 'ny-st ' + st; s.innerHTML = ST_ICON[st]; }
    s.dataset.tip = n.name + ' · ' + stateText(n);
    el.classList.toggle('off', !n.online);
    // 在线状态变化时同步按钮：终端只能连在线节点，删除只给离线节点
    const tb = $('[data-a="term"]', el);
    if (tb && tb.disabled === !!n.online) { tb.disabled = !n.online; tb.title = n.online ? '终端（直接进入服务器）' : '节点离线，无法打开终端'; }
    const db = $('[data-a="del"]', el);
    if (db) db.hidden = !!n.online;
  };
  const groupSpeedHtml = id => {
    const ns = snap.nodes.filter(n => n.groupId === id && n.online);
    const up = ns.reduce((s, n) => s + (n.up || 0), 0), down = ns.reduce((s, n) => s + (n.down || 0), 0);
    return `<span>${SVG_UP}${nyRate(up)}</span><span>${SVG_DOWN}${nyRate(down)}</span>`;
  };
  const tableHead = `<thead><tr><th>状态</th><th>v4 地区</th><th>v6 地区</th>${admin ? '<th>出口 IP</th>' : ''}<th>速率</th><th>开机时长</th><th>流量</th><th>CPU</th><th>RAM</th><th>存储</th><th>操作</th></tr></thead>`;
  let sig = '';
  function render(force) {
    const gs = S.probeGroup === 'all' ? groups : groups.filter(([id]) => id === S.probeGroup);
    const list = gs.flatMap(([id]) => snap.nodes.filter(n => n.groupId === id));
    const on = list.filter(n => n.online).length;
    const gname = S.probeGroup === 'all' ? (LANG === 'en' ? 'All groups' : '所有分组') : (groups.find(([id]) => id === S.probeGroup)?.[1] || '');
    $('#sum').innerHTML = LANG === 'en'
      ? `${esc(gname)}: ${list.length} nodes, ${on} online${list.length - on ? `, <span class="ny-off">${list.length - on} offline</span>` : ''}`
      : `${esc(gname)}: 共 ${list.length} 个服务器，${on} 个服务器在线${list.length - on ? `，<span class="ny-off">${list.length - on} 个服务器离线</span>` : ''}`;
    const s = gs.map(([id]) => id + ':' + snap.nodes.filter(n => n.groupId === id).map(n => n.id).join(',')).join('|');
    if (force || s !== sig) {
      sig = s;
      const col = admin ? 11 : 10;
      $('#glist').innerHTML = gs.length ? gs.map(([id, name]) => {
        const ns = snap.nodes.filter(n => n.groupId === id);
        return `<section class="ny-gsec" data-g="${esc(id)}">
          <div class="ny-ghead"><div class="ny-chip"><span class="ny-gname">${esc(name)} | ID: ${esc(id)}</span><span class="ny-gspeed" data-gspeed="${esc(id)}">${groupSpeedHtml(id)}</span></div></div>
          <div class="ny-body"><table class="ny-tbl ${admin ? 'tbl-admin' : 'tbl-user'}">${tableHead}<tbody>${ns.length ? ns.map(rowHtml).join('') : `<tr><td colspan="${col}" class="ny-empty">${LANG === 'en' ? 'No servers in this group' : '该分组没有服务器'}</td></tr>`}</tbody></table></div>
        </section>`;
      }).join('') : `<div class="ny-empty ny-empty-box">${snap.nodes.length ? (LANG === 'en' ? 'No servers in this group' : '该分组没有服务器') : (LANG === 'en' ? 'No nodes connected yet. Copy the install command from "Device Groups → Connect" and run it on your server.' : '还没有节点接入。在「设备组 → 对接」复制安装命令到服务器执行即可。')}</div>`;
    }
    for (const [id] of gs) {
      const el = $(`#glist [data-gspeed="${CSS.escape(id)}"]`);
      if (el) el.innerHTML = groupSpeedHtml(id);
    }
    for (const n of list) update(n);
  }
  // 悬停提示：自定义浮层，数据每 1.5 秒更新时只改文字，不会像原生 title 那样闪烁或收起
  const ptip = document.createElement('div');
  ptip.className = 'ptip';
  document.body.append(ptip);
  let tipHover = null, tipX = 0, tipY = 0;
  const paintTip = () => {
    const txt = tipHover && tipHover.isConnected ? tipHover.dataset.tip : '';
    if (!txt) { ptip.classList.remove('show'); return; }
    ptip.textContent = txt;
    const w = ptip.offsetWidth, h = ptip.offsetHeight;
    let x = tipX + 14, y = tipY + 16;
    if (x + w > innerWidth - 8) x = tipX - w - 14;
    if (y + h > innerHeight - 8) y = tipY - h - 10;
    ptip.style.left = Math.max(8, x) + 'px';
    ptip.style.top = Math.max(8, y) + 'px';
    ptip.classList.add('show');
  };
  const tbody = $('#glist');
  // 鼠标：移动时显示，移出表格时隐藏。手机（触屏）：点一下显示，再点同一处或点别处即关闭
  let touchAt = 0;
  tbody.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return;
    touchAt = Date.now();
    const t = e.target.closest('[data-tip]');
    if (!t || t === tipHover) { tipHover = null; }
    else { tipHover = t; tipX = e.clientX; tipY = e.clientY; }
    paintTip();
  });
  tbody.addEventListener('mousemove', e => {
    if (Date.now() - touchAt < 800) return; // 触屏点击后浏览器会补发 mousemove，忽略它，避免刚关掉又打开
    tipX = e.clientX; tipY = e.clientY; tipHover = e.target.closest('[data-tip]'); paintTip();
  });
  tbody.addEventListener('mouseleave', () => { tipHover = null; paintTip(); });
  const offTouch = e => {
    if (!tbody.isConnected) { document.removeEventListener('pointerdown', offTouch); return; }
    if (e.pointerType === 'touch' && !tbody.contains(e.target) && !ptip.contains(e.target)) { tipHover = null; paintTip(); }
  };
  document.addEventListener('pointerdown', offTouch);
  S.timers.push(setInterval(paintTip, 500));
  tbody.onclick = async e => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const id = tr.dataset.id, b = e.target.closest('[data-a]');
    const act = b?.dataset.a;
    if (act === 'term') { window.open('/terminal.html#' + encodeURIComponent(id), '_blank'); return; }
    if (act === 'chart') return nodeDetail(id, '24h');
    if (act === 'uninst' || act === 'del') {
      const n = snap.nodes.find(x => x.id === id);
      const name = esc(n?.name || '');
      if (act === 'uninst') {
        if (!await confirmBox('卸载探针', `确定让「${name}」卸载探针吗？在线节点几秒内执行；离线节点要等它上线后才执行。`, '卸载')) return;
        try { await api(`/api/admin/nodes/${encodeURIComponent(id)}/uninstall`, 'POST'); toast('已下发卸载指令'); }
        catch (err) { toast(err.message, 'err'); }
      } else {
        // 删除按钮：一次删除所有离线服务器（在线的不动）
        const offs = snap.nodes.filter(x => !x.online);
        if (!offs.length) return toast('没有离线的服务器', 'err');
        if (!await confirmBox('删除所有离线服务器', `确定删除全部 ${offs.length} 台离线服务器的记录吗？如果它们的探针还在运行，会自动重新接入，建议先卸载探针。`, '删除全部')) return;
        let okN = 0, failN = 0;
        for (const x of offs) {
          try { await api(`/api/admin/nodes/${encodeURIComponent(x.id)}`, 'DELETE'); okN++; }
          catch { failN++; }
        }
        snap.nodes = snap.nodes.filter(x => x.online);
        render(true);
        toast(failN ? `已删除 ${okN} 台，失败 ${failN} 台` : `已删除 ${okN} 台离线服务器`, failN ? 'err' : undefined);
      }
      return;
    }
    // 只有点「详情」按钮才打开曲线弹窗，点行内其他地方不再弹出（手机端点按用来显示悬停提示）
    if (act === 'info') return nodeDetail(id, 'live');
  };
  tabs(); render(true);

  // 实时推送；节点掉线 / 恢复时弹出提醒
  // 长时间没打开 / 断线后重连：底部提示「正在连接…（第 N/3 次）」，最多试 3 次，连上后提示「连接成功」
  let es = null, esTry = 0, esStopped = false;
  const closeEs = () => { if (S.es) { S.es.close(); S.es = null; } es = null; };
  const retryConnect = () => {
    if (esStopped || !view.isConnected || $('#exp-ov')) return;
    if (esTry >= 3) { showConn('fail', 3, () => { esTry = 0; connectProbe(); }); return; }
    esTry++;
    showConn('connecting', esTry);
    clearTimeout(S.connTimer);
    S.connTimer = setTimeout(connectProbe, 1500);
  };
  async function connectProbe() {
    if (esStopped || !view.isConnected || $('#exp-ov')) return;
    closeEs();
    // 先确认登录是否过期：过期直接弹出黑屏模糊的「已掉线」遮罩
    try {
      const r = await fetch(S.me ? '/api/me' : '/api/probe', { headers: { 'x-dk': '1' }, credentials: 'same-origin' });
      if (r.status === 401) { showExpired(); return; }
    } catch { /* 网络断开：下面继续重试 */ }
    if (esStopped || !view.isConnected || $('#exp-ov')) return;
    es = new EventSource('/api/probe/stream');
    S.es = es;
    es.onopen = () => { esTry = 0; showConn('ok'); };
    es.onerror = () => {
      if (S.es !== es) return;
      closeEs();
      retryConnect();
    };
    es.addEventListener('snap', ev => {
      snap = JSON.parse(ev.data);
      for (const n of snap.nodes) {
        const was = prevOnline.get(n.id);
        if (was === true && !n.online) toast(`⚠ ${n.name} 掉线了`, 'err');
        if (was === false && n.online) toast(`${n.name} 已恢复在线`);
        prevOnline.set(n.id, n.online);
      }
      const g2 = groupsOf(snap);
      if (JSON.stringify(g2) !== JSON.stringify(groups)) { groups = g2; tabs(); }
      render(false);
    });
  }
  // 标签页长时间在后台后切回来：检查登录是否过期；推送断了就重新连接
  let hiddenAt = 0;
  const onVis = () => {
    if (!view.isConnected) { document.removeEventListener('visibilitychange', onVis); return; }
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 60e3 && S.me) {
      fetch('/api/me', { headers: { 'x-dk': '1' }, credentials: 'same-origin' })
        .then(r => { if (r.status === 401) showExpired(); }).catch(() => {});
    }
    hiddenAt = 0;
    if (!S.es && !S.connTimer && !esStopped && !$('#exp-ov')) { esTry = 0; connectProbe(); }
  };
  S.visFn = onVis;
  document.addEventListener('visibilitychange', onVis);
  connectProbe();
};

async function nodeDetail(id, initRange = 'live') {
  let d;
  try { d = await api('/api/probe/node/' + encodeURIComponent(id)); } catch (e) { return toast(e.message, 'err'); }
  let n = d.node;
  let range = initRange;
  const kvHtml = n => `<div><span>CPU</span><b>${(n.cpu || 0).toFixed(1)}% · ${n.cores || '?'} 核</b></div>
      <div><span>内存</span><b>${(n.mem || 0).toFixed(1)}% · ${fmtBytes(n.memUsed)} / ${fmtBytes(n.memTotal)}</b></div>
      <div><span>硬盘</span><b>${(n.disk || 0).toFixed(1)}% · ${fmtBytes(n.diskUsed)} / ${fmtBytes(n.diskTotal)}</b></div>
      <div><span>负载</span><b>${[n.load1, n.load5, n.load15].map(x => (x || 0).toFixed(2)).join(' / ')}</b></div>
      <div><span>连接</span><b>TCP ${n.tcp ?? 0} · UDP ${n.udp ?? 0} · 转发 ${n.relay ?? 0}</b></div>
      <div><span>在线时长</span><b>${n.online ? fmtDur(n.uptime) : '离线，最后在线 ' + ago(n.lastSeen)}</b></div>
      <div><span>系统</span><b>${esc(n.os || '—')} · ${esc(n.arch || '')}</b></div>
      <div><span>处理器</span><b>${esc(n.cpuModel || '—')}</b></div>
      <div><span>${n.ip !== undefined && n.showIp !== false ? '公网 IP' : '节点端版本'}</span><b>${esc(n.ip !== undefined && n.showIp !== false ? (n.ip || '—') : (n.version || '—'))}</b></div>`;
  // IP 更换次数已移到探针页的 IP 列 / IP 悬停提示
  const m = modal({
    title: n.name, wide: true, foot: false,
    body: `<div style="display:flex;gap:8px;align-items:center;margin:-4px 0 14px;flex-wrap:wrap">${flagHtml(n.regionCode)}<span class="pill ${{ ok: 'ok', warn: 'warn', bad: 'bad' }[nodeState(n)]}"><span class="dot ${nodeState(n)}"></span>${esc(stateText(n))}</span><span class="pill ${n.type === 'entry' ? 'pri' : 'vio'}">${esc(n.group)} · ${n.type === 'entry' ? '入口' : '出口'}</span>${n.region ? `<span class="pill">${esc(n.region)}</span>` : ''}<span class="sp" style="flex:1"></span><div class="seg" id="rg">${[['live', '实时'], ['1h', '1 小时'], ['24h', '24 小时']].map(([k, t]) => `<button data-r="${k}" class="${k === range ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div class="detail-speeds">
      <div class="ns u"><span><i></i>实时上传 ↑</span><b class="num" id="d-up">${rateParts(n.up).join('<small>') + '</small>'}</b></div>
      <div class="ns d"><span><i></i>实时下载 ↓</span><b class="num" id="d-down">${rateParts(n.down).join('<small>') + '</small>'}</b></div>
      <div class="ns"><span>累计上传</span><b class="num" id="d-tx" style="font-size:21px">${fmtBytes(n.txTotal)}</b></div>
      <div class="ns"><span>累计下载</span><b class="num" id="d-rx" style="font-size:21px">${fmtBytes(n.rxTotal)}</b></div></div>
    <div class="dt-chart">
      <div class="dt-chart-h"><div class="dt-sum" id="d-sum"></div><div class="dt-range" id="d-range"></div></div>
      <div class="big-chart" id="dc"><canvas></canvas></div>
    </div>
    <div class="avail"><div class="avail-h"><span>近 1 小时在线情况</span><span class="muted" id="d-drops">每格 2 分钟 · ${n.drops ? `<b class="warn-c">掉线 ${n.drops} 次</b>` : '无掉线'}</span></div>
      <div class="avail-bar" id="d-avail">${(n.avail || []).map(v => `<i class="${v < 0 ? 'na' : v >= 0.99 ? 'ok' : v > 0 ? 'warn' : 'bad'}" title="${v < 0 ? '无数据' : Math.round(v * 100) + '% 在线'}"></i>`).join('')}</div>
      <div class="avail-h muted" style="font-size:11.5px"><span>60 分钟前</span><span>现在</span></div></div>
    <div class="kv" id="d-kv">${kvHtml(n)}</div>`,
  });
  const wrap = $('#dc', m.el);
  const sumEl = $('#d-sum', m.el), rangeEl = $('#d-range', m.el);
  const data = () => {
    const now = Date.now();
    if (range === 'live') return (n.hist || []).filter(x => x.t >= now - 5 * 60e3).map(x => ({ t: x.t, up: x.up || 0, down: x.down || 0, cpu: x.cpu, mem: x.mem, on: x.on }));
    const mins = (d.minutes || []).filter(x => x.t <= now + 60e3);
    return range === '1h' ? mins.filter(x => x.t >= now - 3600e3) : mins.filter(x => x.t >= now - 24 * 3600e3);
  };
  const rangeTime = (t, long) => {
    const dd = new Date(t);
    return long ? `${dd.getMonth() + 1}/${dd.getDate()} ${pad(dd.getHours())}:${pad(dd.getMinutes())}` : `${pad(dd.getHours())}:${pad(dd.getMinutes())}${range === 'live' ? ':' + pad(dd.getSeconds()) : ''}`;
  };
  const draw = () => {
    const a = data();
    const cv = $('canvas', wrap);
    if (!a.length) {
      sumEl.innerHTML = `<span class="muted">${tr('暂无数据')}</span>`;
      rangeEl.textContent = '';
      wrap._geo = null;
      const { ctx, w, h } = setupCanvas(cv);
      ctx.fillStyle = '#6c7386'; ctx.textAlign = 'center'; ctx.font = '13px Segoe UI'; ctx.fillText(tr('数据积累中…'), w / 2, h / 2);
      return;
    }
    const sumUp = a.reduce((s, x) => s + (x.up || 0), 0), sumDown = a.reduce((s, x) => s + (x.down || 0), 0);
    const avgTotal = (sumUp + sumDown) / a.length;
    const maxPt = a.reduce((mx, x) => ((x.up || 0) + (x.down || 0)) > ((mx.up || 0) + (mx.down || 0)) ? x : mx, a[0]);
    const onlinePts = a.filter(x => (x.on ?? 1) >= 0.5).length;
    sumEl.innerHTML = `<span class="dt-stat"><em>${tr('平均速度')}</em><b>${fmtRate(avgTotal)}</b></span>
      <span class="dt-stat up-c"><em>平均上传 ↑</em><b>${fmtRate(sumUp / a.length)}</b></span>
      <span class="dt-stat down-c"><em>平均下载 ↓</em><b>${fmtRate(sumDown / a.length)}</b></span>
      <span class="dt-stat"><em>${tr('峰值速度')}</em><b>${fmtRate((maxPt.up || 0) + (maxPt.down || 0))}</b><small>${rangeTime(maxPt.t, range === '24h')}</small></span>
      <span class="dt-stat"><em>在线率</em><b>${Math.round((onlinePts / a.length) * 100)}%</b></span>`;
    rangeEl.innerHTML = `<span>${tr('时间范围')}</span> <b>${rangeTime(a[0].t, range === '24h')} – ${rangeTime(a[a.length - 1].t, range === '24h')}</b> <span class="muted">· ${a.length} ${tr('个数据点')}</span>`;
    wrap._geo = drawChart(cv, [
      { data: a.map(x => x.down), color: C('down'), fillA: '2e', width: 2.2 },
      { data: a.map(x => x.up), color: C('up'), fillA: '2e', width: 2.2 },
    ], { grid: true, yFmt: fmtRate, times: a.map(x => x.t), timeAxis: true, pad: { l: 74, r: 10, t: 12, b: 28 }, hoverIdx: wrap._hover, timeFmt: dd => range === 'live' ? `${pad(dd.getHours())}:${pad(dd.getMinutes())}:${pad(dd.getSeconds())}` : `${pad(dd.getHours())}:${pad(dd.getMinutes())}` });
    if (!wrap._geo) {
      wrap._geo = null;
      const { ctx, w, h } = setupCanvas(cv);
      ctx.fillStyle = '#6c7386'; ctx.textAlign = 'center'; ctx.font = '13px Segoe UI'; ctx.fillText(tr('数据积累中…'), w / 2, h / 2);
    }
  };
  hoverable(wrap, draw, i => { const x = data()[i] || {}; return `<div class="muted">${fmtTime(x.t)}</div><div class="up-c">↑ ${fmtRate(x.up)}</div><div class="down-c">↓ ${fmtRate(x.down)}</div><div class="muted">CPU ${(x.cpu || 0).toFixed(0)}% · 内存 ${(x.mem || 0).toFixed(0)}%</div>`; });
  $('#rg', m.el).onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; range = b.dataset.r; wrap._hover = null; $$('#rg button', m.el).forEach(x => x.classList.toggle('on', x === b)); draw(); };
  draw();
  // 实时刷新：每 1.5 秒重新拉取节点数据，更新速率、累计流量、CPU/内存等明细和曲线；窗口关闭后自动停止
  const refresh = async () => {
    if (!m.el.isConnected) return clearInterval(timer);
    let x;
    try { x = await api('/api/probe/node/' + encodeURIComponent(id)); } catch { return; }
    if (!m.el.isConnected) return clearInterval(timer);
    d = x; n = x.node;
    const put = (k, html) => { const e = $(`#${k}`, m.el); if (e) e.innerHTML = html; };
    put('d-up', rateParts(n.up).join('<small>') + '</small>');
    put('d-down', rateParts(n.down).join('<small>') + '</small>');
    put('d-tx', fmtBytes(n.txTotal));
    put('d-rx', fmtBytes(n.rxTotal));
    put('d-kv', kvHtml(n));
    // 近 1 小时在线情况也要每次刷新，否则掉线次数和色块不会随时间变化
    put('d-drops', `每格 2 分钟 · ${n.drops ? `<b class="warn-c">掉线 ${n.drops} 次</b>` : '无掉线'}`);
    put('d-avail', (n.avail || []).map(v => `<i class="${v < 0 ? 'na' : v >= 0.99 ? 'ok' : v > 0 ? 'warn' : 'bad'}" title="${v < 0 ? '无数据' : Math.round(v * 100) + '% 在线'}"></i>`).join(''));
    draw();
  };
  const timer = setInterval(refresh, 1500);
}

/* ================= 仪表盘 ================= */
PAGES.dashboard = async view => {
  const d = await api('/api/dashboard');
  const me = d.me, admin = me.role === 'admin';
  const quota = me.quotaGB > 0 ? Math.min(100, (me.usedBytes / (me.quotaGB * 1073741824)) * 100) : 0;
  const onlineRows = { list: d.nodeOnline || [] };
  const onlineHtml = list => list.length ? list.map((n, r) => {
    const buckets = n.buckets || [];
    const known = buckets.filter(v => v >= 0);
    const pct = known.length ? Math.round((known.reduce((a, b) => a + b, 0) / known.length) * 100) : null;
    const slotMs = n.slotMs || 30 * 60e3;
    const rowStart = n.start || Math.ceil(Date.now() / slotMs) * slotMs - 48 * slotMs;
    const title = n.region || n.group || n.name || '';
    const sub = n.group && n.region && n.group !== n.region ? n.group : '';
    const dotCls = n.online ? 'ok' : 'bad';
    return `<div class="on-row" data-r="${r}">
      <div class="on-name"><span class="dot ${dotCls}"></span>${n.regionCode ? flagHtml(n.regionCode) : ''}<span class="on-title">${esc(title)}</span>${sub ? `<span class="on-grp">${esc(sub)}</span>` : ''}</div>
      <span class="on-pct">${pct == null ? '—' : pct + '%'}</span>
      <div class="on-bar">${buckets.map((v, i) => {
        // 只要这一格内有掉线时间就标红；完全在线才显示绿色
        const cls = v < 0 ? 'na' : v >= 0.99 ? 'ok' : 'bad';
        const lab = esc(fmtSlot(rowStart + i * slotMs, slotMs));
        // 每 30 分钟一格 → 4 根超细竖条；反转显示，最左是现在，向右是 24 小时前
        return Array.from({ length: 4 }, () => `<i class="${cls}" data-i="${i}" aria-label="${lab}"></i>`).join('');
      }).reverse().join('')}</div>
    </div>`;
  }).join('') : `<div class="muted">${tr('暂无节点')}</div>`;
  const onlineTipHtml = (row, i) => {
    const slotMs = row.slotMs || 30 * 60e3;
    const rowStart = row.start || Math.ceil(Date.now() / slotMs) * slotMs - 48 * slotMs;
    const from = rowStart + i * slotMs;
    const v = (row.buckets || [])[i];
    const cls = v < 0 ? 'na' : v >= 0.99 ? 'ok' : 'bad';
    const label = v < 0 ? tr('无数据') : v >= 0.99 ? tr('在线') : v > 0 ? tr('部分在线') : tr('掉线');
    const pct = v < 0 ? '—' : Math.round(v * 100) + '%';
    const nodes = row.nodes || [];
    const onlineN = nodes.filter(x => x.online).length;
    const nameOf = x => admin ? x.name : (x.region || tr('节点'));
    const nodeLines = nodes.slice(0, 6).map(x => {
      const st = x.online ? tr('在线') : (x.lastSeen ? tr('离线') + ' · ' + ago(x.lastSeen) : tr('离线'));
      return `<div class="on-tip-node"><span class="dot ${x.online ? 'ok' : 'bad'}"></span><span class="on-tip-nm">${esc(nameOf(x))}</span><span class="on-tip-st ${x.online ? 'ok' : 'bad'}">${esc(st)}</span></div>`;
    }).join('');
    const tipTitle = row.region || row.group || row.name || '';
    return `<div class="on-tip-h">${row.regionCode ? flagHtml(row.regionCode) : ''}<b>${esc(tipTitle)}</b>${row.group && row.group !== tipTitle ? `<span>${esc(row.group)}</span>` : ''}</div>
      <div class="on-tip-time">${fmtSlot(from, slotMs)}</div>
      <div class="on-tip-state ${cls}"><i></i><span>${label}</span><b>${pct}</b></div>
      <div class="on-tip-sep"></div>
      <div class="on-tip-meta"><span>${tr('节点')} ${nodes.length} · ${tr('在线')} ${onlineN}</span><span class="${row.online ? 'ok' : 'bad'}">${row.online ? tr('当前在线') : tr('当前离线')}</span></div>
      ${nodeLines ? `<div class="on-tip-nodes">${nodeLines}${nodes.length > 6 ? `<div class="on-tip-more">+${nodes.length - 6}</div>` : ''}</div>` : ''}`;
  };
  const peakHtml = list => {
    const rows = [...(list || [])].sort((a, b) => (b.peak?.speedBps || 0) - (a.peak?.speedBps || 0)).slice(0, 8);
    if (!rows.length) return `<div class="muted peak-empty">${tr('暂无节点')}</div>`;
    const max = Math.max(...rows.map(p => p.peak?.speedBps || 0), 1);
    return rows.map(p => {
      const name = admin ? p.name : (p.region || p.group || p.name);
      if (!p.peak) return `<div class="peak-row peak-empty-row"><div class="peak-top"><span class="dot ${p.online ? 'ok' : 'bad'}"></span>${flagHtml(p.regionCode)}<b>${esc(name)}</b></div><div class="peak-meta muted">${tr('暂无流量数据')}</div></div>`;
      const a = new Date(p.peak.start), b = new Date(p.peak.end);
      const time = `${pad(a.getHours())}:${pad(a.getMinutes())}–${pad(b.getHours())}:${pad(b.getMinutes())}`;
      const dur = fmtDur(p.peak.durationMs / 1000);
      const share = p.peak.share != null ? Math.round(p.peak.share * 100) : null;
      return `<div class="peak-row">
        <div class="peak-top"><span class="dot ${p.online ? 'ok' : 'bad'}"></span>${flagHtml(p.regionCode)}<b>${esc(name)}</b><span class="peak-time">${time}</span></div>
        <div class="peak-meta"><span class="peak-speed">${fmtRate(p.peak.speedBps)}</span><span class="peak-dir up">↑ ${fmtRate(p.peak.up)}</span><span class="peak-dir down">↓ ${fmtRate(p.peak.down)}</span></div>
        <div class="peak-foot"><span class="peak-bar"><i style="width:${Math.max(8, Math.round((p.peak.speedBps / max) * 100))}%"></i></span><span class="peak-dur">${tr('持续')} ${dur}${share != null ? ` · ${share}%` : ''}</span></div>
      </div>`;
    }).join('');
  };
  const avgHtml = list => {
    const rows = [...(list || [])].filter(p => p.avg && p.avg.samples > 0).sort((a, b) => (b.avg.speedBps || 0) - (a.avg.speedBps || 0)).slice(0, 8);
    if (!rows.length) return `<div class="muted peak-empty">${tr('暂无数据')}</div>`;
    const max = Math.max(...rows.map(p => p.avg.speedBps || 0), 1);
    return rows.map(p => {
      const name = admin ? p.name : (p.region || p.group || p.name);
      const avg = p.avg;
      return `<div class="avg-row">
        <div class="avg-top"><span class="dot ${p.online ? 'ok' : 'bad'}"></span>${flagHtml(p.regionCode)}<b>${esc(name)}</b><span class="avg-speed">${fmtRate(avg.speedBps)}</span></div>
        <div class="avg-foot"><span class="avg-bar"><i style="width:${Math.max(6, Math.round((avg.speedBps / max) * 100))}%"></i></span><span class="avg-meta">↑ ${fmtRate(avg.up)} · ↓ ${fmtRate(avg.down)}</span></div>
      </div>`;
    }).join('');
  };
  const stats = admin ? (d.nodeStats || {}) : {};
  const ipWho = list => (list || []).map(x => `${esc(x.name)}${x.count > 1 ? ` ×${x.count}` : ''}`).join('、');
  const ipWhoTitle = list => (list || []).map(x => {
    const parts = [`${x.name}：${x.count} 次`];
    if (x.lastAt) parts.push('最近 ' + ago(x.lastAt));
    if (x.from4 && x.to4 && x.from4 !== x.to4) parts.push(`${x.from4} → ${x.to4}`);
    if (x.from6 && x.to6 && x.from6 !== x.to6) parts.push(`${x.from6} → ${x.to6}`);
    return parts.join('，');
  }).join('\n');
  view.innerHTML = `<div class="dash">
    <div class="dash-stats ${admin ? 'six' : 'three'}">
      <div class="dstat"><div class="dstat-top"><span>今日流量</span><span class="dstat-ic">${icon('probe')}</span></div><b id="t-today">${fmtBytes(d.today)}</b></div>
      <div class="dstat"><div class="dstat-top"><span>昨日流量</span><span class="dstat-ic">${icon('dash')}</span></div><b id="t-yest">${fmtBytes(d.yesterday)}</b></div>
      <div class="dstat"><div class="dstat-top"><span>已用流量</span><span class="dstat-ic">${icon('box')}</span></div><b id="t-used">${fmtBytes(me.usedBytes)}</b><div class="progress"><i id="t-quota" style="width:${quota}%"></i></div></div>
      ${admin ? `<div class="dstat"><div class="dstat-top"><span>IP 更换次数</span><span class="dstat-ic">${icon('nodes')}</span></div><b id="t-ipchg">${stats.ipChanges || 0}</b><div class="dstat-sub" id="t-ipchg-who" title="${esc(ipWhoTitle(stats.ipChanged))}">${ipWho(stats.ipChanged) || '暂无'}</div></div>
      <div class="dstat"><div class="dstat-top"><span>补机次数</span><span class="dstat-ic">${icon('box')}</span></div><b id="t-subcnt">${stats.subCount || 0}</b></div>
      <div class="dstat"><div class="dstat-top"><span>平均补机时长</span><span class="dstat-ic">${icon('dash')}</span></div><b id="t-subavg">${stats.avgSubMs ? fmtDur(stats.avgSubMs / 1000) : '—'}</b></div>` : ''}
    </div>
    ${d.nodeOnline ? `<div class="card dash-card" style="margin-top:16px">
      <div class="dash-h"><h3>${tr('状态')}</h3></div>
      <div class="on-list" id="t-online">${onlineHtml(d.nodeOnline)}</div>
    </div>` : ''}
    <div class="dash-grid" style="margin-top:16px">
      <div class="card dash-card"><div class="dash-h"><h3>${tr('近 30 天流量')}</h3><span class="muted">${admin ? tr('全站每日流量') : tr('账户每日流量')}</span></div><div class="big-chart" id="bars" style="height:260px"><canvas></canvas></div></div>
      ${d.nodePeaks ? `<div class="card dash-card">
        <div class="dash-h"><h3>${tr('峰值时段')}</h3><span class="muted">${tr('近 24 小时')}</span></div>
        <div class="peak-list" id="t-peaks">${peakHtml(d.nodePeaks)}</div>
        <div class="dash-h avg-h"><h3>${tr('24 小时平均速度')}</h3></div>
        <div class="avg-list" id="t-avg">${avgHtml(d.nodePeaks)}</div>
      </div>` : ''}
    </div>
  </div>`;

  // 24 小时在线情况：渐变浮窗（当前节点信息 + 时间段状态）
  const onlineTip = document.createElement('div'); onlineTip.className = 'on-tip'; document.body.append(onlineTip);
  let onlineHover = null, onlineX = 0, onlineY = 0;
  const placeOnlineTip = (x, y) => {
    onlineTip.style.left = '0px'; onlineTip.style.top = '0px';
    const r = onlineTip.getBoundingClientRect();
    let left = x + 14, top = y - r.height - 14;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (left < 8) left = 8;
    if (top < 8) top = y + 14;
    if (top + r.height > innerHeight - 8) top = innerHeight - r.height - 8;
    onlineTip.style.left = left + 'px'; onlineTip.style.top = top + 'px';
  };
  const showOnlineTip = (cell, x, y) => {
    const rowEl = cell.closest('.on-row'); if (!rowEl) return;
    const r = +rowEl.dataset.r, i = +cell.dataset.i;
    const row = onlineRows.list[r]; if (!row) return;
    onlineTip.innerHTML = onlineTipHtml(row, i);
    onlineTip.classList.add('show');
    onlineHover = { r, i }; onlineX = x; onlineY = y;
    placeOnlineTip(x, y);
  };
  const hideOnlineTip = () => { onlineTip.classList.remove('show'); onlineHover = null; };
  const onOnlineMove = e => {
    const cell = e.target.closest?.('.on-bar i');
    if (!cell) { hideOnlineTip(); return; }
    showOnlineTip(cell, e.clientX, e.clientY);
  };
  const onlineBox = $('#t-online');
  if (onlineBox) {
    onlineBox.addEventListener('pointermove', onOnlineMove);
    onlineBox.addEventListener('pointerleave', hideOnlineTip);
    onlineBox.addEventListener('pointerdown', e => {
      const cell = e.target.closest?.('.on-bar i');
      if (cell) { e.preventDefault(); showOnlineTip(cell, e.clientX, e.clientY); }
    });
  }

  let lastSeries = d.series, lastKey = JSON.stringify(d.series);
  const drawBars = s => {
    const cv = $('#bars canvas');
    if (!cv) return;
    const wrap = cv.parentElement;
    const { ctx, w, h } = setupCanvas(cv);
    const hasData = s.some(x => x.bytes > 0);
    const max = hasData ? niceMax(Math.max(...s.map(x => x.bytes), 1) * 1.1) : 1;
    const L = 70, B = 24, T = 8, cw = w - L - 6, ch = h - B - T, bw = cw / s.length;
    wrap._barGeo = { n: s.length, L, T, ch, cw, bw };
    const gridC = C('grid'), axisC = C('axis'), pri = C('pri');
    ctx.font = '11.5px Cambria, Georgia, serif'; ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const y = T + (ch * i) / 4;
      ctx.strokeStyle = gridC; ctx.beginPath(); ctx.moveTo(L, y + .5); ctx.lineTo(w, y + .5); ctx.stroke();
      if (hasData && i < 4) { ctx.fillStyle = axisC; ctx.textAlign = 'right'; ctx.fillText(fmtBytes(max * (1 - i / 4)), L - 10, y); }
    }
    if (!hasData) { ctx.fillStyle = axisC; ctx.textAlign = 'right'; ctx.fillText('0 B', L - 10, T + ch); }
    let lastLabelX = -1e9;
    s.forEach((x, i) => {
      const bh = (x.bytes / max) * ch, bx = L + i * bw + bw * 0.22, ww = bw * 0.56, by = T + ch - bh;
      const hovered = wrap._barHover === i;
      ctx.fillStyle = hovered ? pri : i === s.length - 1 ? pri : pri + '66';
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, ww, Math.max(bh, 1), [4, 4, 0, 0]) : ctx.rect(bx, by, ww, bh); ctx.fill();
      ctx.fillStyle = axisC; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const cx = bx + ww / 2;
      const show = bw > 24 || i % 5 === 0 || (i === s.length - 1 && cx - lastLabelX > 46);
      if (show) { ctx.fillText(x.day, cx, T + ch + 8); lastLabelX = cx; }
      ctx.textBaseline = 'middle';
    });
  };
  drawBars(d.series);
  window.onresize = () => drawBars(lastSeries);
  // 近 30 天流量浮窗：鼠标移出 / 触摸点空白 / 页面滚动 / 尺寸变化都关闭
  const barsWrap = $('#bars'), barsCv = $('canvas', barsWrap);
  const barsTip = document.createElement('div'); barsTip.className = 'tip'; barsWrap.append(barsTip);
  let barHover = null;
  const hideBarsTip = () => {
    if (!barHover && !barsWrap._barHover && !barsTip.classList.contains('show')) return;
    barHover = null; barsWrap._barHover = null; barsTip.classList.remove('show');
    drawBars(lastSeries);
  };
  const showBarsTip = (clientX) => {
    const g = barsWrap._barGeo; if (!g) return;
    const r = barsCv.getBoundingClientRect();
    const x = clientX - r.left;
    const i = Math.max(0, Math.min(g.n - 1, Math.floor((x - g.L) / g.bw)));
    if (i !== barHover) { barHover = i; barsWrap._barHover = i; drawBars(lastSeries); }
    const item = lastSeries[i]; if (!item) return;
    const total = lastSeries.reduce((a, b) => a + b.bytes, 0);
    barsTip.innerHTML = `<div class="muted">${esc(item.day)}</div><div class="bar-tip-v">${fmtBytes(item.bytes)}</div><div class="muted">${total ? ((item.bytes / total) * 100).toFixed(1) + '%' : '0%'} · ${tr('近 30 天占比')}</div>`;
    barsTip.classList.add('show');
    const tw = barsTip.offsetWidth;
    barsTip.style.left = Math.max(4, Math.min(barsWrap.clientWidth - tw - 4, x - tw / 2)) + 'px';
    barsTip.style.top = '4px';
  };
  barsCv.addEventListener('pointermove', e => showBarsTip(e.clientX));
  barsCv.addEventListener('pointerdown', e => showBarsTip(e.clientX));
  barsCv.addEventListener('pointerleave', hideBarsTip);
  barsCv.addEventListener('pointercancel', hideBarsTip);
  barsWrap.addEventListener('pointerleave', hideBarsTip);
  const onScrollHide = () => { hideOnlineTip(); hideBarsTip(); };
  const onDocDown = e => { if (!barsWrap.contains(e.target)) hideBarsTip(); };
  window.addEventListener('scroll', onScrollHide, true);
  window.addEventListener('resize', hideBarsTip);
  document.addEventListener('pointerdown', onDocDown, true);
  S.tipCleanup = () => {
    window.removeEventListener('scroll', onScrollHide, true);
    window.removeEventListener('resize', hideBarsTip);
    document.removeEventListener('pointerdown', onDocDown, true);
    onlineTip.remove();
  };

  // 实时刷新：每 3 秒拉一次仪表盘数据，只更新数字和图表，不重建页面
  const refresh = async () => {
    let x;
    try { x = await api('/api/dashboard'); } catch { return; }
    if (!$('#t-today')) return; // 已切换到其他页面
    $('#t-today').textContent = fmtBytes(x.today);
    $('#t-yest').textContent = fmtBytes(x.yesterday);
    $('#t-used').textContent = fmtBytes(x.me.usedBytes);
    const q = x.me.quotaGB > 0 ? Math.min(100, (x.me.usedBytes / (x.me.quotaGB * 1073741824)) * 100) : 0;
    const qi = $('#t-quota'); if (qi) qi.style.width = q + '%';
    if (x.nodeStats) {
      const s = x.nodeStats;
      if ($('#t-ipchg')) $('#t-ipchg').textContent = s.ipChanges || 0;
      if ($('#t-ipchg-who')) {
        const who = ipWho(s.ipChanged) || '暂无';
        const tip = ipWhoTitle(s.ipChanged);
        const el = $('#t-ipchg-who');
        if (el._v !== who) { el._v = who; el.innerHTML = who; el.title = tip; }
      }
      if ($('#t-subcnt')) $('#t-subcnt').textContent = s.subCount || 0;
      if ($('#t-subavg')) $('#t-subavg').textContent = s.avgSubMs ? fmtDur(s.avgSubMs / 1000) : '—';
    }
    if (x.nodePeaks) {
      if ($('#t-peaks')) $('#t-peaks').innerHTML = peakHtml(x.nodePeaks);
      if ($('#t-avg')) $('#t-avg').innerHTML = avgHtml(x.nodePeaks);
    }
    if (x.nodeOnline && $('#t-online')) {
      onlineRows.list = x.nodeOnline;
      $('#t-online').innerHTML = onlineHtml(x.nodeOnline);
      if (onlineHover && onlineTip.classList.contains('show')) {
        const cell = document.elementFromPoint(onlineX, onlineY)?.closest?.('.on-bar i');
        if (cell) showOnlineTip(cell, onlineX, onlineY); else hideOnlineTip();
      }
    }
    const key = JSON.stringify(x.series);
    if (key !== lastKey) { lastKey = key; lastSeries = x.series; drawBars(x.series); }
  };
  S.timers.push(setInterval(refresh, 3e3));
};

/* ================= 转发规则 ================= */
PAGES.rules = async view => {
  const admin = S.me.role === 'admin';
  let showAll = admin && localGet('rulesAll') === '1';
  const [gr, users] = await Promise.all([api('/api/groups'), admin ? api('/api/admin/users') : null]);
  const groups = gr.groups, entries = groups.filter(g => g.type === 'entry'), exits = groups.filter(g => g.type === 'exit');
  let rules = [], me = null;
  const sel_ = new Set();
  $('#top-r').innerHTML = `<button class="btn pri" id="add">${icon('plus')}新建规则</button>`;
  view.innerHTML = `<div class="quota" id="quota"></div>
    <div class="toolbar"><button class="btn sm" id="imp">批量导入</button><button class="btn sm" id="exp">导出所选</button>
      <button class="btn sm ok" data-b="enable">启用</button><button class="btn sm warn" data-b="disable">暂停</button><button class="btn sm danger" data-b="delete">删除</button>
      ${admin ? '<button class="btn sm" data-b="reset">清零流量</button>' : ''}<button class="btn sm" id="stats">流量统计</button>
      <span class="sp"></span>${admin ? `<label class="check"><input type="checkbox" id="all" ${showAll ? 'checked' : ''}> 显示所有用户</label>` : ''}
      <input class="inp" id="q" placeholder="搜索名称 / 端口 / 目标" style="width:200px;height:32px"></div>
    <div id="tbl"></div>`;
  const load = async () => {
    const r = await api('/api/rules' + (showAll ? '?all=1' : ''));
    rules = r.rules; me = r.me;
    for (const id of [...sel_]) if (!rules.some(x => x.id === id)) sel_.delete(id);
    render();
  };
  const render = () => {
    $('#quota').innerHTML = `<span class="pill">已用 <b class="num">${fmtBytes(me.usedBytes)}</b>${me.quotaGB ? ` / ${me.quotaGB} GB` : ''}</span><span class="pill">规则 ${me.ruleCount} / ${me.maxRules || '∞'}</span><span class="pill">限速 ${me.speedMbps ? me.speedMbps + ' Mbps' : '不限'}</span><span class="pill">到期 ${fmtDate(me.expireAt)}</span>${me.state !== '正常' ? `<span class="pill bad">${esc(me.state)}</span>` : ''}`;
    const q = $('#q').value.trim().toLowerCase();
    const list = rules.filter(r => !q || `${r.name} ${r.listenPort} ${r.targets.join(' ')} ${r.username}`.toLowerCase().includes(q));
    if (!list.length) { $('#tbl').innerHTML = `<div class="card empty">${icon('rules')}<div>${rules.length ? '没有匹配的规则' : '还没有转发规则，点击右上角「新建规则」'}</div></div>`; return; }
    const st = s => `<span class="pill ${{ ok: 'ok', error: 'bad', offline: 'bad', limited: 'warn', paused: 'warn', pending: 'pri' }[s.code] || ''}" title="${esc(s.text)}"><span class="dot ${{ ok: 'ok', error: 'bad', offline: 'bad', limited: 'warn', paused: 'warn' }[s.code] || ''}"></span>${esc(s.text.length > 14 ? s.text.slice(0, 14) + '…' : s.text)}</span>`;
    $('#tbl').innerHTML = `<div class="tbl-wrap"><table class="nw"><thead><tr><th><input type="checkbox" id="ck-all"></th><th>名称</th>${showAll ? '<th>用户</th>' : ''}<th>入口</th><th>目标</th><th>已用流量</th><th>状态</th><th>操作</th></tr></thead><tbody>
      ${list.map(r => `<tr data-id="${esc(r.id)}"><td><input type="checkbox" data-ck ${sel_.has(r.id) ? 'checked' : ''}></td>
        <td><div class="t1">${esc(r.name)}</div><div class="t2">#${esc(r.id)} · ${esc(r.protocol.toUpperCase())}</div></td>
        ${showAll ? `<td>${esc(r.username)}</td>` : ''}
        <td><div class="t1"><span class="entry-copy" data-copy="${esc((r.connectHost || '') + (r.connectHost ? ':' : '') + r.listenPort)}" title="点击复制 ${esc((r.connectHost || '') + (r.connectHost ? ':' : '') + r.listenPort)}">${esc(r.connectHost || r.entryName)}<span class="entry-port">:${esc(r.listenPort)}</span></span></div><div class="t2">${r.connectHost ? esc(r.entryName) + ' · ' : ''}倍率 ${(r.entryMultiplier + (r.exitGroupId ? r.exitMultiplier : 0)).toFixed(2).replace(/\.?0+$/, '')}x</div></td>
        <td class="mono" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(r.targets.join('\n'))}">${esc(r.targets[0])}${r.targets.length > 1 ? ` <span class="muted">+${r.targets.length - 1}</span>` : ''}</td>
        <td><div class="num">${fmtBytes(r.trafficBytes)}</div><div class="t2">今日 ${fmtBytes(r.todayBytes)}</div></td>
        <td>${st(r.status)}</td>
        <td><div class="ops"><button class="btn sm" data-a="diag">诊断</button><button class="btn sm" data-a="edit">编辑</button><button class="btn sm" data-a="more">更多 ▾</button></div></td></tr>`).join('')}</tbody></table></div>`;
    $('#ck-all').checked = list.length && list.every(r => sel_.has(r.id));
  };
  $('#q').oninput = render;
  if (admin) $('#all').onchange = e => { showAll = e.target.checked; localSet('rulesAll', showAll ? '1' : '0'); load(); };
  $('#tbl').onclick = async e => {
    const cp = e.target.closest('[data-copy]');
    if (cp) return copy(cp.dataset.copy);
    if (e.target.id === 'ck-all') { const on = e.target.checked; $$('[data-ck]').forEach(c => { c.checked = on; const id = c.closest('tr').dataset.id; on ? sel_.add(id) : sel_.delete(id); }); return; }
    if (e.target.matches('[data-ck]')) { const id = e.target.closest('tr').dataset.id; e.target.checked ? sel_.add(id) : sel_.delete(id); return; }
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const r = rules.find(x => x.id === b.closest('tr').dataset.id);
    if (b.dataset.a === 'more') {
      return popMenu(b, [[r.enabled ? '暂停规则' : '启用规则', 'toggle'], [`复制连接地址 ${r.connectHost || ''}:${r.listenPort}`, 'copy'], ['删除规则', 'del', true]], async k => {
        try {
          if (k === 'copy') copy(`${r.connectHost || ''}${r.connectHost ? ':' : ''}${r.listenPort}`);
          if (k === 'toggle') { await api('/api/rules/batch', 'POST', { action: r.enabled ? 'disable' : 'enable', ids: [r.id] }); toast(r.enabled ? '已暂停' : '已启用'); load(); }
          if (k === 'del' && await confirmBox('删除规则', `确定删除规则「${esc(r.name)}」（端口 ${r.listenPort}）吗？`, '删除')) { await api('/api/rules/' + r.id, 'DELETE'); toast('已删除'); load(); }
        } catch (err) { toast(err.message, 'err'); }
      });
    }
    try {
      if (b.dataset.a === 'edit') editRule(r);
      else if (b.dataset.a === 'diag') diagRule(r);
      else if (b.dataset.a === 'toggle') { await api('/api/rules/batch', 'POST', { action: r.enabled ? 'disable' : 'enable', ids: [r.id] }); toast(r.enabled ? '已暂停' : '已启用'); load(); }
      else if (b.dataset.a === 'del' && await confirmBox('删除规则', `确定删除规则「${esc(r.name)}」（端口 ${r.listenPort}）吗？`, '删除')) { await api('/api/rules/' + r.id, 'DELETE'); toast('已删除'); load(); }
    } catch (err) { toast(err.message, 'err'); }
  };
  $$('[data-b]', view).forEach(b => b.onclick = async () => {
    if (!sel_.size) return toast('请先勾选规则', 'err');
    const names = { enable: '启用', disable: '暂停', delete: '删除', reset: '清零流量' };
    if ((b.dataset.b === 'delete' || b.dataset.b === 'reset') && !(await confirmBox('批量' + names[b.dataset.b], `将对 ${sel_.size} 条规则执行「${names[b.dataset.b]}」，确定吗？`))) return;
    try { const r = await api('/api/rules/batch', 'POST', { action: b.dataset.b, ids: [...sel_] }); toast(`已${names[b.dataset.b]} ${r.count} 条`); if (b.dataset.b === 'delete') sel_.clear(); load(); }
    catch (err) { toast(err.message, 'err'); }
  });
  $('#exp').onclick = async () => {
    if (!sel_.size) return toast('请先勾选要导出的规则', 'err');
    const r = await api('/api/rules/export', 'POST', { ids: [...sel_] });
    modal({ title: `导出 ${sel_.size} 条规则`, body: `<textarea class="inp mono" style="min-height:240px" readonly>${esc(r.text)}</textarea>`, ok: '复制', onOk: () => copy(r.text) });
  };
  $('#imp').onclick = () => modal({
    title: '批量导入规则', wide: true, ok: '导入',
    body: `<div class="form"><div class="row">${field('入口', sel('entryGroupId', entries.map(g => [g.id, `${g.name}（${g.multiplier}x）`])))}${field('出口', sel('exitGroupId', [['', '#0 不使用隧道，直接转发'], ...exits.map(g => [g.id, `${g.name}（${g.multiplier}x）`])]))}</div>
      ${field('规则（每行一条）', `<textarea class="inp mono" name="text" style="min-height:220px" placeholder='{"dest":["1.2.3.4:443"],"listen_port":10001,"name":"香港 01"}\n香港02#10002#example.com#443'></textarea>`, '支持两种格式：JSON（与导出格式相同，listen_port 为 0 表示随机端口）或「名称#监听端口#目标地址#目标端口」')}</div>`,
    onOk: async m => {
      const r = await api('/api/rules/import', 'POST', formData(m.body));
      if (r.errors.length) modal({ title: `已导入 ${r.created} 条，失败 ${r.errors.length} 条`, body: `<div class="mono" style="white-space:pre-wrap;color:var(--bad)">${esc(r.errors.join('\n'))}</div>` });
      else toast(`已导入 ${r.created} 条`);
      load();
    },
  });
  $('#stats').onclick = async () => {
    const r = await api('/api/rules/stats' + (showAll ? '?all=1' : ''));
    modal({ title: '流量统计', body: `<div class="grid g2"><div class="hs"><span>今日</span><b>${fmtBytes(r.today)}</b></div><div class="hs"><span>昨日</span><b>${fmtBytes(r.yesterday)}</b></div></div><p class="muted" style="margin:14px 0 0;font-size:12.5px">按 UTC+8 自然日统计，已按入口与出口倍率计费。</p>` });
  };
  const editRule = r => {
    const isNew = !r;
    r = r || { name: '', entryGroupId: entries[0]?.id, exitGroupId: '', listenPort: 0, targets: [], protocol: 'tcp', lb: 'failover', proxyProtocol: false, allowPrivate: false, userId: S.me.id };
    const range = g => g ? `${g.portMin}-${g.portMax}` : '';
    const m = modal({
      title: isNew ? '新建规则' : `编辑规则 #${r.id}`, ok: isNew ? '创建' : '保存',
      body: `<div class="form">
        ${field('名称', inp('name', r.name, 'maxlength="40" placeholder="例如：香港 IPLC 01"'))}
        <div class="row">${field('入口', sel('entryGroupId', entries.map(g => [g.id, `${g.name}（${g.multiplier}x）`]), r.entryGroupId))}
        ${field('监听端口', inp('listenPort', r.listenPort || '', 'inputmode="numeric" placeholder="留空随机"'), `<span id="prange">可用范围 ${range(entries.find(g => g.id === r.entryGroupId) || entries[0])}</span>`)}</div>
        ${field('出口', sel('exitGroupId', [['', '#0 不使用隧道，直接转发'], ...exits.map(g => [g.id, `${g.name}（${g.multiplier}x）· 加密隧道`])], r.exitGroupId))}
        ${field('目标地址', `<textarea class="inp mono" name="targets" placeholder="每行一个，例如&#10;1.2.3.4:443&#10;example.com:8443&#10;[2001:db8::1]:443">${esc(r.targets.join('\n'))}</textarea>`, '多个目标时按下方的负载均衡策略分配，不可用的目标会自动跳过')}
        <details class="adv" ${!isNew && (r.lb !== 'failover' || r.proxyProtocol || r.protocol !== 'tcp' || r.allowPrivate) ? 'open' : ''}><summary>高级选项</summary><div class="form">
          <div class="row">${field('协议', sel('protocol', [['tcp', 'TCP'], ['udp', 'UDP（仅直连）'], ['tcp+udp', 'TCP + UDP（仅直连）']], r.protocol))}
          ${field('负载均衡', sel('lb', [['failover', '主备（按顺序故障转移）'], ['roundrobin', '轮询'], ['random', '随机'], ['leastconn', '最少连接']], r.lb))}</div>
          ${chk('proxyProtocol', '向目标发送 PROXY protocol v1（传递客户端真实 IP）', r.proxyProtocol)}
          ${admin ? chk('allowPrivate', '允许转发到内网 / 本机地址（仅管理员）', r.allowPrivate) : ''}
          ${admin ? field('所属用户', sel('userId', users.users.map(u => [u.id, u.username]), r.userId)) : ''}
        </div></details></div>`,
      onOk: async mm => {
        const b = formData(mm.body);
        b.targets = b.targets.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
        b.listenPort = Number(b.listenPort) || 0;
        await api(isNew ? '/api/rules' : '/api/rules/' + r.id, isNew ? 'POST' : 'PUT', b);
        toast(isNew ? '规则已创建，约 3 秒内生效' : '已保存，约 3 秒内生效');
        load();
      },
    });
    $('[name=entryGroupId]', m.el).onchange = e => { $('#prange', m.el).textContent = '可用范围 ' + range(entries.find(g => g.id === e.target.value)); };
  };
  const diagRule = async r => {
    const started = Date.now();
    let closed = false, timer = null;
    const m = modal({
      title: tr('连通性诊断'), wide: true, foot: false,
      body: `<div class="diag"><div class="diag-loading"><i></i>${tr('正在重新测试…')}</div></div>`,
    });
    $('.modal', m.el)?.classList.add('diag-modal');
    const body = $('.diag', m.el);
    const render = d => {
      const st = d.rule.status || {};
      const onlineNodes = d.nodes.filter(n => n.online);
      const waiting = onlineNodes.some(n => !n.at || n.at < started);
      const pills = `<div class="diag-meta">
        <span class="pill ${st.code === 'ok' ? 'ok' : st.code === 'pending' ? 'pri' : 'bad'}"><span class="dot ${st.code === 'ok' ? 'ok' : st.code === 'pending' ? 'warn' : 'bad'}"></span>${esc(st.text)}</span>
        <span class="pill">${tr('入口')} ${esc(d.rule.entryName)}:${esc(d.rule.listenPort)}</span>
        ${d.rule.exitName ? `<span class="pill vio">${tr('出口')} ${esc(d.rule.exitName)}</span>` : ''}
      </div>`;
      const cards = d.nodes.length ? d.nodes.map(n => {
        const lat = it => it.ms == null
          ? `<span class="diag-ms bad">${esc(it.err || tr('失败'))}</span>`
          : `<span class="diag-ms ${it.ms < 80 ? 'ok' : it.ms < 200 ? 'warn' : 'bad'}">${it.ms} ms</span>`;
        const items = n.items.length
          ? n.items.map(it => `<div class="diag-row"><span class="diag-kind">${esc(it.kind)}</span><span class="diag-addr mono">${esc(it.addr)}</span>${lat(it)}</div>`).join('')
          : `<div class="diag-none">${n.online ? tr('节点每 60 秒测试一次，请稍候') : tr('节点离线')}</div>`;
        return `<div class="diag-card"><div class="diag-card-h"><span class="dot ${n.online ? 'ok' : 'bad'}"></span><b>${esc(n.node)}</b><span class="pill">${esc(n.role)} · ${esc(n.group)}</span><span class="diag-at">${n.at ? ago(n.at) : tr('等待首次测试')}</span></div>${items}</div>`;
      }).join('') : `<div class="diag-empty">${tr('入口 / 出口设备组中还没有节点')}</div>`;
      body.innerHTML = `<div class="diag-head"><div><span class="diag-kicker">DIAGNOSTICS</span><h3>${esc(r.name)}</h3></div><span class="diag-live ${waiting ? 'busy' : ''}"><i></i>${waiting ? tr('正在重新测试…') : tr('实时结果')}</span></div>${pills}${cards}`;
      return waiting;
    };
    const tick = async refresh => {
      if (closed) return;
      let d;
      try { d = await api(`/api/rules/${r.id}/diag${refresh ? '?refresh=1' : ''}`); }
      catch (e) { if (!closed) body.innerHTML = `<div class="diag-err">${esc(e.message)}</div>`; return; }
      if (closed) return;
      const waiting = render(d);
      if (waiting && Date.now() - started < 12000) {
        clearTimeout(timer);
        timer = setTimeout(() => tick(false), 1300);
      }
    };
    m.onClose = () => { closed = true; clearTimeout(timer); };
    tick(true);
  };
  $('#add').onclick = () => entries.length ? editRule(null) : toast(admin ? '请先在「设备组」中创建入口组' : '暂无可用入口，请联系管理员', 'err');
  await load();
  S.timers.push(setInterval(() => { if (!$('.modal-bg')) load().catch(() => {}); }, 15e3));
};

/* ================= 设备组 ================= */
PAGES.groups = async view => {
  const [gr, ug] = await Promise.all([api('/api/admin/device-groups'), api('/api/admin/user-groups')]);
  const groups = gr.groups, ugs = ug.groups;
  $('#top-r').innerHTML = `<button class="btn pri" id="add">${icon('plus')}新建设备组</button>`;
  const origin = location.origin;
  const cmd = g => `curl -fsSL ${origin}/agent/install.sh | bash -s -- --panel ${origin} --token ${g.token}`;
  const ugName = ids => ids?.length ? ids.map(id => ugs.find(u => u.id === id)?.name || id).join('、') : '所有用户';
  const ordBtns = (i, len) => `<div class="ord-btns"><button class="btn sm" data-a="up" title="上移" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn sm" data-a="down" title="下移" ${i === len - 1 ? 'disabled' : ''}>↓</button></div>`;
  view.innerHTML = groups.length ? `<div class="muted" style="font-size:12.5px;margin-bottom:10px">${tr('点击 ↑ ↓ 调整设备组在探针页的显示顺序，调整后自动保存')}</div><div class="tbl-wrap"><table><thead><tr><th>顺序</th><th>名称</th><th>类型</th><th>倍率</th><th>节点</th><th>可用用户组</th><th>端口范围</th><th>隧道</th><th>已转发</th><th>操作</th></tr></thead><tbody>
    ${groups.map((g, i) => `<tr data-id="${esc(g.id)}"><td>${ordBtns(i, groups.length)}</td><td><div class="t1">${esc(g.name)}${g.hideInProbe ? ' <span class="pill" style="height:20px">探针隐藏</span>' : ''}${g.probeIp === false ? ' <span class="pill" style="height:20px">探针不显示 IP</span>' : ''}</div><div class="t2">${esc(g.note || (g.connectHost ? '连接地址 ' + g.connectHost : '#' + g.id))}</div></td>
      <td><span class="pill ${g.type === 'entry' ? 'pri' : 'vio'}">${g.type === 'entry' ? '入口' : '出口'}</span></td><td class="num">${g.multiplier}x</td>
      <td><span class="${g.onlineCount ? 'ok-c' : 'muted'} num">${g.onlineCount}</span><span class="muted"> / ${g.nodeCount}</span></td>
      <td>${esc(ugName(g.userGroupIds))}</td><td class="num">${g.type === 'entry' ? `${g.portMin}-${g.portMax}` : '—'}</td>
      <td>${g.type === 'exit' ? `<span class="mono">${g.tunnelPort}</span> <span class="pill">${{ aes: 'AES-256-GCM', chacha: 'ChaCha20', plain: '不加密' }[g.tunnelMode]}</span>` : '—'}</td>
      <td class="num">${fmtBytes(g.trafficBytes)}</td>
      <td><div class="ops"><button class="btn sm pri" data-a="dock">对接 ▾</button><button class="btn sm" data-a="edit">编辑</button><button class="btn sm danger" data-a="del">删除</button></div></td></tr>`).join('')}</tbody></table></div>` :
    `<div class="card empty">${icon('groups')}<div>还没有设备组。先创建一个「入口」组，再把服务器对接进来。</div></div>`;
  const load = () => route();
  view.onclick = async e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const g = groups.find(x => x.id === b.closest('tr').dataset.id);
    if (b.dataset.a === 'up' || b.dataset.a === 'down') {
      const ids = groups.map(x => x.id);
      const i = ids.indexOf(g.id), j = b.dataset.a === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      try { await api('/api/admin/device-groups/order', 'PUT', { ids }); toast('顺序已保存'); load(); } catch (err) { toast(err.message, 'err'); }
      return;
    }
    if (b.dataset.a === 'dock') return dockMenu(b, g);
    if (b.dataset.a === 'edit') return editGroup(g);
    if (b.dataset.a === 'del' && await confirmBox('删除设备组', `确定删除「${esc(g.name)}」吗？组内节点记录也会删除。`, '删除')) {
      try { await api('/api/admin/device-groups/' + g.id, 'DELETE'); toast('已删除'); load(); } catch (err) { toast(err.message, 'err'); }
    }
  };
  function dockMenu(btn, g) {
    $('.menu')?.remove();
    const m = document.createElement('div');
    m.className = 'menu';
    m.innerHTML = `<button data-m="cmd">复制在线安装命令</button><button data-m="offline">离线部署</button><button data-m="cfg">查看节点配置</button><button data-m="rotate" style="color:#ff8a95">重置令牌</button><button data-m="reset">清零转发统计</button>`;
    document.body.append(m);
    const r = btn.getBoundingClientRect();
    m.style.left = Math.min(r.left + scrollX, innerWidth - 200) + 'px';
    m.style.top = r.bottom + scrollY + 6 + 'px';
    const off = ev => { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('mousedown', off); } };
    setTimeout(() => document.addEventListener('mousedown', off));
    m.onclick = async ev => {
      const k = ev.target.dataset.m;
      if (!k) return;
      m.remove();
      if (k === 'cmd') return copy(cmd(g));
      if (k === 'offline') return modal({ title: '离线部署', wide: true, body: `<ol class="sub" style="padding-left:18px;line-height:2;margin:0">
        <li>在能联网的电脑下载 <a href="/agent/agent.js" download>agent.js</a> 与 <a href="/agent/install.sh" download>install.sh</a>，上传到服务器同一目录</li>
        <li>服务器需已安装 Node.js 18.15 以上版本</li><li>修改 install.sh 中下载 agent.js 的一行为复制本地文件，或直接按下方方式运行：</li></ol>
        <div class="copybox" style="margin-top:10px"><code>PANEL_URL=${esc(origin)} AGENT_TOKEN=${esc(g.token)} node agent.js</code><button class="btn" data-cp>${icon('copy')}</button></div>
        <p class="muted" style="font-size:12.5px">建议优先使用在线安装命令：会自动创建独立运行用户、systemd 守护、开机自启并优化内核网络参数（BBR、TFO）。不想修改内核参数可在命令末尾加 <code>--no-tune</code>。</p>`, foot: false })
        .el.querySelector('[data-cp]').onclick = () => copy(`PANEL_URL=${origin} AGENT_TOKEN=${g.token} node agent.js`);
      if (k === 'cfg') return modal({ title: `节点配置 · ${g.name}`, wide: true, foot: false, body: `<div class="form">
        ${field('一键安装命令（root 执行）', `<div class="copybox"><code>${esc(cmd(g))}</code><button class="btn" data-cp="1">${icon('copy')}</button></div>`)}
        ${field('面板地址', `<div class="copybox"><code>${esc(origin)}</code></div>`)}
        ${field('设备组令牌', `<div class="copybox"><code>${esc(g.token)}</code><button class="btn" data-cp="2">${icon('copy')}</button></div>`, '令牌等同于该组节点的登录凭据，泄露后请立即「重置令牌」')}
        ${g.type === 'exit' ? field('隧道', `<div class="copybox"><code>端口 ${g.tunnelPort} · ${{ aes: 'AES-256-GCM', chacha: 'ChaCha20-Poly1305', plain: '不加密（仅认证）' }[g.tunnelMode]} · 请在防火墙放行该端口</code></div>`) : ''}
        ${field('卸载', `<div class="copybox"><code>curl -fsSL ${esc(origin)}/agent/install.sh | bash -s -- --uninstall</code></div>`)}</div>` })
        .el.addEventListener('click', ev2 => { const c = ev2.target.closest('[data-cp]'); if (c) copy(c.dataset.cp === '1' ? cmd(g) : g.token); });
      try {
        if (k === 'rotate' && await confirmBox('重置令牌', '重置后该组所有节点会立即断开，需用新命令重新安装。出口组的隧道密钥也会同时更换。确定吗？', '重置')) { await api(`/api/admin/device-groups/${g.id}/rotate`, 'POST', {}); toast('令牌已重置'); load(); }
        if (k === 'reset') { await api(`/api/admin/device-groups/${g.id}/reset-traffic`, 'POST', {}); toast('已清零'); load(); }
      } catch (err) { toast(err.message, 'err'); }
    };
  }
  function editGroup(g) {
    const isNew = !g;
    g = g || { name: '', type: 'entry', multiplier: 1, userGroupIds: [], connectHost: '', portMin: 10000, portMax: 60000, hideInProbe: false, probeIp: true, note: '', tunnelPort: 20443, tunnelMode: 'aes', failoverGroupId: '' };
    const exitsOther = groups.filter(x => x.type === 'exit' && x.id !== g.id);
    const m = modal({
      title: isNew ? '新建设备组' : `编辑设备组 · ${g.name}`, ok: isNew ? '创建' : '保存',
      body: `<div class="form"><div class="row">${field('名称', inp('name', g.name, 'maxlength="30"'))}${field('类型', isNew ? sel('type', [['entry', '入口（用户连接的服务器）'], ['exit', '出口（隧道落地服务器）']], g.type) : `<input class="inp" value="${g.type === 'entry' ? '入口' : '出口'}" disabled>`)}</div>
        <div class="row">${field('流量倍率', inp('multiplier', g.multiplier, 'inputmode="decimal"'), '用户流量 = 实际流量 × (入口倍率 + 出口倍率)')}${field('连接地址', inp('connectHost', g.connectHost, 'placeholder="可留空，默认使用节点公网 IP"'), '域名或 IP，显示给用户 / 供入口连接出口')}</div>
        <div id="entry-f" class="row">${field('端口下限', inp('portMin', g.portMin, 'inputmode="numeric"'))}${field('端口上限', inp('portMax', g.portMax, 'inputmode="numeric"'))}</div>
        <div id="exit-f" class="form"><div class="row">${field('隧道端口', inp('tunnelPort', g.tunnelPort, 'inputmode="numeric"'))}${field('隧道加密', sel('tunnelMode', [['aes', 'AES-256-GCM（推荐，有 AES-NI 时最快）'], ['chacha', 'ChaCha20-Poly1305（ARM / 无 AES-NI）'], ['plain', '不加密（仅握手认证，速度最快）']], g.tunnelMode))}</div>
          ${field('故障转移出口组', sel('failoverGroupId', [['', '不设置'], ...exitsOther.map(x => [x.id, x.name])], g.failoverGroupId), '本组节点全部不可用时，入口自动改走该组')}</div>
        ${field('可用用户组', `<div class="chips">${ugs.map(u => `<label class="check" style="margin-right:12px"><input type="checkbox" name="userGroupIds" data-multi="1" value="${esc(u.id)}" ${g.userGroupIds?.includes(u.id) ? 'checked' : ''}> ${esc(u.name)}</label>`).join('') || '<span class="muted">暂无用户组</span>'}</div>`, '都不勾选 = 所有用户可用')}
        ${chk('hideInProbe', '在探针中隐藏（普通用户与公开探针看不到）', g.hideInProbe)}
        ${chk('probeIp', '探针显示 IP（仅管理员可见，普通用户看不到 IP）', g.probeIp !== false)}
        ${field('备注', inp('note', g.note, 'maxlength="200"'))}</div>`,
      onOk: async mm => {
        const b = formData(mm.body);
        b.userGroupIds ||= [];
        await api(isNew ? '/api/admin/device-groups' : '/api/admin/device-groups/' + g.id, isNew ? 'POST' : 'PUT', b);
        toast(isNew ? '已创建，点击「对接」复制安装命令' : '已保存');
        load();
      },
    });
    const sync = () => { const t = isNew ? $('[name=type]', m.el).value : g.type; $('#entry-f', m.el).classList.toggle('hide', t !== 'entry'); $('#exit-f', m.el).classList.toggle('hide', t !== 'exit'); };
    if (isNew) $('[name=type]', m.el).onchange = sync;
    sync();
  }
  $('#add').onclick = () => editGroup(null);
};

/* ================= 节点 ================= */
PAGES.nodes = async view => {
  const { nodes } = await api('/api/admin/nodes');
  const ordBtns = (i, len) => `<div class="ord-btns"><button class="btn sm" data-a="up" title="上移" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn sm" data-a="down" title="下移" ${i === len - 1 ? 'disabled' : ''}>↓</button></div>`;
  view.innerHTML = nodes.length ? `<div class="muted" style="font-size:12.5px;margin-bottom:10px">${tr('点击 ↑ ↓ 调整节点在探针页及本列表中的显示顺序，调整后自动保存')}</div><div class="tbl-wrap"><table><thead><tr><th>顺序</th><th>状态</th><th>名称</th><th>设备组</th><th>地区</th><th>公网 IP</th><th>连接地址</th><th>版本</th><th>接入时间</th><th>操作</th></tr></thead><tbody>
    ${nodes.map((n, i) => `<tr data-id="${esc(n.id)}"><td>${ordBtns(i, nodes.length)}</td><td><span class="pill ${n.online ? 'ok' : 'bad'}"><span class="dot ${n.online ? 'ok' : 'bad'}"></span>${n.online ? '在线' : '离线'}</span></td>
      <td><div style="display:flex;gap:8px;align-items:center">${flagHtml(n.regionCode)}<b>${esc(n.name)}</b></div></td><td>${esc(n.group)}</td><td>${esc(n.region || '—')}</td>
      <td class="mono">${esc(n.publicIp || '—')}</td><td class="mono">${esc(n.connectHost || '—')}</td><td class="mono">${esc(n.version || '—')}</td><td class="num">${fmtTime(n.createdAt)}</td>
      <td><div class="ops"><button class="btn sm" data-a="edit">编辑</button><button class="btn sm danger" data-a="del">删除</button></div></td></tr>`).join('')}</tbody></table></div>` :
    `<div class="card empty">${icon('nodes')}<div>还没有节点接入。在「设备组 → 对接」复制安装命令，到服务器上以 root 执行即可自动接入。</div></div>`;
  view.onclick = async e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const n = nodes.find(x => x.id === b.closest('tr').dataset.id);
    if (b.dataset.a === 'up' || b.dataset.a === 'down') {
      const ids = nodes.map(x => x.id);
      const i = ids.indexOf(n.id), j = b.dataset.a === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      try { await api('/api/admin/nodes/order', 'PUT', { ids }); toast('顺序已保存'); route(); } catch (err) { toast(err.message, 'err'); }
      return;
    }
    if (b.dataset.a === 'edit') modal({
      title: '编辑节点', body: `<div class="form">${field('名称', inp('name', n.name, 'maxlength="40"'))}<div class="row">${field('地区', inp('region', n.region, 'placeholder="例如：香港"'))}${field('地区代码', inp('regionCode', n.regionCode, 'maxlength="3" placeholder="HK"'), '显示在探针的地区标签上；留空则按出口 IP 自动识别')}</div>
        ${field('连接地址', inp('connectHost', n.connectHost, 'placeholder="留空使用公网 IP"'), '出口节点：入口通过此地址连接隧道（例如内网 / 专线 IP）')}</div>`,
      onOk: async m => { await api('/api/admin/nodes/' + n.id, 'PUT', formData(m.body)); toast('已保存'); route(); },
    });
    if (b.dataset.a === 'del' && await confirmBox('删除节点', `确定删除「${esc(n.name)}」吗？若服务器上的节点端仍在运行，它会自动重新接入；要彻底移除请先在服务器上卸载。`, '删除')) {
      try { await api('/api/admin/nodes/' + n.id, 'DELETE'); toast('已删除'); route(); } catch (err) { toast(err.message, 'err'); }
    }
  };
};

/* ================= 用户 ================= */
PAGES.users = async view => {
  const [{ users }, { groups: ugs }, { plans }] = await Promise.all([api('/api/admin/users'), api('/api/admin/user-groups'), api('/api/admin/plans')]);
  $('#top-r').innerHTML = `<button class="btn pri" id="add">${icon('plus')}新建用户</button>`;
  view.innerHTML = `<div class="tbl-wrap"><table class="nw"><thead><tr><th>用户</th><th>用户组</th><th>流量</th><th>到期</th><th>限速</th><th>规则</th><th>状态</th><th>操作</th></tr></thead><tbody>
    ${users.map(u => { const pct = u.quotaGB ? Math.min(100, u.usedBytes / (u.quotaGB * 1073741824) * 100) : 0; return `<tr data-id="${esc(u.id)}">
      <td><div style="display:flex;gap:10px;align-items:center"><div class="avatar" style="width:30px;height:30px;font-size:13px">${esc(u.username[0].toUpperCase())}</div><div><div class="t1">${esc(u.username)} ${u.role === 'admin' ? '<span class="pill pri" style="height:20px">管理员</span>' : ''}${u.totp ? ' <span class="pill ok" style="height:20px">2FA</span>' : ''}</div><div class="t2">${esc(u.note || '#' + u.id)}</div></div></div></td>
      <td>${esc(ugs.find(g => g.id === u.groupId)?.name || '—')}</td>
      <td style="min-width:150px"><div class="num">${fmtBytes(u.usedBytes)} <span class="muted">/ ${u.quotaGB ? u.quotaGB + ' GB' : '不限'}</span></div>${u.quotaGB ? `<div class="progress" style="margin-top:5px;height:5px"><i style="width:${pct}%"></i></div>` : ''}</td>
      <td class="num">${fmtDate(u.expireAt)}</td><td class="num">${u.speedMbps ? u.speedMbps + ' Mbps' : '不限'}</td><td class="num">${u.ruleCount} / ${u.maxRules || '∞'}</td>
      <td><span class="pill ${u.state === '正常' ? 'ok' : 'bad'}">${esc(u.state)}</span></td>
      <td><div class="ops"><button class="btn sm" data-a="edit">编辑</button><button class="btn sm" data-a="plan">开通套餐</button><button class="btn sm" data-a="more">更多 ▾</button></div></td></tr>`; }).join('')}</tbody></table></div>`;
  const toDate = t => t ? new Date(t - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 10) : '';
  const edit = u => {
    const isNew = !u;
    u = u || { username: '', role: 'user', groupId: '', enabled: true, quotaGB: 0, expireAt: 0, speedMbps: 0, maxRules: 0, maxConn: 0, resetMonthly: false, note: '' };
    modal({
      title: isNew ? '新建用户' : `编辑用户 · ${u.username}`, ok: isNew ? '创建' : '保存',
      body: `<div class="form"><div class="row">${field('用户名', isNew ? inp('username', '', 'maxlength="32" autocomplete="off"') : `<input class="inp" value="${esc(u.username)}" disabled>`)}${field(isNew ? '密码' : '重置密码', inp('password', '', `type="password" autocomplete="new-password" placeholder="${isNew ? '至少 8 位，含字母和数字' : '留空不修改'}"`))}</div>
        <div class="row">${field('角色', sel('role', [['user', '普通用户'], ['admin', '管理员']], u.role))}${field('用户组', sel('groupId', [['', '无'], ...ugs.map(g => [g.id, g.name])], u.groupId))}</div>
        <div class="row">${field('流量额度（GB）', inp('quotaGB', u.quotaGB, 'inputmode="decimal"'), '0 = 不限')}${field('到期日期', `<input class="inp" type="date" name="expireDate" value="${toDate(u.expireAt)}">`, '留空 = 永久')}</div>
        <div class="row">${field('限速（Mbps）', inp('speedMbps', u.speedMbps, 'inputmode="decimal"'), '该用户所有规则共享，0 = 不限')}${field('规则数上限', inp('maxRules', u.maxRules, 'inputmode="numeric"'), '0 = 不限')}</div>
        <div class="row">${field('单节点连接数上限', inp('maxConn', u.maxConn, 'inputmode="numeric"'), '0 = 不限')}${field('备注', inp('note', u.note, 'maxlength="200"'))}</div>
        ${chk('resetMonthly', '每月 1 日自动清零已用流量', u.resetMonthly)}${chk('enabled', '启用账号', u.enabled)}</div>`,
      onOk: async m => {
        const b = formData(m.body);
        b.expireAt = b.expireDate ? new Date(b.expireDate + 'T23:59:59').getTime() : 0;
        delete b.expireDate;
        if (!isNew && !b.password) delete b.password;
        await api(isNew ? '/api/admin/users' : '/api/admin/users/' + u.id, isNew ? 'POST' : 'PUT', b);
        toast('已保存'); route();
      },
    });
  };
  view.onclick = async e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const u = users.find(x => x.id === b.closest('tr').dataset.id);
    if (b.dataset.a === 'edit') return edit(u);
    if (b.dataset.a === 'plan') {
      if (!plans.length) return toast('请先在「套餐与兑换码」中创建套餐', 'err');
      return modal({ title: `为 ${u.username} 开通套餐`, ok: '开通', body: `<div class="form">${field('套餐', sel('planId', plans.map(p => [p.id, `${p.name} · ${p.quotaGB ? p.quotaGB + 'GB' : '不限流量'} · ${p.days ? p.days + ' 天' : '永久'}`])))}<div class="muted" style="font-size:12.5px">开通后会清零已用流量，到期时间在原有基础上顺延。</div></div>`,
        onOk: async m => { await api(`/api/admin/plans/${formData(m.body).planId}/apply`, 'POST', { userId: u.id }); toast('已开通'); route(); } });
    }
    if (b.dataset.a === 'more') {
      $('.menu')?.remove();
      const m = document.createElement('div');
      m.className = 'menu';
      m.innerHTML = `<button data-m="traffic">清零已用流量</button>${u.totp ? '<button data-m="totp">关闭两步验证</button>' : ''}<button data-m="del" style="color:#ff8a95">删除用户</button>`;
      document.body.append(m);
      const r = b.getBoundingClientRect();
      m.style.left = Math.min(r.left + scrollX, innerWidth - 200) + 'px'; m.style.top = r.bottom + scrollY + 6 + 'px';
      const off = ev => { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('mousedown', off); } };
      setTimeout(() => document.addEventListener('mousedown', off));
      m.onclick = async ev => {
        const k = ev.target.dataset.m;
        if (!k) return;
        m.remove();
        try {
          if (k === 'traffic' && await confirmBox('清零流量', `确定清零 ${esc(u.username)} 的已用流量吗？`, '清零', false)) { await api(`/api/admin/users/${u.id}/reset-traffic`, 'POST', {}); toast('已清零'); route(); }
          if (k === 'totp' && await confirmBox('关闭两步验证', `用户丢失验证器时使用。确定关闭 ${esc(u.username)} 的两步验证吗？`, '关闭')) { await api(`/api/admin/users/${u.id}/reset-totp`, 'POST', {}); toast('已关闭'); route(); }
          if (k === 'del' && await confirmBox('删除用户', `确定删除 ${esc(u.username)} 吗？其全部转发规则会一并删除，无法恢复。`, '删除')) { await api('/api/admin/users/' + u.id, 'DELETE'); toast('已删除'); route(); }
        } catch (err) { toast(err.message, 'err'); }
      };
    }
  };
  $('#add').onclick = () => edit(null);
};

/* ================= 用户组 ================= */
PAGES['user-groups'] = async view => {
  const { groups } = await api('/api/admin/user-groups');
  $('#top-r').innerHTML = `<button class="btn pri" id="add">${icon('plus')}新建用户组</button>`;
  view.innerHTML = `<div class="card sub" style="margin-bottom:14px;font-size:13px">用户组用来控制「谁能用哪些设备组」：在设备组里勾选允许的用户组；没有勾选任何用户组的设备组对所有用户开放。</div>` + (groups.length ? `<div class="tbl-wrap"><table><thead><tr><th>ID</th><th>名称</th><th>用户数</th><th>备注</th><th>操作</th></tr></thead><tbody>
    ${groups.map(g => `<tr data-id="${esc(g.id)}"><td class="num">#${esc(g.id)}</td><td class="t1">${esc(g.name)}</td><td class="num">${g.userCount}</td><td class="muted">${esc(g.note || '—')}</td><td><div class="ops"><button class="btn sm" data-a="edit">编辑</button><button class="btn sm danger" data-a="del">删除</button></div></td></tr>`).join('')}</tbody></table></div>` : `<div class="card empty">${icon('ug')}<div>还没有用户组</div></div>`);
  const edit = g => modal({
    title: g ? '编辑用户组' : '新建用户组', body: `<div class="form">${field('名称', inp('name', g?.name || '', 'maxlength="30"'))}${field('备注', inp('note', g?.note || '', 'maxlength="200"'))}</div>`,
    onOk: async m => { await api(g ? '/api/admin/user-groups/' + g.id : '/api/admin/user-groups', g ? 'PUT' : 'POST', formData(m.body)); toast('已保存'); route(); },
  });
  view.onclick = async e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const g = groups.find(x => x.id === b.closest('tr').dataset.id);
    if (b.dataset.a === 'edit') edit(g);
    if (b.dataset.a === 'del' && await confirmBox('删除用户组', `确定删除「${esc(g.name)}」吗？组内用户会变为无用户组。`, '删除')) { try { await api('/api/admin/user-groups/' + g.id, 'DELETE'); toast('已删除'); route(); } catch (err) { toast(err.message, 'err'); } }
  };
  $('#add').onclick = () => edit(null);
};

/* ================= 套餐与兑换码 ================= */
PAGES.plans = async view => {
  const [{ plans }, { codes }, { groups: ugs }] = await Promise.all([api('/api/admin/plans'), api('/api/admin/codes'), api('/api/admin/user-groups')]);
  $('#top-r').innerHTML = `<button class="btn" id="gen">生成兑换码</button> <button class="btn pri" id="add">${icon('plus')}新建套餐</button>`;
  const unused = codes.filter(c => !c.usedBy).length;
  view.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">${plans.map(p => `<div class="card" data-id="${esc(p.id)}"><h3>${esc(p.name)}</h3>
      <div class="num" style="font-size:26px;font-weight:700">${p.quotaGB ? p.quotaGB + ' <small style="font-size:14px">GB</small>' : '不限流量'}</div>
      <div class="sub" style="font-size:13px;margin:6px 0 12px">${p.days ? p.days + ' 天' : '永久'} · ${p.speedMbps ? p.speedMbps + ' Mbps' : '不限速'} · ${p.maxRules || '∞'} 条规则${p.resetMonthly ? ' · 每月重置' : ''}</div>
      <div class="ops"><button class="btn sm" data-a="edit">编辑</button><button class="btn sm danger" data-a="del">删除</button></div></div>`).join('') || `<div class="card empty" style="grid-column:1/-1">${icon('plan')}<div>还没有套餐</div></div>`}</div>
    <h3 style="margin:26px 0 12px;font-size:15px">兑换码 <span class="muted" style="font-weight:400;font-size:13px">未使用 ${unused} / 共 ${codes.length}</span></h3>
    ${codes.length ? `<div class="tbl-wrap"><table><thead><tr><th>兑换码</th><th>套餐</th><th>状态</th><th>使用者</th><th>生成时间</th><th>操作</th></tr></thead><tbody>${codes.slice(0, 300).map(c => `<tr data-code="${esc(c.code)}">
      <td class="mono" data-copy="${esc(c.code)}" style="cursor:pointer" title="点击复制">${esc(c.code)}</td><td>${esc(c.planName)}</td><td>${c.usedBy ? '<span class="pill">已使用</span>' : '<span class="pill ok">未使用</span>'}</td>
      <td>${esc(c.usedName || '—')}${c.usedAt ? `<div class="t2">${fmtTime(c.usedAt)}</div>` : ''}</td><td class="num">${fmtTime(c.createdAt)}</td><td><button class="btn sm danger" data-a="delcode">删除</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">暂无兑换码</div>'}`;
  const edit = p => {
    p = p || { name: '', quotaGB: 100, days: 30, speedMbps: 0, maxRules: 10, maxConn: 0, userGroupId: '', resetMonthly: false, note: '' };
    modal({
      title: p.id ? '编辑套餐' : '新建套餐', body: `<div class="form">${field('名称', inp('name', p.name, 'maxlength="40"'))}
        <div class="row">${field('流量（GB）', inp('quotaGB', p.quotaGB), '0 = 不限')}${field('有效天数', inp('days', p.days), '0 = 永久')}</div>
        <div class="row">${field('限速（Mbps）', inp('speedMbps', p.speedMbps), '0 = 不限')}${field('规则数上限', inp('maxRules', p.maxRules), '0 = 不限')}</div>
        <div class="row">${field('连接数上限', inp('maxConn', p.maxConn), '0 = 不限')}${field('开通后加入用户组', sel('userGroupId', [['', '不变'], ...ugs.map(g => [g.id, g.name])], p.userGroupId))}</div>
        ${chk('resetMonthly', '每月 1 日重置流量', p.resetMonthly)}${field('备注', inp('note', p.note, 'maxlength="200"'))}</div>`,
      onOk: async m => { await api(p.id ? '/api/admin/plans/' + p.id : '/api/admin/plans', p.id ? 'PUT' : 'POST', formData(m.body)); toast('已保存'); route(); },
    });
  };
  view.onclick = async e => {
    const cp = e.target.closest('[data-copy]');
    if (cp) return copy(cp.dataset.copy);
    const b = e.target.closest('[data-a]');
    if (!b) return;
    try {
      if (b.dataset.a === 'delcode') { await api('/api/admin/codes/' + encodeURIComponent(b.closest('tr').dataset.code), 'DELETE'); toast('已删除'); return route(); }
      const p = plans.find(x => x.id === b.closest('[data-id]').dataset.id);
      if (b.dataset.a === 'edit') edit(p);
      if (b.dataset.a === 'del' && await confirmBox('删除套餐', `确定删除「${esc(p.name)}」吗？对应的未使用兑换码将无法兑换。`, '删除')) { await api('/api/admin/plans/' + p.id, 'DELETE'); toast('已删除'); route(); }
    } catch (err) { toast(err.message, 'err'); }
  };
  $('#add').onclick = () => edit(null);
  $('#gen').onclick = () => plans.length ? modal({
    title: '生成兑换码', ok: '生成', body: `<div class="form">${field('套餐', sel('planId', plans.map(p => [p.id, p.name])))}${field('数量', inp('count', 10, 'inputmode="numeric"'), '一次最多 500 个')}</div>`,
    onOk: async m => {
      const r = await api('/api/admin/codes', 'POST', formData(m.body));
      const text = r.codes.join('\n');
      modal({ title: `已生成 ${r.codes.length} 个兑换码`, body: `<textarea class="inp mono" style="min-height:240px" readonly>${esc(text)}</textarea>`, ok: '全部复制', onOk: () => copy(text) }).onClose = route;
    },
  }) : toast('请先创建套餐', 'err');
};

/* ================= 个人中心 ================= */
PAGES.me = async view => {
  const { user: u } = await api('/api/me');
  view.innerHTML = `<div class="grid g2">
    <div class="card"><h3>${icon('me', 'width="17"')}账户信息</h3>
      ${[['用户名', esc(u.username)], ['角色', u.role === 'admin' ? '管理员' : '普通用户'], ['状态', `<span class="${u.state === '正常' ? 'ok-c' : 'bad-c'}">${esc(u.state)}</span>`], ['已用流量', `${fmtBytes(u.usedBytes)} / ${u.quotaGB ? u.quotaGB + ' GB' : '不限'}`], ['到期时间', fmtDate(u.expireAt)], ['限速', u.speedMbps ? u.speedMbps + ' Mbps' : '不限'], ['规则数', `${u.ruleCount} / ${u.maxRules || '∞'}`]].map(([k, v]) => `<div class="list-row"><span class="muted" style="width:90px">${k}</span><span class="num">${v}</span></div>`).join('')}
      <h3 style="margin-top:20px">兑换套餐</h3><div class="copybox"><input class="inp mono" id="code" placeholder="DK-XXXX-XXXX-XXXX" maxlength="40"><button class="btn pri" id="redeem">兑换</button></div></div>
    <div class="grid" style="align-content:start">
      <div class="card"><h3>修改密码</h3><form class="form" id="pwf">${field('原密码', inp('oldPassword', '', 'type="password" autocomplete="current-password"'))}${field('新密码', inp('newPassword', '', 'type="password" autocomplete="new-password"'), '至少 8 位，需同时包含字母和数字；修改后其他设备会自动下线')}<div><button class="btn pri">修改密码</button></div></form></div>
      <div class="card"><h3>两步验证 ${u.totp ? '<span class="pill ok">已开启</span>' : '<span class="pill warn">未开启</span>'}</h3>
        <p class="sub" style="margin:0 0 12px;font-size:13px">开启后登录需要输入身份验证器（Google Authenticator、Microsoft Authenticator、1Password 等）生成的 6 位动态码，即使密码泄露也无法登录。</p>
        <div id="totp">${u.totp ? '<button class="btn danger" id="t-off">关闭两步验证</button>' : '<button class="btn pri" id="t-on">开启两步验证</button>'}</div></div>
    </div></div>`;
  $('#redeem').onclick = async () => {
    try { const r = await api('/api/me/redeem', 'POST', { code: $('#code').value }); toast(`兑换成功：${r.plan}`); route(); } catch (e) { toast(e.message, 'err'); }
  };
  $('#pwf').onsubmit = async e => {
    e.preventDefault();
    try { await api('/api/me/password', 'POST', formData(e.target)); toast('密码已修改'); e.target.reset(); } catch (err) { toast(err.message, 'err'); }
  };
  const on = $('#t-on'), off = $('#t-off');
  if (on) on.onclick = async () => {
    try {
      const r = await api('/api/me/totp/setup', 'POST', {});
      $('#totp').innerHTML = `<div class="form"><div class="sub" style="font-size:13px">1. 在验证器 App 中选择「手动输入密钥」，填入：</div><div class="secret">${esc(r.secret.replace(/(.{4})/g, '$1 ').trim())}</div>
        <div class="copybox"><code>${esc(r.uri)}</code><button class="btn" id="cpuri">${icon('copy')}</button></div>
        ${field('2. 输入 App 显示的 6 位验证码', inp('code', '', 'inputmode="numeric" maxlength="6"'))}<div><button class="btn pri" id="t-ok">确认开启</button></div></div>`;
      $('#cpuri').onclick = () => copy(r.uri);
      $('#t-ok').onclick = async () => { try { await api('/api/me/totp/enable', 'POST', { code: $('#totp [name=code]').value }); toast('两步验证已开启'); route(); } catch (e) { toast(e.message, 'err'); } };
    } catch (e) { toast(e.message, 'err'); }
  };
  if (off) off.onclick = () => modal({
    title: '关闭两步验证', ok: '关闭', body: `<div class="form">${field('登录密码', inp('password', '', 'type="password"'))}${field('当前验证码', inp('code', '', 'inputmode="numeric" maxlength="6"'))}</div>`,
    onOk: async m => { await api('/api/me/totp/disable', 'POST', formData(m.body)); toast('已关闭'); route(); },
  });
};

/* ================= 设置 ================= */
PAGES.settings = async view => {
  const [{ settings: s, agentSha256 }, { sessions }] = await Promise.all([api('/api/admin/settings'), api('/api/admin/sessions')]);
  view.innerHTML = `<div class="grid g2"><div class="card"><h3>站点</h3><form class="form" id="sf">
      ${field('站点名称', inp('siteName', s.siteName, 'maxlength="40"'))}
      <div class="row">${field('默认端口下限', inp('defaultPortMin', s.defaultPortMin))}${field('默认端口上限', inp('defaultPortMax', s.defaultPortMax))}</div>
      ${chk('publicProbe', '公开探针（未登录也能查看节点状态，不显示 IP）', s.publicProbe)}
      ${chk('autoUpdateAgents', '节点端自动更新（面板升级后节点自动拉取新版本并校验 SHA-256）', s.autoUpdateAgents)}
      <div class="row">${field('设备组 / 节点顺序', `<div class="muted" style="font-size:12.5px;line-height:1.8">在「设备组」和「节点」页面点击 ↑ ↓ 即可手动调整探针页的显示顺序，调整后自动保存，无需在这里设置。</div>`)}</div>
      <div><button class="btn pri">保存设置</button></div></form>
      <div class="field" style="margin-top:18px"><label>当前节点端 SHA-256</label><div class="copybox"><code>${esc(agentSha256)}</code></div></div></div>
    <div class="card"><h3>安全</h3><div class="sub" style="font-size:13px;line-height:1.9">
      · 密码使用 scrypt 加盐哈希存储；登录失败 10 次锁定 IP 15 分钟<br>· 会话 Cookie：HttpOnly + SameSite=Strict（HTTPS 下启用 __Host- 前缀与 Secure）<br>· 所有写操作校验来源，防 CSRF；严格 CSP 禁止内联脚本<br>· 普通用户无法转发到内网 / 本机地址（防 SSRF）<br>· 节点令牌只保存哈希索引，可随时重置</div>
      <h3 style="margin-top:18px">在线会话（${sessions.length}）</h3>${sessions.slice(0, 12).map(x => `<div class="list-row"><b style="width:90px;overflow:hidden;text-overflow:ellipsis">${esc(x.username)}</b><span class="mono muted" style="width:130px">${esc(x.ip)}</span><span class="muted" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(x.ua)}">${esc(x.ua)}</span><span class="muted">${ago(x.seen)}</span></div>`).join('')}</div></div>`;
  $('#sf').onsubmit = async e => {
    e.preventDefault();
    try { const r = await api('/api/admin/settings', 'PUT', formData(e.target)); S.info.siteName = r.settings.siteName; S.info.publicProbe = r.settings.publicProbe; toast('已保存'); route(); } catch (err) { toast(err.message, 'err'); }
  };
};

/* ================= 审计 ================= */
PAGES.audit = async view => {
  const { audit } = await api('/api/admin/audit');
  view.innerHTML = audit.length ? `<div class="tbl-wrap"><table><thead><tr><th>时间</th><th>用户</th><th>操作</th><th>详情</th><th>IP</th></tr></thead><tbody>${audit.map(a => `<tr><td class="num" style="white-space:nowrap">${fmtTime(a.t)}</td><td>${esc(a.user || '系统')}</td><td><span class="pill ${/失败|删除|重置/.test(a.action) ? 'warn' : ''}">${esc(a.action)}</span></td><td class="sub">${esc(a.detail)}</td><td class="mono muted">${esc(a.ip || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">暂无记录</div>';
};

/* ---------------- 启动 ---------------- */
async function loadMe() {
  try { const r = await api('/api/me'); S.me = r.user; S.info.siteName = r.siteName; } catch { S.me = null; }
}
(async () => {
  try { S.info = await api('/api/public/info'); } catch {}
  await loadMe();
  if (LANG === 'en') startLangObserver();
  route();
})();
})();
