'use strict';
// 网页终端测试：浏览器 ⇄ 面板 ⇄ 节点 的完整链路（节点端用模拟程序回显，另外启动真实 agent/term.js 验证协议）
// 运行：node 测试/网页终端测试.js
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 18961;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-term-'));
const procs = [];
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) { pass++; console.log('  ✔', msg); } else { fail++; console.log('  ✘', msg); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Client {
  constructor() { this.cookie = ''; }
  async req(method, p, body) {
    const r = await fetch(BASE + p, { method, headers: { 'x-dk': '1', 'content-type': 'application/json', cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'HTTP ' + r.status), { status: r.status });
    return j;
  }
  // 读取 SSE，返回 { events, close }
  stream(p) {
    const events = [];
    const ac = new AbortController();
    (async () => {
      try {
        const r = await fetch(BASE + p, { headers: { cookie: this.cookie }, signal: ac.signal });
        const dec = new TextDecoder();
        let buf = '';
        for await (const chunk of r.body) {
          buf += dec.decode(chunk, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i); buf = buf.slice(i + 2);
            const ev = /^event: (.*)$/m.exec(block)?.[1], data = /^data: (.*)$/m.exec(block)?.[1];
            if (ev) events.push({ ev, data });
          }
        }
      } catch {}
    })();
    return { events, close: () => ac.abort() };
  }
}

const agentReq = async (token, nodeId, method, p, body) => {
  const r = await fetch(BASE + p, { method, headers: { authorization: 'Bearer ' + token, 'x-node-id': nodeId, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'HTTP ' + r.status), { status: r.status });
  return j;
};
const waitFor = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(50); } return null; };
const outText = events => events.filter(e => e.ev === 'o').map(e => Buffer.from(e.data, 'base64').toString('utf8')).join('');

(async () => {
  const panel = spawn(process.execPath, [path.join(ROOT, 'panel/server.js')], { env: { ...process.env, DATA_DIR: path.join(TMP, 'data'), PORT: String(PORT), ADMIN_PASSWORD: 'Admin12345x' }, stdio: ['ignore', 'pipe', 'pipe'] });
  procs.push(panel);
  await waitFor(() => false, 1500);

  const admin = new Client();
  await admin.req('POST', '/api/auth/login', { username: 'admin', password: 'Admin12345x' });
  const { group } = await admin.req('POST', '/api/admin/device-groups', { name: '终端测试', type: 'entry', multiplier: 1, portMin: 20000, portMax: 20999 });
  const token = group.token;
  const nodeId = crypto.randomBytes(16).toString('hex');
  const sync = () => agentReq(token, nodeId, 'POST', '/api/agent/sync', { rev: null, boot: 'b', seq: 1, hostname: 'term-node', version: 'test', metrics: {} });
  await sync();

  console.log('\n[权限]');
  const alice = new Client();
  await admin.req('POST', '/api/admin/users', { username: 'alice', password: 'Alice12345x', role: 'user' }).catch(() => {});
  await alice.req('POST', '/api/auth/login', { username: 'alice', password: 'Alice12345x' }).catch(() => {});
  let e = await alice.req('POST', `/api/admin/nodes/${nodeId}/terminal`, {}).catch(x => x);
  ok(e.status === 401 || e.status === 403, `普通用户不能打开终端（HTTP ${e.status}）`);
  e = await new Client().req('POST', `/api/admin/nodes/${nodeId}/terminal`, {}).catch(x => x);
  ok(e.status === 401, '未登录不能打开终端');
  e = await agentReq('0'.repeat(48), nodeId, 'GET', '/api/agent/term/poll').catch(x => x);
  ok(e.status === 401, '错误的节点令牌被拒绝');

  console.log('\n[模拟节点：输入 → 节点 → 输出]');
  // 模拟节点：领取会话，把收到的输入转成大写回显；记录窗口大小和关闭指令
  const seen = { resize: null, closed: false, sid: '' };
  let stopFake = false;
  (async () => {
    while (!stopFake) {
      const r = await agentReq(token, nodeId, 'GET', '/api/agent/term/poll').catch(() => ({ sessions: [] }));
      for (const s of r.sessions || []) {
        seen.sid = s.sid;
        await agentReq(token, nodeId, 'POST', `/api/agent/term/${s.sid}/out`, { d: Buffer.from('root@test:~# ').toString('base64') });
        (async () => {
          for (;;) {
            const x = await agentReq(token, nodeId, 'GET', `/api/agent/term/${s.sid}/in`).catch(err => ({ close: true, err }));
            if (x.close) { seen.closed = true; return; }
            if (x.resize) seen.resize = x.resize;
            if (x.d) await agentReq(token, nodeId, 'POST', `/api/agent/term/${s.sid}/out`, { d: Buffer.from(Buffer.from(x.d, 'base64').toString('utf8').toUpperCase()).toString('base64') });
          }
        })();
      }
    }
  })();

  const t0 = Date.now();
  const { sid } = await admin.req('POST', `/api/admin/nodes/${nodeId}/terminal`, { cols: 100, rows: 30 });
  ok(/^[a-f0-9]{32}$/.test(sid), '管理员打开终端，得到会话 ID');
  const st = admin.stream(`/api/admin/term/${sid}/stream`);
  ok(await waitFor(() => outText(st.events).includes('root@test')), `节点接手并输出提示符（${Date.now() - t0} 毫秒）`);

  const t1 = Date.now();
  await admin.req('POST', `/api/admin/term/${sid}/in`, { d: 'ls -la\r' });
  ok(await waitFor(() => outText(st.events).includes('LS -LA')), `键盘输入经节点回显到网页（往返 ${Date.now() - t1} 毫秒）`);

  await admin.req('POST', `/api/admin/term/${sid}/in`, { d: '中文测试' });
  ok(await waitFor(() => outText(st.events).includes('中文测试')), '中文输入输出正常');

  await admin.req('POST', `/api/admin/term/${sid}/resize`, { cols: 160, rows: 48 });
  ok(await waitFor(() => seen.resize && seen.resize.cols === 160 && seen.resize.rows === 48), '窗口大小同步到节点');

  const otherNode = crypto.randomBytes(16).toString('hex');
  e = await agentReq(token, otherNode, 'GET', `/api/agent/term/${sid}/in`).catch(x => x);
  ok(e.status === 404, '其他节点不能读取这个会话的输入');
  e = await alice.req('POST', `/api/admin/term/${sid}/in`, { d: 'x' }).catch(x => x);
  ok(e.status === 401 || e.status === 403 || e.status === 404, '普通用户不能向会话发送输入');

  // 重连：新的流会先发 state 再补发历史输出
  const st2 = admin.stream(`/api/admin/term/${sid}/stream`);
  ok(await waitFor(() => st2.events[0]?.ev === 'state' && outText(st2.events).includes('LS -LA')), '网页重连后补发最近输出');
  st2.close();

  await admin.req('DELETE', `/api/admin/term/${sid}`);
  ok(await waitFor(() => seen.closed), '网页关闭后，节点收到结束指令');
  ok(await waitFor(() => st.events.some(x => x.ev === 'exit')), '网页收到会话结束通知');
  st.close();
  stopFake = true;

  console.log('\n[真实 agent/term.js 协议]');
  // 本机（Windows）没有 script 命令，真实组件应把「缺少 script」的错误通过协议回报给网页
  const idFile = path.join(TMP, 'real.id');
  const realId = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(idFile, realId);
  await agentReq(token, realId, 'POST', '/api/agent/sync', { rev: null, boot: 'b', seq: 1, hostname: 'real-node', version: 'test', metrics: {} });
  const real = spawn(process.execPath, [path.join(ROOT, 'agent/term.js')], { env: { ...process.env, PANEL_URL: BASE, AGENT_TOKEN: token, ALLOW_INSECURE: '1', AGENT_ID_FILE: idFile }, stdio: ['ignore', 'pipe', 'pipe'] });
  procs.push(real);
  await sleep(800);
  const r2 = await admin.req('POST', `/api/admin/nodes/${realId}/terminal`, { cols: 80, rows: 24 });
  const st3 = admin.stream(`/api/admin/term/${r2.sid}/stream`);
  const ex = await waitFor(() => st3.events.find(x => x.ev === 'exit'), 8000);
  const msg = ex ? JSON.parse(ex.data).msg : '';
  ok(process.platform === 'win32' ? /script|终端/.test(msg) : !!ex, `真实组件领取会话并回报结果：${msg || '（无）'}`);
  st3.close();

  console.log('\n[离线节点]（等待 16 秒，让测试节点超过在线判定时间）');
  const offId = crypto.randomBytes(16).toString('hex');
  await agentReq(token, offId, 'POST', '/api/agent/sync', { rev: null, boot: 'b', seq: 1, hostname: 'off-node', version: 'test', metrics: {} });
  await sleep(16e3);
  e = await admin.req('POST', `/api/admin/nodes/${offId}/terminal`, {}).catch(x => x);
  ok(e.status === 409, `离线节点不能打开终端（HTTP ${e.status}：${e.message}）`);

  console.log(`\n${fail ? `失败 ${fail} 项` : '全部通过'}（${pass} 项通过）`);
  finish(fail ? 1 : 0);
})().catch(err => { console.error('测试出错：', err); finish(1); });

function finish(code) {
  for (const p of procs) { try { p.kill(); } catch {} }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  process.exit(code);
}
