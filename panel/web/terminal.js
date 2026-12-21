'use strict';
/* DanKe 中转面板 · 网页终端（地址：/terminal.html#节点ID） */
(() => {
  const nodeId = decodeURIComponent(location.hash.slice(1).split('#')[0] || '');
  const st = document.getElementById('st');
  const status = (text, cls = '') => { st.textContent = text; st.className = cls; };

  const term = new Terminal({
    cursorBlink: true, scrollback: 5000, allowProposedApi: false,
    fontFamily: 'Consolas, "Cascadia Mono", "DejaVu Sans Mono", Menlo, monospace', fontSize: 14,
    theme: { background: '#000000', foreground: '#cccccc', cursor: '#cccccc' },
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(document.getElementById('t'));
  fit.fit();
  term.focus();

  async function api(path, method = 'GET', body, extra = {}) {
    const opt = { method, headers: { 'x-dk': '1' }, credentials: 'same-origin', ...extra };
    if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
    const r = await fetch(path, opt);
    let j = null;
    try { j = await r.json(); } catch {}
    if (!r.ok) throw new Error(j?.error || '请求失败（HTTP ' + r.status + '）');
    return j;
  }

  const b64ToBytes = s => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

  let sid = '', ended = false, es = null;

  function finish(msg) {
    if (ended) return;
    ended = true;
    if (es) { es.close(); es = null; }
    term.write(`\r\n\x1b[33m[${msg}] 按回车键重新连接\x1b[0m\r\n`);
    status(msg, 'bad');
  }

  // 键盘输入：按顺序发送，连续按键合并成一次请求
  let inBuf = '', inBusy = false;
  async function pump() {
    if (inBusy || !inBuf || !sid || ended) return;
    inBusy = true;
    const d = inBuf; inBuf = '';
    try { await api(`/api/admin/term/${sid}/in`, 'POST', { d }); }
    catch (e) { finish(e.message); }
    finally { inBusy = false; if (inBuf) pump(); }
  }
  term.onData(d => {
    if (ended) { if (d === '\r') location.reload(); return; }
    inBuf += d;
    pump();
  });

  let rzTimer = null;
  term.onResize(({ cols, rows }) => {
    if (!sid || ended) return;
    clearTimeout(rzTimer);
    rzTimer = setTimeout(() => api(`/api/admin/term/${sid}/resize`, 'POST', { cols, rows }).catch(() => {}), 150);
  });
  window.addEventListener('resize', () => { try { fit.fit(); } catch {} });

  // 手机上的快捷键
  const KEYS = { esc: '\x1b', tab: '\t', ctrlc: '\x03', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D' };
  document.getElementById('keys').addEventListener('click', e => {
    const k = e.target.closest('[data-k]')?.dataset.k;
    if (!k || ended) return;
    inBuf += KEYS[k]; pump(); term.focus();
  });

  // 关闭网页时结束会话
  window.addEventListener('pagehide', () => {
    if (sid && !ended) fetch(`/api/admin/term/${sid}`, { method: 'DELETE', headers: { 'x-dk': '1' }, credentials: 'same-origin', keepalive: true }).catch(() => {});
  });

  async function connect() {
    if (!/^[a-f0-9]{16,64}$/.test(nodeId)) { finish('地址缺少节点 ID，请从面板的探针页面点击「终端」按钮打开'); return; }
    let r;
    try { r = await api(`/api/admin/nodes/${encodeURIComponent(nodeId)}/terminal`, 'POST', { cols: term.cols, rows: term.rows }); }
    catch (e) { finish(e.message === '请先登录' ? '请先在本浏览器登录面板（管理员）' : e.message); return; }
    sid = r.sid;
    document.title = `${r.name || '节点'}${r.ip ? ' · ' + r.ip : ''} - 终端`;
    status(`正在连接 ${r.name || ''}…`);
    es = new EventSource(`/api/admin/term/${sid}/stream`);
    // 每次（重新）连上，面板都会先发 state，再补发最近的输出；重连时先清屏，避免内容重复
    let seen = false;
    es.addEventListener('state', ev => {
      if (seen) term.reset();
      seen = true;
      try { if (JSON.parse(ev.data).state === 'open') status('已连接', 'ok'); } catch {}
    });
    es.addEventListener('o', ev => { status('已连接', 'ok'); term.write(b64ToBytes(ev.data)); });
    es.addEventListener('exit', ev => { let msg = '会话已结束'; try { msg = JSON.parse(ev.data).msg || msg; } catch {} finish(msg); });
    es.onerror = () => { if (!ended) status('连接中断，正在重连…', 'bad'); };
  }
  connect();
})();
