// Round 9 UI verification (read-only): data entries, ontology object workbench tabs, application,
// shared config, AI placeholders, home/deep-link + APP/SHARED composer clearance.
// Reuses the proven Chrome/CDP + dev-login + settle + screenshot skeleton from round7
// (agent-ui-probe.mjs) and the scroll/composer measurement from round8 (agent-ui-p3-retest.mjs).
// Navigation, tab clicks and list selection only. No publish/activate/save/confirm.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://127.0.0.1:3103';
const PORT = 19315;
const SHOTS = path.join(HERE, 'screens-ui9');
const HEAD = process.env.UI9_HEAD ?? '';
const RUNNING = process.env.UI9_RUNNING ?? '';
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) if (existsSync(candidate)) return candidate;
  throw new Error('No local Chromium browser found');
}

class Cdp {
  constructor(ws) {
    this.ws = ws; this.nextId = 1; this.pending = new Map(); this.handlers = new Map();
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
        try { cb(msg.params); } catch { /* listener errors must not fail the probe */ }
      }
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('CDP websocket error')), { once: true });
    });
    return new Cdp(ws);
  }
  on(method, cb) { const list = this.handlers.get(method) ?? []; list.push(cb); this.handlers.set(method, list); }
  send(method, params = {}, timeoutMs = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, timeoutMs);
      this.pending.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch { /* already closed */ } }
}

async function evaluate(cdp, expression, timeoutMs = 15000) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (result.exceptionDetails) {
    throw new Error(`evaluate: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`);
  }
  return result.result.value;
}

const READY = `(() => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const body = t(document.body ? document.body.innerText : '');
  const main = document.querySelector('[data-metaontoos-main]');
  return {
    title: document.title,
    href: location.href,
    pathname: location.pathname,
    search: location.search,
    body,
    bodyLen: body.length,
    main: main ? main.getAttribute('data-metaontoos-main') : null,
    home: !!document.querySelector('[data-testid="platform-home"]'),
    ontoLanding: !!document.querySelector('.ontology-model-landing'),
    ontoWorkbench: !!document.querySelector('[data-testid="ontology-kernel-workbench"]'),
    dialogs: [...document.querySelectorAll('dialog[open], [role="dialog"]')].map(d => t(d.innerText).slice(0, 100)).filter(Boolean),
    alerts: [...document.querySelectorAll('[role="alert"]')].map(el => t(el.innerText).slice(0, 220)).filter(Boolean),
    h1: [...document.querySelectorAll('h1')].map(el => t(el.innerText)).filter(Boolean),
    active: [...document.querySelectorAll('[aria-current="page"]')].map(el => t(el.innerText)).filter(Boolean).slice(0, 8),
    selectedTabs: [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].map(el => t(el.innerText)).filter(Boolean),
    loading: /正在读取|正在加载|Loading plugins|正在初始化|正在准备/.test(body),
    errorText: (body.match(/.{0,40}(?:INVALID_[A-Z_]+|读取失败|加载失败|请求失败|服务不可用|无法加载).{0,60}/) || [])[0] ?? null,
    booting: /正在确认登录会话|正在准备工作台|正在初始化工作台|登录工作台/.test(body),
  };
})()`;

async function snapshot(cdp) {
  try { return await evaluate(cdp, READY, 8000); } catch { return null; }
}

async function settle(cdp, { marker = null, ms = 30000, minLen = 200, expect = null } = {}) {
  const started = Date.now();
  let last = null, stable = 0, prevLen = -1;
  while (Date.now() - started < ms) {
    last = await snapshot(cdp);
    if (last) {
      const ok = last.title === 'HuntianOS' && !last.booting && last.bodyLen >= minLen
        && (!marker || last.body.includes(marker)) && (!expect || expect(last));
      if (ok) {
        stable = last.bodyLen === prevLen ? stable + 1 : 0;
        prevLen = last.bodyLen;
        if (stable >= 2) return { ...last, settled: true };
      } else { stable = 0; prevLen = last.bodyLen; }
    }
    await sleep(300);
  }
  return last ? { ...last, settled: false } : null;
}

async function nav(cdp, pathname, options = {}) {
  try { await cdp.send('Page.navigate', { url: BASE + pathname }, 20000); } catch { /* 303 aborts the navigation promise */ }
  await sleep(900);
  return settle(cdp, options);
}

async function waitFor(cdp, expression, ms = 12000) {
  const started = Date.now();
  while (Date.now() - started < ms) {
    try { if (await evaluate(cdp, expression, 6000)) return true; } catch { /* navigating */ }
    await sleep(250);
  }
  return false;
}

const textOf = sel => `(document.querySelector(${JSON.stringify(sel)})?.innerText ?? '').replace(/\\s+/g, ' ').trim()`;
const countOf = sel => `document.querySelectorAll(${JSON.stringify(sel)}).length`;

async function clickText(cdp, selector, text) {
  return evaluate(cdp, `(() => {
    const t = s => (s || '').replace(/\\s+/g, ' ').trim();
    const buttons = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const target = buttons.find(b => t(b.innerText) === ${JSON.stringify(text)})
      || buttons.find(b => t(b.innerText).includes(${JSON.stringify(text)}));
    if (!target) return { clicked: false, available: buttons.map(b => t(b.innerText)).slice(0, 24) };
    target.click();
    return { clicked: true, label: t(target.innerText) };
  })()`);
}

async function clickFirst(cdp, selector) {
  return evaluate(cdp, `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return { clicked: false };
    el.click();
    return { clicked: true, label: (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120), disabled: Boolean(el.disabled) };
  })()`);
}

async function waitActive(cdp, selector, text, attr, value, ms = 15000) {
  return waitFor(cdp, `(() => {
    const t = s => (s || '').replace(/\\s+/g, ' ').trim();
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(x => t(x.innerText) === ${JSON.stringify(text)});
    return Boolean(el && el.getAttribute(${JSON.stringify(attr)}) === ${JSON.stringify(value)});
  })()`, ms);
}

// Round8 proven measurement: scroll every scroller inside the center to the bottom, then compare the
// last visible content block against the floating composer dock top.
const scrollAndMeasure = mainSelector => `(async () => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const round = n => Math.round(n);
  const rect = el => { const r = el.getBoundingClientRect(); return { top: round(r.top), bottom: round(r.bottom), w: round(r.width), h: round(r.height) }; };
  const main = document.querySelector(${JSON.stringify(mainSelector)});
  if (!main) return { error: 'main-not-found' };
  const isScroll = el => { const cs = getComputedStyle(el); return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4; };
  const collect = () => [main, ...main.querySelectorAll('*')].filter(isScroll);
  const tagged = main.querySelector('[data-metaontoos-scroll]');
  for (let pass = 0; pass < 3; pass++) {
    for (const el of collect()) { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll', { bubbles: true })); }
    if (tagged) tagged.scrollTop = tagged.scrollHeight;
    await new Promise(r => setTimeout(r, 500));
  }
  const cands = collect().filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
    .sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));
  const sc = (tagged && isScroll(tagged)) ? tagged : (cands[0] || tagged || null);
  if (!sc) return { error: 'no-scroller' };
  sc.scrollTop = sc.scrollHeight;
  if (tagged) tagged.scrollTop = tagged.scrollHeight;
  await new Promise(r => setTimeout(r, 400));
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
  return {
    sc: { cls: String(sc.className).slice(0, 60), st: sc.scrollTop, sh: sc.scrollHeight, ch: sc.clientHeight, maxed: sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2, rect: rect(sc) },
    dock: dock ? rect(dock) : null,
    composer: composer ? rect(composer) : null,
    dockTop,
    lastChild: lastChild ? { text: t(lastChild.innerText).slice(0, 80), bottom: round(lastChild.getBoundingClientRect().bottom) } : null,
    contentBottom: round(contentBottom),
    clearance: dockTop === null ? null : round(dockTop - contentBottom),
    bodyLen: t(document.body.innerText).length,
    url: location.pathname + location.search,
  };
})()`;

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const checks = [];
  const shots = [];
  const ev = { consoleErrors: [], pageErrors: [], logErrors: [], httpErrors: [], failures: [] };
  let seq = 0;

  const mark = () => ({ c: ev.consoleErrors.length, p: ev.pageErrors.length, l: ev.logErrors.length, h: ev.httpErrors.length, f: ev.failures.length });
  const since = m => ({
    consoleErrors: ev.consoleErrors.slice(m.c),
    pageErrors: ev.pageErrors.slice(m.p),
    logErrors: ev.logErrors.slice(m.l),
    httpErrors: ev.httpErrors.slice(m.h),
    failures: ev.failures.slice(m.f),
  });
  // Official host shell background probes that 401/403 on every page load in
  // this deployment (also present in round7 raw-ui7.json on HOME and every
  // center): manifest.webmanifest 401, /api/remoteConnection/loginUrl 403.
  // They are host-level noise, not page behavior, so they are reported
  // separately instead of failing each state's clean assertion.
  const BASELINE_NOISE = [/\/manifest\.webmanifest$/, /\/api\/remoteConnection\/loginUrl$/];
  const isBaselineNoise = x => BASELINE_NOISE.some(re => re.test(x.url || ''));
  const severeHttp = list => list.filter(x => !isBaselineNoise(x) && (x.status >= 500 || /\/api\//.test(x.url)));
  const assertion = (name, ok, detail) => ({ name, ok: Boolean(ok), detail: String(detail) });
  const cleanAssert = (code, errors) => {
    const badHttp = severeHttp(errors.httpErrors);
    return assertion('无 console.error / pageerror / 失败请求',
      errors.consoleErrors.length === 0 && errors.pageErrors.length === 0 && errors.failures.length === 0 && badHttp.length === 0,
      `console=${errors.consoleErrors.length};pageerror=${errors.pageErrors.length};fail=${errors.failures.length};http=${badHttp.length}${badHttp.length ? ':' + badHttp.map(x => x.status + ' ' + x.url).slice(0, 3).join(' | ') : ''}`);
  };

  async function shot(cdp, name) {
    try {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, 20000);
      await writeFile(path.join(SHOTS, name), Buffer.from(data, 'base64'));
      const rel = `screens-ui9/${name}`;
      shots.push(rel);
      return rel;
    } catch (error) { return `screenshot-failed:${error.message}`; }
  }

  function addCheck({ id, group, state, name, assertions, detail = '', screenshot = null, severity = 'P2', errors = null, blockedReason = null }) {
    seq += 1;
    const check = {
      id: id ?? `U9-${String(seq).padStart(2, '0')}`, group, state, name,
      severity,
      status: blockedReason ? 'blocked' : (assertions.every(x => x.ok) ? 'pass' : 'fail'),
      assertions, detail, screenshot,
      ...(blockedReason ? { blockedReason } : {}),
      ...(errors ? { errors } : {}),
    };
    checks.push(check);
    console.log(`${check.status.toUpperCase().padEnd(7)} ${check.id} ${check.name}${screenshot ? ` [${path.basename(screenshot)}]` : ''}`);
    return check;
  }

  const userDataDir = path.join(os.tmpdir(), `r9-ui9-${process.pid}-${Date.now()}`);
  const chromePath = findChrome();
  const chrome = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage',
    '--disable-extensions', '--hide-scrollbars', '--window-size=1440,900', 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });

  let cdp = null;
  let browserVersion = null;
  try {
    let version = null;
    for (let i = 0; i < 100 && !version; i++) {
      try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(250); }
    }
    if (!version) throw new Error('Chrome DevTools endpoint did not come up');
    browserVersion = version.Browser;
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);

    cdp.on('Runtime.consoleAPICalled', p => {
      if (p.type !== 'error') return;
      ev.consoleErrors.push((p.args ?? []).map(a => a.value ?? a.description ?? a.type).join(' ').slice(0, 500));
    });
    cdp.on('Runtime.exceptionThrown', p => {
      const d = p.exceptionDetails ?? {};
      ev.pageErrors.push(String(d.exception?.description ?? d.text ?? 'exception').slice(0, 800));
    });
    cdp.on('Log.entryAdded', p => {
      const e = p.entry ?? {};
      if (e.level !== 'error') return;
      if (e.source === 'network') ev.httpErrors.push({ status: 0, url: `${e.text || ''} ${e.url || ''}`.slice(0, 300) });
      else ev.logErrors.push(String(e.text ?? '').slice(0, 400));
    });
    cdp.on('Network.responseReceived', p => {
      const status = p.response?.status ?? 0;
      const url = p.response?.url ?? '';
      if (status >= 400 && !/favicon|\.map(\?|$)/.test(url)) ev.httpErrors.push({ status, url: url.slice(0, 300) });
    });
    cdp.on('Network.loadingFailed', p => {
      if (p.blockedReason || p.errorText === 'net::ERR_ABORTED') return;
      ev.failures.push({ errorText: p.errorText, type: p.type });
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // ---- login ----
    try { await cdp.send('Page.navigate', { url: `${BASE}/metaontoos-platform/auth/dev-login` }, 15000); } catch { /* 303 */ }
    await sleep(1200);
    let home = await settle(cdp, { marker: '平台首页', ms: 25000, expect: s => s.main === 'HOME' && s.home });
    if (!home || !home.settled) {
      home = await nav(cdp, '/workbench', { marker: '平台首页', ms: 25000, expect: s => s.main === 'HOME' && s.home });
    }
    await shot(cdp, 'U9-00-login-home.png');

    // ---- U9-01 home deep link ----
    {
      const m = mark();
      const s = await nav(cdp, '/workbench', { marker: '平台首页', ms: 30000, expect: x => x.main === 'HOME' && x.home });
      const img = await shot(cdp, 'U9-01-home.png');
      const errors = since(m);
      addCheck({
        group: 'home', state: 'HOME', name: '/workbench 落 HOME，无空会话壳', severity: 'P1', errors,
        assertions: [
          assertion('main=HOME', s?.main === 'HOME', String(s?.main)),
          assertion('platform-home 呈现', s?.home === true, String(s?.home)),
          assertion('正文含「平台首页」', (s?.body ?? '').includes('平台首页'), String((s?.body ?? '').slice(0, 80))),
          assertion('正文不含「选择工作区」', !(s?.body ?? '').includes('选择工作区'), ''),
          assertion('URL 干净（无 panel/area）', s?.pathname === '/workbench' && s?.search === '', `${s?.pathname}${s?.search}`),
          cleanAssert('clean', errors),
        ],
        detail: `url=${s?.pathname ?? ''}${s?.search ?? ''}; bodyLen=${s?.bodyLen ?? 0}; h1=${JSON.stringify(s?.h1?.slice(0, 2) ?? [])}`,
        screenshot: img,
      });
    }

    // ---- Data center: 数据接入 / 待处理 / 运行记录 ----
    const dataSettled = await nav(cdp, '/workbench/data/catalog', { marker: '数据目录', ms: 30000, expect: s => s.main === 'DATA' });
    const dataReady = Boolean(dataSettled?.settled);
    const dataTabs = [
      { id: 'U9-02', state: 'DATA/access', text: '数据接入', file: 'U9-02-data-access.png' },
      { id: 'U9-03', state: 'DATA/issues', text: '待处理', file: 'U9-03-data-issues.png' },
      { id: 'U9-04', state: 'DATA/runs', text: '运行记录', file: 'U9-04-data-runs.png' },
    ];
    for (const item of dataTabs) {
      const m = mark();
      const click = await clickText(cdp, '.moo-data-work-nav button', item.text);
      const active = click.clicked && await waitActive(cdp, '.moo-data-work-nav button', item.text, 'aria-current', 'page', 15000);
      await sleep(800);
      const s = await settle(cdp, { minLen: 200, ms: 20000 });
      const pane = await evaluate(cdp, `${textOf('.moo-data-center-content')}.slice(0, 500)`).catch(() => '');
      const img = await shot(cdp, item.file);
      const errors = since(m);
      addCheck({
        id: item.id, group: 'data', state: item.state, name: `数据中心 · ${item.text} 可打开且无错误`, severity: 'P2', errors,
        assertions: [
          assertion('落到 DATA 主区', s?.main === 'DATA', String(s?.main)),
          assertion('入口已点击', click.clicked, JSON.stringify(click.available ?? click.label ?? '')),
          assertion('入口高亮 aria-current=page', active, String(active)),
          assertion('内容区有内容', (pane ?? '').length > 40, `paneLen=${(pane ?? '').length}`),
          assertion('无错误提示/错误文案', (s?.alerts?.length ?? 0) === 0 && !s?.errorText, `alerts=${JSON.stringify(s?.alerts ?? [])}; error=${s?.errorText ?? 'null'}`),
          assertion('已结束加载', !s?.loading, String(s?.loading)),
          cleanAssert('clean', errors),
        ],
        detail: `url=${s?.pathname ?? ''}; pane=${(pane ?? '').slice(0, 260)}`,
        screenshot: img,
      });
    }
    if (!dataReady) {
      addCheck({
        id: 'DATA-ROOT', group: 'data', state: 'DATA', name: '数据中心根页面未就绪（前置状态）', severity: 'P1',
        assertions: [assertion('数据中心落地', false, 'data-catalog 未在 30s 内就绪')], detail: `main=${dataSettled?.main ?? 'null'}`,
      });
    }

    // ---- Ontology: landing -> object workbench -> tabs -> graph ----
    const ontoSettled = await nav(cdp, '/workbench/ontology/model', { marker: '本体列表', ms: 30000, expect: s => s.main === 'ONTO' });
    const ontoReady = Boolean(ontoSettled?.settled);
    {
      const m = mark();
      const rows = await evaluate(cdp, countOf('.model-object-list .model-object-row')).catch(() => 0);
      const landingText = await evaluate(cdp, `${textOf('.ontology-model-landing')}.slice(0, 400)`).catch(() => '');
      const ontoRoot = await evaluate(cdp, `!!document.querySelector('.ontology-center-page')`).catch(() => false);
      const img = await shot(cdp, 'U9-05-onto-landing.png');
      const errors = since(m);
      addCheck({
        group: 'ontology', state: 'ONTO/list', name: '本体中心 · 本体列表呈现', severity: 'P2', errors,
        assertions: [
          assertion('落到 ONTO 主区', ontoSettled?.main === 'ONTO' || ontoRoot === true, `main=${ontoSettled?.main}; centerPage=${ontoRoot}`),
          assertion('对象卡片 ≥ 10', rows >= 10, `rows=${rows}`),
          assertion('含生效版本/对象总数', /生效版本/.test(landingText) && /个本体对象/.test(landingText), landingText.slice(0, 180)),
          cleanAssert('clean', errors),
        ],
        detail: `rows=${rows}; centerPage=${ontoRoot}; main=${ontoSettled?.main}; 注：本体中心根容器未设置 data-metaontoos-main（其他中心均有），探针回退 .ontology-center-page; text=${landingText.slice(0, 200)}`,
        screenshot: img,
      });
    }
    const openFirst = await clickFirst(cdp, '.model-object-list .model-object-row');
    await sleep(800);
    const wb = await settle(cdp, { marker: '本体工作台', ms: 25000, expect: s => s.ontoWorkbench || /本体工作台/.test(s.body) });
    {
      const m = mark();
      const tabs = await evaluate(cdp, `[...document.querySelectorAll('.moo-object-tabs button[role="tab"]')].map(b => b.innerText.trim())`).catch(() => []);
      const img = await shot(cdp, 'U9-06-onto-workbench.png');
      const errors = since(m);
      addCheck({
        id: 'U9-06', group: 'ontology', state: 'ONTO/workbench', name: '本体中心 · 对象工作台打开（概览）', severity: 'P2', errors,
        assertions: [
          assertion('打开对象工作台', Boolean(wb?.ontoWorkbench), `ontoWorkbench=${String(wb?.ontoWorkbench)}; body=${(wb?.body ?? '').slice(0, 60)}`),
          assertion('对象 tab 齐全（概览/属性/关系/动作/规则/来源）', ['概览', '属性', '关系', '动作与编排', '规则与取值', '数据源绑定'].every(x => tabs.includes(x)), JSON.stringify(tabs)),
          assertion('当前 tab=概览', (wb?.selectedTabs ?? []).includes('概览'), JSON.stringify(wb?.selectedTabs ?? [])),
          assertion('无错误提示/错误文案', (wb?.alerts?.length ?? 0) === 0 && !wb?.errorText, `alerts=${JSON.stringify(wb?.alerts ?? [])}; error=${wb?.errorText ?? 'null'}`),
          cleanAssert('clean', errors),
        ],
        detail: `click=${JSON.stringify(openFirst)}; tabs=${JSON.stringify(tabs)}; h1=${JSON.stringify(wb?.h1?.slice(0, 3) ?? [])}`,
        screenshot: img,
      });
    }
    const ontoTabCases = [
      { id: 'U9-07', state: 'ONTO/properties', text: '属性', panel: 'moo-object-properties', file: 'U9-07-onto-properties.png' },
      { id: 'U9-08', state: 'ONTO/relations', text: '关系', panel: 'moo-object-relations', file: 'U9-08-onto-relations.png' },
      { id: 'U9-09', state: 'ONTO/actions', text: '动作与编排', panel: 'moo-object-actions', file: 'U9-09-onto-actions.png' },
      { id: 'U9-10', state: 'ONTO/rules', text: '规则与取值', panel: 'moo-object-rules', file: 'U9-10-onto-rules.png' },
      { id: 'U9-11', state: 'ONTO/bindings', text: '数据源绑定', panel: 'moo-object-bindings', file: 'U9-11-onto-bindings.png' },
    ];
    for (const item of ontoTabCases) {
      const m = mark();
      const click = await clickText(cdp, '.moo-object-tabs button[role="tab"]', item.text);
      const active = click.clicked && await waitActive(cdp, '.moo-object-tabs button[role="tab"]', item.text, 'aria-selected', 'true', 15000);
      await sleep(600);
      const s = await settle(cdp, { minLen: 200, ms: 15000 });
      const panelInfo = await evaluate(cdp, `(()=>{const t=document.querySelector('.moo-object-tabs button[role="tab"][aria-selected="true"]');const id=t?t.getAttribute('aria-controls'):null;const el=id?document.getElementById(id):null;return {controls:id,exists:Boolean(el),text:(el?el.innerText:'').replace(/\\s+/g,' ').slice(0,400)};})()`).catch(() => ({ controls: null, exists: false, text: '' }));
      const img = await shot(cdp, item.file);
      const errors = since(m);
      addCheck({
        id: item.id, group: 'ontology', state: item.state, name: `对象工作台 · ${item.text} tab 只读打开`, severity: 'P2', errors,
        assertions: [
          assertion('tab 已点击', click.clicked, JSON.stringify(click.available ?? click.label ?? '')),
          assertion('tab aria-selected=true', active, String(active)),
          assertion('选中 tab 控制对应面板', panelInfo.controls === item.panel, `controls=${panelInfo.controls}; expect=${item.panel}`),
          assertion('面板存在且有专属内容', panelInfo.exists === true && (panelInfo.text ?? '').length > 30, `exists=${panelInfo.exists}; len=${(panelInfo.text ?? '').length}`),
          assertion('无错误提示/错误文案', (s?.alerts?.length ?? 0) === 0 && !s?.errorText, `alerts=${JSON.stringify(s?.alerts ?? [])}; error=${s?.errorText ?? 'null'}`),
          cleanAssert('clean', errors),
        ],
        detail: `panelId=${panelInfo.controls}; text=${(panelInfo.text ?? '').slice(0, 240)}`,
        screenshot: img,
      });
    }
    {
      const m = mark();
      const click = await clickText(cdp, '.moo-ontology-business-nav button', '本体图谱');
      const active = click.clicked && await waitActive(cdp, '.moo-ontology-business-nav button', '本体图谱', 'aria-current', 'page', 15000);
      await sleep(700);
      const s = await settle(cdp, { minLen: 200, ms: 15000 });
      const panel = await evaluate(cdp, `${textOf('.moo-object-content')}.slice(0, 400)`).catch(() => '');
      const img = await shot(cdp, 'U9-12-onto-graph.png');
      const errors = since(m);
      addCheck({
        group: 'ontology', state: 'ONTO/graph', name: '对象工作台 · 本体图谱页签', severity: 'P2', errors,
        assertions: [
          assertion('页签已点击', click.clicked, JSON.stringify(click.available ?? click.label ?? '')),
          assertion('页签高亮', active, String(active)),
          assertion('页面有内容', (panel ?? '').length > 40, `panelLen=${(panel ?? '').length}`),
          cleanAssert('clean', errors),
        ],
        detail: `panel=${(panel ?? '').slice(0, 220)}`,
        screenshot: img,
      });
    }

    // ---- Application center ----
    const appSettled = await nav(cdp, '/workbench/application', { marker: '应用中心', ms: 30000, expect: s => s.main === 'APP' });
    {
      const m = mark();
      const proposals = await evaluate(cdp, countOf('.moo-app-list-item')).catch(() => 0);
      const selects = await evaluate(cdp, countOf('.moo-app-compose select')).catch(() => 0);
      const img = await shot(cdp, 'U9-13-app-proposals.png');
      const errors = since(m);
      addCheck({
        group: 'application', state: 'APP/proposals', name: '应用中心 · 业务提案与正式动作', severity: 'P2', errors,
        assertions: [
          assertion('落到 APP 主区', appSettled?.main === 'APP', String(appSettled?.main)),
          assertion('含「正式动作与查询」', (appSettled?.body ?? '').includes('正式动作与查询'), (appSettled?.body ?? '').slice(0, 80)),
          assertion('含「持久化提案」', (appSettled?.body ?? '').includes('持久化提案'), ''),
          assertion('正式动作选择器存在', selects >= 1, `selects=${selects}`),
          assertion('无应用能力错误告警', !(appSettled?.body ?? '').includes('无法加载'), `alerts=${JSON.stringify(appSettled?.alerts ?? [])}`),
          cleanAssert('clean', errors),
        ],
        detail: `proposals=${proposals}; selects=${selects}; url=${appSettled?.pathname ?? ''}`,
        screenshot: img,
      });
    }
    {
      const m = mark();
      const click = await clickFirst(cdp, '.moo-app-list-item');
      let settled = null;
      if (click.clicked) {
        await sleep(900);
        settled = await settle(cdp, { marker: '提案与执行证据', ms: 20000 });
      }
      const img = await shot(cdp, 'U9-14-app-proposal-detail.png');
      const errors = since(m);
      const detailText = await evaluate(cdp, `${textOf('.moo-app-detail')}.slice(0, 700)`).catch(() => '');
      if (!click.clicked) {
        addCheck({
          group: 'application', state: 'APP/proposal-detail', name: '应用中心 · 提案详情（列表为空）', severity: 'P2',
          assertions: [assertion('存在可打开的提案', false, '无 .moo-app-list-item')], detail: '持久化提案列表为空，详情未验证', screenshot: img, blockedReason: '持久化提案列表为空',
        });
      } else {
        addCheck({
          group: 'application', state: 'APP/proposal-detail', name: '应用中心 · 提案详情读取（不点确认）', severity: 'P2', errors,
          assertions: [
            assertion('提案已点击', click.clicked, String(click.label)),
            assertion('详情出现「提案与执行证据」', (detailText ?? '').includes('提案与执行证据'), (detailText ?? '').slice(0, 140)),
            assertion('详情含目标筛选/审计区', /目标筛选条件|不可变审计/.test(detailText ?? ''), (detailText ?? '').slice(0, 120)),
            cleanAssert('clean', errors),
          ],
          detail: `detail=${(detailText ?? '').slice(0, 320)}`,
          screenshot: img,
        });
      }
    }
    {
      const m = mark();
      const click = await clickText(cdp, '.moo-app-tabs button', '应用编排');
      const active = click.clicked && await waitActive(cdp, '.moo-app-tabs button', '应用编排', 'aria-pressed', 'true', 15000);
      await sleep(800);
      const s = await settle(cdp, { marker: '应用编排', ms: 20000 });
      const apps = await evaluate(cdp, countOf('[data-testid="application-authoring-list-item"]')).catch(() => 0);
      const img = await shot(cdp, 'U9-15-app-authoring.png');
      const errors = since(m);
      addCheck({
        group: 'application', state: 'APP/authoring', name: '应用中心 · 应用列表（应用编排）', severity: 'P2', errors,
        assertions: [
          assertion('页签已点击', click.clicked, String(click.available ?? click.label ?? '')),
          assertion('aria-pressed=true', active, String(active)),
          assertion('应用编排面板呈现', (s?.body ?? '').includes('应用编排'), (s?.body ?? '').slice(0, 80)),
          assertion('无错误提示/错误文案', (s?.alerts?.length ?? 0) === 0 && !s?.errorText, `alerts=${JSON.stringify(s?.alerts ?? [])}; error=${s?.errorText ?? 'null'}`),
          cleanAssert('clean', errors),
        ],
        detail: `apps=${apps}; url=${s?.pathname ?? ''}`,
        screenshot: img,
      });
    }
    {
      const m = mark();
      const click = await clickFirst(cdp, '[data-testid="application-authoring-list-item"]');
      let status = '';
      if (click.clicked) {
        await waitFor(cdp, `document.querySelector('[data-testid="application-authoring-status"]') !== null`, 12000);
        status = await evaluate(cdp, `${textOf('[data-testid="application-authoring-status"]')}.slice(0, 200)`).catch(() => '');
      }
      const nameValue = await evaluate(cdp, `document.querySelector('[data-testid="application-authoring-name"]')?.value ?? null`).catch(() => null);
      const img = await shot(cdp, 'U9-16-app-authoring-detail.png');
      const errors = since(m);
      if (!click.clicked) {
        addCheck({
          group: 'application', state: 'APP/authoring-detail', name: '应用中心 · 应用详情（列表为空）', severity: 'P2',
          assertions: [assertion('存在可打开的应用', false, '无 application-authoring-list-item')], detail: '应用列表为空，详情未验证', screenshot: img, blockedReason: '应用列表为空',
        });
      } else {
        addCheck({
          group: 'application', state: 'APP/authoring-detail', name: '应用中心 · 应用详情（只读）', severity: 'P2', errors,
          assertions: [
            assertion('应用已点击', click.clicked, String(click.label)),
            assertion('状态行呈现', (status ?? '').length > 0, status),
            assertion('名称输入框有值', typeof nameValue === 'string' && nameValue.length > 0, String(nameValue)),
            assertion('无错误提示/错误文案', !/读取失败|加载失败|请求失败|服务不可用/.test(status), status),
            cleanAssert('clean', errors),
          ],
          detail: `status=${status}; name=${String(nameValue).slice(0, 40)}`,
          screenshot: img,
        });
      }
    }

    // ---- Shared config ----
    const sharedSettled = await nav(cdp, '/workbench/shared', { marker: '共享配置', ms: 30000, expect: s => s.main === 'SHARED' });
    const sharedTabs = [
      { id: 'U9-17', state: 'SHARED/roles', text: '角色与授权', file: 'U9-17-shared-roles.png' },
      { id: 'U9-18', state: 'SHARED/policies', text: '执行策略', file: 'U9-18-shared-policies.png' },
      { id: 'U9-19', state: 'SHARED/credentials', text: '凭据引用', file: 'U9-19-shared-credentials.png' },
      { id: 'U9-20', state: 'SHARED/settings', text: '公共参数', file: 'U9-20-shared-settings.png' },
    ];
    for (const item of sharedTabs) {
      const m = mark();
      const click = await clickText(cdp, '.moo-shared-sidebar button', item.text);
      const active = click.clicked && await waitActive(cdp, '.moo-shared-sidebar button', item.text, 'aria-current', 'page', 15000);
      await sleep(700);
      const s = await settle(cdp, { minLen: 200, ms: 20000 });
      const mainText = await evaluate(cdp, `${textOf('.moo-shared-main')}.slice(0, 600)`).catch(() => '');
      const img = await shot(cdp, item.file);
      const errors = since(m);
      addCheck({
        id: item.id, group: 'shared', state: item.state, name: `共享配置 · ${item.text}`, severity: 'P2', errors,
        assertions: [
          assertion('落到 SHARED 主区', s?.main === 'SHARED', String(s?.main)),
          assertion('主题已点击并高亮', click.clicked && active, `click=${click.clicked}; active=${active}`),
          assertion(`标题为「${item.text}」`, (s?.h1 ?? []).includes(item.text), JSON.stringify(s?.h1?.slice(0, 3) ?? [])),
          assertion('主体有内容', (mainText ?? '').length > 80, `len=${(mainText ?? '').length}`),
          assertion('无错误提示/错误文案', (s?.alerts?.length ?? 0) === 0 && !s?.errorText, `alerts=${JSON.stringify(s?.alerts ?? [])}; error=${s?.errorText ?? 'null'}`),
          cleanAssert('clean', errors),
        ],
        detail: `h1=${JSON.stringify(s?.h1?.slice(0, 2) ?? [])}; text=${(mainText ?? '').slice(0, 220)}`,
        screenshot: img,
      });
    }
    if (!sharedSettled?.settled) {
      addCheck({
        id: 'SHARED-ROOT', group: 'shared', state: 'SHARED', name: '共享配置根页面未就绪（前置状态）', severity: 'P1',
        assertions: [assertion('共享配置落地', false, 'shared 未在 30s 内就绪')], detail: `main=${sharedSettled?.main ?? 'null'}`,
      });
    }

    // ---- AI center ----
    const aiSettled = await nav(cdp, '/workbench/ai/knowledge', { marker: '知识库', ms: 30000, expect: s => s.main === 'AI' });
    const aiCases = [
      { id: 'U9-21', state: 'AI/employees', area: 'employees', label: '数字员工', file: 'U9-21-ai-employees.png', expect: '新建数字员工' },
      { id: 'U9-22', state: 'AI/tasks', area: 'tasks', label: '任务与测评', file: 'U9-22-ai-tasks.png', expect: '' },
      { id: 'U9-23', state: 'AI/connections', area: 'connections', label: 'A2A / MCP 连接', file: 'U9-23-ai-connections.png', expect: '暂未开放' },
    ];
    for (const item of aiCases) {
      const m = mark();
      const click = await evaluate(cdp, `(() => {
        const el = document.querySelector('[data-ai-area="${item.area}"]');
        if (!el) return { clicked: false, available: [...document.querySelectorAll('[data-ai-area]')].map(x => x.getAttribute('data-ai-area')) };
        el.click();
        return { clicked: true };
      })()`);
      const active = click.clicked && await waitFor(cdp, `document.querySelector('[data-ai-area="${item.area}"][aria-current="page"]') !== null`, 15000);
      await sleep(700);
      const s = await settle(cdp, { minLen: 200, ms: 20000 });
      let sectionInfo = { exists: false, text: '' };
      for (let i = 0; i < 24; i += 1) {
        sectionInfo = await evaluate(cdp, `(()=>{const sec=[...document.querySelectorAll('.moo-ai-page > section')].find(x=>!x.hidden);return {exists:Boolean(sec),text:(sec?sec.innerText:'').replace(/\\s+/g,' ').slice(0,400)};})()`).catch(() => ({ exists: false, text: '' }));
        if (sectionInfo.exists && !/正在读取/.test(sectionInfo.text ?? '')) break;
        await sleep(500);
      }
      const img = await shot(cdp, item.file);
      const errors = since(m);
      addCheck({
        id: item.id, group: 'ai', state: item.state, name: `AI 中心 · ${item.label}`, severity: item.area === 'connections' ? 'P3' : 'P2', errors,
        assertions: [
          assertion('落到 AI 主区', s?.main === 'AI', String(s?.main)),
          assertion('区域已点击并高亮', click.clicked && active, `click=${click.clicked}; active=${active}`),
          assertion('选中区域面板渲染', sectionInfo.exists === true && (sectionInfo.text ?? '').length > 10, `exists=${sectionInfo.exists}; len=${(sectionInfo.text ?? '').length}`),
          ...(item.expect
            ? [assertion(`区域正文含「${item.expect}」`, (sectionInfo.text ?? '').includes(item.expect), (sectionInfo.text ?? '').slice(0, 160))]
            : [assertion('读取态已结束（非「正在读取」）', !/正在读取/.test(sectionInfo.text ?? ''), (sectionInfo.text ?? '').slice(0, 160))]),
          assertion('无错误提示/错误文案', (s?.alerts?.length ?? 0) === 0 && !s?.errorText, `alerts=${JSON.stringify(s?.alerts ?? [])}; error=${s?.errorText ?? 'null'}`),
          cleanAssert('clean', errors),
        ],
        detail: `url=${s?.pathname ?? ''}; section=${(sectionInfo.text ?? '').slice(0, 220)}`,
        screenshot: img,
      });
    }
    if (!aiSettled?.settled) {
      addCheck({
        id: 'AI-ROOT', group: 'ai', state: 'AI', name: 'AI 中心根页面未就绪（前置状态）', severity: 'P1',
        assertions: [assertion('AI 中心落地', false, 'ai/knowledge 未在 30s 内就绪')], detail: `main=${aiSettled?.main ?? 'null'}`,
      });
    }

    // ---- Composer clearance: APP / SHARED bottom ----
    const bottoms = [
      { id: 'U9-24', state: 'APP/bottom', route: '/workbench/application', marker: '正式动作与查询', main: '[data-metaontoos-main="APP"]', area: 'APP', file: 'U9-24-app-bottom.png' },
      { id: 'U9-25', state: 'SHARED/bottom', route: '/workbench/shared', marker: '共享配置', main: '[data-metaontoos-main="SHARED"]', area: 'SHARED', file: 'U9-25-shared-bottom.png' },
    ];
    for (const item of bottoms) {
      const m = mark();
      const s = await nav(cdp, item.route, { marker: item.marker, ms: 30000 });
      await sleep(1000);
      await evaluate(cdp, `(async () => { for (const el of document.querySelectorAll('*')) { const cs = getComputedStyle(el); if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) { el.scrollTop = el.scrollHeight; } } })()`, 8000).catch(() => {});
      const measure = await evaluate(cdp, scrollAndMeasure(item.main), 30000).catch(e => ({ error: e.message }));
      const img = await shot(cdp, item.file);
      const errors = since(m);
      addCheck({
        id: item.id, group: item.area.toLowerCase(), state: item.state, name: `${item.area} 底部不被聊天 composer 遮挡`, severity: 'P1', errors,
        assertions: [
          assertion('落到主区', s?.main === item.area, String(s?.main)),
          assertion('滚动到容器底部', measure?.sc?.maxed === true, JSON.stringify(measure?.sc ?? null)),
          assertion('聊天浮层存在', Boolean(measure?.dock), JSON.stringify(measure?.dock ?? null)),
          assertion('内容底 < 浮层顶（clearance>0）', typeof measure?.clearance === 'number' && measure.clearance > 0, `contentBottom=${measure?.contentBottom}; dockTop=${measure?.dockTop}; clearance=${measure?.clearance}`),
          cleanAssert('clean', errors),
        ],
        detail: `sc=${JSON.stringify(measure?.sc ?? null)}; last=${JSON.stringify(measure?.lastChild ?? null)}; bodyLen=${measure?.bodyLen ?? 0}`,
        screenshot: img,
      });
    }

    // ---- Revision ----
    {
      const norm = v => String(v ?? '').slice(0, 8);
      const same = Boolean(HEAD && RUNNING) && norm(HEAD) === norm(RUNNING);
      addCheck({
        id: 'REV-01', group: 'revision', state: 'REV', name: '运行版本与 HEAD 一致', severity: 'P1',
        assertions: [assertion('runningRevision = HEAD', same, `running=${norm(RUNNING)}; head=${norm(HEAD)}`)],
        detail: `HEAD=${HEAD || '(unset)'}; running=${RUNNING || '(unset)'}; UI 验证覆盖的是运行版本，不是 HEAD 源码`,
      });
    }

    // ---- Console / network aggregate ----
    {
      addCheck({
        id: 'LOG-01', group: 'console', state: 'LOG', name: '全程无 console.error / pageerror / 5xx', severity: 'P1',
        assertions: [
          assertion('console.error = 0', ev.consoleErrors.length === 0, JSON.stringify(ev.consoleErrors.slice(0, 3))),
          assertion('pageerror = 0', ev.pageErrors.length === 0, JSON.stringify(ev.pageErrors.slice(0, 2))),
          assertion('网络失败 = 0', ev.failures.length === 0, JSON.stringify(ev.failures.slice(0, 3))),
          assertion('HTTP>=500 = 0', ev.httpErrors.filter(x => x.status >= 500).length === 0, JSON.stringify(ev.httpErrors.filter(x => x.status >= 500).slice(0, 3))),
        ],
        detail: `console=${ev.consoleErrors.length};pageerror=${ev.pageErrors.length};log=${ev.logErrors.length};http>=400=${ev.httpErrors.length};fail=${ev.failures.length}`,
      });
    }
  } finally {
    if (cdp) cdp.close();
    try { chrome.kill(); } catch { /* already gone */ }
    await sleep(400);

    const failed = checks.filter(c => c.status === 'fail');
    const blocked = checks.filter(c => c.status === 'blocked');
    const passed = checks.filter(c => c.status === 'pass');
    const sev = level => failed.filter(c => c.severity === level).length;
    const findings = failed.map(c => ({
      id: `${c.id}-F`, checkId: c.id, severity: c.severity, state: c.state, title: c.name,
      detail: (c.assertions ?? []).filter(a => !a.ok).map(a => `${a.name}: ${a.detail}`).join(' | ').slice(0, 900),
      evidence: c.screenshot ?? null,
    }));
    if (blocked.length) {
      findings.push({
        id: 'BLOCKED-01', checkId: blocked.map(c => c.id).join(','), severity: 'P2', state: 'BLOCKED',
        title: '部分状态因数据为空未验证', detail: blocked.map(c => `${c.id} ${c.name}: ${c.blockedReason}`).join(' | ').slice(0, 700), evidence: null,
      });
    }
    const revCheck = checks.find(c => c.group === 'revision');
    if (revCheck && revCheck.status === 'fail') {
      findings.unshift({
        id: 'ENV-REV', checkId: revCheck.id, severity: 'P1', state: 'ENV',
        title: '运行版本与 HEAD 不一致（UI 验收对象为旧构建）',
        detail: revCheck.detail, evidence: null,
      });
    }
    const order = { P0: 0, P1: 1, P2: 2, P3: 3 };
    findings.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));

    const generatedAt = new Date().toISOString();
    const report = {
      generatedAt,
      baseUrl: BASE,
      viewport: '1440x900',
      browser: browserVersion,
      head: HEAD || null,
      runningRevision: RUNNING || null,
      summary: {
        states: checks.length,
        pass: passed.length,
        fail: failed.length,
        blocked: blocked.length,
        p0: sev('P0'), p1: sev('P1'), p2: sev('P2'), p3: sev('P3'),
        consoleErrors: ev.consoleErrors.length,
        pageErrors: ev.pageErrors.length,
        httpErrors: ev.httpErrors.length,
        baselineHttpNoise: ev.httpErrors.filter(isBaselineNoise).length,
        failures: ev.failures.length,
        screenshots: shots.length,
      },
      checks,
      findings,
      console: ev,
      screenshots: shots,
    };
    await writeFile(path.join(HERE, 'agent-ui9.json'), JSON.stringify(report, null, 2), 'utf8');

    const now = generatedAt;
    const lines = [
      '# Round 9 · UI 复测（数据中心入口 / 本体工作台 / 应用 / 共享 / AI / 深链）',
      '',
      `- 时间：${now}`,
      `- 环境：${BASE} · Chrome ${browserVersion} · 1440x900`,
      `- 版本：HEAD \`${normRev(HEAD)}\` · running \`${normRev(RUNNING)}\`${normRev(HEAD) === normRev(RUNNING) ? '' : ' · **不一致**'}`,
      `- 结果：${checks.length} 状态 / ${passed.length} pass / ${failed.length} fail / ${blocked.length} blocked / P0 ${sev('P0')} / P1 ${sev('P1')} / P2 ${sev('P2')} / P3 ${sev('P3')}`,
      `- console.error ${ev.consoleErrors.length} · pageerror ${ev.pageErrors.length} · HTTP>=400 ${ev.httpErrors.length}（其中宿主 shell 背景噪声 ${ev.httpErrors.filter(isBaselineNoise).length}：manifest.webmanifest 401 / remoteConnection/loginUrl 403，round7 起每页均存在） · 网络失败 ${ev.failures.length}`,
      '',
      '| ID | 状态 | 结果 | 检查项 | 严重级 | 证据 | 截图 |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...checks.map(c => `| ${c.id} | ${c.state} | ${c.status.toUpperCase()} | ${c.name} | ${c.status === 'fail' ? c.severity : '—'} | ${(c.detail ?? '').replace(/\|/g, '\\|').slice(0, 260)} | ${c.screenshot ? `[${path.basename(c.screenshot)}](${c.screenshot})` : '—'} |`),
      '',
      '## 发现（仅可复现）',
      '',
      ...(findings.length ? findings.map(f => `- **${f.severity}** ${f.id} ${f.title} — ${f.detail}`) : ['- 无失败项。']),
      '',
      '## 边界',
      '',
      '- 仅只读：导航、页签点击、列表选中；未发布/激活/保存/确认任何写操作。',
      '- 宿主 shell 背景噪声：`/manifest.webmanifest` 401 与 `/api/remoteConnection/loginUrl` 403 在每个页面（含 HOME）重复出现，round7 `raw-ui7.json` 已有同样记录；仓库网关白名单仅放行 `remoteConnection/status`（`integrations/dsh-workbench/src/personal-runtime-policy.mjs:63` 注释 GitHub #92 D1），因此 loginUrl 403 属既有噪声，未计入各页面 clean 断言。',
      '- 本体中心根容器 `OntologyCenterPage.tsx:50` 为 `.ontology-center-page`，未设置其他中心都有的 `data-metaontoos-main`；探针回退用 `.ontology-center-page` 判定落地，属测试钩子不一致（P3 观察），不影响用户可见功能。',
      '- 本体 tab 映射：任务中的「流程」→「动作与编排」，「来源」→「数据源绑定」；对象 tab 名称取自 `objectTabs`。',
      `- 截图目录：\`screens-ui9/\`（${shots.length} 张）。`,
      '',
    ];
    await writeFile(path.join(HERE, 'agent-ui9.md'), lines.join('\n'), 'utf8');
    console.log('---');
    console.log(JSON.stringify(report.summary, null, 2));
    console.log('WROTE agent-ui9.json / agent-ui9.md');
  }
}

function normRev(value) { return String(value ?? '').slice(0, 8); }

main().catch(error => {
  console.error('PROBE FAILED:', error.stack ?? error.message);
  writeFile(path.join(HERE, 'agent-ui9.failure.txt'), String(error.stack ?? error), 'utf8').catch(() => {});
  process.exitCode = 1;
});
