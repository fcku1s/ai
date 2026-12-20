'use strict';
// 通用工具：错误类型、请求体读取、输入校验、地址判断、时间
const net = require('node:net');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, '请求内容过大');
    chunks.push(c);
  }
  if (!size) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v;
  } catch {
    throw new HttpError(400, '请求格式错误');
  }
}

/* ---------- 校验 ---------- */
function str(v, { name = '字段', min = 0, max = 200, trim = true } = {}) {
  let s = v == null ? '' : String(v);
  if (trim) s = s.trim();
  if (s.length < min) throw new HttpError(400, min > 0 && !s.length ? `${name}不能为空` : `${name}至少 ${min} 个字符`);
  if (s.length > max) throw new HttpError(400, `${name}不能超过 ${max} 个字符`);
  return s;
}
function int(v, { name = '数值', min = 0, max = Number.MAX_SAFE_INTEGER, def } = {}) {
  if ((v === '' || v == null) && def !== undefined) return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${name}应为 ${min}-${max} 之间的整数`);
  return n;
}
function num(v, { name = '数值', min = 0, max = 1e9, def } = {}) {
  if ((v === '' || v == null) && def !== undefined) return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${name}应在 ${min}-${max} 之间`);
  return n;
}
const bool = v => v === true || v === 'true' || v === 1 || v === '1' || v === 'on';
function oneOf(v, list, name) {
  if (!list.includes(v)) throw new HttpError(400, `${name}不正确`);
  return v;
}
function idList(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(',');
  return [...new Set(arr.map(x => String(x).trim()).filter(x => /^\d{1,10}$/.test(x)))];
}

const DOMAIN_RE = /^(?=.{1,253}$)(?!-)([a-zA-Z0-9-_]{1,63}\.)*[a-zA-Z0-9-_]{1,63}$/;
function validHost(h) {
  return net.isIP(h) !== 0 || DOMAIN_RE.test(h);
}
// 解析 host:port 或 [ipv6]:port
function parseHostPort(s) {
  s = String(s || '').trim();
  let m = s.match(/^\[([0-9a-fA-F:.]+)\]:(\d{1,5})$/);
  if (m && net.isIPv6(m[1])) return { host: m[1], port: Number(m[2]) };
  m = s.match(/^([^:\s]+):(\d{1,5})$/);
  if (m && validHost(m[1])) return { host: m[1].toLowerCase(), port: Number(m[2]) };
  return null;
}
function formatHostPort(host, port) {
  return net.isIPv6(host) ? `[${host}]:${port}` : `${host}:${port}`;
}
function targetList(v, { max = 32 } = {}) {
  const lines = (Array.isArray(v) ? v : String(v || '').split(/[\r\n,]+/)).map(x => String(x).trim()).filter(Boolean);
  if (!lines.length) throw new HttpError(400, '至少填写一个目标地址');
  if (lines.length > max) throw new HttpError(400, `目标地址最多 ${max} 个`);
  return lines.map(l => {
    const hp = parseHostPort(l);
    if (!hp || hp.port < 1 || hp.port > 65535) throw new HttpError(400, `目标地址格式错误：${l.slice(0, 60)}（应为 地址:端口）`);
    return formatHostPort(hp.host, hp.port);
  });
}

// 内网/保留地址（用于阻止用户把规则指向节点内网）
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    if (x === '::' || x === '::1') return true;
    const v4 = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4) return isPrivateIp(v4[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x);
  }
  return false;
}

/* ---------- 时间（统计按北京时间切日） ---------- */
const TZ_MS = Number(process.env.TZ_OFFSET_HOURS ?? 8) * 3600e3;
function dayKey(t = Date.now()) {
  return new Date(t + TZ_MS).toISOString().slice(0, 10);
}
function monthKey(t = Date.now()) {
  return new Date(t + TZ_MS).toISOString().slice(0, 7);
}

module.exports = {
  HttpError, readJson, str, int, num, bool, oneOf, idList,
  validHost, parseHostPort, formatHostPort, targetList, isPrivateIp, dayKey, monthKey,
};
