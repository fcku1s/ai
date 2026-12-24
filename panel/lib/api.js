'use strict';
// 面板接口
const crypto = require('node:crypto');
const store = require('./store');
const sec = require('./security');
const core = require('./nodes');
const U = require('./util');
const { HttpError } = U;

const GB = 1073741824;
const LB = ['failover', 'roundrobin', 'random', 'leastconn'];
const PROTO = ['tcp', 'udp', 'tcp+udp'];
const MODES = ['aes', 'chacha', 'plain'];
const db = () => store.db;

/* ---------- 视图转换（不向前端泄露敏感字段） ---------- */
function userView(u) {
  return {
    id: u.id, username: u.username, role: u.role, groupId: u.groupId, enabled: u.enabled,
    quotaGB: u.quotaGB, usedBytes: u.usedBytes || 0, expireAt: u.expireAt || 0, speedMbps: u.speedMbps || 0,
    maxRules: u.maxRules || 0, maxConn: u.maxConn || 0, resetMonthly: !!u.resetMonthly, note: u.note || '',
    totp: !!u.totp?.enabled, createdAt: u.createdAt, state: core.userState(u) || '正常',
    ruleCount: Object.values(db().rules).filter(r => r.userId === u.id).length,
  };
}
function groupView(g, admin) {
  const nodes = Object.values(db().nodes).filter(n => n.groupId === g.id);
  const v = {
    id: g.id, name: g.name, type: g.type, multiplier: g.multiplier, connectHost: g.connectHost || '',
    portMin: g.portMin, portMax: g.portMax,
  };
  if (admin) Object.assign(v, {
    userGroupIds: g.userGroupIds, tunnelPort: g.tunnelPort, tunnelMode: g.tunnelMode, token: g.token,
    hideInProbe: !!g.hideInProbe, probeIp: g.probeIp !== false, failoverGroupId: g.failoverGroupId || '', note: g.note || '',
    trafficBytes: g.trafficBytes || 0, nodeCount: nodes.length, onlineCount: nodes.filter(n => core.isOnline(n.id)).length,
  });
  return v;
}
function ruleView(r) {
  const d = db();
  const entry = d.deviceGroups[r.entryGroupId];
  const exit = r.exitGroupId ? d.deviceGroups[r.exitGroupId] : null;
  return {
    id: r.id, name: r.name, userId: r.userId, username: d.users[r.userId]?.username || '已删除',
    entryGroupId: r.entryGroupId, entryName: entry?.name || '已删除', entryMultiplier: entry?.multiplier ?? 0, connectHost: entry?.connectHost || '',
    exitGroupId: r.exitGroupId || '', exitName: exit?.name || '', exitMultiplier: exit?.multiplier ?? 0,
    listenPort: r.listenPort, targets: r.targets, lb: r.lb, protocol: r.protocol, enabled: r.enabled,
    allowPrivate: !!r.allowPrivate, proxyProtocol: !!r.proxyProtocol, trafficBytes: r.trafficBytes || 0,
    todayBytes: d.stats.daily[U.dayKey()]?.rules?.[r.id] || 0, createdAt: r.createdAt, status: core.ruleStatus(r),
  };
}

/* ---------- 权限辅助 ---------- */
const isAdmin = u => u && u.role === 'admin';
function needAdmin(ctx) { if (!isAdmin(ctx.user)) throw new HttpError(403, '需要管理员权限'); }
function canUseGroup(user, g) {
  if (!g) return false;
  if (isAdmin(user)) return true;
  return !g.userGroupIds?.length || g.userGroupIds.includes(user.groupId);
}
function ownRule(ctx, id) {
  const r = db().rules[id];
  if (!r || (!isAdmin(ctx.user) && r.userId !== ctx.user.id)) throw new HttpError(404, '规则不存在');
  return r;
}
const randomPort = (min, max) => min + crypto.randomInt(max - min + 1);

/* ---------- 规则校验 ---------- */
function ruleInput(ctx, b, existing) {
  const d = db();
  const admin = isAdmin(ctx.user);
  const ownerId = admin && b.userId ? String(b.userId) : existing ? existing.userId : ctx.user.id;
  const owner = d.users[ownerId];
  if (!owner) throw new HttpError(400, '所属用户不存在');

  const name = U.str(b.name, { name: '规则名称', min: 1, max: 40 });
  const entry = d.deviceGroups[String(b.entryGroupId || '')];
  if (!entry || entry.type !== 'entry' || !canUseGroup(owner, entry)) throw new HttpError(400, '请选择可用的入口');
  let exit = null;
  if (b.exitGroupId) {
    exit = d.deviceGroups[String(b.exitGroupId)];
    if (!exit || exit.type !== 'exit' || !canUseGroup(owner, exit)) throw new HttpError(400, '请选择可用的出口');
  }
  const protocol = U.oneOf(String(b.protocol || 'tcp'), PROTO, '协议');
  if (exit && protocol !== 'tcp') throw new HttpError(400, 'UDP 目前仅支持直连（不经出口）');
  const lb = U.oneOf(String(b.lb || 'failover'), LB, '负载均衡策略');
  const targets = U.targetList(b.targets);
  const allowPrivate = admin ? U.bool(b.allowPrivate) : false; // 只有管理员能允许转发到内网地址

  // 端口：0 表示随机；必须在入口允许范围内（管理员不受范围限制），且同一入口内不重复
  const used = new Set(Object.values(d.rules).filter(r => r.entryGroupId === entry.id && r.id !== existing?.id).map(r => r.listenPort));
  let port = U.int(b.listenPort, { name: '监听端口', min: 0, max: 65535, def: 0 });
  const min = entry.portMin || d.settings.defaultPortMin, max = entry.portMax || d.settings.defaultPortMax;
  if (port === 0) {
    for (let i = 0; i < 200 && (!port || used.has(port)); i++) port = randomPort(min, max);
    if (used.has(port)) throw new HttpError(400, '没有可用的随机端口，请手动指定');
  } else {
    if (!admin && (port < min || port > max)) throw new HttpError(400, `监听端口需在 ${min}-${max} 之间`);
    if (port < 1) throw new HttpError(400, '监听端口不正确');
    if (used.has(port)) throw new HttpError(400, `端口 ${port} 已被该入口的其他规则占用`);
  }
  if (!existing && owner.maxRules > 0) {
    const n = Object.values(d.rules).filter(r => r.userId === owner.id).length;
    if (n >= owner.maxRules) throw new HttpError(400, `规则数量已达上限（${owner.maxRules} 条）`);
  }
  return {
    name, userId: owner.id, entryGroupId: entry.id, exitGroupId: exit ? exit.id : '', listenPort: port,
    targets, lb, protocol, allowPrivate, proxyProtocol: U.bool(b.proxyProtocol),
    enabled: b.enabled === undefined ? (existing ? existing.enabled : true) : U.bool(b.enabled),
  };
}

/* ---------- 设备组校验 ---------- */
function groupInput(b, existing) {
  const d = db();
  const type = existing ? existing.type : U.oneOf(String(b.type || ''), ['entry', 'exit'], '类型');
  const ugs = (Array.isArray(b.userGroupIds) ? b.userGroupIds : []).map(String).filter(id => d.userGroups[id]);
  const portMin = U.int(b.portMin, { name: '端口下限', min: 1, max: 65535, def: d.settings.defaultPortMin });
  const portMax = U.int(b.portMax, { name: '端口上限', min: 1, max: 65535, def: d.settings.defaultPortMax });
  if (portMin > portMax) throw new HttpError(400, '端口下限不能大于上限');
  const out = {
    name: U.str(b.name, { name: '名称', min: 1, max: 30 }),
    multiplier: U.num(b.multiplier, { name: '倍率', min: 0, max: 100, def: 1 }),
    userGroupIds: ugs,
    connectHost: U.str(b.connectHost, { name: '连接地址', max: 253 }),
    portMin, portMax,
    hideInProbe: U.bool(b.hideInProbe),
    probeIp: b.probeIp === undefined ? true : U.bool(b.probeIp),
    note: U.str(b.note, { name: '备注', max: 200 }),
  };
  if (out.connectHost && !U.validHost(out.connectHost)) throw new HttpError(400, '连接地址应为域名或 IP');
  if (type === 'exit') {
    out.tunnelPort = U.int(b.tunnelPort, { name: '隧道端口', min: 1, max: 65535, def: 20443 });
    out.tunnelMode = U.oneOf(String(b.tunnelMode || 'aes'), MODES, '隧道加密方式');
    const fo = String(b.failoverGroupId || '');
    if (fo) {
      const g = d.deviceGroups[fo];
      if (!g || g.type !== 'exit' || fo === existing?.id) throw new HttpError(400, '故障转移组必须是另一个出口组');
    }
    out.failoverGroupId = fo;
  }
  return { type, ...out };
}

/* ---------- 用户校验 ---------- */
function userInput(b, existing) {
  const d = db();
  const out = {
    role: U.oneOf(String(b.role || existing?.role || 'user'), ['user', 'admin'], '角色'),
    groupId: d.userGroups[String(b.groupId || '')] ? String(b.groupId) : '',
    enabled: b.enabled === undefined ? true : U.bool(b.enabled),
    quotaGB: U.num(b.quotaGB, { name: '流量额度', min: 0, max: 1e9, def: 0 }),
    expireAt: b.expireAt ? U.int(b.expireAt, { name: '到期时间', min: 0 }) : 0,
    speedMbps: U.num(b.speedMbps, { name: '限速', min: 0, max: 1e6, def: 0 }),
    maxRules: U.int(b.maxRules, { name: '规则上限', min: 0, max: 100000, def: 0 }),
    maxConn: U.int(b.maxConn, { name: '连接数上限', min: 0, max: 1e7, def: 0 }),
    resetMonthly: U.bool(b.resetMonthly),
    note: U.str(b.note, { name: '备注', max: 200 }),
  };
  if (!existing) {
    out.username = U.str(b.username, { name: '用户名', min: 3, max: 32 });
    if (!/^[a-zA-Z0-9_.@-]+$/.test(out.username)) throw new HttpError(400, '用户名只能包含字母、数字和 _ . @ -');
    if (Object.values(d.users).some(u => u.username.toLowerCase() === out.username.toLowerCase())) throw new HttpError(400, '用户名已存在');
  }
  return out;
}

/* ---------- 统计 ---------- */
function trafficSeries(userId, days = 30) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const k = U.dayKey(Date.now() - i * 86400e3);
    const day = db().stats.daily[k];
    out.push({ day: k.slice(5), bytes: day ? (userId ? day.users[userId] || 0 : day.total) : 0 });
  }
  return out;
}

// 节点 24 小时在线情况：每 30 分钟一格，共 48 格；无数据为 -1，有数据为在线率 0~1
// 同一设备组、同一地区的节点合并为一行：补机成功后旧节点和新节点归为一类，不再多出一个新加坡节点
function nodeOnline24(nodes) {
  const now = Date.now();
  const slotMs = 30 * 60e3, slots = 48;
  const end = Math.ceil(now / slotMs) * slotMs;
  const start = end - slots * slotMs;
  const rows = new Map();
  for (const n of nodes) {
    const g = db().deviceGroups[n.groupId];
    const region = n.region || '';
    const regionCode = n.regionCode || '';
    // 按设备组 + 地区合并成一行：同地区补机 / 多台服务器共用一个波形，不额外增加离线服务器行
    const key = `${n.groupId || ''}:${regionCode || region || n.id}`;
    let row = rows.get(key);
    if (!row) {
      row = {
        id: key, name: n.name, region, regionCode,
        groupId: n.groupId || '', group: g?.name || '',
        online: false, buckets: new Array(slots).fill(-1),
        nodes: [], start, slotMs, _mins: new Map(),
      };
      rows.set(key, row);
    }
    const online = core.isOnline(n.id);
    const L = core.live?.get(n.id);
    row.nodes.push({
      id: n.id, name: n.name, region, regionCode, online,
      lastSeen: L?.lastSeen || null,
    });
    if (online) row.online = true;
    const mins = core.nodeMinutes(n.id) || [];
    // 合并同地区多台服务器的分钟级在线状态：同一分钟只要有一台在线就算在线
    // 这样旧机器掉线、补机稍后上线的空窗期不会被新机器的在线记录覆盖掉
    for (const m of mins) {
      if (m.t < start || m.t >= end) continue;
      const t = Math.floor(m.t / 60e3) * 60e3;
      const v = Math.max(0, Math.min(1, m.on ?? 1));
      const prev = row._mins.get(t);
      if (prev === undefined || v > prev) row._mins.set(t, v);
    }
  }
  const out = [...rows.values()].map(row => {
    const sum = new Array(slots).fill(0), cnt = new Array(slots).fill(0);
    for (const [t, v] of row._mins) {
      const i = Math.floor((t - start) / slotMs);
      if (i >= 0 && i < slots) { sum[i] += v; cnt[i] += 1; }
    }
    // 当前格实时反映在线/掉线：同地区还有一台在线就显示绿色，全部离线显示红色
    row.online = row.nodes.some(x => x.online);
    row.buckets = cnt.map((c, i) => c ? sum[i] / c : -1);
    row.buckets[slots - 1] = row.online ? 1 : 0;
    row.buckets = row.buckets.map(v => v < 0 ? -1 : Math.round(v * 100) / 100);
    delete row._mins;
    if (row.nodes.length > 1) row.name = row.region || row.regionCode || row.group;
    return row;
  });
  const sev = row => !row.online ? 0 : row.buckets.some(v => v >= 0 && v < 0.99) ? 1 : 2;
  return out.sort((a, b) => sev(a) - sev(b) || String(a.group).localeCompare(String(b.group), 'zh-CN') || String(a.regionCode || a.region).localeCompare(String(b.regionCode || b.region), 'zh-CN'));
}

// 节点 24 小时峰值时段 + 24 小时平均速度：取近 24 小时分钟级速率
function nodePeaks(nodes) {
  const now = Date.now(), from = now - 24 * 3600e3;
  return nodes.map(n => {
    const all = (core.nodeMinutes(n.id) || [])
      .filter(x => x.t >= from && x.t <= now)
      .map(x => ({ ...x, total: (x.up || 0) + (x.down || 0) }))
      .sort((a, b) => a.t - b.t);
    const g = db().deviceGroups[n.groupId];
    const base = {
      id: n.id, name: n.name, region: n.region || '', regionCode: n.regionCode || '',
      groupId: n.groupId || '', group: g?.name || '', online: core.isOnline(n.id), peak: null, avg: null,
    };
    if (!all.length) return base;
    const sumUp = all.reduce((s, x) => s + (x.up || 0), 0), sumDown = all.reduce((s, x) => s + (x.down || 0), 0);
    const onlinePts = all.filter(x => (x.on ?? 1) >= 0.5).length;
    base.avg = {
      speedBps: (sumUp + sumDown) / all.length, up: sumUp / all.length, down: sumDown / all.length,
      samples: all.length, onlineRatio: onlinePts / all.length,
    };
    const mins = all.filter(x => x.total > 0);
    if (!mins.length) return base;
    let peakIdx = 0;
    for (let i = 1; i < mins.length; i++) if (mins[i].total > mins[peakIdx].total) peakIdx = i;
    const peak = mins[peakIdx], threshold = peak.total * 0.6;
    let lo = peakIdx, hi = peakIdx;
    while (lo > 0 && mins[lo - 1].total >= threshold && mins[lo].t - mins[lo - 1].t <= 90e3) lo--;
    while (hi < mins.length - 1 && mins[hi + 1].total >= threshold && mins[hi + 1].t - mins[hi].t <= 90e3) hi++;
    const start = mins[lo].t, end = mins[hi].t + 60e3;
    base.peak = {
      start, end, durationMs: end - start,
      speedBps: peak.total, up: peak.up || 0, down: peak.down || 0,
      minutes: hi - lo + 1, share: (hi - lo + 1) / all.length,
    };
    return base;
  }).sort((a, b) => (b.peak?.speedBps || 0) - (a.peak?.speedBps || 0));
}

/* =================================================================== */
const routes = [];
const route = (method, path, auth, fn) => routes.push({ method, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), auth, fn });

/* ---------- 公开 ---------- */
route('GET', '/api/public/info', 'public', () => ({ siteName: db().settings.siteName, publicProbe: !!db().settings.publicProbe }));

route('POST', '/api/auth/login', 'public', async ctx => {
  const b = await ctx.body();
  const ip = ctx.ip;
  const username = String(b.username || '').trim().slice(0, 64);
  const uKey = username.toLowerCase();
  if (sec.loginIpLimiter.blocked(ip) || sec.loginUserLimiter.blocked(uKey)) throw new HttpError(429, '登录失败次数过多，请 15 分钟后再试');
  const user = Object.values(db().users).find(u => u.username.toLowerCase() === uKey);
  const ok = await sec.verifyPassword(String(b.password || ''), user?.pwHash);
  if (!ok || !user || !user.enabled) {
    sec.loginIpLimiter.hit(ip); sec.loginUserLimiter.hit(uKey);
    if (user) store.audit(user, '登录失败', '密码错误或账号停用', ip);
    throw new HttpError(401, '用户名或密码错误');
  }
  if (user.totp?.enabled) {
    if (!b.totp) return { needTotp: true };
    const step = sec.verifyTotp(user.totp.secret, b.totp, user.totp.lastStep ?? -1);
    if (step < 0) {
      sec.loginIpLimiter.hit(ip); sec.loginUserLimiter.hit(uKey);
      store.audit(user, '登录失败', '两步验证码错误', ip);
      throw new HttpError(401, '两步验证码错误');
    }
    user.totp.lastStep = step;
  }
  sec.loginIpLimiter.clear(ip); sec.loginUserLimiter.clear(uKey);
  sec.createSession(ctx.res, ctx.req, user);
  store.audit(user, '登录', '', ip);
  return { ok: true };
});
route('POST', '/api/auth/logout', 'public', ctx => { sec.destroySession(ctx.req, ctx.res); return { ok: true }; });

/* ---------- 探针 ---------- */
const probeViewer = ctx => (isAdmin(ctx.user) ? 'admin' : ctx.user ? 'user' : 'public');
function probeAllowed(ctx) { if (!ctx.user && !db().settings.publicProbe) throw new HttpError(401, '请先登录'); }
route('GET', '/api/probe', 'public', ctx => { probeAllowed(ctx); return core.probeSnapshot(probeViewer(ctx), true); });
route('GET', '/api/probe/stream', 'public', ctx => { probeAllowed(ctx); core.openStream(ctx.req, ctx.res, probeViewer(ctx)); return undefined; });
route('GET', '/api/probe/node/:id', 'public', ctx => {
  probeAllowed(ctx);
  const n = core.probeSnapshot(probeViewer(ctx), true).nodes.find(x => x.id === ctx.params.id);
  if (!n) throw new HttpError(404, '节点不存在');
  return { node: n, minutes: core.nodeMinutes(n.id) };
});

/* ---------- 当前用户 ---------- */
route('GET', '/api/me', 'user', ctx => ({ user: userView(ctx.user), siteName: db().settings.siteName }));
route('POST', '/api/me/password', 'user', async ctx => {
  const b = await ctx.body();
  if (!(await sec.verifyPassword(String(b.oldPassword || ''), ctx.user.pwHash))) throw new HttpError(400, '原密码不正确');
  ctx.user.pwHash = await sec.hashPassword(sec.checkPasswordStrength(b.newPassword));
  sec.destroyUserSessions(ctx.user.id, ctx.session.key);
  store.audit(ctx.user, '修改密码', '其他设备已下线', ctx.ip);
  return { ok: true };
});
route('POST', '/api/me/totp/setup', 'user', ctx => {
  if (ctx.user.totp?.enabled) throw new HttpError(400, '已开启两步验证');
  const secret = sec.newTotpSecret();
  ctx.user.totp = { secret, enabled: false, lastStep: -1 };
  store.save();
  const label = encodeURIComponent(`${db().settings.siteName}:${ctx.user.username}`);
  return { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(db().settings.siteName)}&digits=6&period=30` };
});
route('POST', '/api/me/totp/enable', 'user', async ctx => {
  const b = await ctx.body();
  const t = ctx.user.totp;
  if (!t || t.enabled) throw new HttpError(400, '请先生成密钥');
  const step = sec.verifyTotp(t.secret, b.code, -1);
  if (step < 0) throw new HttpError(400, '验证码不正确，请检查手机时间');
  t.enabled = true; t.lastStep = step;
  store.audit(ctx.user, '开启两步验证', '', ctx.ip);
  return { ok: true };
});
route('POST', '/api/me/totp/disable', 'user', async ctx => {
  const b = await ctx.body();
  if (!ctx.user.totp?.enabled) throw new HttpError(400, '未开启两步验证');
  if (!(await sec.verifyPassword(String(b.password || ''), ctx.user.pwHash))) throw new HttpError(400, '密码不正确');
  if (sec.verifyTotp(ctx.user.totp.secret, b.code, ctx.user.totp.lastStep ?? -1) < 0) throw new HttpError(400, '验证码不正确');
  ctx.user.totp = null;
  store.audit(ctx.user, '关闭两步验证', '', ctx.ip);
  return { ok: true };
});
const redeemLimiter = new sec.Limiter(10, 10 * 60e3, 30 * 60e3);
route('POST', '/api/me/redeem', 'user', async ctx => {
  if (redeemLimiter.blocked(ctx.user.id)) throw new HttpError(429, '尝试次数过多，请稍后再试');
  const b = await ctx.body();
  const code = String(b.code || '').trim().toUpperCase();
  const c = db().codes[code];
  if (!c || c.usedBy) { redeemLimiter.hit(ctx.user.id); throw new HttpError(400, '兑换码无效或已使用'); }
  const plan = db().plans[c.planId];
  if (!plan) throw new HttpError(400, '兑换码对应的套餐已删除');
  applyPlan(ctx.user, plan);
  c.usedBy = ctx.user.id; c.usedAt = Date.now();
  store.audit(ctx.user, '兑换套餐', `${plan.name}（${code}）`, ctx.ip);
  core.bumpRev();
  return { ok: true, plan: plan.name };
});
function applyPlan(u, p) {
  const base = Math.max(Date.now(), u.expireAt || 0);
  Object.assign(u, {
    quotaGB: p.quotaGB, usedBytes: 0, speedMbps: p.speedMbps, maxRules: p.maxRules, maxConn: p.maxConn,
    resetMonthly: !!p.resetMonthly, expireAt: p.days > 0 ? base + p.days * 86400e3 : 0,
  });
  if (p.userGroupId && db().userGroups[p.userGroupId]) u.groupId = p.userGroupId;
  store.save();
}

/* ---------- 仪表盘 ---------- */
route('GET', '/api/dashboard', 'user', ctx => {
  const d = db();
  const admin = isAdmin(ctx.user);
  const today = d.stats.daily[U.dayKey()] || { total: 0, users: {} };
  const yest = d.stats.daily[U.dayKey(Date.now() - 86400e3)] || { total: 0, users: {} };
  const out = {
    me: userView(ctx.user),
    today: admin ? today.total : today.users[ctx.user.id] || 0,
    yesterday: admin ? yest.total : yest.users[ctx.user.id] || 0,
    series: trafficSeries(admin ? null : ctx.user.id, 30),
  };
  if (admin) {
    const nodes = Object.values(d.nodes);
    out.site = {
      users: Object.keys(d.users).length, rules: Object.keys(d.rules).length,
      nodes: nodes.length, online: nodes.filter(n => core.isOnline(n.id)).length,
      groups: Object.keys(d.deviceGroups).length,
    };
    let ipChanges = 0, subCount = 0, subTotalMs = 0;
    for (const n of nodes) {
      ipChanges += n.ipChanges || 0;
      subCount += n.subCount || 0;
      subTotalMs += n.subTotalMs || 0;
    }
    const ipChanged = nodes
      .filter(n => (n.ipChanges || 0) > 0)
      .map(n => ({
        id: n.id, name: n.name, group: d.deviceGroups[n.groupId]?.name || '',
        count: n.ipChanges || 0, lastAt: n.ipChangedAt || 0,
        from4: n.ipLastChange?.from4 || '', to4: n.ipLastChange?.to4 || '',
        from6: n.ipLastChange?.from6 || '', to6: n.ipLastChange?.to6 || '',
      }))
      .sort((a, b) => b.lastAt - a.lastAt || b.count - a.count || String(a.name).localeCompare(String(b.name), 'zh-CN'));
    out.nodeStats = { ipChanges, subCount, avgSubMs: subCount ? Math.round(subTotalMs / subCount) : 0, ipChanged };
    out.topUsers = Object.entries(today.users).sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([id, bytes]) => ({ id, username: d.users[id]?.username || '已删除', bytes }));
    out.audit = d.audit.slice(0, 8);
  }
  // 24 小时在线情况：管理员看全部节点；普通用户只看自己有权限且未在探针隐藏的设备组
  const onlineNodes = admin ? Object.values(d.nodes) : Object.values(d.nodes).filter(n => {
    const g = d.deviceGroups[n.groupId];
    return g && !g.hideInProbe && canUseGroup(ctx.user, g);
  });
  out.nodeOnline = nodeOnline24(onlineNodes);
  out.nodePeaks = nodePeaks(onlineNodes);
  return out;
});

/* ---------- 可用设备组 ---------- */
route('GET', '/api/groups', 'user', ctx => ({
  groups: Object.values(db().deviceGroups).filter(g => canUseGroup(ctx.user, g)).map(g => groupView(g, false)),
}));

/* ---------- 转发规则 ---------- */
route('GET', '/api/rules', 'user', ctx => {
  const all = isAdmin(ctx.user) && ctx.query.get('all') === '1';
  const list = Object.values(db().rules).filter(r => all || r.userId === ctx.user.id).map(ruleView);
  list.sort((a, b) => Number(b.id) - Number(a.id));
  return { rules: list, me: userView(ctx.user) };
});
route('POST', '/api/rules', 'user', async ctx => {
  const v = ruleInput(ctx, await ctx.body(), null);
  const id = store.nextId('rule');
  db().rules[id] = { id, ...v, trafficBytes: 0, createdAt: Date.now() };
  store.audit(ctx.user, '新建规则', `#${id} ${v.name} :${v.listenPort}`, ctx.ip);
  core.bumpRev();
  return { rule: ruleView(db().rules[id]) };
});
route('PUT', '/api/rules/:id', 'user', async ctx => {
  const r = ownRule(ctx, ctx.params.id);
  Object.assign(r, ruleInput(ctx, await ctx.body(), r));
  store.audit(ctx.user, '修改规则', `#${r.id} ${r.name}`, ctx.ip);
  core.bumpRev(); store.save();
  return { rule: ruleView(r) };
});
route('DELETE', '/api/rules/:id', 'user', ctx => {
  const r = ownRule(ctx, ctx.params.id);
  delete db().rules[r.id];
  store.audit(ctx.user, '删除规则', `#${r.id} ${r.name}`, ctx.ip);
  core.bumpRev(); store.save();
  return { ok: true };
});
route('GET', '/api/rules/:id/diag', 'user', ctx => {
  const r = ownRule(ctx, ctx.params.id);
  // 点击「诊断」立即让入口 / 出口节点重新测试一次，不等 60 秒定时任务
  if (ctx.query.get('refresh') === '1') {
    for (const n of Object.values(db().nodes)) {
      if (n.groupId === r.entryGroupId || n.groupId === r.exitGroupId) core.requestDiag(n.id);
    }
  }
  return { rule: ruleView(r), nodes: core.ruleDiag(r), at: Date.now() };
});
route('POST', '/api/rules/batch', 'user', async ctx => {
  const b = await ctx.body();
  const action = U.oneOf(String(b.action), ['enable', 'disable', 'delete', 'reset'], '操作');
  const ids = U.idList(b.ids);
  if (action === 'reset') needAdmin(ctx);
  let n = 0;
  for (const id of ids) {
    const r = db().rules[id];
    if (!r || (!isAdmin(ctx.user) && r.userId !== ctx.user.id)) continue;
    if (action === 'delete') delete db().rules[id];
    else if (action === 'reset') r.trafficBytes = 0;
    else r.enabled = action === 'enable';
    n++;
  }
  store.audit(ctx.user, '批量操作规则', `${action} ${n} 条`, ctx.ip);
  core.bumpRev(); store.save();
  return { ok: true, count: n };
});
route('POST', '/api/rules/import', 'user', async ctx => {
  const b = await ctx.body();
  const lines = String(b.text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 1000);
  const errors = [];
  let created = 0;
  lines.forEach((line, i) => {
    try {
      let item;
      if (line.startsWith('{')) {
        const j = JSON.parse(line);
        item = { name: j.name, listenPort: j.listen_port ?? j.listenPort ?? 0, targets: j.dest ?? j.targets, lb: j.lb, protocol: j.protocol };
      } else {
        const [name, port, host, tport] = line.split('#');
        item = { name, listenPort: port || 0, targets: [`${host}:${tport}`] };
      }
      const v = ruleInput(ctx, { ...item, entryGroupId: b.entryGroupId, exitGroupId: b.exitGroupId || '' }, null);
      const id = store.nextId('rule');
      db().rules[id] = { id, ...v, trafficBytes: 0, createdAt: Date.now() };
      created++;
    } catch (e) {
      errors.push(`第 ${i + 1} 行：${e instanceof HttpError ? e.message : '格式错误'}`);
    }
  });
  if (created) { store.audit(ctx.user, '批量导入规则', `${created} 条`, ctx.ip); core.bumpRev(); store.save(); }
  return { created, errors: errors.slice(0, 50) };
});
route('POST', '/api/rules/export', 'user', async ctx => {
  const ids = new Set(U.idList((await ctx.body()).ids));
  const lines = Object.values(db().rules)
    .filter(r => ids.has(r.id) && (isAdmin(ctx.user) || r.userId === ctx.user.id))
    .map(r => JSON.stringify({ name: r.name, listen_port: r.listenPort, dest: r.targets, lb: r.lb, protocol: r.protocol }));
  return { text: lines.join('\n') };
});
route('GET', '/api/rules/stats', 'user', ctx => {
  const d = db();
  const pick = k => { const day = d.stats.daily[k]; return day ? (isAdmin(ctx.user) && ctx.query.get('all') === '1' ? day.total : day.users[ctx.user.id] || 0) : 0; };
  return { today: pick(U.dayKey()), yesterday: pick(U.dayKey(Date.now() - 86400e3)) };
});

/* ---------- 管理：用户 ---------- */
route('GET', '/api/admin/users', 'admin', () => ({ users: Object.values(db().users).map(userView).sort((a, b) => Number(a.id) - Number(b.id)) }));
route('POST', '/api/admin/users', 'admin', async ctx => {
  const b = await ctx.body();
  const v = userInput(b, null);
  const pw = sec.checkPasswordStrength(b.password);
  const id = store.nextId('user');
  db().users[id] = { id, ...v, pwHash: await sec.hashPassword(pw), usedBytes: 0, createdAt: Date.now(), totp: null };
  store.audit(ctx.user, '新建用户', v.username, ctx.ip);
  core.bumpRev();
  return { user: userView(db().users[id]) };
});
route('PUT', '/api/admin/users/:id', 'admin', async ctx => {
  const u = db().users[ctx.params.id];
  if (!u) throw new HttpError(404, '用户不存在');
  const b = await ctx.body();
  const v = userInput(b, u);
  if (u.id === ctx.user.id && (v.role !== 'admin' || !v.enabled)) throw new HttpError(400, '不能取消自己的管理员权限或停用自己');
  Object.assign(u, v);
  if (b.password) {
    u.pwHash = await sec.hashPassword(sec.checkPasswordStrength(b.password));
    sec.destroyUserSessions(u.id);
  }
  if (!u.enabled) sec.destroyUserSessions(u.id);
  store.audit(ctx.user, '修改用户', u.username + (b.password ? '（重置密码）' : ''), ctx.ip);
  core.bumpRev(); store.save();
  return { user: userView(u) };
});
route('DELETE', '/api/admin/users/:id', 'admin', ctx => {
  const u = db().users[ctx.params.id];
  if (!u) throw new HttpError(404, '用户不存在');
  if (u.id === ctx.user.id) throw new HttpError(400, '不能删除自己');
  for (const r of Object.values(db().rules)) if (r.userId === u.id) delete db().rules[r.id];
  delete db().users[u.id];
  sec.destroyUserSessions(u.id);
  store.audit(ctx.user, '删除用户', `${u.username}（含其全部规则）`, ctx.ip);
  core.bumpRev(); store.save();
  return { ok: true };
});
route('POST', '/api/admin/users/:id/reset-traffic', 'admin', ctx => {
  const u = db().users[ctx.params.id];
  if (!u) throw new HttpError(404, '用户不存在');
  u.usedBytes = 0;
  store.audit(ctx.user, '重置用户流量', u.username, ctx.ip);
  core.bumpRev(); store.save();
  return { ok: true };
});
route('POST', '/api/admin/users/:id/reset-totp', 'admin', ctx => {
  const u = db().users[ctx.params.id];
  if (!u) throw new HttpError(404, '用户不存在');
  u.totp = null;
  store.audit(ctx.user, '关闭用户两步验证', u.username, ctx.ip); store.save();
  return { ok: true };
});

/* ---------- 管理：用户组 ---------- */
route('GET', '/api/admin/user-groups', 'admin', () => ({
  groups: Object.values(db().userGroups).map(g => ({ ...g, userCount: Object.values(db().users).filter(u => u.groupId === g.id).length })),
}));
route('POST', '/api/admin/user-groups', 'admin', async ctx => {
  const b = await ctx.body();
  const id = store.nextId('userGroup');
  db().userGroups[id] = { id, name: U.str(b.name, { name: '名称', min: 1, max: 30 }), note: U.str(b.note, { max: 200 }) };
  store.audit(ctx.user, '新建用户组', db().userGroups[id].name, ctx.ip);
  return { ok: true };
});
route('PUT', '/api/admin/user-groups/:id', 'admin', async ctx => {
  const g = db().userGroups[ctx.params.id];
  if (!g) throw new HttpError(404, '用户组不存在');
  const b = await ctx.body();
  Object.assign(g, { name: U.str(b.name, { name: '名称', min: 1, max: 30 }), note: U.str(b.note, { max: 200 }) });
  store.save();
  return { ok: true };
});
route('DELETE', '/api/admin/user-groups/:id', 'admin', ctx => {
  const id = ctx.params.id;
  if (!db().userGroups[id]) throw new HttpError(404, '用户组不存在');
  delete db().userGroups[id];
  for (const u of Object.values(db().users)) if (u.groupId === id) u.groupId = '';
  for (const g of Object.values(db().deviceGroups)) g.userGroupIds = (g.userGroupIds || []).filter(x => x !== id);
  store.audit(ctx.user, '删除用户组', id, ctx.ip);
  core.bumpRev(); store.save();
  return { ok: true };
});

/* ---------- 管理：设备组 ---------- */
// 按管理员手动保存的顺序排列，未在顺序表里的条目追加到末尾
function sortByOrder(list, order, fallback) {
  const arr = Array.isArray(order) ? order.map(String) : [];
  const rank = id => { const i = arr.indexOf(String(id)); return i < 0 ? arr.length : i; };
  return [...list].sort((a, b) => rank(a.id) - rank(b.id) || fallback(a, b));
}
function saveOrder(b, allIds, field) {
  const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
  if (!ids.length) throw new HttpError(400, '排序列表不能为空');
  const set = new Set(allIds);
  const seen = new Set();
  const out = [];
  for (const id of ids) if (set.has(id) && !seen.has(id)) { seen.add(id); out.push(id); }
  for (const id of allIds) if (!seen.has(id)) out.push(id);
  db().settings[field] = out;
  return out;
}
route('GET', '/api/admin/device-groups', 'admin', () => ({
  groups: sortByOrder(
    Object.values(db().deviceGroups).map(g => groupView(g, true)),
    db().settings.probeGroupOrder,
    (a, b) => Number(a.id) - Number(b.id) || String(a.id).localeCompare(String(b.id)),
  ),
}));
route('POST', '/api/admin/device-groups', 'admin', async ctx => {
  const v = groupInput(await ctx.body(), null);
  const id = store.nextId('deviceGroup');
  db().deviceGroups[id] = { id, ...v, token: sec.randomHex(24), tunnelKey: crypto.randomBytes(32).toString('base64'), trafficBytes: 0, createdAt: Date.now() };
  store.audit(ctx.user, '新建设备组', `${v.name}（${v.type === 'entry' ? '入口' : '出口'}）`, ctx.ip);
  core.bumpRev();
  return { group: groupView(db().deviceGroups[id], true) };
});
route('PUT', '/api/admin/device-groups/order', 'admin', async ctx => {
  const ids = saveOrder(await ctx.body(), Object.keys(db().deviceGroups), 'probeGroupOrder');
  core.bumpRev(); store.save();
  return { ok: true, ids };
});
route('PUT', '/api/admin/device-groups/:id', 'admin', async ctx => {
  const g = db().deviceGroups[ctx.params.id];
  if (!g) throw new HttpError(404, '设备组不存在');
  Object.assign(g, groupInput(await ctx.body(), g));
  store.audit(ctx.user, '修改设备组', g.name, ctx.ip);
  core.bumpRev(); store.save();
  return { group: groupView(g, true) };
});
route('DELETE', '/api/admin/device-groups/:id', 'admin', ctx => {
  const g = db().deviceGroups[ctx.params.id];
  if (!g) throw new HttpError(404, '设备组不存在');
  const used = Object.values(db().rules).filter(r => r.entryGroupId === g.id || r.exitGroupId === g.id).length;
  if (used) throw new HttpError(400, `还有 ${used} 条规则在使用该设备组，请先删除或修改这些规则`);
  for (const n of Object.values(db().nodes)) if (n.groupId === g.id) delete db().nodes[n.id];
  for (const x of Object.values(db().deviceGroups)) if (x.failoverGroupId === g.id) x.failoverGroupId = '';
  delete db().deviceGroups[g.id];
  store.audit(ctx.user, '删除设备组', g.name, ctx.ip);
  core.bumpRev(); store.save();
  return { ok: true };
});
route('POST', '/api/admin/device-groups/:id/rotate', 'admin', ctx => {
  const g = db().deviceGroups[ctx.params.id];
  if (!g) throw new HttpError(404, '设备组不存在');
  g.token = sec.randomHex(24);
  g.tunnelKey = crypto.randomBytes(32).toString('base64');
  store.audit(ctx.user, '重置设备组令牌', g.name, ctx.ip);
  core.bumpRev(); store.save();
  return { group: groupView(g, true) };
});
route('POST', '/api/admin/device-groups/:id/reset-traffic', 'admin', ctx => {
  const g = db().deviceGroups[ctx.params.id];
  if (!g) throw new HttpError(404, '设备组不存在');
  g.trafficBytes = 0; store.save();
  return { ok: true };
});

/* ---------- 管理：节点 ---------- */
route('GET', '/api/admin/nodes', 'admin', () => ({
  nodes: sortByOrder(
    Object.values(db().nodes).map(n => ({
      id: n.id, name: n.name, groupId: n.groupId, group: db().deviceGroups[n.groupId]?.name || '', region: n.region, regionCode: n.regionCode,
      connectHost: n.connectHost || '', publicIp: n.publicIp || '', version: n.version || '', online: core.isOnline(n.id), createdAt: n.createdAt,
    })),
    db().settings.probeNodeOrder,
    (a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN') || String(a.id).localeCompare(String(b.id), 'zh-CN'),
  ),
}));
route('PUT', '/api/admin/nodes/order', 'admin', async ctx => {
  const ids = saveOrder(await ctx.body(), Object.keys(db().nodes), 'probeNodeOrder');
  core.bumpRev(); store.save();
  return { ok: true, ids };
});
route('PUT', '/api/admin/nodes/:id', 'admin', async ctx => {
  const n = db().nodes[ctx.params.id];
  if (!n) throw new HttpError(404, '节点不存在');
  const b = await ctx.body();
  n.name = U.str(b.name, { name: '名称', min: 1, max: 40 });
  const oldCode = n.regionCode;
  n.region = U.str(b.region, { name: '地区', max: 30 });
  n.regionCode = U.str(b.regionCode, { name: '地区代码', max: 3 }).toUpperCase();
  // 管理员改了地区代码 → 锁定为手动；清空 → 恢复自动识别
  if (n.regionCode !== oldCode) n.regionLock = n.regionCode !== '';
  n.connectHost = U.str(b.connectHost, { name: '连接地址', max: 253 });
  if (n.connectHost && !U.validHost(n.connectHost)) throw new HttpError(400, '连接地址应为域名或 IP');
  store.audit(ctx.user, '修改节点', n.name, ctx.ip);
  core.bumpRev(); store.save();
  return { ok: true };
});
route('DELETE', '/api/admin/nodes/:id', 'admin', ctx => {
  const n = db().nodes[ctx.params.id];
  if (!n) throw new HttpError(404, '节点不存在');
  delete db().nodes[n.id];
  core.live.delete(n.id);
  store.audit(ctx.user, '删除节点', `${n.name}（节点仍在运行时会重新接入，请先卸载节点端或重置设备组令牌）`, ctx.ip);
  core.bumpRev(); store.save();
  return { ok: true };
});

route('POST', '/api/admin/nodes/:id/uninstall', 'admin', ctx => {
  const n = db().nodes[ctx.params.id];
  if (!n) throw new HttpError(404, '节点不存在');
  if (n.uninstallable !== true) {
    throw new HttpError(409, `「${n.name}」的探针版本较旧，不支持远程卸载。请在该服务器上以 root 执行设备组里的「卸载」命令（curl … | bash -s -- --uninstall）。`);
  }
  // 节点在下一次同步时收到卸载指令；离线节点要等它再次上线才会执行
  n.uninstall = true;
  store.audit(ctx.user, '下发卸载探针', n.name, ctx.ip);
  store.save();
  return { ok: true };
});

/* ---------- 管理：套餐与兑换码 ---------- */
function planInput(b) {
  const d = db();
  return {
    name: U.str(b.name, { name: '套餐名称', min: 1, max: 40 }),
    quotaGB: U.num(b.quotaGB, { name: '流量', min: 0, max: 1e9, def: 0 }),
    days: U.int(b.days, { name: '天数', min: 0, max: 36500, def: 30 }),
    speedMbps: U.num(b.speedMbps, { name: '限速', min: 0, max: 1e6, def: 0 }),
    maxRules: U.int(b.maxRules, { name: '规则上限', min: 0, max: 100000, def: 0 }),
    maxConn: U.int(b.maxConn, { name: '连接数上限', min: 0, max: 1e7, def: 0 }),
    userGroupId: d.userGroups[String(b.userGroupId || '')] ? String(b.userGroupId) : '',
    resetMonthly: U.bool(b.resetMonthly),
    note: U.str(b.note, { max: 200 }),
  };
}
route('GET', '/api/admin/plans', 'admin', () => ({ plans: Object.values(db().plans) }));
route('POST', '/api/admin/plans', 'admin', async ctx => {
  const id = store.nextId('plan');
  db().plans[id] = { id, ...planInput(await ctx.body()) };
  store.audit(ctx.user, '新建套餐', db().plans[id].name, ctx.ip);
  return { ok: true };
});
route('PUT', '/api/admin/plans/:id', 'admin', async ctx => {
  const p = db().plans[ctx.params.id];
  if (!p) throw new HttpError(404, '套餐不存在');
  Object.assign(p, planInput(await ctx.body()));
  store.save();
  return { ok: true };
});
route('DELETE', '/api/admin/plans/:id', 'admin', ctx => {
  if (!db().plans[ctx.params.id]) throw new HttpError(404, '套餐不存在');
  delete db().plans[ctx.params.id];
  store.save();
  return { ok: true };
});
route('POST', '/api/admin/plans/:id/apply', 'admin', async ctx => {
  const p = db().plans[ctx.params.id];
  const u = db().users[String((await ctx.body()).userId || '')];
  if (!p || !u) throw new HttpError(404, '套餐或用户不存在');
  applyPlan(u, p);
  store.audit(ctx.user, '为用户开通套餐', `${u.username} ← ${p.name}`, ctx.ip);
  core.bumpRev();
  return { ok: true };
});
route('GET', '/api/admin/codes', 'admin', () => ({
  codes: Object.values(db().codes).sort((a, b) => b.createdAt - a.createdAt).slice(0, 2000).map(c => ({
    ...c, planName: db().plans[c.planId]?.name || '已删除', usedName: c.usedBy ? db().users[c.usedBy]?.username || '已删除' : '',
  })),
}));
route('POST', '/api/admin/codes', 'admin', async ctx => {
  const b = await ctx.body();
  const p = db().plans[String(b.planId || '')];
  if (!p) throw new HttpError(400, '请选择套餐');
  const count = U.int(b.count, { name: '数量', min: 1, max: 500, def: 1 });
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const made = [];
  for (let i = 0; i < count; i++) {
    let code;
    do {
      code = 'DK-' + Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('')).join('-');
    } while (db().codes[code]);
    db().codes[code] = { code, planId: p.id, usedBy: '', usedAt: 0, createdAt: Date.now() };
    made.push(code);
  }
  store.audit(ctx.user, '生成兑换码', `${p.name} × ${count}`, ctx.ip);
  return { codes: made };
});
route('DELETE', '/api/admin/codes/:code', 'admin', ctx => {
  const c = decodeURIComponent(ctx.params.code);
  if (!db().codes[c]) throw new HttpError(404, '兑换码不存在');
  delete db().codes[c]; store.save();
  return { ok: true };
});

/* ---------- 管理：设置与审计 ---------- */
route('GET', '/api/admin/settings', 'admin', () => ({ settings: db().settings, agentSha256: core.agentSha() }));
route('PUT', '/api/admin/settings', 'admin', async ctx => {
  const b = await ctx.body();
  const s = db().settings;
  s.siteName = U.str(b.siteName, { name: '站点名称', min: 1, max: 40 });
  s.publicProbe = U.bool(b.publicProbe);
  s.autoUpdateAgents = U.bool(b.autoUpdateAgents);
  s.defaultPortMin = U.int(b.defaultPortMin, { name: '默认端口下限', min: 1, max: 65535, def: 10000 });
  s.defaultPortMax = U.int(b.defaultPortMax, { name: '默认端口上限', min: 1, max: 65535, def: 60000 });
  if (s.defaultPortMin > s.defaultPortMax) throw new HttpError(400, '端口下限不能大于上限');
  const nodeSort = String(b.probeNodeSort || b.probeSort || s.probeNodeSort || s.probeSort || 'default');
  if (!core.PROBE_SORTS.includes(nodeSort)) throw new HttpError(400, '不支持的节点排序方式');
  s.probeNodeSort = nodeSort;
  s.probeSort = nodeSort; // 兼容旧字段
  const groupSort = String(b.probeGroupSort || s.probeGroupSort || 'default');
  if (!core.PROBE_GROUP_SORTS.includes(groupSort)) throw new HttpError(400, '不支持的设备组排序方式');
  s.probeGroupSort = groupSort;
  core.bumpRev();
  store.audit(ctx.user, '修改站点设置', '', ctx.ip);
  return { settings: s };
});
route('GET', '/api/admin/audit', 'admin', () => ({ audit: db().audit.slice(0, 500) }));
route('GET', '/api/admin/sessions', 'admin', () => ({
  sessions: Object.values(db().sessions).map(s => ({ username: db().users[s.uid]?.username || '', ip: s.ip, ua: s.ua, created: s.created, seen: s.seen })).sort((a, b) => b.seen - a.seen),
}));

/* ---------- 节点同步 ---------- */
route('POST', '/api/agent/sync', 'agent', ctx => core.agentSync(ctx.req, ctx.res));

/* ---------- 网页终端 ---------- */
const term = require('./term');
const termSize = b => ({
  cols: Math.round(U.num(b.cols, { name: '列数', min: 10, max: 500, def: 120 })),
  rows: Math.round(U.num(b.rows, { name: '行数', min: 4, max: 200, def: 32 })),
});
route('POST', '/api/admin/nodes/:id/terminal', 'admin', async ctx => {
  const n = db().nodes[ctx.params.id];
  if (!n) throw new HttpError(404, '节点不存在');
  if (!core.isOnline(n.id)) throw new HttpError(409, '节点离线，无法打开终端');
  const { cols, rows } = termSize(await ctx.body());
  const s = term.create(ctx.user, n, cols, rows);
  store.audit(ctx.user, '打开网页终端', n.name, ctx.ip);
  const L = core.live.get(n.id);
  return { sid: s.sid, name: n.name, ip: L?.ip4 || n.publicIp || '' };
});
route('GET', '/api/admin/term/:sid/stream', 'admin', ctx => { term.openStream(term.get(ctx.params.sid, ctx.user), ctx.req, ctx.res); return undefined; });
route('POST', '/api/admin/term/:sid/in', 'admin', async ctx => { const b = await ctx.body(); term.input(term.get(ctx.params.sid, ctx.user), b.d); return { ok: true }; });
route('POST', '/api/admin/term/:sid/resize', 'admin', async ctx => { const { cols, rows } = termSize(await ctx.body()); term.resize(term.get(ctx.params.sid, ctx.user), cols, rows); return { ok: true }; });
route('DELETE', '/api/admin/term/:sid', 'admin', ctx => { term.close(term.get(ctx.params.sid, ctx.user), '已在网页上关闭'); return { ok: true }; });
// 节点端（root 终端组件）：用设备组令牌 + 节点 ID 认证
route('GET', '/api/agent/term/poll', 'agent', ctx => term.agentPoll(core.agentAuth(ctx.req).nodeId, ctx.res));
route('GET', '/api/agent/term/:sid/in', 'agent', ctx => term.agentIn(term.agentSession(core.agentAuth(ctx.req).nodeId, ctx.params.sid), ctx.res));
route('POST', '/api/agent/term/:sid/out', 'agent', async ctx => {
  const { nodeId } = core.agentAuth(ctx.req);
  const s = term.agentSession(nodeId, ctx.params.sid);
  return term.agentOut(s, await U.readJson(ctx.req, 2 * 1024 * 1024));
});

/* =================================================================== */
async function handle(req, res, url) {
  const ip = sec.clientIp(req);
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = url.pathname.match(r.re);
    if (!m) continue;
    const ctx = { req, res, ip, query: url.searchParams, params: m.groups || {}, user: null, session: null };
    let bodyP = null;
    ctx.body = () => (bodyP ||= U.readJson(req));
    if (r.auth !== 'agent') {
      sec.checkCsrf(req);
      const s = sec.getSession(req);
      if (s) { ctx.session = s; ctx.user = s.user; }
      if (r.auth !== 'public' && !ctx.user) throw new HttpError(401, '请先登录');
      if (r.auth === 'admin') needAdmin(ctx);
      // 网页终端的按键请求很频繁，不计入通用频率限制（仍需管理员登录），也不触发写盘
      const isTerm = url.pathname.startsWith('/api/admin/term/');
      if (!isTerm && sec.apiLimiter.hit(ctx.user ? 'u' + ctx.user.id : 'ip' + ip)) throw new HttpError(429, '请求过于频繁');
      if (!isTerm && ctx.user && req.method !== 'GET') store.save();
    }
    return r.fn(ctx);
  }
  throw new HttpError(404, '接口不存在');
}

module.exports = { handle, applyPlan, nodeOnline24, nodePeaks };
