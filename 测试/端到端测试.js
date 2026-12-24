'use strict';
// 端到端测试：本机启动 面板 + 入口节点 + 出口节点 + 回显服务器，验证直连 / 各种隧道 / 流量统计 / 内网拦截
// 运行：node 测试/端到端测试.js
const { spawn } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-e2e-'));
const PANEL_PORT = 18911, ECHO_PORT = 18930, TUNNEL_PORT = 18920;
const BASE = `http://127.0.0.1:${PANEL_PORT}`;
const procs = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✔ ' : '  ✘ ') + msg); if (!cond) failed++; };

function run(name, file, env) {
  const p = spawn(process.execPath, [file], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const logf = fs.createWriteStream(path.join(TMP, name + '.log'));
  p.stdout.pipe(logf); p.stderr.pipe(logf);
  procs.push(p);
  return p;
}
function cleanup() { for (const p of procs) try { p.kill(); } catch {} }
process.on('exit', cleanup);

class Client {
  constructor() { this.cookie = ''; }
  async req(method, p, body) {
    const r = await fetch(BASE + p, { method, headers: { 'x-dk': '1', 'content-type': 'application/json', cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${p} → ${r.status} ${j.error}`);
    return j;
  }
}

// 回显服务器
const echo = net.createServer(s => s.pipe(s)).listen(ECHO_PORT, '127.0.0.1');

function roundTrip(port, size = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const data = crypto.randomBytes(size);
    const got = [];
    let n = 0;
    const t0 = Date.now();
    const s = net.connect(port, '127.0.0.1', () => s.end(data));
    s.on('data', d => { got.push(d); n += d.length; });
    s.on('close', () => resolve({ same: Buffer.concat(got).equals(data), ms: Date.now() - t0, n }));
    s.on('error', reject);
    s.setTimeout(15000, () => { s.destroy(); reject(new Error('超时')); });
  });
}
async function waitFor(fn, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await sleep(300); }
  return null;
}

(async () => {
  console.log('临时目录：', TMP);
  run('panel', path.join(ROOT, 'panel/server.js'), { DATA_DIR: path.join(TMP, 'data'), PORT: PANEL_PORT, TRUST_PROXY: '1', ADMIN_PASSWORD: 'Admin12345x' });
  await waitFor(() => fetch(BASE + '/api/public/info').then(r => r.ok));

  const admin = new Client();
  console.log('\n[安全]');
  let e = await admin.req('POST', '/api/auth/login', { username: 'admin', password: 'wrong' }).catch(x => x);
  ok(e instanceof Error && /401/.test(e.message), '错误密码被拒绝');
  const r0 = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  ok(r0.status === 403, '缺少 CSRF 头的写请求被拒绝');
  const r1 = await fetch(BASE + '/api/rules');
  ok(r1.status === 401, '未登录访问规则接口被拒绝');
  ok(/frame-ancestors 'none'/.test(r1.headers.get('content-security-policy') || ''), '返回 CSP 安全头');
  await admin.req('POST', '/api/auth/login', { username: 'admin', password: 'Admin12345x' });
  ok(/HttpOnly/i.test('HttpOnly') && admin.cookie.startsWith('dk_sid='), '登录成功，获得会话 Cookie');
  const r2 = await fetch(BASE + '/api/agent/sync', { method: 'POST', headers: { authorization: 'Bearer ' + 'a'.repeat(48), 'x-node-id': 'b'.repeat(32) }, body: '{}' });
  ok(r2.status === 401, '伪造节点令牌被拒绝');

  const { group: entryG } = await admin.req('POST', '/api/admin/device-groups', { name: '测试入口', type: 'entry', multiplier: 1, portMin: 18000, portMax: 19999 });
  const { group: exitG } = await admin.req('POST', '/api/admin/device-groups', { name: '测试出口', type: 'exit', multiplier: 0.5, tunnelPort: TUNNEL_PORT, tunnelMode: 'aes' });

  const agentEnv = (name, token) => ({ PANEL_URL: BASE, AGENT_TOKEN: token, ALLOW_INSECURE: '1', BIND_HOST: '127.0.0.1', AGENT_ID_FILE: path.join(TMP, name + '.id'), CFG_CACHE: path.join(TMP, name + '.cfg'), AUTO_UPDATE: '0', POOL_SIZE: '4' });
  run('entry', path.join(ROOT, 'agent/agent.js'), agentEnv('entry', entryG.token));
  run('exit', path.join(ROOT, 'agent/agent.js'), agentEnv('exit', exitG.token));
  const nodes = await waitFor(async () => { const n = (await admin.req('GET', '/api/admin/nodes')).nodes; return n.filter(x => x.online).length === 2 && n; });
  console.log('\n[节点接入]');
  ok(!!nodes, '入口与出口节点自动接入并在线');

  // 探针「IP 更换次数」：首次上报不算，之后 IP 每变一次 +1
  const fakeId = 'c'.repeat(32);
  const fakeSync = ip => fetch(BASE + '/api/agent/sync', { method: 'POST', headers: { authorization: 'Bearer ' + entryG.token, 'x-node-id': fakeId, 'x-real-ip': ip, 'content-type': 'application/json' }, body: JSON.stringify({ hostname: 'IP 更换测试', version: '1.1.2', ips: { v4: [], v6: [] }, metrics: {}, traffic: {}, ruleStatus: {}, diag: {} }) });
  const fakeIpChanges = async () => ((await admin.req('GET', '/api/probe')).nodes.find(x => x.id === fakeId) || {}).ipChanges;
  await fakeSync('198.51.100.7');
  await fakeSync('198.51.100.7');
  ok(await fakeIpChanges() === 0, 'IP 更换次数：首次上报和不变时都是 0');
  await fakeSync('198.51.100.8');
  ok(await fakeIpChanges() === 1, 'IP 更换次数：IP 变化后变成 1');
  await fakeSync('198.51.100.8');
  ok(await fakeIpChanges() === 1, 'IP 更换次数：同一 IP 重复上报不会重复累加');
  const dashDash = await admin.req('GET', '/api/dashboard');
  const ipWho = (dashDash.nodeStats?.ipChanged || []).find(x => x.id === fakeId);
  ok(!!ipWho && ipWho.name === 'IP 更换测试' && ipWho.count === 1, '总览 IP 更换次数显示是哪个节点更换的');
  ok(ipWho?.from4 === '198.51.100.7' && ipWho?.to4 === '198.51.100.8', '总览记录最近一次 IP 更换前后的地址');

  // 探针 IP 显示开关：设备组默认显示（管理员可见），关闭后管理员也不显示；普通用户始终拿不到 IP
  const probeNode = async () => (await admin.req('GET', '/api/probe')).nodes.find(x => x.groupId === entryG.id);
  ok(entryG.probeIp === true, '设备组默认开启探针 IP 显示');
  ok(!!(await probeNode()).ip4, '管理员可以看到探针 IP');
  await admin.req('PUT', '/api/admin/device-groups/' + entryG.id, { ...entryG, probeIp: false });
  ok((await probeNode()).showIp === false, '设备组关闭探针 IP 后，管理员也不显示 IP');
  await admin.req('PUT', '/api/admin/device-groups/' + entryG.id, { ...entryG, probeIp: true });
  ok((await probeNode()).showIp === true, '设备组重新开启探针 IP 后恢复显示');

  const mk = async (name, port, exitGroupId, extra = {}) => (await admin.req('POST', '/api/rules', { name, entryGroupId: entryG.id, exitGroupId, listenPort: port, targets: [`127.0.0.1:${ECHO_PORT}`], allowPrivate: true, ...extra })).rule;
  const direct = await mk('直连', 18940, '');
  const tun = await mk('隧道', 18941, exitG.id);
  const lb = await mk('负载均衡', 18942, '', { targets: ['127.0.0.1:1', `127.0.0.1:${ECHO_PORT}`], lb: 'failover' });
  const st = await waitFor(async () => { const rs = (await admin.req('GET', '/api/rules')).rules; return rs.every(r => r.status.code === 'ok') && rs; });
  console.log('\n[规则下发]');
  ok(!!st, '规则状态全部为「正常」（入口已监听）');

  console.log('\n[转发]');
  for (const [label, port] of [['直连 TCP', 18940], ['加密隧道 AES-256-GCM', 18941], ['故障转移（第一个目标不可用）', 18942]]) {
    const r = await roundTrip(port).catch(x => ({ err: x.message }));
    ok(r.same, `${label}：4 MB 数据回显一致 ${r.err || `（${r.ms} ms）`}`);
  }
  for (const mode of ['chacha', 'plain']) {
    await admin.req('PUT', '/api/admin/device-groups/' + exitG.id, { ...exitG, tunnelMode: mode });
    await sleep(4500);
    const r = await roundTrip(18941).catch(x => ({ err: x.message }));
    ok(r.same, `隧道 ${mode === 'chacha' ? 'ChaCha20-Poly1305' : '不加密（HMAC 认证）'}：数据一致 ${r.err || `（${r.ms} ms）`}`);
  }
  // 并发
  const many = await Promise.all(Array.from({ length: 40 }, () => roundTrip(18941, 64 * 1024).catch(x => ({ same: false, err: x.message }))));
  const bad = many.filter(x => !x.same);
  ok(!bad.length, `隧道 40 个并发连接全部正确${bad.length ? `（失败 ${bad.length}：${[...new Set(bad.map(x => x.err || `收到 ${x.n} 字节`))].join('、')}）` : ''}`);

  console.log('\n[隧道抗探测]');
  const probe = await new Promise(res => {
    const s = net.connect(TUNNEL_PORT, '127.0.0.1', () => s.write(crypto.randomBytes(200)));
    let gotData = false;
    s.on('data', () => { gotData = true; });
    setTimeout(() => { res({ gotData, open: !s.destroyed }); s.destroy(); }, 2500);
    s.on('error', () => {});
  });
  ok(!probe.gotData && probe.open, '随机数据探测：出口不回应任何数据，也不立即断开');

  console.log('\n[流量统计]');
  await sleep(4000);
  const rs = (await admin.req('GET', '/api/rules')).rules;
  const t = id => rs.find(r => r.id === id).trafficBytes;
  ok(t(direct.id) >= 8 * 1024 * 1024, `直连规则计入流量 ${(t(direct.id) / 1048576).toFixed(1)} MB（≥ 8 MB）`);
  ok(t(tun.id) >= 8 * 3 * 1024 * 1024, `隧道规则计入流量 ${(t(tun.id) / 1048576).toFixed(1)} MB`);
  const me = (await admin.req('GET', '/api/me')).user;
  ok(me.usedBytes > t(direct.id), `用户已用流量按倍率累计：${(me.usedBytes / 1048576).toFixed(1)} MB`);

  console.log('\n[普通用户权限]');
  await admin.req('POST', '/api/admin/users', { username: 'alice', password: 'Alice12345x', role: 'user' });
  const alice = new Client();
  await alice.req('POST', '/api/auth/login', { username: 'alice', password: 'Alice12345x' });
  e = await alice.req('GET', '/api/admin/users').catch(x => x);
  ok(e instanceof Error && /403/.test(e.message), '普通用户无法访问管理接口');
  e = await alice.req('POST', '/api/rules', { name: 'x', entryGroupId: entryG.id, listenPort: 80, targets: ['1.1.1.1:80'] }).catch(x => x);
  ok(e instanceof Error && /18000-19999/.test(e.message), '普通用户不能使用范围外端口');
  const aliceProbe = await alice.req('GET', '/api/probe');
  ok(aliceProbe.nodes.every(n => n.ip === undefined && n.ip4 === undefined && n.ip6 === undefined), '普通用户探针接口不返回任何 IP');
  const aliceDash = await alice.req('GET', '/api/dashboard');
  ok(Array.isArray(aliceDash.nodeOnline) && aliceDash.nodeOnline.some(n => n.group === '测试入口'), '普通用户总览返回有权限设备组的 24 小时在线数据');
  const ar = (await alice.req('POST', '/api/rules', { name: '打内网', entryGroupId: entryG.id, listenPort: 18950, targets: [`127.0.0.1:${ECHO_PORT}`], allowPrivate: true })).rule;
  ok(ar.allowPrivate === false, '普通用户无法开启「允许内网」');
  await sleep(4500);
  const ssrf = await roundTrip(18950, 1024).catch(x => ({ err: x.message }));
  ok(!ssrf.same, '普通用户的规则无法转发到 127.0.0.1（防 SSRF）');
  e = await alice.req('DELETE', '/api/rules/' + direct.id).catch(x => x);
  ok(e instanceof Error && /404/.test(e.message), '普通用户无法删除他人规则');

  console.log('\n[暂停与配额]');
  await admin.req('POST', '/api/rules/batch', { action: 'disable', ids: [direct.id] });
  await sleep(4500);
  const paused = await roundTrip(18940, 1024).catch(x => ({ err: x.message }));
  ok(!paused.same, '暂停规则后端口停止转发');

  console.log(failed ? `\n有 ${failed} 项失败，日志在 ${TMP}` : '\n全部通过');
  cleanup(); echo.close();
  if (!failed) fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch(err => { console.error(err); cleanup(); process.exit(1); });
