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

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
process.exit(failed ? 1 : 0);
