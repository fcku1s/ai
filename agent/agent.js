'use strict';
// DanKe 中转面板 · 节点端（Linux，Node.js 18.15+，无第三方依赖）
// 由安装脚本以 systemd 服务运行；环境变量：
//   PANEL_URL     面板地址（必须 https，除非 ALLOW_INSECURE=1）
//   AGENT_TOKEN   设备组令牌
//   BIND_HOST     监听地址，默认 0.0.0.0（双栈可用 ::）
//   POOL_SIZE     每个出口预连接数，默认 4（0 关闭）
//   COUNT_INTERFACE 统计带宽的网卡，默认自动
//   AUTO_UPDATE   0 关闭自动更新
const VERSION = '1.1.2';
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const dgram = require('node:dgram');
const dns = require('node:dns');
const path = require('node:path');
const crypto = require('node:crypto');

const PANEL = String(process.env.PANEL_URL || '').replace(/\/+$/, '');
const TOKEN = String(process.env.AGENT_TOKEN || '');
const BIND = process.env.BIND_HOST || '0.0.0.0';
const POOL_SIZE = Math.max(0, Math.min(32, Number(process.env.POOL_SIZE ?? 4)));
const COUNT_IF = process.env.COUNT_INTERFACE || '';
const AUTO_UPDATE = process.env.AUTO_UPDATE !== '0';
const ID_FILE = process.env.AGENT_ID_FILE || path.join(__dirname, 'node-id');
const CFG_CACHE = process.env.CFG_CACHE || path.join(__dirname, 'cfg-cache.json');
const IDLE_MS = 10 * 60e3;        // 转发连接空闲超时
const DIAL_TIMEOUT = 5000;
const POOL_MAX_AGE = 45e3;        // 预连接最长闲置时间（出口端闲置超时为 75 秒）
const TUNNEL_IDLE = 75e3;

if (!PANEL || !/^[a-f0-9]{48}$/.test(TOKEN)) {
  console.error('缺少 PANEL_URL 或 AGENT_TOKEN');
  process.exit(1);
}
if (!PANEL.startsWith('https://') && process.env.ALLOW_INSECURE !== '1') {
  console.error('PANEL_URL 必须使用 https（令牌会在网络中传输）。仅测试时可设置 ALLOW_INSECURE=1');
  process.exit(1);
}

const log = (...a) => console.log(new Date().toISOString(), ...a);
const NODE_ID = (() => {
  try {
    const v = fs.readFileSync(ID_FILE, 'utf8').trim();
    if (/^[a-f0-9]{32}$/.test(v)) return v;
  } catch {}
  const v = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(ID_FILE, v, { mode: 0o600 });
  return v;
})();
const BOOT = crypto.randomBytes(8).toString('hex');
const SELF_HASH = crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex');

/* =================== 地址工具 =================== */
function parseHostPort(s) {
  const m = /^\[([^\]]+)\]:(\d+)$/.exec(s) || /^([^:]+):(\d+)$/.exec(s);
  return m ? { host: m[1], port: Number(m[2]) } : null;
}
const fmtAddr = (h, p) => (net.isIPv6(h) ? `[${h}]:${p}` : `${h}:${p}`);
const cleanIp = ip => String(ip || '').replace(/^::ffff:/, '');
function isPrivateIp(ip) {
  ip = cleanIp(ip);
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    return x === '::' || x === '::1' || /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x);
  }
  return false;
}

/* =================== DNS 缓存（减少每次连接的解析耗时） =================== */
const dnsCache = new Map();
function resolveAll(host, cb) {
  const hit = dnsCache.get(host);
  if (hit && hit.exp > Date.now()) return cb(null, hit.list);
  dns.lookup(host, { all: true, verbatim: true }, (err, list) => {
    if (err || !list?.length) {
      if (hit) return cb(null, hit.list); // 解析失败时沿用旧结果，避免 DNS 抖动导致断流
      return cb(err || new Error('域名解析失败'));
    }
    dnsCache.set(host, { list, exp: Date.now() + 60e3 });
    cb(null, list);
  });
}
function lookupFor(allowPrivate) {
  return (host, opts, cb) => {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    resolveAll(host, (err, list) => {
      if (err) return cb(err);
      let l = allowPrivate ? list : list.filter(a => !isPrivateIp(a.address));
      if (opts.family) l = l.filter(a => a.family === opts.family);
      if (!l.length) {
        const e = new Error(allowPrivate ? '没有可用地址' : '目标解析到内网地址，已阻止');
        e.code = 'EBLOCKED';
        return cb(e);
      }
      if (opts.all) cb(null, l);
      else cb(null, l[0].address, l[0].family);
    });
  };
}
const lookupAny = lookupFor(true);
const lookupPublic = lookupFor(false);

function tune(s) {
  s.setNoDelay(true);              // 关闭 Nagle，降低交互延迟
  s.setKeepAlive(true, 30e3);
  return s;
}
function dial(host, port, allowPrivate, timeout = DIAL_TIMEOUT) {
  return new Promise((resolve, reject) => {
    if (!allowPrivate && net.isIP(host) && isPrivateIp(host)) return reject(Object.assign(new Error('目标为内网地址，已阻止'), { code: 'EBLOCKED' }));
    const s = net.connect({ host, port, allowHalfOpen: true, lookup: net.isIP(host) ? undefined : allowPrivate ? lookupAny : lookupPublic });
    const t = setTimeout(() => { s.destroy(); reject(new Error('连接超时')); }, timeout);
    const onErr = e => { clearTimeout(t); reject(e); };
    s.once('error', onErr);
    s.once('connect', () => { clearTimeout(t); s.removeListener('error', onErr); resolve(tune(s)); });
  });
}

/* =================== 负载均衡与健康状态 =================== */
const downUntil = new Map(); // addr -> 时间
const activeCount = new Map(); // addr -> 连接数
const rrCounter = new Map();
const healthy = a => !(downUntil.get(a) > Date.now());
function order(key, list, lb) {
  let l = list.slice();
  if (lb === 'roundrobin') { const n = (rrCounter.get(key) || 0) % l.length; rrCounter.set(key, n + 1); l = l.slice(n).concat(l.slice(0, n)); }
  else if (lb === 'random') { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } }
  else if (lb === 'leastconn') l.sort((a, b) => (activeCount.get(a) || 0) - (activeCount.get(b) || 0));
  return [...l.filter(healthy), ...l.filter(a => !healthy(a))]; // 健康的优先，全部故障时仍会尝试
}
function trackActive(addr, sock) {
  activeCount.set(addr, (activeCount.get(addr) || 0) + 1);
  sock.once('close', () => activeCount.set(addr, Math.max(0, (activeCount.get(addr) || 1) - 1)));
}
async function dialTargets(rule) {
  let last = new Error('没有目标地址');
  for (const t of order('r' + rule.id, rule.targets, rule.lb)) {
    const hp = parseHostPort(t);
    if (!hp) continue;
    try {
      const s = await dial(hp.host, hp.port, rule.allowPrivate);
      downUntil.delete(t);
      trackActive(t, s);
      return s;
    } catch (e) {
      last = e;
      if (e.code !== 'EBLOCKED') downUntil.set(t, Date.now() + 15e3);
    }
  }
  throw last;
}

/* =================== 隧道加密（AEAD 分帧，类似 Shadowsocks AEAD） =================== */
const ALG = { aes: 'aes-256-gcm', chacha: 'chacha20-poly1305' };
const TAG = 16, MAXP = 0x3fff;
class Aead {
  constructor(alg, key) { this.alg = alg; this.key = key; this.nonce = Buffer.alloc(12); }
  next() { for (let i = 0; i < 12; i++) { this.nonce[i]++; if (this.nonce[i] !== 0) break; } }
  seal(p) {
    const c = crypto.createCipheriv(this.alg, this.key, this.nonce, { authTagLength: TAG });
    const out = Buffer.concat([c.update(p), c.final(), c.getAuthTag()]);
    this.next();
    return out;
  }
  open(b) {
    const d = crypto.createDecipheriv(this.alg, this.key, this.nonce, { authTagLength: TAG });
    d.setAuthTag(b.subarray(b.length - TAG));
    const out = Buffer.concat([d.update(b.subarray(0, b.length - TAG)), d.final()]);
    this.next();
    return out;
  }
}
class Sealer {
  constructor(alg, key) { this.a = new Aead(alg, key); }
  frame(data) {
    const parts = [];
    for (let o = 0; o < data.length; o += MAXP) {
      const p = data.subarray(o, o + MAXP);
      const len = Buffer.allocUnsafe(2);
      len.writeUInt16BE(p.length);
      parts.push(this.a.seal(len), this.a.seal(p));
    }
    return parts.length === 2 ? Buffer.concat(parts) : Buffer.concat(parts);
  }
}
class FrameReader {
  constructor(alg, key) { this.a = new Aead(alg, key); this.chunks = []; this.len = 0; this.need = -1; }
  take(n) {
    let b;
    const first = this.chunks[0];
    if (first.length >= n) {
      b = first.subarray(0, n);
      if (first.length === n) this.chunks.shift(); else this.chunks[0] = first.subarray(n);
    } else {
      const all = Buffer.concat(this.chunks);
      b = all.subarray(0, n);
      const rest = all.subarray(n);
      this.chunks = rest.length ? [rest] : [];
    }
    this.len -= n;
    return b;
  }
  push(chunk) {
    if (chunk.length) { this.chunks.push(chunk); this.len += chunk.length; }
    const out = [];
    for (;;) {
      if (this.need < 0) {
        if (this.len < 2 + TAG) break;
        this.need = this.a.open(this.take(2 + TAG)).readUInt16BE(0);
        if (this.need > MAXP) throw new Error('帧长度错误');
      } else {
        if (this.len < this.need + TAG) break;
        out.push(this.a.open(this.take(this.need + TAG)));
        this.need = -1;
      }
    }
    return out;
  }
}
function deriveKeys(keyB64, salt) {
  const k = Buffer.from(keyB64, 'base64');
  return {
    c2s: Buffer.from(crypto.hkdfSync('sha256', k, salt, 'dk-tunnel-c2s', 32)),
    s2c: Buffer.from(crypto.hkdfSync('sha256', k, salt, 'dk-tunnel-s2c', 32)),
    mac: Buffer.from(crypto.hkdfSync('sha256', k, salt, 'dk-tunnel-mac', 32)),
  };
}
// 隧道头：版本 | 命令 | 时间戳 | 规则 ID | 客户端地址（用于 PROXY protocol）
function encodeHeader(ruleId, clientAddr) {
  const id = Buffer.from(String(ruleId)), ca = Buffer.from(clientAddr || '');
  const b = Buffer.alloc(12 + id.length + ca.length);
  let o = 0;
  b[o++] = 1; b[o++] = 1;
  b.writeBigUInt64BE(BigInt(Date.now()), o); o += 8;
  b[o++] = id.length; id.copy(b, o); o += id.length;
  b[o++] = ca.length; ca.copy(b, o);
  return b;
}
function decodeHeader(b) {
  if (b.length < 12 || b[0] !== 1 || b[1] !== 1) return null;
  const ts = Number(b.readBigUInt64BE(2));
  let o = 10;
  const il = b[o++];
  if (o + il + 1 > b.length) return null;
  const id = b.subarray(o, o + il).toString(); o += il;
  const cl = b[o++];
  if (o + cl > b.length) return null;
  return { ts, id, ca: b.subarray(o, o + cl).toString() };
}
// 防重放：记录最近 3 分钟内出现过的盐
const seenSalt = new Map();
function replayed(salt, ts) {
  const now = Date.now();
  if (Math.abs(now - ts) > 120e3) return true;
  const k = salt.toString('hex');
  if (seenSalt.has(k)) return true;
  seenSalt.set(k, now + 180e3);
  return false;
}
setInterval(() => { const now = Date.now(); for (const [k, t] of seenSalt) if (t < now) seenSalt.delete(k); }, 30e3).unref();

function proxyLine(clientAddr, sock) {
  const c = parseHostPort(clientAddr || '');
  const dst = cleanIp(sock.remoteAddress), src = c ? cleanIp(c.host) : '';
  if (!c || !dst || net.isIPv6(src) !== net.isIPv6(dst)) return 'PROXY UNKNOWN\r\n';
  return `PROXY ${net.isIPv6(src) ? 'TCP6' : 'TCP4'} ${src} ${dst} ${c.port} ${sock.remotePort}\r\n`;
}

/* =================== 限速（令牌桶，按用户共享） =================== */
class Bucket {
  constructor(rate) { this.rate = rate; this.tokens = rate; this.last = Date.now(); }
  take(n) {
    const now = Date.now();
    this.tokens = Math.min(this.rate, this.tokens + ((now - this.last) / 1000) * this.rate);
    this.last = now;
    this.tokens -= n;
    return this.tokens >= 0 ? 0 : Math.ceil((-this.tokens / this.rate) * 1000);
  }
}
const userBuckets = new Map();
function bucketsFor(uid, rate) {
  if (!rate) return null;
  let b = userBuckets.get(uid);
  if (!b || b.rate !== rate) { b = { rate, up: new Bucket(rate), down: new Bucket(rate) }; userBuckets.set(uid, b); }
  return b;
}
const userConns = new Map();

/* =================== 双向转发 =================== */
let relayActive = 0;
let udpActive = 0; // 当前正在转发的 UDP 会话数（所有 UDP 规则合计）
let relayBytes = 0; // 非 Linux 环境下用于估算带宽
function pump(src, dst, { transform, count, onBytes, bucket }) {
  src.on('data', chunk => {
    let outs;
    try { outs = transform ? transform(chunk) : [chunk]; }
    catch { src.destroy(); dst.destroy(); return; }
    let n = 0, ok = true;
    for (const b of outs) { n += b.length; if (!dst.destroyed) ok = dst.write(b) && ok; }
    const bytes = count === 'in' ? chunk.length : n;
    relayBytes += bytes;
    if (onBytes && bytes) onBytes(bytes);
    const wait = bucket && bytes ? bucket.take(bytes) : 0;
    if (!ok || wait > 0) {
      src.pause();
      let pending = (ok ? 0 : 1) + (wait > 0 ? 1 : 0);
      const resume = () => { if (--pending === 0 && !src.destroyed) src.resume(); };
      if (!ok) dst.once('drain', resume);
      if (wait > 0) setTimeout(resume, Math.min(wait, 2000));
    }
  });
  src.on('end', () => { if (!dst.destroyed) dst.end(); });
  src.resume();
}
function bridge(a, b, conns) {
  relayActive++;
  let closed = false;
  const done = () => {
    if (closed) return;
    closed = true; relayActive--;
    a.destroy(); b.destroy();
    if (conns) { conns.delete(a); }
  };
  for (const s of [a, b]) {
    s.on('error', done);
    s.on('close', done);
    s.setTimeout(IDLE_MS, done);
  }
}

/* =================== 出口预连接池（省去建立隧道的一次 TCP 握手） =================== */
class Pool {
  constructor(host, port) {
    Object.assign(this, { host, port, idle: [], pending: 0, backoff: 0, closed: false });
    this.timer = setInterval(() => this.maintain(), 10e3);
    this.fill();
  }
  get key() { return fmtAddr(this.host, this.port); }
  fill() {
    if (this.closed || !POOL_SIZE || Date.now() < this.backoff) return;
    while (this.idle.length + this.pending < POOL_SIZE) {
      this.pending++;
      dial(this.host, this.port, true).then(s => {
        this.pending--;
        if (this.closed) return s.destroy();
        const it = { s, at: Date.now() };
        it.onClose = () => { this.idle = this.idle.filter(x => x !== it); };
        it.onData = () => s.destroy(); // 出口在握手前不应发数据
        it.onErr = () => {};
        s.on('close', it.onClose); s.on('data', it.onData); s.on('error', it.onErr);
        this.idle.push(it);
      }, () => { this.pending--; this.backoff = Date.now() + 5000; });
    }
  }
  maintain() {
    const now = Date.now();
    for (const it of this.idle.slice()) if (now - it.at > POOL_MAX_AGE) { it.s.destroy(); }
    this.fill();
  }
  take() {
    while (this.idle.length) {
      const it = this.idle.shift();
      it.s.removeListener('close', it.onClose); it.s.removeListener('data', it.onData); it.s.removeListener('error', it.onErr);
      if (!it.s.destroyed && Date.now() - it.at < POOL_MAX_AGE) { setImmediate(() => this.fill()); return it.s; }
      it.s.destroy();
    }
    setImmediate(() => this.fill());
    return null;
  }
  close() { this.closed = true; clearInterval(this.timer); for (const it of this.idle) it.s.destroy(); this.idle = []; }
}
const pools = new Map();
async function openTunnel(rule) {
  const specs = [rule.exit, rule.fallback].filter(s => s && s.endpoints?.length);
  if (!specs.length) throw new Error('出口没有可用节点');
  const cands = [];
  for (const spec of specs) for (const a of order('e' + spec.gid, spec.endpoints.map(e => fmtAddr(e.host, e.port)), 'leastconn')) cands.push({ spec, a });
  cands.sort((x, y) => healthy(y.a) - healthy(x.a)); // 稳定排序：先所有健康的，再故障的
  let last = new Error('出口连接失败');
  for (const { spec, a } of cands) {
    const hp = parseHostPort(a);
    try {
      const s = pools.get(a)?.take() || await dial(hp.host, hp.port, true);
      downUntil.delete(a);
      trackActive(a, s);
      return { s, spec };
    } catch (e) {
      last = e;
      downUntil.set(a, Date.now() + 10e3);
    }
  }
  throw last;
}

/* =================== 入口：规则监听 =================== */
const entry = new Map(); // ruleId -> { cfg, sig, tcp, udp, conns, timer }
const ruleStatus = {};
const traffic = new Map();
const addTraffic = (id, n) => traffic.set(id, (traffic.get(id) || 0) + n);

async function onClient(st, c) {
  const rule = st.cfg;
  const uid = rule.user;
  if (rule.maxConn && (userConns.get(uid) || 0) >= rule.maxConn) return c.destroy();
  userConns.set(uid, (userConns.get(uid) || 0) + 1);
  c.once('close', () => userConns.set(uid, Math.max(0, (userConns.get(uid) || 1) - 1)));
  c.on('error', () => {});
  tune(c);
  st.conns.add(c);
  c.once('close', () => st.conns.delete(c));
  const clientAddr = fmtAddr(cleanIp(c.remoteAddress), c.remotePort);
  const bk = bucketsFor(uid, rule.speed);
  const onBytes = n => addTraffic(rule.id, n);
  try {
    if (!rule.exit) {
      const t = await dialTargets(rule);
      if (c.destroyed) return t.destroy();
      if (rule.proxyProtocol) t.write(proxyLine(clientAddr, t));
      bridge(c, t);
      pump(c, t, { count: 'in', onBytes, bucket: bk?.up });
      pump(t, c, { count: 'in', onBytes, bucket: bk?.down });
      return;
    }
    const { s, spec } = await openTunnel(rule);
    if (c.destroyed) return s.destroy();
    const salt = crypto.randomBytes(16);
    const keys = deriveKeys(spec.key, salt);
    const header = encodeHeader(rule.id, rule.proxyProtocol ? clientAddr : '');
    bridge(c, s);
    if (spec.mode === 'plain') {
      const hl = Buffer.alloc(2); hl.writeUInt16BE(header.length);
      const mac = crypto.createHmac('sha256', keys.mac).update(salt).update(hl).update(header).digest().subarray(0, 16);
      s.write(Buffer.concat([salt, hl, header, mac]));
      pump(c, s, { count: 'in', onBytes, bucket: bk?.up });
      pump(s, c, { count: 'in', onBytes, bucket: bk?.down });
    } else {
      const alg = ALG[spec.mode] || ALG.aes;
      const sealer = new Sealer(alg, keys.c2s);
      const reader = new FrameReader(alg, keys.s2c);
      s.write(Buffer.concat([salt, sealer.frame(header)])); // 不等出口回应，客户端首包紧跟着发出（0-RTT）
      pump(c, s, { transform: ch => [sealer.frame(ch)], count: 'in', onBytes, bucket: bk?.up });
      pump(s, c, { transform: ch => reader.push(ch), count: 'out', onBytes, bucket: bk?.down });
    }
  } catch (e) {
    c.destroy();
  }
}

function startUdp(st) {
  const rule = st.cfg;
  const sock = dgram.createSocket({ type: BIND.includes(':') ? 'udp6' : 'udp4', reuseAddr: false });
  const sessions = new Map();
  // 删除一个 UDP 转发会话，并同步计数（只计一次）
  const delSession = k => {
    const ss = sessions.get(k);
    if (!ss) return;
    sessions.delete(k); udpActive--;
    try { ss.up?.close(); } catch {}
  };
  sock.on('message', (msg, rinfo) => {
    const key = fmtAddr(rinfo.address, rinfo.port);
    let ss = sessions.get(key);
    if (!ss) {
      const t = parseHostPort(order('r' + rule.id, rule.targets, rule.lb)[0]);
      if (!t) return;
      ss = { up: null, queue: [msg], last: Date.now() };
      sessions.set(key, ss); udpActive++;
      (net.isIP(t.host) ? r => r(null, [{ address: t.host, family: net.isIP(t.host) }]) : r => resolveAll(t.host, r))((err, list) => {
        const addr = (list || []).find(a => st.cfg.allowPrivate || !isPrivateIp(a.address));
        if (err || !addr) { delSession(key); return; }
        const up = dgram.createSocket(addr.family === 6 ? 'udp6' : 'udp4');
        up.on('error', () => { up.close(); delSession(key); });
        up.on('message', m => { ss.last = Date.now(); addTraffic(rule.id, m.length); relayBytes += m.length; sock.send(m, rinfo.port, rinfo.address); });
        up.connect(t.port, addr.address, () => { ss.up = up; for (const q of ss.queue) up.send(q); ss.queue = []; });
      });
      return addTraffic(rule.id, msg.length);
    }
    ss.last = Date.now();
    addTraffic(rule.id, msg.length);
    relayBytes += msg.length;
    if (ss.up) ss.up.send(msg); else if (ss.queue.length < 64) ss.queue.push(msg);
  });
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const k of [...sessions.keys()]) if (now - sessions.get(k).last > 60e3) delSession(k);
  }, 15e3);
  sock.on('close', () => { clearInterval(sweep); for (const k of [...sessions.keys()]) delSession(k); });
  return sock;
}

function listenRule(st) {
  const rule = st.cfg;
  let pendingErr = '';
  const fail = (what, e) => {
    pendingErr = `端口 ${rule.port} ${what}监听失败（${e.code || e.message}）`;
    ruleStatus[rule.id] = pendingErr;
    clearTimeout(st.retry);
    st.retry = setTimeout(() => { if (entry.get(String(rule.id)) !== st) return; closeListeners(st); listenRule(st); }, 30e3); // 端口可能稍后释放
  };
  ruleStatus[rule.id] = 'pending';
  let waiting = 0;
  const ok = () => { if (--waiting === 0 && !pendingErr) ruleStatus[rule.id] = 'ok'; };
  if (rule.proto.includes('tcp')) {
    waiting++;
    st.tcp = net.createServer({ allowHalfOpen: true, pauseOnConnect: true }, c => onClient(st, c));
    st.tcp.on('error', e => fail('TCP ', e));
    st.tcp.listen({ port: rule.port, host: BIND, backlog: 4096 }, ok);
  }
  if (rule.proto.includes('udp')) {
    waiting++;
    st.udp = startUdp(st);
    st.udp.on('error', e => fail('UDP ', e));
    st.udp.bind(rule.port, BIND, ok);
  }
}
function closeListeners(st) {
  clearTimeout(st.retry);
  try { st.tcp?.close(); } catch {}
  try { st.udp?.close(); } catch {}
  st.tcp = st.udp = null;
}

/* =================== 出口：隧道服务 =================== */
let exitSrv = null, exitSig = '', exitTunnel = null;
let prevTunnel = null, prevUntil = 0; // 切换加密方式 / 重置密钥后，旧配置再兼容 2 分钟，避免入口与出口更新不同步造成断流
const exitRules = new Map(); // ruleId -> { cfg, conns }
// 尝试按某个隧道配置解析握手。返回 'more'（数据不够）、'fail' 或 { h, rest, reader, keys }
function tryHandshake(T, buf) {
  if (T.mode === 'plain') {
    if (buf.length < 18) return 'more';
    const hl = buf.readUInt16BE(16);
    if (hl < 12 || hl > 600) return 'fail';
    if (buf.length < 34 + hl) return 'more';
    const salt = buf.subarray(0, 16);
    const keys = deriveKeys(T.key, salt);
    const mac = crypto.createHmac('sha256', keys.mac).update(buf.subarray(0, 18 + hl)).digest().subarray(0, 16);
    if (!crypto.timingSafeEqual(mac, buf.subarray(18 + hl, 34 + hl))) return 'fail';
    const h = decodeHeader(buf.subarray(18, 18 + hl));
    if (!h) return 'fail';
    const rest = buf.subarray(34 + hl);
    return { h, salt, rest: rest.length ? [rest] : [], reader: null, keys };
  }
  if (buf.length < 16) return 'more';
  const salt = Buffer.from(buf.subarray(0, 16));
  const keys = deriveKeys(T.key, salt);
  const reader = new FrameReader(ALG[T.mode] || ALG.aes, keys.c2s);
  let payloads;
  try { payloads = reader.push(buf.subarray(16)); } catch { return 'fail'; }
  if (!payloads.length) return buf.length > 4096 ? 'fail' : 'more';
  const h = decodeHeader(payloads[0]);
  if (!h) return 'fail';
  return { h, salt, rest: payloads.slice(1), reader, keys };
}
function handleTunnel(sock) {
  tune(sock);
  sock.on('error', () => {});
  if (!exitTunnel) return sock.destroy();
  let buf = Buffer.alloc(0), done = false, started = false;
  let timer = setTimeout(() => sock.destroy(), TUNNEL_IDLE); // 预连接最多闲置 75 秒
  const fail = () => {
    // 认证失败：不立即断开，随机延迟后关闭，增加主动探测的难度
    done = true;
    clearTimeout(timer);
    sock.removeListener('data', onData);
    sock.on('data', () => {});
    setTimeout(() => sock.destroy(), 5000 + Math.random() * 25000);
  };
  const onData = chunk => {
    if (done) return;
    if (!started) { started = true; clearTimeout(timer); timer = setTimeout(fail, 10e3); }
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    // 配置在收到数据时再读取，这样预连接建立后即使配置变化也能使用最新密钥
    const cands = [exitTunnel];
    if (prevTunnel && Date.now() < prevUntil) cands.push(prevTunnel);
    let more = false;
    for (const T of cands) {
      if (!T) continue;
      const r = tryHandshake(T, buf);
      if (r === 'more') { more = true; continue; }
      if (r === 'fail') continue;
      if (replayed(r.salt, r.h.ts)) return fail();
      done = true;
      clearTimeout(timer);
      sock.removeListener('data', onData);
      sock.pause();
      return start(sock, r.h, r.rest, r.reader, r.keys, T).catch(() => sock.destroy());
    }
    if (!more || buf.length > 8192) fail(); // 头部很小，8 KB 仍无法解析即视为探测
  };
  sock.on('data', onData);
}
async function start(sock, h, rest, reader, keys, T) {
  const r = exitRules.get(h.id);
  if (!r) return sock.destroy();
  const rule = r.cfg;
  const t = await dialTargets(rule);
  if (sock.destroyed) return t.destroy();
  if (rule.proxyProtocol) t.write(proxyLine(h.ca, t));
  for (const p of rest) t.write(p);
  r.conns.add(sock);
  sock.once('close', () => r.conns.delete(sock));
  bridge(sock, t);
  if (T.mode === 'plain') {
    pump(sock, t, {});
    pump(t, sock, {});
  } else {
    const sealer = new Sealer(ALG[T.mode] || ALG.aes, keys.s2c);
    pump(sock, t, { transform: ch => reader.push(ch) });
    pump(t, sock, { transform: ch => [sealer.frame(ch)] });
  }
}

/* =================== 应用面板下发的配置 =================== */
let cfgType = '';
function applyConfig(cfg) {
  cfgType = cfg.type;
  if (cfg.type === 'entry') {
    const want = new Map(cfg.rules.map(r => [String(r.id), r]));
    for (const [id, st] of entry) {
      const r = want.get(id);
      const sig = r ? `${r.port}|${r.proto}` : '';
      if (!r || sig !== st.sig) {
        closeListeners(st);
        for (const c of st.conns) c.destroy();
        entry.delete(id);
        delete ruleStatus[id];
      } else st.cfg = r; // 端口协议不变：只更新目标等设置，现有连接不受影响
    }
    for (const [id, r] of want) {
      if (entry.has(id)) continue;
      const st = { cfg: r, sig: `${r.port}|${r.proto}`, conns: new Set() };
      entry.set(id, st);
      listenRule(st);
    }
    // 预连接池：只为当前规则用到的出口维护
    const need = new Set();
    for (const r of cfg.rules) for (const s of [r.exit, r.fallback]) if (s) for (const e of s.endpoints) need.add(fmtAddr(e.host, e.port));
    for (const [k, p] of pools) if (!need.has(k)) { p.close(); pools.delete(k); }
    for (const k of need) if (!pools.has(k)) { const hp = parseHostPort(k); pools.set(k, new Pool(hp.host, hp.port)); }
    stopExit();
  } else if (cfg.type === 'exit') {
    for (const st of entry.values()) { closeListeners(st); for (const c of st.conns) c.destroy(); }
    entry.clear();
    for (const p of pools.values()) p.close();
    pools.clear();
    const want = new Map(cfg.rules.map(r => [String(r.id), r]));
    for (const [id, r] of exitRules) if (!want.has(id)) { for (const c of r.conns) c.destroy(); exitRules.delete(id); }
    for (const [id, r] of want) { const cur = exitRules.get(id); if (cur) cur.cfg = r; else exitRules.set(id, { cfg: r, conns: new Set() }); }
    const sig = String(cfg.tunnel.port);
    if (exitTunnel && (exitTunnel.mode !== cfg.tunnel.mode || exitTunnel.key !== cfg.tunnel.key)) { prevTunnel = exitTunnel; prevUntil = Date.now() + 120e3; }
    exitTunnel = cfg.tunnel;
    if (sig !== exitSig) {
      stopExit(true);
      exitSig = sig;
      exitSrv = net.createServer({ allowHalfOpen: true }, handleTunnel);
      exitSrv.on('error', e => { log('隧道端口监听失败：', e.code || e.message); exitSig = ''; });
      exitSrv.listen({ port: cfg.tunnel.port, host: BIND, backlog: 8192 }, () => log(`隧道已监听 ${cfg.tunnel.port}（${cfg.tunnel.mode}）`));
    }
  }
}
function stopExit(keepRules) {
  if (exitSrv) { try { exitSrv.close(); } catch {} exitSrv = null; exitSig = ''; }
  if (!keepRules) { for (const r of exitRules.values()) for (const c of r.conns) c.destroy(); exitRules.clear(); exitTunnel = null; }
}

/* =================== 诊断：定时测试到目标/出口的连通性 =================== */
let diag = {}, diagDirty = false;
async function tcpPing(addr, allowPrivate) {
  const hp = parseHostPort(addr);
  if (!hp) return { addr, ms: null, err: '地址格式错误' };
  const t0 = process.hrtime.bigint();
  try {
    const s = await dial(hp.host, hp.port, allowPrivate, 4000);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    s.destroy();
    return { addr, ms: Math.round(ms * 10) / 10 };
  } catch (e) {
    return { addr, ms: null, err: e.code === 'EBLOCKED' ? '内网地址已阻止' : e.message === '连接超时' ? '超时' : (e.code || '失败') };
  }
}
async function runDiag() {
  const jobs = [];
  if (cfgType === 'entry') {
    for (const [id, st] of entry) {
      const r = st.cfg;
      if (r.exit) {
        for (const s of [r.exit, r.fallback]) {
          if (!s) continue;
          for (const e of s.endpoints) jobs.push([id, fmtAddr(e.host, e.port), true, s === r.fallback ? '备用出口' : '出口']);
        }
      } else {
        for (const t of r.targets) jobs.push([id, t, r.allowPrivate, '目标']);
      }
    }
  } else {
    for (const [id, r] of exitRules) for (const t of r.cfg.targets) jobs.push([id, t, r.cfg.allowPrivate, '目标']);
  }
  const out = {};
  const list = jobs.slice(0, 600);
  let i = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (i < list.length) {
      const [id, addr, ap, kind] = list[i++];
      const res = await tcpPing(addr, ap);
      (out[id] ||= []).push({ kind, ...res });
    }
  }));
  diag = out;
  diagDirty = true;
}

/* =================== 探针数据采集 =================== */
let prevCpu = null, prevNet = null, prevRelay = 0, prevAt = 0;
const readText = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
function cpuPercent() {
  const t = os.cpus().reduce((a, c) => { const x = c.times; a.idle += x.idle; a.total += x.user + x.nice + x.sys + x.idle + x.irq; return a; }, { idle: 0, total: 0 });
  let v = 0;
  if (prevCpu && t.total > prevCpu.total) v = (1 - (t.idle - prevCpu.idle) / (t.total - prevCpu.total)) * 100;
  prevCpu = t;
  return Math.max(0, Math.min(100, v));
}
function netTotals() {
  const txt = readText('/proc/net/dev');
  if (!txt) return null;
  let rx = 0, tx = 0;
  const skip = /^(lo|docker\d*|veth|br-|virbr|cni|flannel|kube|tun|tap|wg|zt)/;
  for (const line of txt.split('\n').slice(2)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const name = line.slice(0, i).trim();
    if (COUNT_IF ? name !== COUNT_IF : skip.test(name)) continue;
    const f = line.slice(i + 1).trim().split(/\s+/).map(Number);
    rx += f[0] || 0; tx += f[8] || 0;
  }
  return { rx, tx };
}
function countSockets() {
  let tcp = 0, udp = 0;
  for (const f of ['/proc/net/tcp', '/proc/net/tcp6']) for (const l of readText(f).split('\n').slice(1)) if (l.trim().split(/\s+/)[3] === '01') tcp++;
  for (const f of ['/proc/net/udp', '/proc/net/udp6']) udp += Math.max(0, readText(f).split('\n').filter(Boolean).length - 1);
  return { tcp, udp };
}
const OS_NAME = (readText('/etc/os-release').match(/^PRETTY_NAME="?([^"\n]+)"?/m) || [])[1] || `${os.type()} ${os.release()}`;
function metrics() {
  const now = Date.now();
  const dt = prevAt ? (now - prevAt) / 1000 : 0;
  const mi = {};
  for (const l of readText('/proc/meminfo').split('\n')) { const m = /^(\w+):\s+(\d+)/.exec(l); if (m) mi[m[1]] = Number(m[2]) * 1024; }
  const memTotal = mi.MemTotal || os.totalmem();
  const memAvail = mi.MemAvailable ?? os.freemem();
  let diskTotal = 0, diskUsed = 0;
  try { const s = fs.statfsSync('/'); diskTotal = s.blocks * s.bsize; diskUsed = (s.blocks - s.bfree) * s.bsize; } catch {}
  const nt = netTotals();
  let up = 0, down = 0, txTotal = 0, rxTotal = 0;
  if (nt) {
    if (prevNet && dt > 0) { up = Math.max(0, (nt.tx - prevNet.tx) / dt); down = Math.max(0, (nt.rx - prevNet.rx) / dt); }
    prevNet = nt; txTotal = nt.tx; rxTotal = nt.rx;
  } else {
    // 非 Linux：用本进程转发的字节估算
    const d = relayBytes - prevRelay;
    if (dt > 0) up = down = d / dt / 2;
    prevRelay = relayBytes; txTotal = rxTotal = relayBytes / 2;
  }
  prevAt = now;
  const [l1, l5, l15] = os.loadavg();
  const cpus = os.cpus();
  return {
    cpu: cpuPercent(), mem: memTotal ? (1 - memAvail / memTotal) * 100 : 0, memTotal, memUsed: memTotal - memAvail,
    swap: mi.SwapTotal ? (1 - (mi.SwapFree || 0) / mi.SwapTotal) * 100 : 0,
    disk: diskTotal ? (diskUsed / diskTotal) * 100 : 0, diskTotal, diskUsed,
    up, down, txTotal, rxTotal, load1: l1, load5: l5, load15: l15, uptime: os.uptime(),
    ...countSockets(), udp: udpActive, relay: relayActive, cores: cpus.length, cpuModel: (cpus[0]?.model || '').trim(),
    os: OS_NAME, arch: os.arch(), kernel: os.release(),
  };
}

/* =================== 与面板同步 =================== */
let rev = null, seq = 0, failCount = 0, updating = false, updateBlockedUntil = 0;
let syncMs = 1500; // 同步间隔，由面板下发
try {
  const cached = JSON.parse(fs.readFileSync(CFG_CACHE, 'utf8'));
  if (cached?.cfg) { applyConfig(cached.cfg); log('已加载本地缓存配置，面板连接前规则照常运行'); }
} catch {}

async function selfUpdate(expect) {
  if (updating || Date.now() < updateBlockedUntil) return;
  updating = true;
  try {
    const r = await fetch(PANEL + '/agent/agent.js', { signal: AbortSignal.timeout(30e3) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    if (crypto.createHash('sha256').update(buf).digest('hex') !== expect) throw new Error('校验不一致');
    const tmp = __filename + '.new';
    fs.writeFileSync(tmp, buf, { mode: 0o644 });
    fs.renameSync(tmp, __filename);
    log('节点端已更新，正在重启');
    setTimeout(() => process.exit(0), 300);
  } catch (e) {
    log('自动更新失败：', e.message);
    updateBlockedUntil = Date.now() + 10 * 60e3;
    updating = false;
  }
}

let ifaceErrLogged = false;
function publicIps() {
  const v4 = [], v6 = [];
  let ifaces = {};
  // 部分虚拟机/容器里 os.networkInterfaces() 会报 EAFNOSUPPORT（例如 systemd 的 RestrictAddressFamilies 没有 AF_NETLINK），
  // 不能因此让同步失败；失败时改用 /proc/net/if_inet6 读取 IPv6 地址
  try { ifaces = os.networkInterfaces() || {}; } catch (e) {
    ifaces = {};
    if (!ifaceErrLogged) { ifaceErrLogged = true; log('读取网卡地址失败：', e.message); }
  }
  for (const list of Object.values(ifaces)) for (const a of list || []) {
    if (a.internal || isPrivateIp(a.address)) continue;
    (a.family === 'IPv4' || a.family === 4 ? v4 : v6).push(a.address);
  }
  if (!v6.length) {
    // /proc/net/if_inet6 每行：地址(32位十六进制) 接口索引 前缀长度 范围 标志 接口名；范围 00 为公网全局地址
    try {
      for (const line of fs.readFileSync('/proc/net/if_inet6', 'utf8').split('\n')) {
        const f = line.trim().split(/\s+/);
        if (f.length < 6 || f[3] !== '00') continue;
        const h = f[0];
        const addr = h.match(/.{4}/g).join(':').replace(/(^|:)0{1,3}/g, '$1');
        // 用 node 自带的压缩规则把地址规整成标准写法
        const norm = net.isIPv6(addr) ? addr : '';
        if (!norm) continue;
        if (isPrivateIp(norm) || /^fe80/i.test(norm)) continue;
        v6.push(norm);
      }
    } catch {}
  }
  return { v4: v4.slice(0, 4), v6: [...new Set(v6)].slice(0, 4) };
}
// 面板下发卸载指令：节点服务以低权限运行，不能自己删除系统文件。
// 这里只写一个请求标记文件，root 权限的 danke-agent-uninstall.path 单元监视到它后执行卸载脚本。
// 本节点是否具备远程卸载能力（安装时写入的卸载脚本和 path 单元都存在）。旧版安装没有这两项，面板会提示重新安装。
function canUninstall() {
  try {
    return fs.existsSync('/opt/danke-root/uninstall.sh') && fs.existsSync('/etc/systemd/system/danke-agent-uninstall.path');
  } catch { return false; }
}
let uninstalling = false;
function selfUninstall() {
  if (uninstalling) return;
  uninstalling = true;
  log('面板下发卸载指令，正在卸载探针');
  try { fs.writeFileSync(path.join(__dirname, 'uninstall.request'), String(Date.now()), { mode: 0o600 }); }
  catch (e) { uninstalling = false; log('卸载请求写入失败：', e.message); }
}
async function sync() {
  const snap = new Map(traffic);
  const body = {
    rev, boot: BOOT, seq: seq + 1, hostname: os.hostname(), version: VERSION, uninstallable: canUninstall(),
    metrics: metrics(), traffic: Object.fromEntries(snap), ruleStatus, ips: publicIps(),
  };
  if (diagDirty) body.diag = diag;
  const r = await fetch(PANEL + '/api/agent/sync', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TOKEN, 'x-node-id': NODE_ID },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10e3),
  });
  if (!r.ok) throw new Error('面板返回 HTTP ' + r.status);
  const res = await r.json();
  seq++;
  for (const [k, v] of snap) { const left = (traffic.get(k) || 0) - v; if (left > 0) traffic.set(k, left); else traffic.delete(k); }
  if (body.diag) diagDirty = false;
  if (res.cfg) {
    applyConfig(res.cfg);
    try { fs.writeFileSync(CFG_CACHE, JSON.stringify({ cfg: res.cfg }), { mode: 0o600 }); } catch {}
    log(`已应用新配置：${res.cfg.type === 'entry' ? '入口' : '出口'}，${res.cfg.rules.length} 条规则`);
  }
  rev = res.rev;
  // 同步间隔由面板决定（毫秒），默认 1.5 秒，保证上传下载数字 1.5 秒更新一次
  if (Number(res.interval) >= 1000 && Number(res.interval) <= 10000) syncMs = Number(res.interval);
  if (res.uninstall) selfUninstall();
  if (res.diagNow) runDiag().catch(() => {}); // 面板要求立即诊断
  if (AUTO_UPDATE && res.agentSha256 && res.agentSha256 !== SELF_HASH) selfUpdate(res.agentSha256);
}
async function loop() {
  try { await sync(); if (failCount) log('已恢复与面板的连接'); failCount = 0; }
  catch (e) { if (failCount++ % 20 === 0) log('同步失败：', e.message); }
  setTimeout(loop, failCount ? Math.min(30e3, 3000 * failCount) : syncMs);
}

log(`DanKe 节点端 ${VERSION} 启动，节点 ID ${NODE_ID.slice(0, 8)}，预连接 ${POOL_SIZE}`);
metrics();
setTimeout(loop, 500);
setTimeout(() => { runDiag().catch(() => {}); setInterval(() => runDiag().catch(() => {}), 60e3).unref(); }, 8e3).unref();
process.on('uncaughtException', e => log('未处理的异常：', e && e.stack || e));
process.on('SIGTERM', () => process.exit(0));
