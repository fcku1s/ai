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

console.log('\n[24 小时在线：同地区补机合并，掉线变红、补机后继续绿]');
const rows = api.nodeOnline24(nodes);
const sg = rows.find(r => r.groupId === 'g1' && r.regionCode === 'SG');
const jp = rows.find(r => r.groupId === 'g1' && r.regionCode === 'JP');
const sgOther = rows.find(r => r.groupId === 'g2' && r.regionCode === 'SG');
ok(!!sg && !!jp && !!sgOther, '按设备组 + 地区分组，保留国旗地区信息');
ok(rows.filter(r => r.groupId === 'g1' && r.regionCode === 'SG').length === 1, '同组同地区两个新加坡节点合并成 1 行');
ok(sg.nodes.length === 2 && sg.nodes.some(n => n.id === 'sg-old') && sg.nodes.some(n => n.id === 'sg-new'), '合并行保留两个节点的当前信息');
ok(sg.online === true, '同地区只要有一台在线，整行视为在线');
ok(sg.buckets[15] === 1, '旧节点在线时段显示绿色（不被离线的新节点拖黄）');
ok(sg.buckets[25] === 1, '补机成功后新节点在线时段继续显示绿色');
ok(sg.buckets[47] === 1, '当前时段有节点在线显示绿色');
ok(sg.regionCode === 'SG', '行保留地区代码用于显示国旗');
ok(sgOther.buckets[47] === 0, '不同设备组不合并，当前离线显示 0（红色）');
ok(jp.buckets[47] === 1 && jp.buckets[0] === 1, '正常在线节点保持在线');

// 掉线空窗期：旧节点先离线，新节点稍后才补上 → 空窗红色，补上后恢复绿色
const gapNodes = [
  { id: 'gap-old', name: 'Gap Old', region: 'Gap', regionCode: 'GP', groupId: 'g1' },
  { id: 'gap-new', name: 'Gap New', region: 'Gap', regionCode: 'GP', groupId: 'g1' },
];
mins.set('gap-old', Array.from({ length: 48 }, (_, i) => ({ t: start + i * slotMs + 60e3, on: i < 10 ? 1 : 0 })));
mins.set('gap-new', Array.from({ length: 48 }, (_, i) => ({ t: start + i * slotMs + 60e3, on: i >= 12 ? 1 : 0 })));
const gapRow = api.nodeOnline24(gapNodes).find(r => r.regionCode === 'GP');
ok(gapRow.buckets[9] === 1, '掉线前显示绿色');
ok(gapRow.buckets[10] === 0 && gapRow.buckets[11] === 0, '机器掉线且尚未补上时显示红色');
ok(gapRow.buckets[12] === 1, '补机上线后继续显示绿色');

// 同一 30 分钟格内旧机掉线、新机稍后上线：掉线时间不能被新机在线记录覆盖
const ovNodes = [
  { id: 'ov-old', name: 'OV Old', region: 'OV', regionCode: 'OV', groupId: 'g1' },
  { id: 'ov-new', name: 'OV New', region: 'OV', regionCode: 'OV', groupId: 'g1' },
];
mins.set('ov-old', Array.from({ length: 1440 }, (_, m) => ({ t: start + m * 60e3, on: m < 310 ? 1 : 0 })));
mins.set('ov-new', Array.from({ length: 1440 - 320 }, (_, k) => ({ t: start + (320 + k) * 60e3, on: 1 })));
const ovRow = api.nodeOnline24(ovNodes).find(r => r.regionCode === 'OV');
ok(ovRow.buckets[9] === 1, '重叠场景：掉线前为绿色');
ok(ovRow.buckets[10] === 0.67, '重叠场景：旧机中段掉线、新机靠后上线时按分钟合并，不被在线新机覆盖');
ok(ovRow.buckets[10] < 0.99, '重叠场景：含掉线时间的格子不会显示全绿');
ok(ovRow.buckets[11] === 1, '重叠场景：补机上线后恢复绿色');

console.log('\n[掉线显示红色]');
online.delete('sg-new');
const rowsOff = api.nodeOnline24(nodes);
const sgOff = rowsOff.find(r => r.groupId === 'g1' && r.regionCode === 'SG');
ok(sgOff.online === false, '同地区全部离线时整行离线');
ok(sgOff.buckets[47] === 0, '当前掉线时最后一格立即为 0（前端显示红色）');
ok(sgOff.buckets[0] === 0, '历史离线时段为 0（前端显示红色）');
ok(sgOther.buckets[0] === -1, '从未有过数据的时段保持 -1（无数据）');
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
ok(sorted.map(r => r.groupId).join(',') === 'g-r,g-o,g-g', '离线红行在前、部分在线橙行居中、全在线绿行在后');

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
