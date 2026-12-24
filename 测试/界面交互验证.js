'use strict';
// 界面交互验证：启动面板 + 注入 24 小时历史，检查 24h 浮窗、30 天浮窗、英文切换、手机导航抽屉
// 运行：node 测试/界面交互验证.js [输出目录]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '..', '截图测试');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ui-'));
const PORT = 18922, CDP_PORT = 19344;
const BASE = `http://127.0.0.1:${PORT}`;
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

process.env.DATA_DIR = path.join(TMP, 'data');
process.env.PORT = String(PORT);
process.env.HOST = '127.0.0.1';
process.env.ADMIN_PASSWORD = 'Admin12345x';
process.env.TRUST_PROXY = '1';

let cookie = '';
async function api(method, p, body) {
  const r = await fetch(BASE + p, { method, headers: { 'x-dk': '1', 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const j = await r.json();
  if (!r.ok) throw new Error(`${p}: ${j.error}`);
  return j;
}

async function syncNode(name, token, region, regionCode, seed, online) {
  const id = crypto.createHash('md5').update(name).digest('hex');
  const body = {
    rev: null, boot: crypto.randomBytes(8).toString('hex'), seq: 1, hostname: name, version: '1.0.0',
    ips: { v4: [], v6: [] },
    metrics: {
      cpu: 20 + seed * 3, mem: 40, swap: 2, disk: 30, memTotal: 4 * 1073741824, memUsed: 1.6 * 1073741824,
      diskTotal: 60 * 1073741824, diskUsed: 18 * 1073741824, up: 120e6, down: 180e6, txTotal: 1e12, rxTotal: 1.2e12,
      load1: 0.5, load5: 0.5, load15: 0.5, uptime: 86400, tcp: 100, udp: 10, relay: 100, cores: 4,
      cpuModel: 'AMD EPYC', os: 'Debian 12', arch: 'x64', kernel: '6.1',
    },
    traffic: {}, ruleStatus: {}, diag: {},
  };
  const r = await fetch(BASE + '/api/agent/sync', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'x-node-id': id, 'x-real-ip': `203.0.113.${seed + 10}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('sync failed ' + r.status);
  await api('PUT', '/api/admin/nodes/' + id, { name, region, regionCode, connectHost: '' });
  return id;
}

function seedHistory(id, opts) {
  const core = require(path.join(ROOT, 'panel/lib/nodes'));
  const L = core.live.get(id);
  if (!L) throw new Error('no live entry ' + id);
  const now = Date.now();
  const curMin = Math.floor(now / 60e3) * 60e3;
  const mins = [];
  for (let i = 1440; i >= 1; i--) {
    const t = curMin - i * 60e3;
    const agoMin = 1440 - i;
    const on = opts.onlineAt ? opts.onlineAt(agoMin) : 1;
    const inPeak = opts.peak && agoMin >= opts.peak[0] && agoMin <= opts.peak[1];
    const base = opts.base || 20e6;
    const up = on ? (inPeak ? base * 2.4 : base) : 0;
    const down = on ? (inPeak ? base * 3.6 : base * 1.5) : 0;
    mins.push({ t, on, up, down, cpu: 25, mem: 45 });
  }
  L.mins = mins;
  L.lastSeen = opts.online ? Date.now() : 0;
}

async function browser() {
  const p = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${path.join(TMP, 'edge')}`, 'about:blank'], { stdio: 'ignore' });
  let list;
  for (let i = 0; i < 60 && !list; i++) { await sleep(200); list = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then(r => r.json()).catch(() => null); }
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let mid = 0;
  const pend = new Map();
  const errors = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || 'exception');
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args?.map(a => a.value || a.description).join(' '));
  });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++mid; pend.set(id, m => (m.error ? rej(new Error(m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');
  return { send, errors, close: () => { ws.close(); p.kill(); } };
}

async function shot(b, file, { url, w = 1440, h = 900, mobile = false, full = true, js, wait = 2500 }) {
  await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 3 : 1.5, mobile });
  if (url) { await b.send('Page.navigate', { url }); await sleep(wait); }
  if (js) { const r = await b.send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }); await sleep(700); if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); }
  let height = h;
  if (full) {
    const r = await b.send('Runtime.evaluate', { expression: 'Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)', returnByValue: true });
    height = Math.min(Math.max(h, r.result.value), 4000);
    await b.send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: mobile ? 3 : 1.5, mobile });
    await sleep(700);
  }
  const { data } = await b.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data, 'base64'));
  console.log('  已保存', file);
}
const ev = async (b, expr) => {
  const r = await b.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

(async () => {
  require(path.join(ROOT, 'panel/server.js'));
  for (let i = 0; i < 60; i++) { await sleep(200); if (await fetch(BASE + '/api/public/info').then(r => r.ok).catch(() => false)) break; }
  await api('POST', '/api/auth/login', { username: 'admin', password: 'Admin12345x' });
  await api('PUT', '/api/admin/settings', { siteName: 'Danke', publicProbe: true, autoUpdateAgents: true, defaultPortMin: 10000, defaultPortMax: 60000 });
  const G = (await api('POST', '/api/admin/device-groups', { name: '香港 BGP 入口', type: 'entry', multiplier: 1, connectHost: 'hk.danke.example', portMin: 20000, portMax: 40000, note: '三网优化 · 大带宽' })).group;

  const hk = await syncNode('香港 HKT 01', G.token, '香港', 'HK', 1, true);
  const sgOld = await syncNode('新加坡 SG-01', G.token, '新加坡', 'SG', 2, true);
  const sgNew = await syncNode('新加坡 SG-02', G.token, '新加坡', 'SG', 3, true);
  const kr = await syncNode('韩国 首尔', G.token, '韩国', 'KR', 4, true);

  // 香港：6 小时前掉线 45 分钟，其余在线；8 小时前有一段晚高峰
  seedHistory(hk, { online: true, base: 24e6, peak: [480, 530], onlineAt: m => (m >= 360 && m <= 404 ? 0 : 1) });
  // 新加坡：旧节点 4 小时前离线，新节点 4 小时前接替上线；合并后应保持在线
  seedHistory(sgOld, { online: false, base: 18e6, peak: [600, 650], onlineAt: m => (m >= 960 ? 0 : 1) });
  seedHistory(sgNew, { online: true, base: 18e6, peak: [600, 650], onlineAt: m => (m >= 960 ? 1 : 0) });
  // 韩国：全天离线
  seedHistory(kr, { online: false, base: 0, onlineAt: () => 0 });
  // 保持在线节点心跳，避免验证期间超过 8 秒被判离线
  const core = require(path.join(ROOT, 'panel/lib/nodes'));
  const keep = setInterval(() => { core.live.get(hk).lastSeen = Date.now(); core.live.get(sgNew).lastSeen = Date.now(); }, 2000);
  keep.unref();

  const b = await browser();
  await shot(b, '31-登录页-中文.png', { url: BASE + '/?theme=dark#/login', full: false, wait: 2200 });
  await b.send('Page.navigate', { url: 'about:blank' });
  await b.send('Network.setCookie', { name: cookie.slice(0, cookie.indexOf('=')), value: cookie.slice(cookie.indexOf('=') + 1), url: BASE });
  await shot(b, '32-仪表盘-24小时竖条.png', { url: BASE + '/?theme=light#/dashboard', wait: 3200 });
  const check = await ev(b, `(() => {
    const rows = [...document.querySelectorAll('.on-row')];
    return {
      rows: rows.length,
      names: rows.map(r => r.querySelector('.on-title')?.textContent + '|' + (r.querySelector('.on-grp')?.textContent || '')),
      okBars: document.querySelectorAll('.on-bar i.ok').length,
      badBars: document.querySelectorAll('.on-bar i.bad').length,
      warnBars: document.querySelectorAll('.on-bar i.warn').length,
      peaks: document.querySelectorAll('.peak-row').length,
    };
  })()`);
  console.log('仪表盘检查：', JSON.stringify(check));
  // 悬停 24h 历史格（新加坡合并行第 10 格附近）
  await shot(b, '33-仪表盘-24小时浮窗.png', {
    url: null, full: false, wait: 0,
    js: `(() => { const c = document.querySelectorAll('.on-row')[2].querySelector('.on-bar i.ok'); const r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r.left + r.width/2, clientY: r.top + r.height/2 })); return document.querySelector('.on-tip.show')?.innerText; })()`,
  });
  console.log('合并行浮窗文本：', JSON.stringify(await ev(b, `document.querySelector('.on-tip.show')?.innerText`)));
  // 悬停近 30 天最后一根柱子
  await shot(b, '34-仪表盘-30天浮窗.png', {
    url: null, full: false, wait: 0,
    js: `(() => { const cv = document.querySelector('#bars canvas'); const r = cv.getBoundingClientRect(); cv.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.right - 18, clientY: r.top + r.height/2 })); return !!document.querySelector('#bars .tip.show'); })()`,
  });
  // 英文切换
  await shot(b, '35-仪表盘-英文.png', { url: null, full: true, wait: 0, js: `document.querySelector('#lang-btn').click()` });
  const enCheck = await ev(b, `(() => {
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue.trim();
      if (t && /[\\u4e00-\\u9fff]/.test(t) && n.parentElement && n.parentElement.offsetParent !== null) out.push(t.slice(0, 60));
    }
    return { lang: localStorage.getItem('dk_lang'), title: document.title, leftover: [...new Set(out)].slice(0, 60) };
  })()`);
  console.log('英文模式检查：', JSON.stringify(enCheck, null, 2));
  // 英文下的规则页和探针
  await shot(b, '36-规则页-英文.png', { url: BASE + '/?theme=light#/rules', wait: 2600, full: false });
  await shot(b, '37-公开探针-英文.png', { url: BASE + '/probe.html?theme=light', wait: 3000, full: false });
  const enProbe = await ev(b, `(() => {
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue.trim();
      if (t && /[\\u4e00-\\u9fff]/.test(t) && n.parentElement && n.parentElement.offsetParent !== null) out.push(t.slice(0, 60));
    }
    return [...new Set(out)].slice(0, 60);
  })()`);
  console.log('探针英文残留：', JSON.stringify(enProbe, null, 2));
  // 手机仪表盘（中文）
  await ev(b, `localStorage.setItem('dk_lang', 'zh')`);
  await shot(b, '42-手机版仪表盘-中文.png', { url: BASE + '/?theme=light#/dashboard', w: 390, h: 844, mobile: true, wait: 2800 });
  // 手机导航抽屉（英文）
  await ev(b, `localStorage.setItem('dk_lang', 'en')`);
  await shot(b, '38-手机版导航抽屉.png', {
    url: BASE + '/?theme=light#/dashboard', w: 390, h: 844, mobile: true, wait: 2600, full: false,
    js: `document.querySelector('#burger').click()`,
  });
  const navCheck = await ev(b, `(() => {
    const side = document.querySelector('.side'); const nav = side.querySelector('.nav'); const foot = side.querySelector('.side-foot');
    const sr = side.getBoundingClientRect(), nr = nav.getBoundingClientRect(), fr = foot.getBoundingClientRect();
    const items = [...nav.querySelectorAll('a,button')];
    const last = items[items.length - 1];
    return { sideTop: sr.top, sideH: sr.height, sideBottom: sr.bottom, innerH: innerHeight, navScrollable: nav.scrollHeight > nav.clientHeight + 1, navH: nr.height, footBottom: fr.bottom, footVisible: fr.bottom <= innerHeight + 1 && fr.top >= 0, lastText: last?.textContent?.trim(), lastInView: last ? last.getBoundingClientRect().bottom <= innerHeight + 1 : false };
  })()`);
  console.log('手机导航检查：', JSON.stringify(navCheck));
  await shot(b, '39-手机版导航底部.png', { url: null, w: 390, h: 844, mobile: true, wait: 0, full: false, js: `document.querySelector('.side .nav').scrollTop = 99999` });
  // 探针首页链接
  await shot(b, '40-探针首页链接.png', { url: BASE + '/probe.html?theme=light', wait: 2500, full: false });
  const probeHome = await ev(b, `(() => { const a = document.querySelector('.pfull-title'); return a ? { text: a.textContent.trim(), href: a.getAttribute('href') } : null; })()`);
  console.log('探针首页链接：', JSON.stringify(probeHome));
  // 英文登录页
  await b.send('Network.clearBrowserCookies');
  await shot(b, '41-登录页-英文.png', { url: BASE + '/?theme=dark#/login', wait: 2200, full: false });
  console.log('运行时错误：', JSON.stringify(b.errors));
  b.close();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
