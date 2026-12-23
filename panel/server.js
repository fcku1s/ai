'use strict';
// DanKe 中转面板 · 服务端入口（Node.js 20+，无第三方依赖）
// 启动：node panel/server.js        环境变量见 README
// 重置密码：node panel/server.js reset-password <用户名>
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./lib/store');
const sec = require('./lib/security');
const core = require('./lib/nodes');
const api = require('./lib/api');
const { HttpError } = require('./lib/util');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 8080);
const WEB = path.join(__dirname, 'web');
const AGENT_DIR = path.join(__dirname, '..', 'agent');

const STATIC = {
  '/': [path.join(WEB, 'index.html'), 'text/html; charset=utf-8'],
  '/probe.html': [path.join(WEB, 'index.html'), 'text/html; charset=utf-8'], // 全屏探针页与控制台共用同一个入口，由 app.js 按路径区分
  '/app.css': [path.join(WEB, 'app.css'), 'text/css; charset=utf-8'],
  '/app.js': [path.join(WEB, 'app.js'), 'text/javascript; charset=utf-8'],
  '/favicon.svg': [path.join(WEB, 'favicon.svg'), 'image/svg+xml'],
  '/logo.png': [path.join(WEB, 'logo.png'), 'image/png'],
  '/terminal.html': [path.join(WEB, 'terminal.html'), 'text/html; charset=utf-8'],
  '/terminal.js': [path.join(WEB, 'terminal.js'), 'text/javascript; charset=utf-8'],
  '/vendor/xterm.js': [path.join(WEB, 'vendor', 'xterm.js'), 'text/javascript; charset=utf-8'],
  '/vendor/xterm.css': [path.join(WEB, 'vendor', 'xterm.css'), 'text/css; charset=utf-8'],
  '/vendor/addon-fit.js': [path.join(WEB, 'vendor', 'addon-fit.js'), 'text/javascript; charset=utf-8'],
  '/agent/agent.js': [path.join(AGENT_DIR, 'agent.js'), 'text/javascript; charset=utf-8'],
  '/agent/term.js': [path.join(AGENT_DIR, 'term.js'), 'text/javascript; charset=utf-8'],
  '/agent/install.sh': [path.join(AGENT_DIR, 'install.sh'), 'text/x-shellscript; charset=utf-8'],
};

function randomPassword() {
  const a = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let p;
  do p = Array.from({ length: 16 }, () => a[crypto.randomInt(a.length)]).join('');
  while (!/\d/.test(p) || !/[a-zA-Z]/.test(p));
  return p;
}

async function bootstrapAdmin() {
  const db = store.db;
  if (Object.keys(db.users).length) return;
  const username = process.env.ADMIN_USER || 'admin';
  const password = process.env.ADMIN_PASSWORD ? sec.checkPasswordStrength(process.env.ADMIN_PASSWORD) : randomPassword();
  const id = store.nextId('user');
  db.users[id] = {
    id, username, role: 'admin', groupId: '', enabled: true, quotaGB: 0, usedBytes: 0, expireAt: 0,
    speedMbps: 0, maxRules: 0, maxConn: 0, resetMonthly: false, note: '初始管理员', createdAt: Date.now(),
    pwHash: await sec.hashPassword(password), totp: null,
  };
  store.flush();
  if (!process.env.ADMIN_PASSWORD) {
    const f = path.join(store.DATA_DIR, 'initial-admin.txt');
    fs.writeFileSync(f, `用户名：${username}\n密码：${password}\n登录后请立即修改密码，并删除本文件。\n`, { mode: 0o600 });
    console.log(`\n  已创建管理员  用户名：${username}  密码：${password}\n  （已保存到 ${f}，登录后请修改密码并删除该文件）\n`);
  }
}

async function cli() {
  const [cmd, name] = process.argv.slice(2);
  if (cmd !== 'reset-password') return false;
  const u = Object.values(store.db.users).find(x => x.username === name);
  if (!u) { console.error('用户不存在：' + name); process.exit(1); }
  const pw = randomPassword();
  u.pwHash = await sec.hashPassword(pw);
  u.totp = null;
  sec.destroyUserSessions(u.id);
  store.audit(null, '命令行重置密码', u.username);
  store.flush();
  console.log(`已重置 ${u.username} 的密码：${pw}（同时关闭了两步验证，所有会话已下线）`);
  return true;
}

function sendJson(res, status, obj) {
  if (res.headersSent) return;
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end(); }
  sec.securityHeaders(req, res);
  try {
    if (url.pathname.startsWith('/api/')) {
      const out = await api.handle(req, res, url);
      if (out !== undefined) sendJson(res, 200, out);
      return;
    }
    const f = STATIC[url.pathname];
    if (f && (req.method === 'GET' || req.method === 'HEAD')) {
      const data = fs.readFileSync(f[0]);
      res.writeHead(200, { 'content-type': f[1], 'cache-control': url.pathname.startsWith('/agent/') ? 'no-store' : 'no-cache' });
      return res.end(req.method === 'HEAD' ? undefined : data);
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  } catch (e) {
    if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message });
    console.error(new Date().toISOString(), req.method, url.pathname, e);
    sendJson(res, 500, { error: '服务器内部错误' });
  }
});
server.headersTimeout = 20e3;
server.requestTimeout = 60e3;
server.keepAliveTimeout = 30e3;

(async () => {
  store.load();
  if (await cli()) return;
  await bootstrapAdmin();
  core.start();
  server.listen(PORT, HOST, () => {
    console.log(`DanKe 中转面板已启动：http://${HOST}:${PORT}`);
    if (HOST !== '127.0.0.1' && HOST !== 'localhost') console.log('提示：生产环境请让面板只监听 127.0.0.1，并通过 Caddy/Nginx 提供 HTTPS。');
  });
})().catch(e => { console.error(e); process.exit(1); });

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { try { store.flush(); } finally { process.exit(0); } });
}
