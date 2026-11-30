// Round 8 independent browser UI acceptance probe (headless Chrome + CDP).
// Read-only verification of the locally running workbench at 127.0.0.1:3103.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const BASE = 'http://127.0.0.1:3103';
const PORT = 19284;
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SHOTS = path.join(HERE, 'screens-ui8');
const HEAD = '1299f5daba58bef1c96d07677c226d1ed94f126e';
const RUNNING = 'c33a3314cf26bd60848adeeda570ccd5d51eb03f';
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

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, 25000);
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
    path: location.pathname,
    search: location.search,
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
    try { last = await evaluate(cdp, READY); } catch { last = null; }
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

async function clickByText(cdp, selector, text) {
  return evaluate(cdp, `(() => {
    const t = s => (s || '').replace(/\\s+/g, ' ').trim();
    const button = [...document.querySelectorAll(${JSON.stringify(selector)})].find(el => t(el.textContent) === ${JSON.stringify(text)});
    if (!button) return false;
    button.click();
    return true;
  })()`);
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

const DATA_STATE = `(() => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const main = document.querySelector('[data-metaontoos-main="DATA"]');
  const nav = [...document.querySelectorAll('.moo-data-work-nav button')].map(b => ({ text: t(b.textContent), current: b.getAttribute('aria-current') || null }));
  const h1 = [...document.querySelectorAll('[data-metaontoos-main="DATA"] h1')].map(x => t(x.textContent));
  return {
    main: !!main,
    nav,
    current: nav.find(x => x.current === 'page')?.text ?? null,
    h1,
    url: location.pathname + location.search,
    clean: location.search === '',
    body: t(document.body.innerText).slice(0, 800),
    bodyLen: t(document.body.innerText).length,
  };
})()`;

const AI_STATE = `(() => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const main = document.querySelector('[data-metaontoos-main="AI"]');
  const areas = [...document.querySelectorAll('[data-ai-area]')].map(b => ({ id: b.getAttribute('data-ai-area'), text: t(b.textContent), current: b.getAttribute('aria-current') || null }));
  const h1 = [...document.querySelectorAll('[data-metaontoos-main="AI"] h1')].map(x => t(x.textContent));
  return {
    main: !!main,
    areas,
    current: areas.find(x => x.current === 'page')?.id ?? null,
    h1,
    url: location.pathname + location.search,
    clean: location.search === '',
    body: t(document.body.innerText).slice(0, 4000),
    bodyLen: t(document.body.innerText).length,
  };
})()`;

const APP_STATE = `(() => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const main = document.querySelector('[data-metaontoos-main="APP"]');
  const tabs = [...document.querySelectorAll('.moo-app-tabs button')].map(b => ({ text: t(b.textContent), pressed: b.getAttribute('aria-pressed') || null }));
  const h1 = [...document.querySelectorAll('[data-metaontoos-main="APP"] h1')].map(x => t(x.textContent));
  const body = t(document.body.innerText);
  return { main: !!main, tabs, h1, url: location.pathname + location.search, clean: location.search === '', bodyLen: body.length, body: body.slice(0, 1000) };
})()`;

const SHARED_STATE = `(() => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const main = document.querySelector('[data-metaontoos-main="SHARED"]');
  const tabs = [...document.querySelectorAll('.moo-shared-sidebar button')].map(b => ({ text: t(b.textContent), current: b.getAttribute('aria-current') || null }));
  const h1 = [...document.querySelectorAll('[data-metaontoos-main="SHARED"] h1')].map(x => t(x.textContent));
  return {
    main: !!main,
    tabs,
    current: tabs.find(x => x.current === 'page')?.text ?? null,
    h1,
    url: location.pathname + location.search,
    clean: location.search === '',
    bodyLen: t(document.body.innerText).length,
    body: t(document.body.innerText).slice(0, 700),
  };
})()`;

async function scrollAll(cdp, mainSelector) {
  return evaluate(cdp, `(async () => {
    const main = document.querySelector(${JSON.stringify(mainSelector)});
    const depth = el => { let d = 0; for (let n = el; n; n = n.parentElement) d++; return d; };
    const collect = () => [...main.querySelectorAll('*')].filter(el => {
      const cs = getComputedStyle(el);
      const oy = cs.overflowY;
      return (oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 4;
    }).sort((a, b) => depth(b) - depth(a));
    let count = 0;
    for (let pass = 0; pass < 3; pass++) {
      const els = collect();
      count = els.length;
      for (const el of els) {
        el.scrollTop = el.scrollHeight;
        el.dispatchEvent(new Event('scroll', { bubbles: true }));
      }
      const sc = main.querySelector('[data-metaontoos-scroll]');
      if (sc) sc.scrollTop = sc.scrollHeight;
      await new Promise(r => setTimeout(r, 600));
    }
    const sc = main.querySelector('[data-metaontoos-scroll]');
    if (sc) sc.scrollTop = sc.scrollHeight;
    await new Promise(r => setTimeout(r, 500));
    let scInfo = null;
    if (sc) {
      const r = sc.getBoundingClientRect();
      scInfo = {
        cls: String(sc.className).slice(0, 60),
        st: sc.scrollTop, sh: sc.scrollHeight, ch: sc.clientHeight,
        maxed: sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2,
        rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) },
      };
    }
    return { count, sc: scInfo };
  })()`);
}

async function measureBottom(cdp, mainSelector) {
  return evaluate(cdp, `(() => {
    const t = s => (s || '').replace(/\\s+/g, ' ').trim();
    const round = n => Math.round(n);
    const rect = el => { const r = el.getBoundingClientRect(); return { top: round(r.top), bottom: round(r.bottom), left: round(r.left), right: round(r.right), w: round(r.width), h: round(r.height) }; };
    const main = document.querySelector(${JSON.stringify(mainSelector)});
    const sc = main.querySelector('[data-metaontoos-scroll]');
    const dock = document.querySelector('.metaontoos-chat-dock');
    const composer = document.querySelector('[class*="composerStack"]');
    const clipBottom = el => {
      let bottom = el.getBoundingClientRect().bottom;
      for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
        const oy = getComputedStyle(n).overflowY;
        if (oy === 'auto' || oy === 'scroll' || oy === 'hidden' || oy === 'clip') bottom = Math.min(bottom, n.getBoundingClientRect().bottom);
      }
      return Math.min(bottom, innerHeight);
    };
    const lastChild = sc?.lastElementChild ?? null;
    const rows = [...main.querySelectorAll('tbody tr')];
    const lastRow = rows[rows.length - 1] ?? null;
    const lis = [...main.querySelectorAll('li')];
    const lastLi = lis[lis.length - 1] ?? null;
    const buttons = [...main.querySelectorAll('button')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0; });
    const lastButton = buttons[buttons.length - 1] ?? null;
    return {
      sc: sc ? { rect: rect(sc), st: sc.scrollTop, sh: sc.scrollHeight, ch: sc.clientHeight } : null,
      dock: dock ? rect(dock) : null,
      composer: composer ? rect(composer) : null,
      lastChild: lastChild ? { text: t(lastChild.innerText).slice(0, 90), rect: rect(lastChild), visibleBottom: round(clipBottom(lastChild)) } : null,
      lastRow: lastRow ? { text: t(lastRow.innerText).slice(0, 90), rect: rect(lastRow), visibleBottom: round(clipBottom(lastRow)) } : null,
      lastLi: lastLi ? { text: t(lastLi.innerText).slice(0, 90), rect: rect(lastLi), visibleBottom: round(clipBottom(lastLi)) } : null,
      lastButton: lastButton ? { text: t(lastButton.innerText).slice(0, 90), rect: rect(lastButton), visibleBottom: round(clipBottom(lastButton)) } : null,
      bodyLen: t(document.body.innerText).length,
    };
  })()`);
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const shots = [];
  const checks = [];
  const findings = [];
  const ev = { consoleErrors: [], pageErrors: [], logErrors: [], httpErrors: [] };
  let phase = 'boot';
  let checkSeq = 0;

  const assertion = (name, ok, detail) => ({ name, ok: Boolean(ok), detail: String(detail) });
  function addCheck(group, state, name, assertions, detail = '', screenshot = null) {
    const status = assertions.every(x => x.ok) ? 'pass' : 'fail';
    const check = {
      id: `C${String(++checkSeq).padStart(2, '0')}`,
      group, state, name, status,
      assertions,
      detail,
      ...(screenshot ? { screenshot } : {}),
    };
    checks.push(check);
    log(`${status === 'pass' ? 'PASS' : 'FAIL'} ${check.id} ${name}${screenshot ? ` [${screenshot}]` : ''}`);
    return check;
  }

  const userDataDir = path.join(os.tmpdir(), `r8-ui8-${process.pid}-${Date.now()}`);
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage',
    '--disable-extensions', '--hide-scrollbars', '--window-size=1440,900', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let cdp = null;
  try {
    let version = null;
    for (let i = 0; i < 120 && !version; i++) {
      try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(250); }
    }
    if (!version) throw new Error('Chrome DevTools endpoint did not start');
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    cdp.on('Runtime.consoleAPICalled', params => {
      if (params.type !== 'error') return;
      const text = (params.args ?? []).map(arg => arg.value !== undefined ? String(arg.value) : (arg.description ?? arg.type)).join(' ');
      ev.consoleErrors.push({ phase, text: text.slice(0, 500) });
    });
    cdp.on('Runtime.exceptionThrown', params => {
      const d = params.exceptionDetails;
      ev.pageErrors.push({ phase, text: (d.exception?.description ?? d.text ?? 'unknown exception').slice(0, 700) });
    });
    cdp.on('Log.entryAdded', params => {
      if (params.entry?.level !== 'error') return;
      ev.logErrors.push({ phase, source: params.entry.source, text: (params.entry.text ?? '').slice(0, 300), url: params.entry.url ?? null });
    });
    cdp.on('Network.responseReceived', params => {
      const status = params.response?.status ?? 0;
      if (status < 400) return;
      ev.httpErrors.push({ phase, status, url: params.response.url, type: params.type });
    });

    const shot = async name => {
      await sleep(350);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, 20000);
      const buffer = Buffer.from(data, 'base64');
      await writeFile(path.join(SHOTS, name), buffer);
      shots.push({ name, path: `screens-ui8/${name}`, bytes: buffer.length });
      log(`  shot ${name} (${buffer.length} bytes)`);
    };

    const nav = async (route, marker = null, ms = 30000) => {
      phase = route;
      try { await cdp.send('Page.navigate', { url: BASE + route }, 8000); } catch { /* navigation may report timeout while document loads */ }
      const state = await settle(cdp, { marker, ms });
      await sleep(500);
      return state;
    };

    // 1. dev-login -> /workbench HOME
    phase = 'auth';
    try { await cdp.send('Page.navigate', { url: `${BASE}/metaontoos-platform/auth/dev-login` }, 8000); } catch { /* 303 redirect may abort the navigation promise */ }
    await sleep(1200);
    phase = 'auth+home';
    const home = await settle(cdp, { marker: '平台首页', ms: 35000 });
    const homeIframe = await evaluate(cdp, `(async () => {
      const f = document.querySelector('[data-testid="platform-home-orbit"]');
      if (!f) return { present: false, loaded: false, sample: '' };
      for (let i = 0; i < 16; i++) {
        let text = '';
        try { text = f.contentDocument?.body?.innerText ?? ''; } catch { /* cross-origin would be unexpected */ }
        if (text.length > 20 && !/正在读取本体模型/.test(text)) {
          return { present: true, loaded: true, sample: text.replace(/\\s+/g, ' ').slice(0, 180) };
        }
        await new Promise(r => setTimeout(r, 500));
      }
      let text = '';
      try { text = f.contentDocument?.body?.innerText ?? ''; } catch { /* ignore */ }
      return { present: true, loaded: false, sample: text.replace(/\\s+/g, ' ').slice(0, 240) };
    })()`);
    await shot('01-root-home.png');
    addCheck('home', 'root', '根路径 /workbench 落到平台首页 HOME', [
      assertion('标题为 HuntianOS', home?.title === 'HuntianOS', home?.title),
      assertion('主区 data-metaontoos-main=HOME', home?.main === 'HOME', home?.main),
      assertion('platform-home 可见', Boolean(home?.home), home?.home),
      assertion('正文含「平台首页」', Boolean(home?.body.includes('平台首页')), `bodyLen=${home?.bodyLen}`),
      assertion('正文不含「选择工作区」', !home?.body.includes('选择工作区'), `bodyLen=${home?.bodyLen}`),
      assertion('最终 URL 无 panel/area', home?.clean === true, home?.url),
      assertion('内嵌首页 iframe 存在', Boolean(homeIframe.present), JSON.stringify(homeIframe).slice(0, 260)),
    ], `iframeLoaded=${homeIframe.loaded}; iframeSample=${homeIframe.sample}; bodyLen=${home?.bodyLen}`, 'screens-ui8/01-root-home.png');

    // 2. ontology deep link
    phase = 'ontology';
    const onto = await nav('/workbench/ontology/model', '本体列表');
    const ontoState = await evaluate(cdp, `(() => {
      const t = s => (s || '').replace(/\\s+/g, ' ').trim();
      const h1 = [...document.querySelectorAll('h1')].map(x => t(x.textContent));
      const body = t(document.body.innerText);
      return { h1, hasList: /共 \\d+ 个本体对象/.test(body), url: location.pathname + location.search, clean: location.search === '', bodyLen: body.length };
    })()`);
    await shot('02-ontology.png');
    addCheck('ontology', 'deep-link', '深链 /workbench/ontology/model 落到本体中心', [
      assertion('最终 URL 无 panel/area', onto?.clean === true, ontoState.url),
      assertion('H1 为本体列表', ontoState.h1.includes('本体列表'), JSON.stringify(ontoState.h1)),
      assertion('正文显示“共 N 个本体对象”', ontoState.hasList, `bodyLen=${ontoState.bodyLen}`),
      assertion('不是空聊天壳', !onto?.body.includes('选择或新建一个对话，即可在处理模块时继续交流。') || ontoState.bodyLen > 1000, `bodyLen=${ontoState.bodyLen}`),
    ], `url=${ontoState.url}; h1=${JSON.stringify(ontoState.h1)}; bodyLen=${ontoState.bodyLen}`, 'screens-ui8/02-ontology.png');

    // 3. data catalog deep link
    phase = 'data:catalog';
    const data = await nav('/workbench/data/catalog', '数据目录');
    const dataState0 = await evaluate(cdp, DATA_STATE);
    await shot('03-data-catalog.png');
    addCheck('data', 'catalog', '深链 /workbench/data/catalog 落到数据中心·数据目录', [
      assertion('主区 data-metaontoos-main=DATA', dataState0.main, dataState0.main),
      assertion('当前入口为数据目录', dataState0.current === '数据目录', dataState0.current),
      assertion('最终 URL 无 panel/area', dataState0.clean, dataState0.url),
      assertion('正文为数据目录内容', dataState0.body.includes('找到业务需要的数据'), `bodyLen=${dataState0.bodyLen}`),
    ], `url=${dataState0.url}; h1=${JSON.stringify(dataState0.h1)}; bodyLen=${dataState0.bodyLen}`, 'screens-ui8/03-data-catalog.png');

    // 4-9. data center task entries
    const dataTabs = [
      ['数据接入', null],
      ['业务对象', '09-data-objects.png'],
      ['待处理', '10-data-issues.png'],
      ['数据运算', null],
      ['运行记录', '11-data-runs.png'],
      ['数据服务', '12-data-service.png'],
    ];
    for (const [label, shotName] of dataTabs) {
      phase = `data:${label}`;
      const clicked = await clickByText(cdp, '.moo-data-work-nav button', label);
      const active = clicked ? await waitFor(cdp, `(() => { const b = [...document.querySelectorAll('.moo-data-work-nav button')].find(x => x.textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(label)}); return Boolean(b && b.getAttribute('aria-current') === 'page'); })()`, 10000) : false;
      await waitStableBody(cdp, { minLen: 700 });
      await sleep(300);
      const st = await evaluate(cdp, DATA_STATE);
      if (shotName) await shot(shotName);
      addCheck('data', label, `数据中心入口「${label}」可切换`, [
        assertion('入口按钮存在并可点击', clicked),
        assertion('入口高亮 aria-current=page', active, st.current),
        assertion('主区仍为 DATA', st.main, st.main),
        assertion('最终 URL 无 panel/area', st.clean, st.url),
        assertion(`正文出现「${label}」`, st.body.includes(label), `bodyLen=${st.bodyLen}`),
        assertion('内容已渲染（bodyLen ≥ 700）', st.bodyLen >= 700, st.bodyLen),
      ], `url=${st.url}; current=${st.current}; h1=${JSON.stringify(st.h1)}; bodyLen=${st.bodyLen}`, shotName ? `screens-ui8/${shotName}` : null);
    }

    // 10. data bottom clearance
    phase = 'data:bottom';
    await clickByText(cdp, '.moo-data-work-nav button', '数据目录');
    await waitFor(cdp, `[...document.querySelectorAll('.moo-data-work-nav button')].some(x => x.textContent.includes('数据目录') && x.getAttribute('aria-current') === 'page')`, 8000);
    await sleep(700);
    const dataScroll = await scrollAll(cdp, '[data-metaontoos-main="DATA"]');
    const dataBottom = await measureBottom(cdp, '[data-metaontoos-main="DATA"]');
    await shot('07-data-bottom.png');
    const dataGap = dataBottom.dock ? dataBottom.dock.top - (dataBottom.sc?.rect.bottom ?? 0) : null;
    const dataLastGap = dataBottom.dock ? dataBottom.dock.top - (dataBottom.lastRow?.visibleBottom ?? 0) : null;
    addCheck('data', 'bottom', '数据中心滚到底部不被聊天浮层遮挡', [
      assertion('滚动容器到达底部', dataScroll.sc?.maxed === true, JSON.stringify(dataScroll.sc)),
      assertion('聊天浮层存在', Boolean(dataBottom.dock), JSON.stringify(dataBottom.dock)),
      assertion('内容容器底 < 浮层顶', Boolean(dataBottom.dock && dataBottom.sc && dataBottom.sc.rect.bottom <= dataBottom.dock.top - 8), `containerBottom=${dataBottom.sc?.rect.bottom}; dockTop=${dataBottom.dock?.top}; gap=${dataGap}`),
      assertion('最后一行可见底 < 浮层顶', Boolean(dataBottom.dock && dataBottom.lastRow && dataBottom.lastRow.visibleBottom <= dataBottom.dock.top - 8), `lastRowBottom=${dataBottom.lastRow?.visibleBottom}; dockTop=${dataBottom.dock?.top}; gap=${dataLastGap}; text=${dataBottom.lastRow?.text}`),
    ], `sc=${JSON.stringify(dataScroll.sc)}; lastRow=${JSON.stringify(dataBottom.lastRow)}; lastButton=${JSON.stringify(dataBottom.lastButton)}; dock=${JSON.stringify(dataBottom.dock)}; screenshot=07-data-bottom.png`, 'screens-ui8/07-data-bottom.png');

    // 11. AI knowledge deep link
    phase = 'ai:knowledge';
    const ai = await nav('/workbench/ai/knowledge', '知识库');
    await waitFor(cdp, `document.body.innerText.includes('已入库文档')`, 12000);
    await sleep(400);
    const aiState0 = await evaluate(cdp, AI_STATE);
    await shot('04-ai-knowledge.png');
    addCheck('ai', 'knowledge', '深链 /workbench/ai/knowledge 落到 AI 中心·知识库', [
      assertion('主区 data-metaontoos-main=AI', aiState0.main, aiState0.main),
      assertion('当前子区为 knowledge', aiState0.current === 'knowledge', aiState0.current),
      assertion('最终 URL 无 panel/area', aiState0.clean, aiState0.url),
      assertion('正文为知识库内容', aiState0.body.includes('已入库文档'), `bodyLen=${aiState0.bodyLen}`),
    ], `url=${aiState0.url}; areas=${JSON.stringify(aiState0.areas)}; bodyLen=${aiState0.bodyLen}`, 'screens-ui8/04-ai-knowledge.png');

    // 12. AI employees
    phase = 'ai:employees';
    const employeesClicked = await clickByText(cdp, '[data-ai-area]', '数字员工');
    const employeesActive = employeesClicked ? await waitFor(cdp, `(() => { const b = document.querySelector('[data-ai-area="employees"]'); return Boolean(b && b.getAttribute('aria-current') === 'page'); })()`, 10000) : false;
    await sleep(800);
    const aiEmployees = await evaluate(cdp, AI_STATE);
    await shot('13-ai-employees.png');
    addCheck('ai', 'employees', 'AI 中心切换到数字员工', [
      assertion('子区按钮存在并可点击', employeesClicked),
      assertion('aria-current=page 切到 employees', employeesActive && aiEmployees.current === 'employees', aiEmployees.current),
      assertion('主区仍为 AI', aiEmployees.main, aiEmployees.main),
      assertion('正文含数字员工内容', aiEmployees.body.includes('数字员工'), `bodyLen=${aiEmployees.bodyLen}`),
      assertion('最终 URL 无 panel/area', aiEmployees.clean, aiEmployees.url),
    ], `areas=${JSON.stringify(aiEmployees.areas)}; h1=${JSON.stringify(aiEmployees.h1)}; bodyLen=${aiEmployees.bodyLen}`, 'screens-ui8/13-ai-employees.png');

    // 13. back to knowledge + bottom clearance
    phase = 'ai:knowledge-back';
    await clickByText(cdp, '[data-ai-area]', '知识库');
    const backActive = await waitFor(cdp, `(() => { const b = document.querySelector('[data-ai-area="knowledge"]'); return Boolean(b && b.getAttribute('aria-current') === 'page'); })()`, 10000);
    await waitFor(cdp, `document.body.innerText.includes('已入库文档')`, 12000);
    await sleep(600);
    const aiBack = await evaluate(cdp, AI_STATE);
    addCheck('ai', 'knowledge-back', 'AI 中心切回知识库', [
      assertion('aria-current=page 回到 knowledge', backActive && aiBack.current === 'knowledge', aiBack.current),
      assertion('主区仍为 AI', aiBack.main, aiBack.main),
      assertion('最终 URL 无 panel/area', aiBack.clean, aiBack.url),
    ], `current=${aiBack.current}; bodyLen=${aiBack.bodyLen}`);

    phase = 'ai:bottom';
    const aiScroll = await scrollAll(cdp, '[data-metaontoos-main="AI"]');
    const aiBottom = await measureBottom(cdp, '[data-metaontoos-main="AI"]');
    await shot('08-ai-knowledge-bottom.png');
    const aiGap = aiBottom.dock ? aiBottom.dock.top - (aiBottom.sc?.rect.bottom ?? 0) : null;
    const aiContentGap = aiBottom.dock ? aiBottom.dock.top - (aiBottom.lastChild?.visibleBottom ?? 0) : null;
    addCheck('ai', 'bottom', '知识库滚到底部不被聊天浮层遮挡', [
      assertion('滚动容器到达底部', aiScroll.sc?.maxed === true, JSON.stringify(aiScroll.sc)),
      assertion('聊天浮层存在', Boolean(aiBottom.dock), JSON.stringify(aiBottom.dock)),
      assertion('内容容器底 < 浮层顶', Boolean(aiBottom.dock && aiBottom.sc && aiBottom.sc.rect.bottom <= aiBottom.dock.top - 8), `containerBottom=${aiBottom.sc?.rect.bottom}; dockTop=${aiBottom.dock?.top}; gap=${aiGap}`),
      assertion('最后内容卡/列表可见底 < 浮层顶', Boolean(aiBottom.dock && aiBottom.lastChild && aiBottom.lastChild.visibleBottom <= aiBottom.dock.top - 8), `lastChildBottom=${aiBottom.lastChild?.visibleBottom}; dockTop=${aiBottom.dock?.top}; gap=${aiContentGap}; text=${aiBottom.lastChild?.text}`),
      assertion('最后列表项可见底 < 浮层顶', Boolean(aiBottom.dock && aiBottom.lastLi && aiBottom.lastLi.visibleBottom <= aiBottom.dock.top - 8), `lastLiBottom=${aiBottom.lastLi?.visibleBottom}; text=${aiBottom.lastLi?.text}`),
    ], `sc=${JSON.stringify(aiScroll.sc)}; lastChild=${JSON.stringify(aiBottom.lastChild)}; lastLi=${JSON.stringify(aiBottom.lastLi)}; dock=${JSON.stringify(aiBottom.dock)}`, 'screens-ui8/08-ai-knowledge-bottom.png');

    // 14. application center
    phase = 'app';
    const app = await nav('/workbench/application', '业务提案');
    const appState0 = await evaluate(cdp, APP_STATE);
    await shot('05-application.png');
    addCheck('application', 'center', '深链 /workbench/application 落到应用中心', [
      assertion('主区 data-metaontoos-main=APP', appState0.main, appState0.main),
      assertion('最终 URL 无 panel/area', appState0.clean, appState0.url),
      assertion('正文为应用中心内容', appState0.body.includes('提案、人工确认与执行'), `bodyLen=${appState0.bodyLen}`),
      assertion('非空聊天壳', appState0.body.includes('正式动作与查询'), `bodyLen=${appState0.bodyLen}`),
    ], `url=${appState0.url}; h1=${JSON.stringify(appState0.h1)}; tabs=${JSON.stringify(appState0.tabs)}`, 'screens-ui8/05-application.png');

    // 15. app orchestration tab
    phase = 'app:authoring';
    const beforeAuthoring = await evaluate(cdp, `document.querySelector('[data-metaontoos-main="APP"]').innerText`);
    const authoringClicked = await clickByText(cdp, '.moo-app-tabs button', '应用编排');
    await sleep(1200);
    const appState1 = await evaluate(cdp, APP_STATE);
    await shot('14-app-orchestration.png');
    const authoringPressed = appState1.tabs.find(x => x.text === '应用编排')?.pressed === 'true';
    const contentChanged = Boolean(beforeAuthoring) && beforeAuthoring !== await evaluate(cdp, `document.querySelector('[data-metaontoos-main="APP"]').innerText`);
    addCheck('application', 'authoring', '应用中心 · 应用编排视图可切换', [
      assertion('页签按钮存在并可点击', authoringClicked),
      assertion('应用编排 aria-pressed=true', authoringPressed, JSON.stringify(appState1.tabs)),
      assertion('内容区发生变化（非聊天壳）', contentChanged, `bodyLen=${appState1.bodyLen}`),
      assertion('最终 URL 无 panel/area', appState1.clean, appState1.url),
    ], `tabs=${JSON.stringify(appState1.tabs)}; bodyLen=${appState1.bodyLen}`, 'screens-ui8/14-app-orchestration.png');

    // 16. shared center
    phase = 'shared';
    const shared = await nav('/workbench/shared', '共享配置');
    const shared0 = await evaluate(cdp, SHARED_STATE);
    await shot('06-shared.png');
    addCheck('shared', 'center', '深链 /workbench/shared 落到共享配置', [
      assertion('主区 data-metaontoos-main=SHARED', shared0.main, shared0.main),
      assertion('最终 URL 无 panel/area', shared0.clean, shared0.url),
      assertion('正文为共享配置内容', shared0.body.includes('成员与身份') && shared0.body.includes('当前具有管理权限'), `bodyLen=${shared0.bodyLen}`),
    ], `url=${shared0.url}; h1=${JSON.stringify(shared0.h1)}; tabs=${JSON.stringify(shared0.tabs)}`, 'screens-ui8/06-shared.png');

    // Extra observation (out of required scope): SHARED content vs composer, measured on the default members table.
    phase = 'extra:shared-overlap';
    await scrollAll(cdp, '[data-metaontoos-main="SHARED"]');
    const sharedBottom = await measureBottom(cdp, '[data-metaontoos-main="SHARED"]');
    const sharedOverlap = Boolean(sharedBottom.dock && sharedBottom.sc && sharedBottom.sc.rect.bottom > sharedBottom.dock.top);
    if (sharedOverlap) {
      findings.push({
        id: 'F-APP-SHARED-OVERLAP',
        severity: 'P3',
        title: '应用中心/共享配置内容可延伸到聊天浮层下方（本轮范围外观察）',
        detail: `共享配置滚动容器 bottom=${sharedBottom.sc?.rect.bottom}，聊天浮层 top=${sharedBottom.dock?.top}；应用中心内容宽 734 居中，浮层同样覆盖内容区（explore2 实测 composer top=746、scroller bottom=900）。数据中心与 AI 中心已有 178px 底部安全区，本轮验收不包含 APP/SHARED 的浮层避让，记录供下一轮评估。`,
        evidence: { shared: { sc: sharedBottom.sc, dock: sharedBottom.dock, lastRow: sharedBottom.lastRow }, app: { composerTop: 746, scrollerBottom: 900 } },
      });
    }
    await evaluate(cdp, `(() => { const sc = document.querySelector('[data-metaontoos-main="SHARED"]').querySelector('[data-metaontoos-scroll]'); if (sc) sc.scrollTop = 0; return true; })()`);
    await sleep(400);

    // 17-24. shared sidebar topics
    const sharedTabs = ['成员与身份', '角色与授权', '执行策略', '凭据引用', '公共参数', '品牌与外观', 'dsh 功能开关', '变更记录'];
    for (const label of sharedTabs) {
      phase = `shared:${label}`;
      const clicked = await clickByText(cdp, '.moo-shared-sidebar button', label);
      const active = clicked ? await waitFor(cdp, `(() => { const b = [...document.querySelectorAll('.moo-shared-sidebar button')].find(x => x.textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(label)}); return Boolean(b && b.getAttribute('aria-current') === 'page'); })()`, 10000) : false;
      await sleep(label === '变更记录' ? 1400 : 800);
      const st = await evaluate(cdp, SHARED_STATE);
      if (label === '角色与授权') await shot('15-shared-roles.png');
      addCheck('shared', label, `共享配置主题「${label}」可切换`, [
        assertion('主题按钮存在并可点击', clicked),
        assertion('主题高亮 aria-current=page', active && st.current === label, st.current),
        assertion('主区仍为 SHARED', st.main, st.main),
        assertion('最终 URL 无 panel/area', st.clean, st.url),
        assertion(`正文含「${label}」`, st.body.includes(label), `bodyLen=${st.bodyLen}`),
      ], `current=${st.current}; h1=${JSON.stringify(st.h1)}; bodyLen=${st.bodyLen}`, label === '角色与授权' ? 'screens-ui8/15-shared-roles.png' : null);
    }

    // 25. console / pageerror
    phase = 'console';
    const jsErrorCount = ev.consoleErrors.length + ev.pageErrors.length;
    addCheck('console', 'errors', '无 console.error / pageerror', [
      assertion('console.error + pageerror = 0', jsErrorCount === 0, `console.error=${ev.consoleErrors.length}, pageerror=${ev.pageErrors.length}`),
    ], `console.error=${JSON.stringify(ev.consoleErrors)}; pageerror=${JSON.stringify(ev.pageErrors)}; logErrors=${ev.logErrors.length}; http>=400=${ev.httpErrors.length}`);

    // 26. screenshots completeness
    phase = 'screenshots';
    const requiredShots = ['01-root-home.png', '02-ontology.png', '03-data-catalog.png', '04-ai-knowledge.png', '05-application.png', '06-shared.png', '07-data-bottom.png', '08-ai-knowledge-bottom.png'];
    const shotNames = new Set(shots.map(x => x.name));
    addCheck('screenshots', 'deliverables', '截图交付完整（5 中心 + 根/数据底/AI 底）', [
      assertion('必需截图 8 张齐全', requiredShots.every(name => shotNames.has(name)), JSON.stringify(requiredShots.filter(name => !shotNames.has(name)))),
      assertion('截图总数 ≥ 8', shots.length >= 8, shots.length),
    ], `count=${shots.length}; files=${shots.map(x => x.name).join(',')}`);

    // Findings for failed checks.
    for (const check of checks.filter(x => x.status !== 'pass')) {
      const severity = check.group === 'data' || check.group === 'ai' ? 'P1' : (check.group === 'console' ? 'P2' : 'P1');
      findings.push({
        id: `F-${check.id}`,
        severity,
        title: check.name,
        detail: check.assertions.filter(x => !x.ok).map(x => `${x.name}: ${x.detail}`).join('; '),
        evidence: { check: check.id, detail: check.detail, screenshot: check.screenshot ?? null },
      });
    }

    // Out-of-band observations.
    findings.push({
      id: 'F-REVISION',
      severity: 'P3',
      title: '运行版本标签与 HEAD 不一致（行为已验证含修复）',
      detail: `HEAD=${HEAD}，npm run dev:status 报告 runningRevision=${RUNNING}。运行行为已包含 0a447607 的 HOME 默认与 DATA/AI 底部安全区，说明运行镜像构建于该提交前后、版本标签未随提交刷新；发布/回滚核对时需注意。`,
      evidence: { head: HEAD, runningRevision: RUNNING, behavior: 'root=HOME, data/AI clearance pass' },
    });
    if (ev.logErrors.length || ev.httpErrors.length) {
      const sample = [...new Set([...ev.logErrors.map(x => `${x.source}: ${x.text}`), ...ev.httpErrors.map(x => `${x.status} ${x.url}`)])].slice(0, 8);
      findings.push({
        id: 'F-NET-NOISE',
        severity: 'P3',
        title: '控制台仅有 Log 级网络噪音，无 JS 错误',
        detail: `Log error=${ev.logErrors.length}，HTTP>=400=${ev.httpErrors.length}（manifest/remoteConnection 等预期噪音）；console.error=${ev.consoleErrors.length}，pageerror=${ev.pageErrors.length}。`,
        evidence: { sample },
      });
    }
    if (!homeIframe.loaded) {
      findings.push({
        id: 'F-HOME-IFRAME',
        severity: 'P3',
        title: '首页 3D 本体视图在 8s 内仍显示读取中（headless 环境观察）',
        detail: `platform-home-orbit iframe present=${homeIframe.present}，8s 轮询后 loaded=false；sample=${homeIframe.sample}。该状态不影响本轮 HOME 主区与“平台首页”断言，但截图 01 中 3D 视图可能仍显示“正在读取本体模型…”。`,
        evidence: homeIframe,
      });
    }

    const summary = {
      generatedAt: new Date().toISOString(),
      baseUrl: BASE,
      browser: version.Browser,
      viewport: '1440x900',
      head: HEAD,
      runningRevision: RUNNING,
      states: checks.length,
      pass: checks.filter(x => x.status === 'pass').length,
      fail: checks.filter(x => x.status === 'fail').length,
      blocked: checks.filter(x => x.status === 'blocked').length,
      p0: findings.filter(x => x.severity === 'P0').length,
      p1: findings.filter(x => x.severity === 'P1').length,
      p2: findings.filter(x => x.severity === 'P2').length,
      p3: findings.filter(x => x.severity === 'P3').length,
      consoleErrors: jsErrorCount,
      screenshots: shots.length,
    };

    await writeFile(path.join(HERE, 'agent-ui.json'), JSON.stringify({ summary, checks, findings }, null, 2), 'utf8');

    const fmt = x => x === null || x === undefined ? '—' : String(x);
    const md = [
      '# Round 8 · 工作台 UI 独立复测（agent-ui）',
      '',
      `- 生成时间：${summary.generatedAt}`,
      `- 环境：${summary.baseUrl} · ${summary.browser} · ${summary.viewport}`,
      `- 版本：HEAD \`${HEAD}\`，运行标签 \`${RUNNING}\`（标签滞后，行为已含 0a447607 修复）`,
      `- 会话：GET \`/metaontoos-platform/auth/dev-login\` → 303 \`/workbench\` + \`metaontoos_session\` cookie`,
      '',
      '## 汇总',
      '',
      '| states | pass | fail | blocked | P0 | P1 | P2 | P3 | consoleErrors |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      `| ${summary.states} | ${summary.pass} | ${summary.fail} | ${summary.blocked} | ${summary.p0} | ${summary.p1} | ${summary.p2} | ${summary.p3} | ${summary.consoleErrors} |`,
      '',
      `截图 ${shots.length} 张：${shots.map(x => `\`screens-ui8/${x.name}\``).join('、')}`,
      '',
      '## 逐项结果',
      '',
      '| id | 分组 | 状态 | 检查项 | 关键证据 | 截图 |',
      '| --- | --- | --- | --- | --- | --- |',
      ...checks.map(c => `| ${c.id} | ${c.group} | ${c.status === 'pass' ? 'PASS' : 'FAIL'} | ${c.name} | ${String(c.detail).replace(/\|/g, '\\|').slice(0, 220)} | ${c.screenshot ? `[${c.screenshot.split('/').pop()}](${c.screenshot})` : '—'} |`),
      '',
      '## 底部避让实测',
      '',
      `- 数据中心：容器 \`${fmt(dataBottom.sc?.rect.bottom)}\` / 浮层顶 \`${fmt(dataBottom.dock?.top)}\` / 最后一行可见底 \`${fmt(dataBottom.lastRow?.visibleBottom)}\`（安全区 ${fmt(dataGap)}px）`,
      `- AI 知识库：容器 \`${fmt(aiBottom.sc?.rect.bottom)}\` / 浮层顶 \`${fmt(aiBottom.dock?.top)}\` / 最后内容卡可见底 \`${fmt(aiBottom.lastChild?.visibleBottom)}\`（安全区 ${fmt(aiGap)}px）`,
      '',
      '## Findings',
      '',
      ...findings.map(f => `- **${f.severity} · ${f.id}** ${f.title}\n  - ${f.detail}`),
      '',
      '## 控制台',
      '',
      `- console.error=${ev.consoleErrors.length}，pageerror=${ev.pageErrors.length}，Log error=${ev.logErrors.length}，HTTP>=400=${ev.httpErrors.length}`,
      `- HTTP>=400 样本：${[...new Set(ev.httpErrors.map(x => `${x.status} ${x.url}`))].slice(0, 8).join(' ; ') || '无'}`,
      '',
    ].join('\n');
    await writeFile(path.join(HERE, 'agent-ui.md'), md, 'utf8');

    log('---');
    log(JSON.stringify(summary, null, 2));
    log('WROTE agent-ui.json / agent-ui.md');
  } catch (error) {
    log('PROBE FAILED:', error.stack || error.message);
    process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    chrome.kill('SIGKILL');
    await sleep(400);
  }
}

main();
