'use strict';
// DanKe 节点端 · 网页终端组件（root 运行，Linux，Node.js 18.15+，无第三方依赖）
// 工作方式：主动连接面板领取会话（长轮询），管理员在面板上打开终端时才启动 shell；
// shell 通过 util-linux 的 script 命令获得伪终端（PTY），vim / top 等全屏程序可正常使用。
// 面板不保存 SSH 密码 / 密钥，节点也不需要对外开放任何端口。
// 环境变量（与转发程序共用 /etc/danke-agent.env）：PANEL_URL、AGENT_TOKEN
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

const PANEL = String(process.env.PANEL_URL || '').replace(/\/+$/, '');
const TOKEN = String(process.env.AGENT_TOKEN || '');
const ID_FILE = process.env.AGENT_ID_FILE || path.join(__dirname, 'node-id');
const MAX_SESSIONS = 8;

if (!PANEL || !/^[a-f0-9]{48}$/.test(TOKEN)) { console.error('缺少 PANEL_URL 或 AGENT_TOKEN'); process.exit(1); }
if (!PANEL.startsWith('https://') && process.env.ALLOW_INSECURE !== '1') { console.error('PANEL_URL 必须使用 https'); process.exit(1); }

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sessions = new Map();

// 节点 ID 由转发程序首次启动时生成，这里等它出现
function nodeId() {
  try { const v = fs.readFileSync(ID_FILE, 'utf8').trim(); if (/^[a-f0-9]{32}$/.test(v)) return v; } catch {}
  return '';
}

async function call(method, p, body, timeoutMs) {
  const id = nodeId();
  if (!id) throw Object.assign(new Error('节点 ID 尚未生成'), { status: 0 });
  const r = await fetch(PANEL + p, {
    method,
    headers: { authorization: 'Bearer ' + TOKEN, 'x-node-id': id, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw Object.assign(new Error('面板返回 HTTP ' + r.status), { status: r.status });
  return r.json();
}

// shell 的环境变量从零构建，不把节点令牌等敏感变量带进 shell
function shellEnv() {
  return {
    TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8',
    HOME: '/root', USER: 'root', LOGNAME: 'root', SHELL: fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh',
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
  };
}

const clampInt = (v, lo, hi, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };

// 找到 script 下的 shell 所用的伪终端，调整窗口大小（内核会自动给前台程序发 SIGWINCH）
function resizePty(pid, cols, rows) {
  let kids = '';
  try { kids = fs.readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim(); } catch { return; }
  const child = kids.split(/\s+/)[0];
  if (!child) return;
  let tty = '';
  try { tty = fs.readlinkSync(`/proc/${child}/fd/0`); } catch { return; }
  if (!/^\/dev\/pts\/\d+$/.test(tty)) return;
  execFile('stty', ['-F', tty, 'rows', String(rows), 'cols', String(cols)], () => {});
}

function start(info) {
  const sid = String(info.sid || '');
  if (!/^[a-f0-9]{32}$/.test(sid) || sessions.has(sid)) return;
  const base = `/api/agent/term/${sid}`;
  if (sessions.size >= MAX_SESSIONS) {
    call('POST', base + '/out', { exit: true, msg: `节点同时打开的终端已达上限（${MAX_SESSIONS} 个）` }, 10e3).catch(() => {});
    return;
  }
  const cols = clampInt(info.cols, 10, 500, 120), rows = clampInt(info.rows, 4, 200, 32);
  const env = shellEnv();
  // script -q 安静模式，-f 实时输出，-c 执行命令，日志写到 /dev/null
  const cmd = `stty rows ${rows} cols ${cols} 2>/dev/null; cd /root 2>/dev/null; exec ${env.SHELL} -l`;
  let child;
  try {
    child = spawn('script', ['-qfc', cmd, '/dev/null'], { env, cwd: '/', detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) {
    call('POST', base + '/out', { exit: true, msg: '无法启动终端：' + e.message }, 10e3).catch(() => {});
    return;
  }
  const s = { sid, child, dead: false };
  sessions.set(sid, s);
  log(`终端会话 ${sid.slice(0, 8)} 已打开`);

  // 输出：攒 20 毫秒发一次，按顺序逐个发送
  let pend = [], sending = false, exitMsg = '';
  const flush = async () => {
    if (sending) return;
    sending = true;
    try {
      while (pend.length || (s.dead && exitMsg !== null)) {
        let chunk = Buffer.concat(pend.splice(0));
        if (chunk.length > 256 * 1024) { pend.unshift(chunk.subarray(256 * 1024)); chunk = chunk.subarray(0, 256 * 1024); }
        const body = chunk.length ? { d: chunk.toString('base64') } : {};
        if (s.dead && !pend.length) { body.exit = true; body.msg = exitMsg; exitMsg = null; }
        if (!body.d && !body.exit) continue;
        for (let i = 0; ; i++) {
          try { await call('POST', base + '/out', body, 15e3); break; }
          catch (e) { if (e.status === 404 || i >= 3) { kill(); pend = []; exitMsg = null; break; } await sleep(500); }
        }
      }
    } finally { sending = false; }
  };
  let timer = null;
  const onData = d => { pend.push(d); if (!timer) timer = setTimeout(() => { timer = null; flush(); }, 20); };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', e => {
    if (s.dead) return;
    s.dead = true; sessions.delete(sid);
    exitMsg = e.code === 'ENOENT' ? '节点缺少 script 命令，请先安装 util-linux' : '终端出错：' + e.message;
    flush();
  });
  // 用 close（输出流都结束后才触发），保证最后一段输出不丢
  child.on('close', code => {
    if (s.dead) return;
    s.dead = true; sessions.delete(sid);
    exitMsg = `shell 已退出（代码 ${code ?? '?'}）`;
    log(`终端会话 ${sid.slice(0, 8)} 已结束`);
    if (timer) { clearTimeout(timer); timer = null; }
    flush();
  });

  function kill() {
    if (s.killed) return;
    s.killed = true;
    try { process.kill(-child.pid, 'SIGHUP'); } catch {}
    setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 3000).unref();
  }

  // 输入：长轮询取键盘输入、窗口大小和关闭指令
  (async () => {
    let fails = 0;
    while (!s.dead) {
      let r;
      try { r = await call('GET', base + '/in', null, 35e3); fails = 0; }
      catch (e) {
        if (e.status === 404 || ++fails > 20) { kill(); break; }
        await sleep(1000);
        continue;
      }
      if (r.close) { kill(); break; }
      if (r.d) { try { child.stdin.write(Buffer.from(r.d, 'base64')); } catch {} }
      if (r.resize) resizePty(child.pid, clampInt(r.resize.cols, 10, 500, cols), clampInt(r.resize.rows, 4, 200, rows));
    }
  })();
}

async function loop() {
  let fails = 0;
  for (;;) {
    if (!nodeId()) { await sleep(3000); continue; }
    try {
      const r = await call('GET', '/api/agent/term/poll', null, 35e3);
      fails = 0;
      for (const info of r.sessions || []) start(info);
    } catch (e) {
      if (fails++ % 20 === 0) log('连接面板失败：', e.message);
      await sleep(e.status === 401 ? 30e3 : Math.min(30e3, 2000 * fails));
    }
  }
}

log('DanKe 网页终端组件已启动');
loop();
process.on('SIGTERM', () => { for (const s of sessions.values()) { try { process.kill(-s.child.pid, 'SIGHUP'); } catch {} } process.exit(0); });
