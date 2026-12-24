'use strict';
// 节点核心：节点同步（认证、上报、计费）、配置下发、探针实时数据
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const store = require('./store');
const sec = require('./security');
const geo = require('./geo');
const { HttpError, readJson, dayKey, monthKey, isPrivateIp } = require('./util');

const AGENT_FILE = path.join(__dirname, '..', '..', 'agent', 'agent.js');
// 超过这个时间没有收到节点同步，就判定离线。节点每 1.5 秒同步一次。
// 节点的转发和同步在同一个进程里，大流量（测速）时同步会被拖慢，所以留 8 秒的余量，避免把在线节点误判为断线。
const ONLINE_MS = 8e3;
const TICK_MS = 1500;      // 探针实时刷新间隔（与节点同步间隔一致）
const HIST_POINTS = 400;   // 1.5 秒一个点，约 10 分钟
const MIN_POINTS = 1440;   // 1 分钟一个点，24 小时

let rev = Date.now();      // 配置版本，任何影响下发的修改都会递增
const live = new Map();    // nodeId -> { m, lastSeen, ruleStatus, diag, hist, mins, minAcc }
const forceDiag = new Set(); // 管理员点击「诊断」后，通知对应节点立即重新测试一次
const totalHist = [];      // 全站实时带宽
const sseClients = new Set();
const snapCache = new Map(); // 每次 tick 内，按视角缓存的快照 JSON
let agentHash = '';

function bumpRev() { rev++; }
function agentSha() {
  try { agentHash = crypto.createHash('sha256').update(fs.readFileSync(AGENT_FILE)).digest('hex'); } catch { agentHash = ''; }
  return agentHash;
}
agentSha();

/* ---------- 用户与规则是否有效 ---------- */
function userState(u, now = Date.now()) {
  if (!u) return '用户不存在';
  if (!u.enabled) return '账号已停用';
  if (u.expireAt && u.expireAt <= now) return '套餐已到期';
  if (u.quotaGB > 0 && u.usedBytes >= u.quotaGB * 1073741824) return '流量已用尽';
  return '';
}
function ruleActive(r, now) {
  if (!r.enabled) return false;
  if (userState(store.db.users[r.userId], now)) return false;
  if (!store.db.deviceGroups[r.entryGroupId]) return false;
  if (r.exitGroupId && !store.db.deviceGroups[r.exitGroupId]) return false;
  return true;
}
let activeSig = '';
function checkActiveChanges() {
  const now = Date.now();
  const ids = Object.values(store.db.rules).filter(r => ruleActive(r, now)).map(r => r.id).join(',');
  if (ids !== activeSig) { activeSig = ids; bumpRev(); }
}

/* ---------- 配置生成 ---------- */
function exitSpec(g) {
  if (!g || g.type !== 'exit') return null;
  const endpoints = Object.values(store.db.nodes)
    .filter(n => n.groupId === g.id)
    .map(n => ({ host: n.connectHost || g.connectHost || n.publicIp, port: g.tunnelPort }))
    .filter(e => e.host);
  return { gid: g.id, mode: g.tunnelMode, key: g.tunnelKey, endpoints };
}
function buildConfig(group) {
  const db = store.db;
  const now = Date.now();
  const rules = Object.values(db.rules).filter(r => ruleActive(r, now));
  if (group.type === 'entry') {
    return {
      type: 'entry',
      rules: rules.filter(r => r.entryGroupId === group.id).map(r => {
        const u = db.users[r.userId];
        const out = {
          id: r.id, port: r.listenPort, proto: r.protocol, targets: r.targets, lb: r.lb,
          user: r.userId, speed: (u.speedMbps || 0) * 125000, maxConn: u.maxConn || 0,
          allowPrivate: !!r.allowPrivate, proxyProtocol: !!r.proxyProtocol,
        };
        if (r.exitGroupId) {
          const eg = db.deviceGroups[r.exitGroupId];
          out.exit = exitSpec(eg);
          if (eg.failoverGroupId) out.fallback = exitSpec(db.deviceGroups[eg.failoverGroupId]);
        }
        return out;
      }),
    };
  }
  const servesRule = r => r.exitGroupId === group.id || db.deviceGroups[r.exitGroupId]?.failoverGroupId === group.id;
  return {
    type: 'exit',
    tunnel: { port: group.tunnelPort, mode: group.tunnelMode, key: group.tunnelKey },
    rules: rules.filter(r => r.exitGroupId && servesRule(r)).map(r => ({
      id: r.id, targets: r.targets, lb: r.lb, allowPrivate: !!r.allowPrivate, proxyProtocol: !!r.proxyProtocol,
    })),
  };
}

/* ---------- 流量计费 ---------- */
function addTraffic(rule, bytes) {
  const db = store.db;
  const entry = db.deviceGroups[rule.entryGroupId];
  const exit = rule.exitGroupId ? db.deviceGroups[rule.exitGroupId] : null;
  const mult = (entry ? entry.multiplier : 1) + (exit ? exit.multiplier : 0);
  rule.trafficBytes = (rule.trafficBytes || 0) + bytes;
  const u = db.users[rule.userId];
  if (u) u.usedBytes = (u.usedBytes || 0) + Math.round(bytes * mult);
  if (entry) entry.trafficBytes = (entry.trafficBytes || 0) + bytes;
  if (exit) exit.trafficBytes = (exit.trafficBytes || 0) + bytes;
  const day = (db.stats.daily[dayKey()] ||= { total: 0, users: {}, rules: {} });
  day.total += bytes;
  day.users[rule.userId] = (day.users[rule.userId] || 0) + bytes;
  day.rules[rule.id] = (day.rules[rule.id] || 0) + bytes;
}
function pruneStats() {
  const keys = Object.keys(store.db.stats.daily).sort();
  while (keys.length > 62) delete store.db.stats.daily[keys.shift()];
}
// 套餐按月重置流量
function monthlyReset() {
  const m = monthKey();
  for (const u of Object.values(store.db.users)) {
    if (u.resetMonthly && u.lastResetMonth !== m) {
      u.lastResetMonth = m;
      u.usedBytes = 0;
      store.save();
    }
  }
}

/* ---------- 节点同步接口 ---------- */
const tokenIndex = () => {
  const map = new Map();
  for (const g of Object.values(store.db.deviceGroups)) map.set(sec.sha256(g.token), g);
  return map;
};
const clampNum = (v, max = 1e15) => (Number.isFinite(+v) && +v >= 0 ? Math.min(+v, max) : 0);

// 节点认证：设备组令牌（Bearer）+ 节点 ID。同步接口与网页终端通道共用
function agentAuth(req) {
  const ip = sec.clientIp(req);
  if (sec.agentFailLimiter.blocked(ip)) throw new HttpError(429, '失败次数过多');
  const m = String(req.headers.authorization || '').match(/^Bearer ([a-f0-9]{48})$/);
  const group = m ? tokenIndex().get(sec.sha256(m[1])) : null;
  const nodeId = String(req.headers['x-node-id'] || '');
  if (!group || !/^[a-f0-9]{16,64}$/.test(nodeId)) {
    sec.agentFailLimiter.hit(ip);
    throw new HttpError(401, '节点令牌无效');
  }
  return { ip, group, nodeId };
}

async function agentSync(req, res) {
  const { ip, group, nodeId } = agentAuth(req);
  const b = await readJson(req, 4 * 1024 * 1024);
  const db = store.db;
  const now = Date.now();

  let node = db.nodes[nodeId];
  if (!node) {
    node = db.nodes[nodeId] = {
      id: nodeId, groupId: group.id, name: String(b.hostname || nodeId.slice(0, 8)).slice(0, 40),
      region: '', regionCode: '', connectHost: '', createdAt: now,
    };
    store.audit(null, '节点接入', `${node.name} → 设备组 ${group.name}`, ip);
    bumpRev();
  }
  if (node.groupId !== group.id) { node.groupId = group.id; bumpRev(); }
  if (node.publicIp !== ip) { node.publicIp = ip; if (group.type === 'exit') bumpRev(); }
  node.version = String(b.version || '').slice(0, 20);
  node.uninstallable = b.uninstallable === true; // 旧版安装没有远程卸载能力
  node.lastSeen = now;

  // 流量：同一次启动内按序号去重，防止网络重试导致重复计费
  if (b.traffic && typeof b.traffic === 'object' && group.type === 'entry') {
    const dup = node.boot === b.boot && Number(b.seq) <= Number(node.seq || 0);
    if (!dup) {
      for (const [rid, v] of Object.entries(b.traffic)) {
        const r = db.rules[rid];
        const bytes = Math.floor(clampNum(v, 1e13));
        if (r && r.entryGroupId === group.id && bytes > 0) addTraffic(r, bytes);
      }
      node.boot = String(b.boot || '').slice(0, 40);
      node.seq = Number(b.seq) || 0;
    }
  }
  store.save();

  const L = live.get(nodeId) || { hist: [], mins: [], minAcc: null, ruleStatus: {}, diag: {} };
  const mm = b.metrics || {};
  L.m = {
    cpu: clampNum(mm.cpu, 100), mem: clampNum(mm.mem, 100), swap: clampNum(mm.swap, 100), disk: clampNum(mm.disk, 100),
    memTotal: clampNum(mm.memTotal), memUsed: clampNum(mm.memUsed), diskTotal: clampNum(mm.diskTotal), diskUsed: clampNum(mm.diskUsed),
    up: clampNum(mm.up), down: clampNum(mm.down), txTotal: clampNum(mm.txTotal), rxTotal: clampNum(mm.rxTotal),
    load1: clampNum(mm.load1, 1e4), load5: clampNum(mm.load5, 1e4), load15: clampNum(mm.load15, 1e4),
    uptime: clampNum(mm.uptime), tcp: clampNum(mm.tcp, 1e8), udp: clampNum(mm.udp, 1e8), relay: clampNum(mm.relay, 1e8),
    cores: clampNum(mm.cores, 4096), cpuModel: String(mm.cpuModel || '').slice(0, 80),
    os: String(mm.os || '').slice(0, 60), arch: String(mm.arch || '').slice(0, 20), kernel: String(mm.kernel || '').slice(0, 60),
  };
  L.lastSeen = now;
  // 出口 IP：连接面板用的地址 + 节点上报的网卡公网地址（IPv4 / IPv6 各取一个）
  const reqIp = String(ip).replace(/^::ffff:/, '');
  const pick = (list, fam) => (Array.isArray(list) ? list : []).map(String).find(x => net.isIP(x) === fam && !isPrivateIp(x)) || '';
  L.ip4 = net.isIPv4(reqIp) ? reqIp : pick(b.ips?.v4, 4);
  L.ip6 = net.isIPv6(reqIp) && !isPrivateIp(reqIp) ? reqIp : pick(b.ips?.v6, 6);
  // IP 更换次数：记录上一次的 IPv4 / IPv6，任一变化（首次记录不算）次数 +1
  const seen = node.ipSeen || (node.ipSeen = {});
  let ipMoved = false;
  if (L.ip4 && seen.v4 && L.ip4 !== seen.v4) ipMoved = true;
  if (L.ip6 && seen.v6 && L.ip6 !== seen.v6) ipMoved = true;
  if (ipMoved) { node.ipChanges = (node.ipChanges || 0) + 1; node.ipChangedAt = now; }
  if ((L.ip4 && L.ip4 !== seen.v4) || (L.ip6 && L.ip6 !== seen.v6)) {
    if (L.ip4) seen.v4 = L.ip4;
    if (L.ip6) seen.v6 = L.ip6;
    store.save();
  }
  // 地区自动识别：管理员手动设置过的地区不覆盖
  if (!node.regionLock) geo.refreshRegion(node, L.ip4 || L.ip6, () => store.save());
  if (L.ip6) geo.refreshRegion6(node, L.ip6, () => store.save());
  if (b.ruleStatus && typeof b.ruleStatus === 'object') L.ruleStatus = sanitizeMap(b.ruleStatus, 120);
  if (b.diag && typeof b.diag === 'object') {
    const d = {};
    for (const [k, list] of Object.entries(b.diag).slice(0, 5000)) {
      if (!/^\d{1,10}$/.test(k) || !Array.isArray(list)) continue;
      d[k] = list.slice(0, 40).map(x => ({
        kind: String(x?.kind || '').slice(0, 10), addr: String(x?.addr || '').slice(0, 300),
        ms: Number.isFinite(x?.ms) ? Math.min(Math.max(x.ms, 0), 1e5) : null, err: x?.err ? String(x.err).slice(0, 60) : undefined,
      }));
    }
    L.diag = d; L.diagAt = now;
  }
  live.set(nodeId, L);
  checkOnline(); // 节点刚上线时立即推送给页面

  const out = { rev, interval: 1500, agentSha256: db.settings.autoUpdateAgents ? agentHash : '' }; // 同步间隔（毫秒）
  if (String(b.rev) !== String(rev)) out.cfg = buildConfig(group);
  if (node.uninstall) out.uninstall = true; // 管理员下发的卸载指令，节点收到后自行卸载
  if (forceDiag.delete(nodeId)) out.diagNow = true; // 立即执行一次连通性诊断
  return out;
}
function requestDiag(nodeId) { forceDiag.add(nodeId); }
function sanitizeMap(o, maxLen) {
  const r = {};
  for (const [k, v] of Object.entries(o).slice(0, 5000)) if (/^\d{1,10}$/.test(k)) r[k] = String(v).slice(0, maxLen);
  return r;
}

/* ---------- 规则状态（汇总入口节点上报） ---------- */
function ruleStatus(r) {
  const db = store.db;
  if (!r.enabled) return { code: 'paused', text: '已暂停' };
  const us = userState(db.users[r.userId]);
  if (us) return { code: 'limited', text: us };
  const now = Date.now();
  const nodes = Object.values(db.nodes).filter(n => n.groupId === r.entryGroupId);
  const online = nodes.filter(n => now - (live.get(n.id)?.lastSeen || 0) < ONLINE_MS);
  if (!online.length) return { code: 'offline', text: nodes.length ? '入口离线' : '入口无节点' };
  let ok = 0, err = '';
  for (const n of online) {
    const s = live.get(n.id).ruleStatus[r.id];
    if (s === 'ok') ok++;
    else if (s) err = s;
  }
  if (err) return { code: 'error', text: '失败：' + err };
  if (ok) return { code: 'ok', text: '正常' };
  return { code: 'pending', text: '同步中' };
}
function ruleDiag(r) {
  const out = [];
  const db = store.db;
  for (const n of Object.values(db.nodes)) {
    if (n.groupId !== r.entryGroupId && n.groupId !== r.exitGroupId) continue;
    const L = live.get(n.id);
    const d = L?.diag?.[r.id];
    out.push({ node: n.name, group: db.deviceGroups[n.groupId]?.name || '', role: n.groupId === r.entryGroupId ? '入口' : '出口', online: !!L && Date.now() - L.lastSeen < ONLINE_MS, at: L?.diagAt || null, items: Array.isArray(d) ? d.slice(0, 40) : [] });
  }
  return out;
}

/* ---------- 探针 ---------- */
function isOnline(id) { return Date.now() - (live.get(id)?.lastSeen || 0) < ONLINE_MS; }
// viewer: 'public' | 'user' | 'admin'
function probeNodes(viewer, withHist) {
  const db = store.db;
  const list = [];
  // 在线节点按地区分组，一次建好索引，避免每个离线节点都遍历全部节点（O(N²)）
  const onlineByRegion = new Map();
  for (const x of Object.values(db.nodes)) {
    if (!x.regionCode || !isOnline(x.id)) continue;
    const arr = onlineByRegion.get(x.regionCode) || [];
    arr.push(x);
    onlineByRegion.set(x.regionCode, arr);
  }
  for (const n of Object.values(db.nodes)) {
    const g = db.deviceGroups[n.groupId];
    if (!g || (g.hideInProbe && viewer !== 'admin')) continue;
    const L = live.get(n.id);
    const online = isOnline(n.id);
    const m = L?.m || {};
    const item = {
      id: n.id, name: n.name, region: n.region, regionCode: n.regionCode, group: g.name, groupId: g.id, type: g.type, online,
      up: online ? m.up : 0, down: online ? m.down : 0, txTotal: m.txTotal || 0, rxTotal: m.rxTotal || 0,
      cpu: online ? m.cpu : 0, mem: online ? m.mem : 0, swap: m.swap || 0, disk: m.disk || 0,
      memTotal: m.memTotal, memUsed: m.memUsed, diskTotal: m.diskTotal, diskUsed: m.diskUsed,
      load1: m.load1, load5: m.load5, load15: m.load15, uptime: m.uptime, tcp: m.tcp, udp: m.udp, relay: m.relay,
      cores: m.cores, cpuModel: m.cpuModel, os: m.os, arch: m.arch, kernel: m.kernel, version: n.version, lastSeen: L?.lastSeen || null,
    };
    if (viewer === 'admin') { item.ip = n.publicIp || ''; item.ip4 = L?.ip4 || ''; item.ip6 = L?.ip6 || ''; item.uninstall = !!n.uninstall; }
    item.showIp = g.probeIp !== false;
    item.ipChanges = n.ipChanges || 0;
    item.ipChangedAt = n.ipChangedAt || null;
    item.has6 = !!L?.ip6;
    item.regionCode6 = L?.ip6 ? (n.regionCode6 || '') : '';
    // 掉线信息：离线起始时间、最近 1 小时掉线次数、近 60 分钟每 2 分钟的在线率
    const t = Date.now();
    item.offSince = online ? null : (L?.lastSeen || null);
    // 离线后，同一地区出现了更晚接入的在线节点（新机器替换），离线时长停止计时
    if (!online && n.regionCode && item.offSince) {
      const sub = (onlineByRegion.get(n.regionCode) || []).find(x => x.id !== n.id && (x.createdAt || 0) > item.offSince);
      if (sub) item.paused = true; // 同地区有新机器上线：离线计时暂停，保留最后在线时间（补机时间）
    }
    item.drops = (L?.drops || []).filter(x => t - x < 3600e3).length;
    if (L) {
      const mins = L.mins.slice(-60);
      const avail = [];
      for (let i = 0; i < 30; i++) {
        const from = Math.floor(t / 60e3) * 60e3 - (30 - i) * 120e3, to = from + 120e3;
        const pts = mins.filter(x => x.t >= from && x.t < to);
        avail.push(pts.length ? Math.round((pts.reduce((s, x) => s + (x.on ?? 1), 0) / pts.length) * 100) / 100 : -1);
      }
      item.avail = avail;
    }
    if (withHist && L) item.hist = L.hist.slice(-240);
    list.push(item);
  }
  // 探针排序：设备组和组内节点分别排序，可在「系统设置」中调整
  const nodeSort = db.settings.probeNodeSort || db.settings.probeSort || 'default';
  const groupSort = db.settings.probeGroupSort || 'default';
  const total = x => (x.up || 0) + (x.down || 0);
  const traffic = x => (x.txTotal || 0) + (x.rxTotal || 0);
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN') || String(a.group).localeCompare(String(b.group), 'zh-CN');
  const nodeCmp = (a, b) => {
    if (nodeSort === 'online') return Number(b.online) - Number(a.online) || byName(a, b);
    if (nodeSort === 'speed') return total(b) - total(a) || byName(a, b);
    if (nodeSort === 'traffic') return traffic(b) - traffic(a) || byName(a, b);
    if (nodeSort === 'cpu') return (b.cpu || 0) - (a.cpu || 0) || byName(a, b);
    return byName(a, b);
  };
  // 先按设备组汇总，再按设备组排序方式排列；组内节点按节点排序方式排列
  const gmap = new Map();
  for (const x of list) {
    let g = gmap.get(x.groupId);
    if (!g) { g = { id: x.groupId, name: x.group, online: 0, total: 0, traffic: 0, nodes: [] }; gmap.set(x.groupId, g); }
    if (x.online) g.online++;
    g.total += total(x);
    g.traffic += traffic(x);
    g.nodes.push(x);
  }
  const groupName = (a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN') || String(a.id).localeCompare(String(b.id), 'zh-CN');
  const groupCmp = (a, b) => {
    if (groupSort === 'id') {
      const an = Number(a.id), bn = Number(b.id);
      const idCmp = Number.isFinite(an) && Number.isFinite(bn) ? an - bn : String(a.id).localeCompare(String(b.id), 'zh-CN');
      return idCmp || groupName(a, b);
    }
    if (groupSort === 'online') return b.online - a.online || groupName(a, b);
    if (groupSort === 'speed') return b.total - a.total || groupName(a, b);
    if (groupSort === 'traffic') return b.traffic - a.traffic || groupName(a, b);
    return groupName(a, b);
  };
  const out = [];
  for (const g of [...gmap.values()].sort(groupCmp)) {
    g.nodes.sort(nodeCmp);
    out.push(...g.nodes);
  }
  return out;
}
const PROBE_SORTS = ['default', 'online', 'speed', 'traffic', 'cpu', 'name'];
const PROBE_GROUP_SORTS = ['default', 'id', 'online', 'speed', 'traffic', 'name'];
function probeSnapshot(viewer, withHist) {
  const nodes = probeNodes(viewer, withHist);
  const on = nodes.filter(n => n.online);
  const snap = {
    t: Date.now(),
    totals: { nodes: nodes.length, online: on.length, up: sum(on, 'up'), down: sum(on, 'down'), relay: sum(on, 'relay'), today: store.db.stats.daily[dayKey()]?.total || 0 },
    nodes,
  };
  if (withHist) snap.totalHist = totalHist.slice(-240);
  return snap;
}
const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
function nodeMinutes(id) { return live.get(id)?.mins || []; }

function tick() {
  const t = Date.now();
  snapCache.clear();
  let up = 0, down = 0;
  for (const n of Object.values(store.db.nodes)) {
    const L = live.get(n.id);
    if (!L) continue;
    const on = isOnline(n.id);
    const p = { t, on: on ? 1 : 0, up: on ? L.m.up : 0, down: on ? L.m.down : 0, cpu: on ? L.m.cpu : 0, mem: on ? L.m.mem : 0 };
    L.hist.push(p);
    if (L.hist.length > HIST_POINTS) L.hist.shift();
    // 分钟级历史（24 小时）
    const minute = Math.floor(t / 60e3);
    if (!L.minAcc || L.minAcc.minute !== minute) {
      if (L.minAcc && L.minAcc.n) {
        const a = L.minAcc;
        L.mins.push({ t: a.minute * 60e3, on: a.on / a.n, up: a.up / a.n, down: a.down / a.n, cpu: a.cpu / a.n, mem: a.mem / a.n });
        if (L.mins.length > MIN_POINTS) L.mins.shift();
      }
      L.minAcc = { minute, n: 0, on: 0, up: 0, down: 0, cpu: 0, mem: 0 };
    }
    const a = L.minAcc;
    a.n++; a.on += p.on; a.up += p.up; a.down += p.down; a.cpu += p.cpu; a.mem += p.mem;
    // 在线 / 掉线状态变化记录（用于「最近掉线」提示）
    if (L.wasOn !== undefined && L.wasOn !== on) {
      if (!on) { L.drops = (L.drops || []).filter(x => t - x < 3600e3); L.drops.push(t); L.offSince = L.lastSeen; }
      else L.onSince = t;
    }
    L.wasOn = on;
    if (on) { up += p.up; down += p.down; }
  }
  totalHist.push({ t, up, down });
  if (totalHist.length > HIST_POINTS) totalHist.shift();
  trackSubstitutions();
  pushSnap();
}

// 补机统计：同地区有新节点上线替换离线节点时，记录一次补机次数和补机时长
function trackSubstitutions() {
  const db = store.db;
  const onlineByRegion = new Map();
  for (const x of Object.values(db.nodes)) {
    if (!x.regionCode || !isOnline(x.id)) continue;
    const arr = onlineByRegion.get(x.regionCode) || [];
    arr.push(x);
    onlineByRegion.set(x.regionCode, arr);
  }
  for (const n of Object.values(db.nodes)) {
    if (isOnline(n.id) || !n.regionCode) continue;
    const offSince = live.get(n.id)?.lastSeen;
    if (!offSince) continue;
    const sub = (onlineByRegion.get(n.regionCode) || []).find(x => x.id !== n.id && (x.createdAt || 0) > offSince);
    if (!sub) continue;
    const key = `${offSince}:${sub.id}`;
    if (n.subEpisode === key) continue;
    n.subEpisode = key;
    n.subCount = (n.subCount || 0) + 1;
    n.subTotalMs = (n.subTotalMs || 0) + Math.max(0, (sub.createdAt || Date.now()) - offSince);
    n.subLastAt = Date.now();
    store.save();
  }
}

// 向所有探针页面连接推送一次快照
function pushSnap() {
  for (const c of sseClients) {
    // 同一种视角的快照只算一次，所有该视角的连接共用，避免 N 个连接重复计算
    if (!snapCache.has(c.viewer)) snapCache.set(c.viewer, JSON.stringify(probeSnapshot(c.viewer, false)));
    try { c.res.write(`event: snap\ndata: ${snapCache.get(c.viewer)}\n\n`); }
    catch { sseClients.delete(c); }
  }
}

// 在线状态变化（上线或离线）时立即推送，不等下一个 1.5 秒刷新周期
function checkOnline() {
  let changed = false;
  for (const n of Object.values(store.db.nodes)) {
    const L = live.get(n.id);
    if (!L) continue;
    const on = isOnline(n.id);
    if (L.announced !== on) { L.announced = on; changed = true; }
  }
  if (changed) { snapCache.clear(); pushSnap(); }
}

function openStream(req, res, viewer) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', connection: 'keep-alive' });
  res.write('retry: 3000\n\n');
  const c = { res, viewer };
  sseClients.add(c);
  const ka = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 20e3);
  req.on('close', () => { clearInterval(ka); sseClients.delete(c); });
}

function start() {
  setInterval(tick, TICK_MS).unref();
  setInterval(checkOnline, 500).unref(); // 每 0.5 秒检查一次上线/离线变化，离线最快约 4.5 秒显示
  setInterval(() => { checkActiveChanges(); pruneStats(); monthlyReset(); sec.pruneSessions(); }, 15e3).unref();
  checkActiveChanges();
}

module.exports = {
  agentSync, agentAuth, buildConfig, bumpRev, agentSha, userState, ruleActive, ruleStatus, ruleDiag, requestDiag,
  probeSnapshot, nodeMinutes, isOnline, openStream, start, live, AGENT_FILE, PROBE_SORTS, PROBE_GROUP_SORTS,
  get rev() { return rev; },
};
