'use strict';
// 安全模块：密码哈希、会话、两步验证（TOTP）、限流、CSRF 校验、安全响应头
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const store = require('./store');
const { HttpError } = require('./util');

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const FORCE_SECURE = process.env.COOKIE_SECURE === '1';

/* ---------- 密码 ---------- */
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(String(pw), salt, 32, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
async function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    await scrypt(String(pw), 'timing-pad-salt!', 32, SCRYPT); // 用户不存在也耗费同样时间，防止枚举
    return false;
  }
  const h = await scrypt(String(pw), Buffer.from(parts[1], 'base64'), 32, SCRYPT);
  const want = Buffer.from(parts[2], 'base64');
  return want.length === h.length && crypto.timingSafeEqual(want, h);
}
function checkPasswordStrength(pw) {
  pw = String(pw || '');
  if (pw.length < 8) throw new HttpError(400, '密码至少 8 位');
  if (pw.length > 128) throw new HttpError(400, '密码不能超过 128 位');
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) throw new HttpError(400, '密码需同时包含字母和数字');
  return pw;
}
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const randomHex = n => crypto.randomBytes(n).toString('hex');

/* ---------- 客户端 IP ---------- */
function clientIp(req) {
  if (TRUST_PROXY) {
    const real = req.headers['x-real-ip'];
    if (real) return String(real).trim();
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1]; // 反代追加在末尾的才是可信的
  }
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}
function isSecure(req) {
  return FORCE_SECURE || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https') || !!req.socket.encrypted;
}

/* ---------- 会话 ---------- */
const SESSION_IDLE = 7 * 86400e3;
const SESSION_MAX = 30 * 86400e3;
const cookieName = req => (isSecure(req) ? '__Host-dk' : 'dk_sid');

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
function createSession(res, req, user) {
  const db = store.db;
  const token = randomHex(32);
  const now = Date.now();
  db.sessions[sha256(token)] = { uid: user.id, created: now, seen: now, ip: clientIp(req), ua: String(req.headers['user-agent'] || '').slice(0, 120) };
  store.save();
  const secure = isSecure(req);
  res.setHeader('set-cookie', `${cookieName(req)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_IDLE / 1000}${secure ? '; Secure' : ''}`);
}
function getSession(req) {
  const token = parseCookies(req)[cookieName(req)];
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const key = sha256(token);
  const s = store.db.sessions[key];
  const now = Date.now();
  if (!s || now - s.seen > SESSION_IDLE || now - s.created > SESSION_MAX) {
    if (s) { delete store.db.sessions[key]; store.save(); }
    return null;
  }
  const user = store.db.users[s.uid];
  if (!user || !user.enabled) return null;
  if (now - s.seen > 300e3) { s.seen = now; store.save(); }
  return { key, user };
}
function destroySession(req, res) {
  const s = getSession(req);
  if (s) { delete store.db.sessions[s.key]; store.save(); }
  res.setHeader('set-cookie', `${cookieName(req)}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${isSecure(req) ? '; Secure' : ''}`);
}
function destroyUserSessions(uid, exceptKey) {
  for (const [k, s] of Object.entries(store.db.sessions)) if (s.uid === uid && k !== exceptKey) delete store.db.sessions[k];
  store.save();
}
function pruneSessions() {
  const now = Date.now();
  let changed = false;
  for (const [k, s] of Object.entries(store.db.sessions)) {
    if (now - s.seen > SESSION_IDLE || now - s.created > SESSION_MAX) { delete store.db.sessions[k]; changed = true; }
  }
  if (changed) store.save();
}

/* ---------- CSRF：写操作必须带自定义头，且来源必须与本站一致 ---------- */
function checkCsrf(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return;
  if (req.headers['x-dk'] !== '1') throw new HttpError(403, '请求来源校验失败');
  const origin = req.headers.origin;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch { throw new HttpError(403, '请求来源校验失败'); }
    const expect = (TRUST_PROXY && req.headers['x-forwarded-host']) || req.headers.host;
    if (host !== expect) throw new HttpError(403, '请求来源校验失败');
  }
}

/* ---------- 限流 ---------- */
class Limiter {
  constructor(max, windowMs, blockMs) { Object.assign(this, { max, windowMs, blockMs, map: new Map() }); }
  blocked(key) {
    const e = this.map.get(key);
    return !!e && e.until > Date.now();
  }
  hit(key) {
    const now = Date.now();
    let e = this.map.get(key);
    if (!e || now - e.start > this.windowMs) e = { start: now, n: 0, until: 0 };
    e.n++;
    if (e.n >= this.max) e.until = now + this.blockMs;
    this.map.set(key, e);
    return e.until > now;
  }
  clear(key) { this.map.delete(key); }
  prune() { const now = Date.now(); for (const [k, e] of this.map) if (e.until < now && now - e.start > this.windowMs) this.map.delete(k); }
}
const loginIpLimiter = new Limiter(10, 15 * 60e3, 15 * 60e3);
const loginUserLimiter = new Limiter(20, 30 * 60e3, 30 * 60e3);
const agentFailLimiter = new Limiter(30, 10 * 60e3, 10 * 60e3);
const apiLimiter = new Limiter(600, 60e3, 60e3);

/* ---------- TOTP 两步验证（RFC 6238） ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(s) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totpAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const newTotpSecret = () => base32Encode(crypto.randomBytes(20));
// 返回匹配的时间步（防止同一验证码重复使用），不匹配返回 -1
function verifyTotp(secret, code, lastStep = -1) {
  code = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return -1;
  const step = Math.floor(Date.now() / 30000);
  for (const d of [0, -1, 1]) {
    const s = step + d;
    if (s <= lastStep) continue;
    const want = Buffer.from(totpAt(secret, s));
    if (crypto.timingSafeEqual(want, Buffer.from(code))) return s;
  }
  return -1;
}

/* ---------- 安全响应头 ---------- */
function securityHeaders(req, res) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('cross-origin-opener-policy', 'same-origin');
  res.setHeader('cross-origin-resource-policy', 'same-origin');
  res.setHeader('content-security-policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; " +
    "font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (isSecure(req)) res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
}

module.exports = {
  hashPassword, verifyPassword, checkPasswordStrength, sha256, randomHex,
  clientIp, isSecure, createSession, getSession, destroySession, destroyUserSessions, pruneSessions,
  checkCsrf, Limiter, loginIpLimiter, loginUserLimiter, agentFailLimiter, apiLimiter,
  newTotpSecret, verifyTotp, securityHeaders,
};
