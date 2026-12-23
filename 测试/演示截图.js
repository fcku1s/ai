'use strict';
// 演示 + 截图：启动面板，写入演示数据，模拟 8 台节点上报实时数据，然后用 Edge（无界面）自动截图
// 运行：node 测试/演示截图.js [输出目录] [模拟秒数]
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '..', '中转面板效果截图');
const SIM_SECONDS = Number(process.argv[3] || 150);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-demo-'));
const PORT = 18912, CDP_PORT = 19333;
const BASE = `http://127.0.0.1:${PORT}`;
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const procs = [];
const cleanup = () => { for (const p of procs) try { p.kill(); } catch {} };
process.on('exit', cleanup);
fs.mkdirSync(OUT, { recursive: true });

let cookie = '';
async function api(method, p, body) {
  const r = await fetch(BASE + p, { method, headers: { 'x-dk': '1', 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const j = await r.json();
  if (!r.ok) throw new Error(`${p}: ${j.error}`);
  return j;
}

/* ---------- 模拟节点 ---------- */
const NODES = [
  ['香港 HKT 01', '香港', 'HK', 'e1', 720, 1], ['香港 HGC 02', '香港', 'HK', 'e1', 540, 2], ['日本 东京 NTT', '日本', 'JP', 'e2', 460, 3],
  ['新加坡 SG-01', '新加坡', 'SG', 'e2', 300, 4], ['台湾 Hinet', '台湾', 'TW', 'e1', 180, 5],
  ['美国 洛杉矶 CN2', '美国', 'US', 'x1', 650, 6], ['德国 法兰克福', '德国', 'DE', 'x1', 220, 7], ['韩国 首尔', '韩国', 'KR', 'x1', 0, 8],
];
function simNode([name, , , gk, base, seed], token, ruleIds, offline) {
  const id = crypto.createHash('md5').update(name).digest('hex');
  const boot = crypto.randomBytes(8).toString('hex');
  let seq = 0, tx = 1.2e12 * (seed / 3), rx = 1.4e12 * (seed / 3), n = 0;
  const memTotal = [2, 4, 8, 1, 2, 4, 2, 1][seed - 1] * 1073741824, diskTotal = [40, 60, 80, 20, 30, 60, 40, 20][seed - 1] * 1073741824;
  const tickOnce = async () => {
    n++;
    const t = Date.now() / 1000;
    const wave = (p, ph) => Math.sin(t / p + seed * ph);
    const mbps = x => Math.max(0, x) * 125000;
    const up = mbps(base * (0.62 + 0.22 * wave(23, 1.7) + 0.1 * wave(7, 0.6) + 0.06 * Math.random()));
    const down = mbps(base * 1.12 * (0.6 + 0.24 * wave(29, 2.3) + 0.1 * wave(9, 1.1) + 0.06 * Math.random()));
    tx += up * 3; rx += down * 3;
    const cpu = 8 + base / 22 + 6 * wave(31, 1) + 3 * Math.random();
    const mem = [38, 52, 61, 74, 33, 47, 58, 29][seed - 1] + 2 * wave(60, 1);
    const traffic = {};
    for (const r of ruleIds) traffic[r] = Math.floor((up + down) * 3 / ruleIds.length * (0.5 + Math.random()));
    const body = {
      rev: null, boot, seq: ++seq, hostname: name, version: '1.0.0', ips: { v4: [], v6: seed % 3 === 0 ? [] : ['2001:db8:' + (0x1a00 + seed * 17).toString(16) + '::' + (seed * 41).toString(16)] },
      metrics: {
        cpu, mem, swap: 3, disk: [23, 31, 46, 67, 19, 38, 52, 27][seed - 1], memTotal, memUsed: memTotal * mem / 100, diskTotal, diskUsed: diskTotal * 0.4,
        up, down, txTotal: tx, rxTotal: rx, load1: cpu / 40, load5: cpu / 45, load15: cpu / 50, uptime: 86400 * (seed * 7 + 3) + n * 3,
        tcp: Math.round(base * 3.2 + 40 * wave(17, 1)), udp: 12 + seed, relay: Math.round(base * 1.4 + 20 * wave(13, 1)), cores: [2, 4, 8, 1, 2, 4, 2, 1][seed - 1],
        cpuModel: ['AMD EPYC 7B13', 'Intel Xeon Platinum 8272CL', 'AMD EPYC 9654', 'Intel Xeon E5-2680 v4'][seed % 4], os: 'Debian GNU/Linux 12 (bookworm)', arch: 'x64', kernel: '6.1.0-28-amd64',
      },
      traffic, ruleStatus: Object.fromEntries(ruleIds.map(r => [r, 'ok'])),
      diag: Object.fromEntries(ruleIds.map(r => [r, [{ kind: '目标', addr: '203.0.113.10:443', ms: 18 + seed * 4.3 }, { kind: '目标', addr: 'origin.example.com:443', ms: 36.5 + seed * 3 }]])),
    };
    await fetch(BASE + '/api/agent/sync', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'x-node-id': id, 'x-real-ip': (seed % 2 ? '203.0.113.' : '198.51.100.') + (seed * 23 + 11), 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
  };
  tickOnce();
  let k = 0;
  // seed 5（台湾 Hinet）中途掉线约 25 秒再恢复，用来演示「近期掉线」
  const timer = setInterval(() => { k++; if (offline && n >= 2) return; if (seed === 5 && k > 20 && k <= 28) return; tickOnce(); }, 3000);
  return { id, stop: () => clearInterval(timer) };
}

/* ---------- Edge 截图（Chrome DevTools 协议） ---------- */
async function browser() {
  const p = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${path.join(TMP, 'edge')}`, 'about:blank'], { stdio: 'ignore' });
  procs.push(p);
  let list;
  for (let i = 0; i < 50 && !list; i++) { await sleep(200); list = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then(r => r.json()).catch(() => null); }
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let mid = 0;
  const pend = new Map();
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++mid; pend.set(id, m => (m.error ? rej(new Error(m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  await send('Page.enable'); await send('Network.enable');
  return { send, close: () => { ws.close(); p.kill(); } };
}
async function shot(b, file, { url, w = 1440, h = 900, mobile = false, full = true, js, wait = 2500 }) {
  await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 3 : 1.5, mobile });
  if (url) { await b.send('Page.navigate', { url }); await sleep(wait); }
  if (js) { await b.send('Runtime.evaluate', { expression: js, awaitPromise: true }); await sleep(1500); }
  let height = h;
  if (full) {
    const r = await b.send('Runtime.evaluate', { expression: 'Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)', returnByValue: true });
    height = Math.min(Math.max(h, r.result.value), 4000);
    await b.send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: mobile ? 3 : 1.5, mobile });
    await sleep(900);
  }
  const { data } = await b.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data, 'base64'));
  console.log('  已保存', file);
}

(async () => {
  const p = spawn(process.execPath, [path.join(ROOT, 'panel/server.js')], { env: { ...process.env, DATA_DIR: path.join(TMP, 'data'), PORT, TRUST_PROXY: '1', ADMIN_PASSWORD: 'Admin12345x' }, stdio: 'ignore' });
  procs.push(p);
  for (let i = 0; i < 50; i++) { await sleep(200); if (await fetch(BASE + '/api/public/info').then(r => r.ok).catch(() => false)) break; }
  await api('POST', '/api/auth/login', { username: 'admin', password: 'Admin12345x' });

  console.log('写入演示数据…');
  await api('PUT', '/api/admin/settings', { siteName: 'Danke', publicProbe: true, autoUpdateAgents: true, defaultPortMin: 10000, defaultPortMax: 60000 });
  const ugVip = (await api('POST', '/api/admin/user-groups', { name: 'VIP', note: '高级套餐用户' }), (await api('GET', '/api/admin/user-groups')).groups[0]);
  await api('POST', '/api/admin/user-groups', { name: '普通', note: '' });
  const G = {};
  G.e1 = (await api('POST', '/api/admin/device-groups', { name: '香港 BGP 入口', type: 'entry', multiplier: 1, connectHost: 'hk.danke.example', portMin: 20000, portMax: 40000, note: '三网优化 · 大带宽' })).group;
  G.e2 = (await api('POST', '/api/admin/device-groups', { name: '亚太 IPLC 入口', type: 'entry', multiplier: 1.5, connectHost: 'ap.danke.example', userGroupIds: [ugVip.id], portMin: 30000, portMax: 50000, note: '专线 · VIP' })).group;
  G.x1 = (await api('POST', '/api/admin/device-groups', { name: '海外落地出口', type: 'exit', multiplier: 0.5, tunnelPort: 20443, tunnelMode: 'aes', note: 'AES-256-GCM 隧道' })).group;
  G.x2 = (await api('POST', '/api/admin/device-groups', { name: '备用出口', type: 'exit', multiplier: 0, tunnelPort: 20443, tunnelMode: 'chacha', hideInProbe: true })).group;
  await api('PUT', '/api/admin/device-groups/' + G.x1.id, { ...G.x1, failoverGroupId: G.x2.id });
  await api('POST', '/api/admin/plans', { name: '入门 200G', quotaGB: 200, days: 30, speedMbps: 300, maxRules: 10 });
  await api('POST', '/api/admin/plans', { name: '专业 1T', quotaGB: 1024, days: 30, speedMbps: 1000, maxRules: 50, resetMonthly: true });
  await api('POST', '/api/admin/plans', { name: '企业 不限量', quotaGB: 0, days: 365, speedMbps: 0, maxRules: 0, userGroupId: ugVip.id });
  for (const pl of (await api('GET', '/api/admin/plans')).plans) await api('POST', '/api/admin/codes', { planId: pl.id, count: 3 });
  for (const [u, q, sp, g] of [['alice', 500, 500, ugVip.id], ['bob', 200, 300, ''], ['carol', 1024, 1000, ugVip.id], ['dave', 100, 100, '']]) {
    await api('POST', '/api/admin/users', { username: u, password: 'Demo12345x', quotaGB: q, speedMbps: sp, groupId: g, maxRules: 20, expireAt: Date.now() + (20 + q / 20) * 86400e3, note: '' });
  }
  const users = (await api('GET', '/api/admin/users')).users;
  const RULES = [
    ['香港 → 洛杉矶 游戏加速', 'e1', 'x1', 21001, ['198.51.100.20:443'], 'admin'],
    ['香港直连 Web', 'e1', '', 21002, ['203.0.113.10:443', '203.0.113.11:443'], 'admin'],
    ['东京 IPLC 01', 'e2', 'x1', 31001, ['origin.example.com:443'], 'alice'],
    ['新加坡 → 法兰克福', 'e2', 'x1', 31002, ['198.51.100.88:8443'], 'carol'],
    ['香港 SSH 跳板', 'e1', '', 22022, ['203.0.113.50:22'], 'bob'],
    ['直播推流 RTMP', 'e1', 'x1', 21935, ['live.example.net:1935'], 'carol'],
    ['游戏 UDP', 'e1', '', 27015, ['203.0.113.77:27015'], 'dave', 'tcp+udp'],
  ];
  const ruleIds = { e1: [], e2: [] };
  for (const [name, e, x, port, targets, owner, proto] of RULES) {
    const uid = users.find(u => u.username === owner).id;
    const r = (await api('POST', '/api/rules', { name, entryGroupId: G[e].id, exitGroupId: x ? G[x].id : '', listenPort: port, targets, userId: uid, protocol: proto || 'tcp', lb: targets.length > 1 ? 'roundrobin' : 'failover' })).rule;
    ruleIds[e].push(r.id);
  }
  await api('POST', '/api/rules/batch', { action: 'disable', ids: [ruleIds.e1[3]] });

  console.log(`模拟 ${NODES.length} 台节点上报 ${SIM_SECONDS} 秒…`);
  const sims = NODES.map(n => simNode(n, G[n[3]].token, ruleIds[n[3]] || [], n[4] === 0));
  await sleep(4000);
  for (const n of NODES) {
    const id = crypto.createHash('md5').update(n[0]).digest('hex');
    await api('PUT', '/api/admin/nodes/' + id, { name: n[0], region: n[1], regionCode: n[2], connectHost: '' }).catch(e => console.log(e.message));
  }
  const nodeIds = NODES.map(n => crypto.createHash('md5').update(n[0]).digest('hex'));
  // 模拟节点的 IP 都是 127.0.0.1，演示时改成文档专用地址
  await sleep(SIM_SECONDS * 1000);

  console.log('开始截图…');
  const b = await browser();
  await shot(b, '08-登录页.png', { url: BASE + '/?theme=light#/login', full: false, wait: 2500 });
  await shot(b, '21-手机版登录页.png', { url: BASE + '/?theme=dark#/login', w: 390, h: 844, mobile: true, full: false, wait: 2500 });
  await shot(b, '17-公开探针-未登录.png', { url: BASE + '/?theme=light#/probe', wait: 4000, full: false });
  await b.send('Page.navigate', { url: 'about:blank' });
  await b.send('Network.setCookie', { name: cookie.slice(0, cookie.indexOf('=')), value: cookie.slice(cookie.indexOf('=') + 1), url: BASE });
  await shot(b, '01-探针总览-浅色.png', { url: BASE + '/?theme=light#/probe', wait: 4500 });
  await shot(b, '02-探针总览-深色.png', { url: BASE + '/?theme=dark#/probe', wait: 4500 });
  await shot(b, '24-宽屏探针-电脑.png', { url: BASE + '/probe.html?theme=dark', w: 2218, h: 1139, full: false, wait: 4000 });
  await shot(b, '28-宽屏探针-浅色.png', { url: BASE + '/probe.html?theme=light', w: 2218, h: 1139, full: false, wait: 4000 });
  await shot(b, '25-探针连接提示.png', { url: BASE + '/probe.html?theme=dark', wait: 1100, full: false });
  await shot(b, '03-节点详情.png', { url: BASE + '/probe.html?theme=light', h: 1280, wait: 3500, full: false, js: `document.querySelector('#tb [data-a=info]').click()` });
  await shot(b, '05-转发规则.png', { url: BASE + '/?theme=light#/rules', wait: 3000, js: `document.querySelector('#all')?.click()` });
  await shot(b, '27-转发规则-深色.png', { url: BASE + '/?theme=dark#/rules', wait: 3000 });
  await shot(b, '06-新建规则.png', { url: BASE + '/?theme=light#/rules', wait: 2500, full: false, js: `document.querySelector('#add').click(); setTimeout(()=>document.querySelector('details.adv')?.setAttribute('open',''),100)` });
  await shot(b, '07-规则诊断.png', { url: BASE + '/?theme=light#/rules', wait: 2500, full: false, js: `document.querySelector('[data-a=diag]').click()` });
  await shot(b, '09-设备组.png', { url: BASE + '/?theme=light#/groups', wait: 2500, full: false });
  await shot(b, '10-设备组对接配置.png', { url: BASE + '/?theme=light#/groups', wait: 2500, full: false, js: `document.querySelector('[data-a=dock]').click(); setTimeout(()=>document.querySelector('[data-m=cfg]').click(),200)` });
  await shot(b, '11-仪表盘.png', { url: BASE + '/?theme=light#/dashboard', wait: 2500 });
  await shot(b, '12-用户管理.png', { url: BASE + '/?theme=light#/users', wait: 2500, full: false });
  await shot(b, '13-套餐与兑换码.png', { url: BASE + '/?theme=light#/plans', wait: 2500, full: false });
  await shot(b, '14-个人中心-两步验证.png', { url: BASE + '/?theme=light#/me', wait: 2500, full: false });
  await shot(b, '15-手机版探针.png', { url: BASE + '/probe.html?theme=light', w: 390, h: 844, mobile: true, wait: 4000 });
  await shot(b, '16-手机版探针-深色.png', { url: BASE + '/probe.html?theme=dark', w: 390, h: 844, mobile: true, wait: 4000 });
  await shot(b, '19-手机版控制台-仪表盘.png', { url: BASE + '/?theme=light#/dashboard', w: 390, h: 844, mobile: true, wait: 3500 });
  await shot(b, '20-手机版控制台-设备组.png', { url: BASE + '/?theme=light#/groups', w: 390, h: 844, mobile: true, wait: 3000 });
  // 手机悬停提示：模拟触屏点击速率单元格，显示浮层；再点同一处关闭，再点空白处关闭
  const tapJs = `(() => { const t = document.querySelector('#tb [data-tip]'); const r = t.getBoundingClientRect(); const pt = {bubbles:true,pointerType:'touch',clientX:r.left+10,clientY:r.top+10}; t.dispatchEvent(new PointerEvent('pointerdown', pt)); t.dispatchEvent(new MouseEvent('click', {bubbles:true})); return 1; })()`;
  await shot(b, '22-手机版探针-点击显示悬停.png', { url: BASE + '/probe.html?theme=light', w: 390, h: 844, mobile: true, wait: 4000, full: false, js: tapJs });
  await shot(b, '23-手机版探针-再点关闭悬停.png', { url: null, w: 390, h: 844, mobile: true, full: false, js: `(() => { const t = document.querySelector('#tb [data-tip]'); const r = t.getBoundingClientRect(); t.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true,pointerType:'touch',clientX:r.left+10,clientY:r.top+10})); t.dispatchEvent(new MouseEvent('click', {bubbles:true})); return 1; })()` });
  // 登录过期：先登录进管理页面，再把浏览器 Cookie 换成无效值，点导航触发接口 401 → 黑屏模糊「已掉线」遮罩
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1.5, mobile: false });
  await b.send('Page.navigate', { url: BASE + '/?theme=dark#/dashboard' });
  await sleep(2500);
  await b.send('Network.setCookie', { name: cookie.slice(0, cookie.indexOf('=')), value: '0'.repeat(64), url: BASE });
  await shot(b, '26-登录过期-掉线遮罩.png', { wait: 0, full: false, js: `location.hash = '#/rules'`, after: 1800 });
  b.close();
  sims.forEach(s => s.stop());
  cleanup();
  await sleep(800);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log('完成，截图目录：', OUT);
  process.exit(0);
})().catch(e => { console.error(e); cleanup(); process.exit(1); });
