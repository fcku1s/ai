'use strict';
// 总览统计测试：同地区补机合并、掉线当前格变红、日常高峰计算
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dash-test-'));
process.env.DATA_DIR = TMP;

const store = require('../panel/lib/store');
store.load();
const core = require('../panel/lib/nodes');
const api = require('../panel/lib/api');

let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✔ ' : '  ✘ ') + msg); if (!cond) failed++; };

const db = store.db;
db.deviceGroups = {
  g1: { id: 'g1', name: 'Overseas', type: 'exit' },
  g2: { id: 'g2', name: 'Entry', type: 'entry' },
};
db.nodes = {};

const now = Date.now();
const slotMs = 30 * 60e3;
const end = Math.ceil(now / slotMs) * slotMs;
const start = end - 48 * slotMs;

const nodes = [
  { id: 'sg-old', name: 'SG Old', region: 'Singapore', regionCode: 'SG', groupId: 'g1' },
  { id: 'sg-new', name: 'SG New', region: 'Singapore', regionCode: 'SG', groupId: 'g1' },
  { id: 'jp-1', name: 'JP One', region: 'Japan', regionCode: 'JP', groupId: 'g1' },
  { id: 'sg-other', name: 'SG Entry', region: 'Singapore', regionCode: 'SG', groupId: 'g2' },
];

const online = new Set(['sg-new', 'jp-1']);
const mins = new Map();
const live = new Map();
core.isOnline = id => online.has(id);
core.nodeMinutes = id => mins.get(id) || [];
core.live.clear();

// 旧新加坡节点：前 10 个时段离线，中间 10 个时段在线，之后离线（被补机）
mins.set('sg-old', Array.from({ length: 48 }, (_, i) => ({
  t: start + i * slotMs + 60e3,
  on: i >= 10 && i < 20 ? 1 : 0,
  up: 0, down: 0,
})));
// 新新加坡节点：从第 20 个时段开始在线
mins.set('sg-new', Array.from({ length: 48 }, (_, i) => ({
  t: start + i * slotMs + 60e3,
  on: i >= 20 ? 1 : 0,
  up: 0, down: 0,
})));
// 日本节点：全部在线
mins.set('jp-1', Array.from({ length: 48 }, (_, i) => ({
  t: start + i * slotMs + 60e3, on: 1, up: 0, down: 0,
})));
mins.set('sg-other', []);

console.log('\n[24 小时在线：按设备组汇总，离线服务器计入波纹]');
const rows = api.nodeOnline24(nodes);
const g1Row = rows.find(r => r.groupId === 'g1');
const g2Row = rows.find(r => r.groupId === 'g2');
ok(!!g1Row && !!g2Row, '按设备组汇总成行');
ok(rows.length === 2, '同组服务器合并为一行，离线的服务器不另外占一行');
ok(g1Row.nodes.length === 3 && g1Row.nodes.some(n => n.id === 'sg-old') && g1Row.nodes.some(n => n.id === 'sg-new') && g1Row.nodes.some(n => n.id === 'jp-1'), '合并行保留组内全部节点信息（含离线节点）');
ok(g1Row.name === 'Overseas' && g2Row.name === 'Entry', '行名称使用设备组名称');
ok(g1Row.online === true, '组内只要有一台在线，整行视为在线');
ok(g1Row.buckets[15] === 0.67, '组内 2/3 在线时波形按在线比例显示部分在线（橙色）');
ok(g1Row.buckets[47] === 0.67, '当前离线节点也计入当前格（2/3 = 67%）');
ok(g1Row.buckets[0] === 0.33, '历史在线比例包含离线服务器');
ok(g2Row.buckets[47] === 0, '整组离线时当前格显示 0（红色）');

console.log('\n[掉线与全部离线]');
online.delete('sg-new');
const rowsOff = api.nodeOnline24(nodes);
const g1Off = rowsOff.find(r => r.groupId === 'g1');
ok(g1Off.buckets[47] === 0.33, '部分服务器离线时当前格按在线比例显示（1/3 = 33%）');
ok(g1Off.online === true, '仍有服务器在线时整行视为在线');
online.delete('jp-1');
const rowsAllOff = api.nodeOnline24(nodes);
const g1All = rowsAllOff.find(r => r.groupId === 'g1');
ok(g1All.online === false, '组内全部离线时整行离线');
ok(g1All.buckets[47] === 0, '全部掉线时当前格立即为 0（前端显示红色）');
ok(g1All.buckets[0] === 0.33, '历史时段仍按各节点历史在线比例计算，不因当前全部离线而清空');
ok(g2Row.buckets[0] === -1, '从未有过数据的时段保持 -1（无数据）');
online.add('sg-new'); online.add('jp-1');

console.log('\n[日常高峰期]');
const peakBase = Math.floor(now / 60e3) * 60e3 - 180 * 60e3;
const peakMins = [];
for (let i = 0; i < 180; i++) {
  const high = i >= 60 && i < 120;
  peakMins.push({ t: peakBase + i * 60e3, on: 1, up: high ? 100e6 : 20e6, down: high ? 300e6 : 40e6 });
}
mins.set('jp-1', peakMins);
const peaks = api.nodePeaks(nodes);
const jpPeak = peaks.find(p => p.id === 'jp-1');
ok(!!jpPeak && !!jpPeak.peak, '有流量的节点计算出高峰时段');
ok(jpPeak.peak.speedBps === 400e6, '高峰网速取最高一分钟的总速率');
ok(Math.round((jpPeak.peak.end - jpPeak.peak.start) / 60e3) === 60, '高峰持续时间覆盖整段高位时段');
ok(jpPeak.peak.start === peakBase + 60 * 60e3 && jpPeak.peak.end === peakBase + 120 * 60e3, '高峰起止时间正确');
const sgPeak = peaks.find(p => p.id === 'sg-new');
ok(sgPeak && sgPeak.peak === null, '无流量节点返回空高峰');
ok(jpPeak.avg && jpPeak.avg.samples === 180, '24 小时平均速度按样本数计算');
ok(Math.abs(jpPeak.avg.speedBps - (60 * 400e6 + 120 * 60e6) / 180) < 1, '24 小时平均速度包含高峰与平峰');
ok(jpPeak.avg.onlineRatio === 1 && Math.abs(jpPeak.peak.share - 60 / 180) < 1e-9, '平均在线率与高峰占比正确');

console.log('\n[状态行排序：红 → 橙 → 绿]');
const sortNodes = [
  { id: 'r1', name: 'R', region: 'R', regionCode: 'R', groupId: 'g-r' },
  { id: 'o1', name: 'O', region: 'O', regionCode: 'O', groupId: 'g-o' },
  { id: 'g1n', name: 'G', region: 'G', regionCode: 'G', groupId: 'g-g' },
];
online.clear(); online.add('o1'); online.add('g1n');
mins.set('r1', [{ t: start + 10 * slotMs + 60e3, on: 0 }]);
mins.set('o1', [{ t: start + 10 * slotMs + 60e3, on: 0.5 }]);
mins.set('g1n', [{ t: start + 10 * slotMs + 60e3, on: 1 }]);
const sorted = api.nodeOnline24(sortNodes);
ok(sorted.map(r => r.id).join(',') === 'g-r,g-o,g-g', '离线红行在前、部分在线橙行居中、全在线绿行在后');

console.log('\n[探针顺序：管理员手动调整设备组与节点顺序]');
for (const n of nodes) db.nodes[n.id] = { ...n, createdAt: now };
online.clear(); online.add('jp-1'); online.add('sg-new');
core.live.clear();
core.live.set('jp-1', { m: { up: 10, down: 20, txTotal: 100, rxTotal: 200 }, mins: [], hist: [], lastSeen: now });
core.live.set('sg-new', { m: { up: 100, down: 50, txTotal: 10, rxTotal: 20 }, mins: [], hist: [], lastSeen: now });
const setOrder = (groups, nodesOrder) => { db.settings.probeGroupOrder = groups; db.settings.probeNodeOrder = nodesOrder; };
const groupOrder = ps => [...new Set(ps.nodes.map(n => n.groupId))].join(',');
const namesIn = (ps, gid) => ps.nodes.filter(n => n.groupId === gid).map(n => n.name).join(',');

setOrder([], []);
let ps = core.probeSnapshot('admin', false);
ok(groupOrder(ps) === 'g2,g1', '未手动排序时设备组按名称排序（Entry 在 Overseas 前）');
ok(namesIn(ps, 'g1') === 'JP One,SG New,SG Old', '未手动排序时组内节点按名称 A → Z 排序');

setOrder(['g1', 'g2'], ['sg-old', 'jp-1', 'sg-new', 'sg-other']);
ps = core.probeSnapshot('admin', false);
ok(groupOrder(ps) === 'g1,g2', '设备组按管理员保存的顺序排列');
ok(namesIn(ps, 'g1') === 'SG Old,JP One,SG New', '组内节点按管理员保存的顺序排列');

setOrder(['g2', 'g1'], ['sg-new', 'jp-1', 'sg-old']);
ps = core.probeSnapshot('admin', false);
ok(groupOrder(ps) === 'g2,g1', '设备组顺序可任意互换');
ok(namesIn(ps, 'g1') === 'SG New,JP One,SG Old', '节点顺序可任意调整');

setOrder(['g2'], ['sg-new']);
ps = core.probeSnapshot('admin', false);
ok(groupOrder(ps) === 'g2,g1', '不在顺序表里的新设备组追加到末尾');
ok(namesIn(ps, 'g1') === 'SG New,JP One,SG Old', '不在顺序表里的新节点追加到末尾并按名称排序');

// 旧自动排序字段不再影响手动顺序
db.settings.probeGroupSort = 'online';
db.settings.probeNodeSort = 'speed';
db.settings.probeSort = 'speed';
ps = core.probeSnapshot('admin', false);
ok(groupOrder(ps) === 'g2,g1' && namesIn(ps, 'g1') === 'SG New,JP One,SG Old', '旧自动排序设置不会覆盖手动顺序');
setOrder([], []);

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
process.exit(failed ? 1 : 0);
