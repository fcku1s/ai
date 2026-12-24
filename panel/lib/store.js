'use strict';
// 数据存储：单个 JSON 文件，原子写入（先写临时文件再重命名），权限 600
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

const DEFAULT_SETTINGS = {
  siteName: 'Danke',
  publicProbe: false,       // 未登录也可查看探针（不显示 IP）
  autoUpdateAgents: true,   // 面板升级后节点自动更新
  probeSort: 'default',     // 兼容旧字段：节点排序
  probeNodeSort: 'default', // 兼容旧字段：探针组内节点排序
  probeGroupSort: 'default',// 兼容旧字段：探针设备组排序
  probeGroupOrder: [],      // 探针设备组手动顺序（设备组 ID 数组）
  probeNodeOrder: [],       // 探针节点手动顺序（节点 ID 数组）
  defaultPortMin: 10000,  defaultPortMax: 60000,
};

function empty() {
  return {
    meta: { version: 1, createdAt: Date.now(), seq: {} },
    settings: { ...DEFAULT_SETTINGS },
    users: {}, userGroups: {}, deviceGroups: {}, nodes: {}, rules: {},
    plans: {}, codes: {}, sessions: {},
    stats: { daily: {} },
    audit: [],
  };
}

let db = null;
let dirty = false;
let timer = null;

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  try {
    db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    // 只有文件不存在才新建；文件损坏时直接报错，避免覆盖数据
    if (e.code !== 'ENOENT') throw new Error(`数据文件读取失败（${FILE}）：${e.message}`);
    db = empty();
    writeNow();
  }
  const base = empty();
  for (const k of Object.keys(base)) if (db[k] === undefined) db[k] = base[k];
  db.meta.seq = db.meta.seq || {};
  db.settings = { ...DEFAULT_SETTINGS, ...db.settings };
  if (db.settings.siteName === 'DanKe Relay') db.settings.siteName = 'Danke'; // 旧默认站名统一改为 Danke
  return db;
}

function writeNow() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
  dirty = false;
}

function save() {
  dirty = true;
  if (!timer) {
    timer = setTimeout(() => {
      timer = null;
      try { if (dirty) writeNow(); } catch (e) { console.error('保存数据失败：', e.message); }
    }, 1000);
  }
}

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (dirty) writeNow();
}

function nextId(kind) {
  db.meta.seq[kind] = (db.meta.seq[kind] || 0) + 1;
  return String(db.meta.seq[kind]);
}

function audit(user, action, detail, ip) {
  db.audit.unshift({ t: Date.now(), uid: user ? user.id : null, name: user ? user.username : '系统', action, detail: String(detail || '').slice(0, 300), ip: ip || '' });
  if (db.audit.length > 2000) db.audit.length = 2000;
  save();
}

module.exports = { load, save, flush, nextId, audit, get db() { return db; }, DATA_DIR };
