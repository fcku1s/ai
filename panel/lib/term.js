'use strict';
// 网页终端：浏览器 ⇄ 面板 ⇄ 节点
// 节点上的终端组件（root）主动连接面板领取会话，面板不保存任何 SSH 密码 / 密钥，节点也不用开放 22 端口。
// 只有管理员能打开；每次打开都写入操作日志。关闭网页后 shell 自动结束。
const crypto = require('node:crypto');
const { HttpError } = require('./util');

const SESS = new Map();          // sid -> 会话
const pollers = new Map();       // nodeId -> Set(唤醒函数)，节点领取新会话的长轮询
const POLL_MS = 25e3;            // 长轮询最长等待（必须小于 server.requestTimeout）
const START_MS = 20e3;           // 节点多久没接手就判定失败
const NO_VIEWER_MS = 60e3;       // 网页关闭多久后结束 shell
const AGENT_SILENT_MS = 70e3;    // 节点多久没消息判定断开
const MAX_BACKLOG = 512 * 1024;  // 断线重连时补发的输出
const MAX_PER_USER = 8;

const b64 = s => Buffer.from(s).toString('base64');

function create(user, node, cols, rows) {
  const mine = [...SESS.values()].filter(s => s.userId === user.id && !s.closed).length;
  if (mine >= MAX_PER_USER) throw new HttpError(429, `最多同时打开 ${MAX_PER_USER} 个终端`);
  const sid = crypto.randomBytes(16).toString('hex');
  const s = {
    sid, nodeId: node.id, userId: user.id, createdAt: Date.now(), cols, rows,
    state: 'pending', closed: false, exitMsg: '',
    backlog: [], backlogLen: 0, viewers: new Set(), lastViewer: Date.now(),
    inQ: [], resize: null, agentWait: null, lastAgent: 0,
  };
  SESS.set(sid, s);
  for (const wake of pollers.get(node.id) || []) wake();
  return s;
}

function get(sid, user) {
  const s = SESS.get(String(sid));
  if (!s || s.userId !== user.id) throw new HttpError(404, '终端会话不存在或已结束');
  return s;
}

function send(s, event, data) {
  for (const res of s.viewers) { try { res.write(`event: ${event}\ndata: ${data}\n\n`); } catch {} }
}

function close(s, msg) {
  if (s.closed) return;
  s.closed = true;
  s.exitMsg = msg || '会话已结束';
  send(s, 'exit', JSON.stringify({ msg: s.exitMsg }));
  if (s.agentWait) s.agentWait();
  setTimeout(() => SESS.delete(s.sid), 60e3).unref();
}

/* ---------- 浏览器端 ---------- */
function openStream(s, req, res) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', connection: 'keep-alive' });
  res.write('retry: 2000\n\n');
  res.write(`event: state\ndata: ${JSON.stringify({ state: s.state })}\n\n`);
  for (const chunk of s.backlog) res.write(`event: o\ndata: ${chunk.toString('base64')}\n\n`);
  if (s.closed) res.write(`event: exit\ndata: ${JSON.stringify({ msg: s.exitMsg })}\n\n`);
  s.viewers.add(res);
  s.lastViewer = Date.now();
  const ka = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 20e3);
  res.on('close', () => { clearInterval(ka); s.viewers.delete(res); s.lastViewer = Date.now(); });
}

function input(s, data) {
  if (s.closed) throw new HttpError(410, '会话已结束');
  const buf = Buffer.from(String(data || ''), 'utf8');
  if (buf.length > 64 * 1024) throw new HttpError(413, '输入过长');
  if (buf.length) s.inQ.push(buf);
  if (s.agentWait) s.agentWait();
}

function resize(s, cols, rows) {
  s.cols = cols; s.rows = rows;
  s.resize = { cols, rows };
  if (s.agentWait) s.agentWait();
}

/* ---------- 节点端 ---------- */
// 节点长轮询领取属于自己的新会话
function agentPoll(nodeId, res) {
  const take = () => {
    const list = [];
    for (const s of SESS.values()) {
      if (s.nodeId !== nodeId || s.closed || s.state !== 'pending') continue;
      s.state = 'starting';
      list.push({ sid: s.sid, cols: s.cols, rows: s.rows });
    }
    return list;
  };
  const now = take();
  if (now.length) return { sessions: now };
  return new Promise(resolve => {
    let set = pollers.get(nodeId);
    if (!set) pollers.set(nodeId, set = new Set());
    let done = false;
    const fin = () => {
      if (done) return;
      done = true; clearTimeout(t); set.delete(fin);
      if (!set.size) pollers.delete(nodeId);
      resolve({ sessions: take() });
    };
    const t = setTimeout(fin, POLL_MS);
    set.add(fin);
    res.on('close', fin);
  });
}

function agentSession(nodeId, sid) {
  const s = SESS.get(String(sid));
  if (!s || s.nodeId !== nodeId) throw new HttpError(404, '会话不存在');
  return s;
}

// 节点长轮询取键盘输入 / 窗口大小 / 关闭指令
function agentIn(s, res) {
  s.lastAgent = Date.now();
  const take = () => {
    if (s.closed) return { close: true };
    const out = {};
    if (s.inQ.length) out.d = Buffer.concat(s.inQ.splice(0)).toString('base64');
    if (s.resize) { out.resize = s.resize; s.resize = null; }
    return out;
  };
  if (s.closed || s.inQ.length || s.resize) return take();
  if (s.agentWait) s.agentWait(); // 同一会话只保留一个等待中的请求
  return new Promise(resolve => {
    let done = false;
    const fin = () => {
      if (done) return;
      done = true; clearTimeout(t);
      if (s.agentWait === fin) s.agentWait = null;
      s.lastAgent = Date.now();
      resolve(take());
    };
    const t = setTimeout(fin, POLL_MS);
    s.agentWait = fin;
    res.on('close', fin);
  });
}

// 节点上报 shell 输出
function agentOut(s, b) {
  s.lastAgent = Date.now();
  if (s.state !== 'open') { s.state = 'open'; send(s, 'state', JSON.stringify({ state: 'open' })); }
  if (typeof b.d === 'string' && b.d) {
    const chunk = Buffer.from(b.d, 'base64');
    if (chunk.length) {
      s.backlog.push(chunk); s.backlogLen += chunk.length;
      while (s.backlogLen > MAX_BACKLOG && s.backlog.length > 1) s.backlogLen -= s.backlog.shift().length;
      send(s, 'o', chunk.toString('base64'));
    }
  }
  if (b.exit) close(s, typeof b.msg === 'string' && b.msg ? b.msg.slice(0, 200) : '会话已结束');
  return { ok: true, closed: s.closed };
}

// 定时清理：节点没接手、节点断开、网页已关闭
setInterval(() => {
  const t = Date.now();
  for (const s of SESS.values()) {
    if (s.closed) continue;
    if (s.state !== 'open' && t - s.createdAt > START_MS) close(s, '节点没有响应。请确认节点在线，并且已用最新安装命令重新安装（包含终端组件）');
    else if (s.state === 'open' && t - s.lastAgent > AGENT_SILENT_MS) close(s, '与节点的连接已断开');
    else if (!s.viewers.size && t - s.lastViewer > NO_VIEWER_MS) close(s, '网页已关闭');
  }
}, 5e3).unref();

module.exports = { create, get, openStream, input, resize, close, agentPoll, agentSession, agentIn, agentOut, b64 };
