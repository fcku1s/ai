'use strict';
// 节点地区自动识别：按节点出口 IP 查询国家代码（ipwho.is，免费、无需密钥）
// 结果按 IP 缓存 24 小时；查询失败的 IP 10 分钟内不重试；内网 IP 直接跳过。
const { isPrivateIp } = require('./util');

const OK_TTL = 24 * 3600e3;
const FAIL_TTL = 10 * 60e3;
const cache = new Map();   // ip -> { code, name, at }
const tried = new Map();   // ip -> 最近一次失败时间
const pending = new Set(); // 正在查询的节点 ID（v4）
const pending6 = new Set(); // 正在查询的节点 ID（v6）

async function lookup(ip) {
  const c = cache.get(ip);
  if (c && Date.now() - c.at < OK_TTL) return c;
  const r = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country_code,country`, {
    signal: AbortSignal.timeout(5000),
  });
  const j = await r.json();
  if (!j || !j.success || !j.country_code) throw new Error('查询无结果');
  const out = { code: String(j.country_code).toUpperCase().slice(0, 3), name: String(j.country || '').slice(0, 30), at: Date.now() };
  cache.set(ip, out);
  return out;
}

// 节点出口 IP 变化时异步刷新地区，不阻塞同步；查询失败不影响节点运行
function refreshRegion(node, ip, onChange) {
  if (!ip || isPrivateIp(ip) || node.geoIp === ip || pending.has(node.id)) return;
  const t = tried.get(ip);
  if (t && Date.now() - t < FAIL_TTL) return;
  pending.add(node.id);
  lookup(ip)
    .then(r => {
      tried.delete(ip);
      node.geoIp = ip;
      if (node.regionCode !== r.code || node.region !== r.name) {
        node.regionCode = r.code;
        node.region = r.name;
        onChange();
      }
    })
    .catch(() => tried.set(ip, Date.now()))
    .finally(() => pending.delete(node.id));
}

// IPv6 出口地区单独查询，结果存到 regionCode6，探针 v6 地区列显示它
function refreshRegion6(node, ip6, onChange) {
  if (!ip6 || isPrivateIp(ip6) || node.geoIp6 === ip6 || pending6.has(node.id)) return;
  const t = tried.get(ip6);
  if (t && Date.now() - t < FAIL_TTL) return;
  pending6.add(node.id);
  lookup(ip6)
    .then(r => {
      tried.delete(ip6);
      node.geoIp6 = ip6;
      if (node.regionCode6 !== r.code) {
        node.regionCode6 = r.code;
        onChange();
      }
    })
    .catch(() => tried.set(ip6, Date.now()))
    .finally(() => pending6.delete(node.id));
}

module.exports = { refreshRegion, refreshRegion6 };
