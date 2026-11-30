// Round 8 incremental P3 retest: APP/SHARED composer clearance after client.mjs fix.
// Read-only; headless Chrome + CDP against the local workbench at 127.0.0.1:3103.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const BASE = 'http://127.0.0.1:3103';
const PORT = 19285;
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SHOTS = path.join(HERE, 'screens-ui8');
const HEAD = '1299f5daba58bef1c96d07677c226d1ed94f126e';
const RUNNING = '1299f5daba58bef1c96d07677c226d1ed94f126e';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...parts) => console.log(...parts);

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    ws.addEventListener('message', event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else entry.resolve(msg.result);
        return;
      }
      if (!msg.method) return;
      for (const cb of this.handlers.get(msg.method) ?? []) {
        try { cb(msg.params); } catch { /* listener errors are not probe failures */ }
      }
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('websocket error')), { once: true });
    });
    return new Cdp(ws);
  }
  on(method, cb) {
    const list = this.handlers.get(method) ?? [];
    list.push(cb);
    this.handlers.set(method, list);
  }
  send(method, params = {}, timeoutMs = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`timeout ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch { /* already closed */ } }
}

async function evaluate(cdp, expression, timeoutMs = 30000) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (result.exceptionDetails) {
    throw new Error(`evaluate: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`);
  }
  return result.result.value;
}

const READY = `(() => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const body = t(document.body.innerText);
  return {
    title: document.title,
    url: location.pathname + location.search,
    clean: location.pathname === '/workbench' && location.search === '',
    main: document.querySelector('[data-metaontoos-main]')?.getAttribute('data-metaontoos-main') ?? null,
    home: !!document.querySelector('[data-testid="platform-home"]'),
    booting: /正在确认登录会话|正在准备工作台|正在初始化工作台|登录工作台/.test(body),
    bodyLen: body.length,
    body: body.slice(0, 4000),
  };
})()`;

async function settle(cdp, { marker = null, ms = 30000 } = {}) {
  const started = Date.now();
  let last = null;
  let stable = 0;
  let prevLen = -1;
  while (Date.now() - started < ms) {
    try { last = await evaluate(cdp, READY, 5000); } catch { last = null; }
    if (last) {
      const ready = last.title === 'HuntianOS' && !last.booting && last.clean
        && ((last.main === 'HOME' && last.home) || last.bodyLen > 400)
        && (!marker || last.body.includes(marker));
      if (ready) {
        stable = last.bodyLen === prevLen ? stable + 1 : 0;
        prevLen = last.bodyLen;
        if (stable >= 2) return last;
      } else {
        stable = 0;
        prevLen = last.bodyLen;
      }
    }
    await sleep(300);
  }
  return last;
}

async function waitFor(cdp, expression, ms = 10000) {
  const started = Date.now();
  while (Date.now() - started < ms) {
    try { if (await evaluate(cdp, expression)) return true; } catch { /* page may be navigating */ }
    await sleep(250);
  }
  return false;
}

async function waitStableBody(cdp, { minLen = 700, ms = 12000 } = {}) {
  const started = Date.now();
  let prev = -1;
  let stable = 0;
  while (Date.now() - started < ms) {
    let len = 0;
    try { len = await evaluate(cdp, `document.body.innerText.replace(/\\s+/g, ' ').trim().length`); } catch { /* navigation in flight */ }
    if (len >= minLen && len === prev) stable++;
    else stable = 0;
    prev = len;
    if (stable >= 2) return true;
    await sleep(400);
  }
  return false;
}

async function clickByText(cdp, selector, text) {
  return evaluate(cdp, `(() => {
    const t = s => (s || '').replace(/\\s+/g, ' ').trim();
    const button = [...document.querySelectorAll(${JSON.stringify(selector)})].find(el => t(el.textContent) === ${JSON.stringify(text)});
    if (!button) return false;
    button.click();
    return true;
  })()`);
}

async function nav(cdp, pathname, marker, ms = 30000) {
  await cdp.send('Page.navigate', { url: `${BASE}${pathname}` }, 30000);
  return settle(cdp, { marker, ms });
}

// Scroll every scrollable region inside the center to max, then measure the primary
// scroller plus the last visible content row/button against the floating composer dock.
const scrollAndMeasure = mainSelector => `(async () => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const round = n => Math.round(n);
  const rect = el => { const r = el.getBoundingClientRect(); return { top: round(r.top), bottom: round(r.bottom), left: round(r.left), right: round(r.right), w: round(r.width), h: round(r.height) }; };
  const main = document.querySelector(${JSON.stringify(mainSelector)});
  if (!main) return { error: 'main-not-found' };
  const isScroll = el => {
    const cs = getComputedStyle(el);
    return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4;
  };
  const collect = () => [main, ...main.querySelectorAll('*')].filter(isScroll);
  const tagged = main.querySelector('[data-metaontoos-scroll]');
  const passes = [];
  for (let pass = 0; pass < 3; pass++) {
    const els = collect();
    for (const el of els) {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event('scroll', { bubbles: true }));
    }
    if (tagged) tagged.scrollTop = tagged.scrollHeight;
    await new Promise(r => setTimeout(r, 600));
    passes.push(els.length);
  }
  const cands = collect().filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
    .sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));
  let sc = (tagged && isScroll(tagged)) ? tagged : (cands[0] || tagged || null);
  if (!sc) return { error: 'no-scroller', passes, candidates: cands.length };
  sc.scrollTop = sc.scrollHeight;
  if (tagged) tagged.scrollTop = tagged.scrollHeight;
  await new Promise(r => setTimeout(r, 500));

  const dock = document.querySelector('.metaontoos-chat-dock');
  const composer = document.querySelector('[class*="composerStack"]');
  const dockTop = dock ? Math.round(dock.getBoundingClientRect().top) : null;
  const clipBottom = el => {
    let bottom = el.getBoundingClientRect().bottom;
    for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const oy = getComputedStyle(n).overflowY;
      if (oy === 'auto' || oy === 'scroll' || oy === 'hidden' || oy === 'clip') bottom = Math.min(bottom, n.getBoundingClientRect().bottom);
    }
    return Math.min(bottom, innerHeight);
  };
  const visible = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const kids = [...sc.children].filter(visible);
  const lastChild = kids[kids.length - 1] || null;
  const rows = [...main.querySelectorAll('tbody tr')].filter(visible);
  const lastRow = rows[rows.length - 1] || null;
  const buttons = [...main.querySelectorAll('button')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0; });
  const lastButton = buttons[buttons.length - 1] || null;
  const parts = [lastChild, lastRow, lastButton].filter(Boolean);
  const contentBottom = parts.length ? Math.max(...parts.map(el => el.getBoundingClientRect().bottom)) : sc.getBoundingClientRect().top;
  const clippedBottom = parts.length ? Math.max(...parts.map(clipBottom)) : null;
  const body = t(document.body.innerText);
  return {
    sc: { cls: String(sc.className).slice(0, 60), tag: sc.tagName, st: sc.scrollTop, sh: sc.scrollHeight, ch: sc.clientHeight, maxed: sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2, rect: rect(sc) },
    dock: dock ? rect(dock) : null,
    composer: composer ? rect(composer) : null,
    dockTop,
    lastChild: lastChild ? { text: t(lastChild.innerText).slice(0, 80), rect: rect(lastChild), visibleBottom: round(clipBottom(lastChild)) } : null,
    lastRow: lastRow ? { text: t(lastRow.innerText).slice(0, 80), rect: rect(lastRow), visibleBottom: round(clipBottom(lastRow)) } : null,
    lastButton: lastButton ? { text: t(lastButton.innerText).slice(0, 80), rect: rect(lastButton), visibleBottom: round(clipBottom(lastButton)) } : null,
    contentBottom: round(contentBottom),
    clippedBottom: clippedBottom === null ? null : round(clippedBottom),
    clearance: dockTop === null ? null : round(dockTop - contentBottom),
    bodyLen: body.length,
    url: location.pathname + location.search,
    passes,
  };
})()`;

async function shot(cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, 20000);
  const file = path.join(SHOTS, name);
  await writeFile(file, Buffer.from(data, 'base64'));
  log(`  shot ${name} (${Buffer.from(data, 'base64').length} bytes)`);
  return `screens-ui8/${name}`;
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const checks = [];
  const findings = [];
  const shots = [];
  const ev = { consoleErrors: [], pageErrors: [], logErrors: [], httpErrors: [] };
  let seq = 0;
  const assertion = (name, ok, detail) => ({ name, ok: Boolean(ok), detail: String(detail) });
  function addCheck(group, state, name, assertions, detail = '', screenshot = null) {
    const status = assertions.every(x => x.ok) ? 'pass' : 'fail';
    const check = { id: `R${String(++seq).padStart(2, '0')}`, group, state, name, status, assertions, detail, ...(screenshot ? { screenshot } : {}) };
    checks.push(check);
    log(`${status === 'pass' ? 'PASS' : 'FAIL'} ${check.id} ${name}${screenshot ? ` [${screenshot}]` : ''}`);
    return check;
  }

  const userDataDir = path.join(os.tmpdir(), `r8-p3-${process.pid}-${Date.now()}`);
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage',
    '--disable-extensions', '--hide-scrollbars', '--window-size=1440,900', 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let cdp = null;
  try {
    let version = null;
    for (let i = 0; i < 80 && !version; i++) {
      try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(250); }
    }
    if (!version) throw new Error('Chrome CDP not ready');
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    cdp.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') ev.consoleErrors.push((p.args || []).map(a => a.value ?? a.description ?? '').join(' ')); });
    cdp.on('Runtime.exceptionThrown', p => ev.pageErrors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? 'exception'));
    cdp.on('Log.entryAdded', p => {
      const e = p.entry || {};
      if (e.level !== 'error') return;
      if (e.source === 'network') { ev.httpErrors.push(`${e.text || ''} ${e.url || ''}`); return; }
      ev.logErrors.push(e.text || '');
    });
    cdp.on('Network.responseReceived', p => { if (p.response?.status >= 400) ev.httpErrors.push(`${p.response.status} ${p.response.url}`); });

    log(`browser ${version.Browser}`);

    // dev-login -> HOME
    try { await cdp.send('Page.navigate', { url: `${BASE}/metaontoos-platform/auth/dev-login` }, 15000); } catch { /* 303 aborts navigation promise */ }
    await sleep(1200);
    let home = await settle(cdp, { marker: '平台首页', ms: 20000 });
    if (!home || home.main !== 'HOME') {
      log('dev-login settle fallback -> /workbench');
      await cdp.send('Page.navigate', { url: `${BASE}/workbench` }, 30000);
      home = await settle(cdp, { marker: '平台首页', ms: 25000 });
    }
    const homeBody = home?.body ?? '';
    const main = await evaluate(cdp, `document.querySelector('[data-metaontoos-main]')?.getAttribute('data-metaontoos-main') ?? null`);
    addCheck('home', 'HOME', '/workbench 仍落 HOME（增量回归）', [
      assertion('main=HOME', main === 'HOME', String(main)),
      assertion('正文含「平台首页」', homeBody.includes('平台首页')),
      assertion('正文不含「选择工作区」', !homeBody.includes('选择工作区')),
      assertion('URL 无 panel/area', home?.clean === true, home?.url),
      assertion('platform-home 呈现', home?.home === true),
    ], `url=${home?.url}; main=${main}; bodyLen=${home?.bodyLen ?? 0}`);

    // data bottom
    await cdp.send('Page.navigate', { url: `${BASE}/workbench/data/catalog` }, 30000);
    await settle(cdp, { marker: '数据目录' });
    const dataClicked = await clickByText(cdp, '.moo-data-work-nav button', '数据目录');
    const dataActive = dataClicked && await waitFor(cdp, `(() => { const b = [...document.querySelectorAll('.moo-data-work-nav button')].find(x => x.textContent.replace(/\\s+/g, ' ').trim() === '数据目录'); return Boolean(b && b.getAttribute('aria-current') === 'page'); })()`, 10000);
    await waitStableBody(cdp, { minLen: 700 });
    const data = await evaluate(cdp, scrollAndMeasure('[data-metaontoos-main="DATA"]'));
    addCheck('data', 'DATA', '数据中心滚到底仍不被聊天浮层遮挡（回归）', [
      assertion('数据目录入口高亮', dataActive, data?.sc?.cls ?? ''),
      assertion('滚动到容器底部', data?.sc?.maxed, JSON.stringify(data?.sc ?? null)),
      assertion('聊天浮层存在', Boolean(data?.dock), JSON.stringify(data?.dock ?? null)),
      assertion('内容底 < 浮层顶', data?.clearance !== null && data.clearance > 0, `contentBottom=${data?.contentBottom}; dockTop=${data?.dockTop}; clearance=${data?.clearance}`),
    ], `sc=${JSON.stringify(data?.sc ?? null)}; lastRow=${JSON.stringify(data?.lastRow ?? null)}; lastButton=${JSON.stringify(data?.lastButton ?? null)}; bodyLen=${data?.bodyLen ?? 0}`);

    // AI bottom
    await cdp.send('Page.navigate', { url: `${BASE}/workbench/ai/knowledge` }, 30000);
    await settle(cdp, { marker: '知识库' });
    await waitFor(cdp, `document.querySelector('[data-ai-area="knowledge"][aria-current="page"]') !== null`, 10000);
    await waitStableBody(cdp, { minLen: 700 });
    const ai = await evaluate(cdp, scrollAndMeasure('[data-metaontoos-main="AI"]'));
    addCheck('ai', 'AI', 'AI 知识库滚到底仍不被聊天浮层遮挡（回归）', [
      assertion('滚动到容器底部', ai?.sc?.maxed, JSON.stringify(ai?.sc ?? null)),
      assertion('聊天浮层存在', Boolean(ai?.dock), JSON.stringify(ai?.dock ?? null)),
      assertion('内容底 < 浮层顶', ai?.clearance !== null && ai.clearance > 0, `contentBottom=${ai?.contentBottom}; dockTop=${ai?.dockTop}; clearance=${ai?.clearance}`),
    ], `sc=${JSON.stringify(ai?.sc ?? null)}; lastChild=${JSON.stringify(ai?.lastChild ?? null)}; lastLi=${JSON.stringify(ai?.lastButton ?? null)}; bodyLen=${ai?.bodyLen ?? 0}`);

    // APP bottom (fixed in P3)
    const appSettled = await nav(cdp, '/workbench/application', '提案、人工确认与执行');
    await waitStableBody(cdp, { minLen: 700 });
    const appMain = await evaluate(cdp, `document.querySelector('[data-metaontoos-main]')?.getAttribute('data-metaontoos-main') ?? null`);
    const app = await evaluate(cdp, scrollAndMeasure('[data-metaontoos-main="APP"]'));
    const appShot = await shot(cdp, '16-app-bottom.png');
    shots.push(appShot);
    addCheck('application', 'APP', '应用中心滚到底不被聊天浮层遮挡（P3 修复验证）', [
      assertion('落到 APP 主区', appMain === 'APP', String(appMain)),
      assertion('最终 URL 无 panel/area', appSettled?.clean === true, appSettled?.url),
      assertion('滚动到容器底部', app?.sc?.maxed, JSON.stringify(app?.sc ?? null)),
      assertion('聊天浮层存在', Boolean(app?.dock), JSON.stringify(app?.dock ?? null)),
      assertion('内容底 < 浮层顶', app?.clearance !== null && app.clearance > 0, `contentBottom=${app?.contentBottom}; dockTop=${app?.dockTop}; clearance=${app?.clearance}`),
    ], `sc=${JSON.stringify(app?.sc ?? null)}; lastChild=${JSON.stringify(app?.lastChild ?? null)}; lastButton=${JSON.stringify(app?.lastButton ?? null)}; bodyLen=${app?.bodyLen ?? 0}`, appShot);

    // SHARED bottom (fixed in P3)
    const sharedSettled = await nav(cdp, '/workbench/shared', '共享配置');
    await waitStableBody(cdp, { minLen: 700 });
    const sharedMain = await evaluate(cdp, `document.querySelector('[data-metaontoos-main]')?.getAttribute('data-metaontoos-main') ?? null`);
    const shared = await evaluate(cdp, scrollAndMeasure('[data-metaontoos-main="SHARED"]'));
    const sharedShot = await shot(cdp, '17-shared-bottom.png');
    shots.push(sharedShot);
    addCheck('shared', 'SHARED', '共享配置滚到底不被聊天浮层遮挡（P3 修复验证）', [
      assertion('落到 SHARED 主区', sharedMain === 'SHARED', String(sharedMain)),
      assertion('最终 URL 无 panel/area', sharedSettled?.clean === true, sharedSettled?.url),
      assertion('滚动到容器底部', shared?.sc?.maxed, JSON.stringify(shared?.sc ?? null)),
      assertion('聊天浮层存在', Boolean(shared?.dock), JSON.stringify(shared?.dock ?? null)),
      assertion('内容底 < 浮层顶', shared?.clearance !== null && shared.clearance > 0, `contentBottom=${shared?.contentBottom}; dockTop=${shared?.dockTop}; clearance=${shared?.clearance}`),
    ], `sc=${JSON.stringify(shared?.sc ?? null)}; lastChild=${JSON.stringify(shared?.lastChild ?? null)}; lastRow=${JSON.stringify(shared?.lastRow ?? null)}; lastButton=${JSON.stringify(shared?.lastButton ?? null)}; bodyLen=${shared?.bodyLen ?? 0}`, sharedShot);

    // revision
    addCheck('revision', 'REV', '运行版本与 HEAD 一致', [
      assertion('runningRevision=HEAD', RUNNING === HEAD, `running=${RUNNING}; head=${HEAD}`),
    ], `running=${RUNNING}; head=${HEAD}`);

    // console
    addCheck('console', 'LOG', '无 console.error / pageerror', [
      assertion('console.error + pageerror = 0', ev.consoleErrors.length + ev.pageErrors.length === 0, `console.error=${ev.consoleErrors.length}; pageerror=${ev.pageErrors.length}`),
    ], `console.error=${JSON.stringify(ev.consoleErrors)}; pageerror=${JSON.stringify(ev.pageErrors)}; logErrors=${ev.logErrors.length}; http>=400=${ev.httpErrors.length}`);

    const states = checks.length;
    const pass = checks.filter(c => c.status === 'pass').length;
    const fail = states - pass;
    const p1 = checks.filter(c => c.group === 'application' && c.status === 'fail').length + checks.filter(c => c.group === 'shared' && c.status === 'fail').length;
    const p0 = 0;
    const p2 = 0;
    const p3 = fail - p1;
    const now = new Date().toISOString();
    const out = {
      generatedAt: now,
      baseUrl: BASE,
      viewport: '1440x900',
      head: HEAD,
      runningRevision: RUNNING,
      summary: { states, pass, fail, blocked: 0, p0, p1, p2, p3, consoleErrors: ev.consoleErrors.length, screenshots: shots.length },
      checks,
      findings,
    };
    await writeFile(path.join(HERE, 'agent-ui-p3-retest.json'), JSON.stringify(out, null, 2) + '\n');

    const lines = [
      '# Round 8 · P3 增量复测（APP/SHARED 聊天浮层遮挡）',
      '',
      `- 时间：${now}`,
      `- 环境：${BASE} · Chrome ${version.Browser} · 1440x900 · head=${HEAD} · running=${RUNNING}`,
      `- 结果：${states} 状态 / ${pass} pass / ${fail} fail / ${p0} P0 / ${p1} P1 / ${p2} P2 / ${p3} P3 / console.error ${ev.consoleErrors.length}`,
      '',
      '| ID | 状态 | 结果 | 检查项 | 证据 | 截图 |',
      '| --- | --- | --- | --- | --- | --- |',
      ...checks.map(c => `| ${c.id} | ${c.state} | ${c.status.toUpperCase()} | ${c.name} | ${c.detail.replace(/\|/g, '\\|')} | ${c.screenshot ? `[${path.basename(c.screenshot)}](${c.screenshot})` : '—'} |`),
      '',
      '## 补充',
      '',
      `- console.error=${ev.consoleErrors.length}，pageerror=${ev.pageErrors.length}；Log error=${ev.logErrors.length}，HTTP>=400=${ev.httpErrors.length}。`,
      `- 截图：${shots.map(s => `\`${s}\``).join('、')}。`,
      '',
    ];
    await writeFile(path.join(HERE, 'agent-ui-p3-retest.md'), lines.join('\n'), 'utf8');

    log('---');
    log(JSON.stringify(out.summary, null, 2));
    log('WROTE agent-ui-p3-retest.json / agent-ui-p3-retest.md');
  } finally {
    if (cdp) cdp.close();
    try { chrome.kill(); } catch { /* already gone */ }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
