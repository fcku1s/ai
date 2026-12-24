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

console.log('\n[24 小时在线：同地区补机合并]');
const rows = api.nodeOnline24(nodes);
const sg = rows.find(r => r.groupId === 'g1' && r.regionCode === 'SG');
const jp = rows.find(r => r.groupId === 'g1' && r.regionCode === 'JP');
const sgOther = rows.find(r => r.groupId === 'g2' && r.regionCode === 'SG');
ok(!!sg && !!jp && !!sgOther, '按设备组 + 地区分组');
ok(rows.filter(r => r.groupId === 'g1' && r.regionCode === 'SG').length === 1, '同组同地区两个新加坡节点合并成 1 行');
ok(sg.nodes.length === 2 && sg.nodes.some(n => n.id === 'sg-old') && sg.nodes.some(n => n.id === 'sg-new'), '合并行保留两个节点的当前信息');
ok(sg.online === true, '同地区只要有一台在线，整行视为在线');
ok(sg.buckets[15] === 1, '补机重叠时段取最高在线率（旧离线 + 新在线 = 在线）');
ok(sg.buckets[25] === 1, '补机成功后新节点在线时段显示在线');
ok(sg.buckets[47] === 1, '当前时段在线显示 1');
ok(sgOther.buckets[47] === 0, '不同设备组不合并，当前离线显示 0（红色）');
ok(jp.buckets[47] === 1 && jp.buckets[0] === 1, '正常在线节点保持在线');

console.log('\n[掉线显示红色]');
online.delete('sg-new');
const rowsOff = api.nodeOnline24(nodes);
const sgOff = rowsOff.find(r => r.groupId === 'g1' && r.regionCode === 'SG');
ok(sgOff.online === false, '同地区全部离线时整行离线');
ok(sgOff.buckets[47] === 0, '当前掉线时最后一格立即为 0（前端显示红色）');
ok(sgOff.buckets[0] === 0, '历史离线时段为 0（前端显示红色）');
ok(sgOther.buckets[0] === -1, '从未有过数据的时段保持 -1（无数据）');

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
  { id: 'r1', name: 'R', region: 'R', regionCode: 'R', groupId: 'g1' },
  { id: 'o1', name: 'O', region: 'O', regionCode: 'O', groupId: 'g1' },
  { id: 'g1n', name: 'G', region: 'G', regionCode: 'G', groupId: 'g1' },
];
online.clear(); online.add('o1'); online.add('g1n');
mins.set('r1', [{ t: start + 10 * slotMs + 60e3, on: 0 }]);
mins.set('o1', [{ t: start + 10 * slotMs + 60e3, on: 0.5 }]);
mins.set('g1n', [{ t: start + 10 * slotMs + 60e3, on: 1 }]);
const sorted = api.nodeOnline24(sortNodes);
ok(sorted.map(r => r.regionCode).join('') === 'ROG', '离线红行在前、部分在线橙行居中、全在线绿行在后');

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
