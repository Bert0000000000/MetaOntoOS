// Round7 UI probe v2: login via dev-login 303, then walk home + five centers + data/AI/app/shared tabs.
// Browser-level (Chrome DevTools Protocol, no Playwright dependency). Read-only: navigation and tab clicks only.
// Fixes v1: wait past "正在读取…" loaders, navigate to the owning center before each sub-tab click,
// add an explicit platform-home (sidebar 平台首页) case.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ORIGIN = 'http://127.0.0.1:3103';
const SHOT_DIR = path.join(HERE, 'screens-ui7');
const PORT = 19265;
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
    this.ws = ws; this.nextId = 1; this.pending = new Map(); this.listeners = new Map();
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
      for (const handler of this.listeners.get(msg.method) ?? []) handler(msg.params);
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('CDP socket error')), { once: true });
    });
    return new Cdp(ws);
  }
  on(method, handler) { const list = this.listeners.get(method) ?? []; list.push(handler); this.listeners.set(method, list); }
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
  close() { try { this.ws.close(); } catch { /* closed */ } }
}

const SNAPSHOT = `(() => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const vis = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 10 && el.getClientRects().length > 0; };
  const main = document.querySelector('[data-metaontoos-main]');
  const home = document.querySelector('[data-testid="platform-home"]');
  const onto = document.querySelector('.ontology-center-page');
  const bodyEl = document.body;
  const body = t(bodyEl ? bodyEl.innerText : '');
  const alerts = [...document.querySelectorAll('[role="alert"]')].map(el => t(el.innerText).slice(0, 240)).filter(Boolean);
  const h1 = [...document.querySelectorAll('h1')].map(el => t(el.innerText)).filter(Boolean);
  const h2 = [...document.querySelectorAll('h2')].map(el => t(el.innerText)).filter(Boolean).slice(0, 10);
  const navButtons = [...document.querySelectorAll('.moo-data-work-nav button, .moo-app-tabs button, .moo-shared-sidebar button, .moo-employee-areas button')]
    .map(b => ({ text: t(b.innerText), current: b.getAttribute('aria-current'), pressed: b.getAttribute('aria-pressed'), area: b.getAttribute('data-ai-area') }));
  const areaEl = document.querySelector('[data-ai-area][aria-current="page"]');
  const errorMatch = body.match(/.{0,50}(?:INVALID_[A-Z_]+|读取失败|加载失败|请求失败|服务不可用).{0,80}/);
  const emptyShell = body.includes('选择工作区') || body.includes('描述你想要构建的内容');
  const rows = [...document.querySelectorAll('main table tbody tr, .moo-data-center-content table tbody tr')].length;
  const objectCounts = (body.match(/\\d+\\s*(?:个|条)\\s*(?:对象|本体|属性|目录|资产|记录|知识|员工)/g) ?? []).slice(0, 12);
  return {
    href: location.href, pathname: location.pathname, search: location.search, hash: location.hash,
    title: document.title, ready: document.readyState,
    bodyLen: body.length, bodySample: body.slice(0, 1600),
    loading: /正在读取|Loading plugins|正在初始化|正在准备/.test(body),
    mainVisible: vis(main), mainValue: main ? main.getAttribute('data-metaontoos-main') : null,
    mainTextLen: main ? t(main.innerText).length : 0, mainTextSample: main ? t(main.innerText).slice(0, 800) : null,
    homePresent: !!home, homeVisible: vis(home),
    ontoPresent: !!onto, ontoVisible: vis(onto),
    areaSelected: areaEl ? { id: areaEl.getAttribute('data-ai-area'), text: t(areaEl.innerText) } : null,
    activeNav: [...document.querySelectorAll('[aria-current="page"]')].map(el => t(el.innerText)).filter(Boolean).slice(0, 12),
    pressed: [...document.querySelectorAll('[aria-pressed="true"]')].map(el => t(el.innerText)).filter(Boolean).slice(0, 6),
    h1, h2, alerts, navButtons,
    chatShell: emptyShell && !main && !home,
    hasSelectWorkspace: body.includes('选择工作区'),
    hasEmptyChatComposer: body.includes('描述你想要构建的内容'),
    errorText: errorMatch ? errorMatch[0] : null,
    tableRows: rows,
    objectCounts,
    bodyTailSample: body.slice(-300),
  };
})()`;

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, 20000);
  if (result.exceptionDetails) throw new Error(`evaluate failed: ${result.exceptionDetails.text}`);
  return result.result.value;
}

async function snapshot(cdp) {
  try { return await evaluate(cdp, SNAPSHOT); } catch { return null; }
}

async function goto(cdp, url) {
  let timedOut = false;
  try { await cdp.send('Page.navigate', { url }, 8000); } catch { timedOut = true; }
  return { timedOut };
}

async function settle(cdp, { timeoutMs = 30000, minLen = 120, waitNoLoader = true } = {}) {
  const started = Date.now();
  let last = null, stable = 0, prevLen = -1;
  while (Date.now() - started < timeoutMs) {
    const s = await snapshot(cdp);
    if (s) {
      last = s;
      const contentReady = s.ready === 'complete' && s.bodyLen > minLen
        && (s.mainVisible || s.homeVisible || s.ontoVisible || s.chatShell)
        && (!waitNoLoader || !s.loading);
      stable = s.bodyLen === prevLen && contentReady ? stable + 1 : 0;
      prevLen = s.bodyLen;
      if (stable >= 2 && Date.now() - started > 2500) return { state: s, elapsedMs: Date.now() - started };
    }
    await sleep(300);
  }
  return { state: last, elapsedMs: Date.now() - started, timedOut: true };
}

async function shot(cdp, name) {
  try {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 20000);
    await writeFile(path.join(SHOT_DIR, name), Buffer.from(data, 'base64'));
    return `screens-ui7/${name}`;
  } catch (error) { return `screenshot-failed:${error.message}`; }
}

function mark(report) {
  return {
    console: report.console.errors.length,
    exceptions: report.console.exceptions.length,
    log: report.console.logErrors.length,
    http: report.network.httpErrors.length,
    failures: report.network.failures.length,
  };
}

function caseErrorSlice(report, marks) {
  return {
    consoleErrors: report.console.errors.slice(marks.console),
    exceptions: report.console.exceptions.slice(marks.exceptions),
    logErrors: report.console.logErrors.slice(marks.log),
    httpErrors: report.network.httpErrors.slice(marks.http),
    failures: report.network.failures.slice(marks.failures),
  };
}

const clickTab = (scope, label) => `(() => {
  const buttons = [...document.querySelectorAll(${JSON.stringify(scope)} + ' button')];
  const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
  const target = buttons.find(b => norm(b.innerText || b.textContent) === ${JSON.stringify(label)})
    || buttons.find(b => norm(b.innerText || b.textContent).includes(${JSON.stringify(label)}));
  if (!target) return { clicked: false, available: buttons.map(b => norm(b.innerText || b.textContent)).slice(0, 20) };
  target.click();
  return { clicked: true, label: norm(target.innerText || target.textContent) };
})()`;

const clickArea = area => `(() => {
  const el = document.querySelector('[data-ai-area="' + ${JSON.stringify(area)} + '"]');
  if (!el) return { clicked: false, available: [...document.querySelectorAll('[data-ai-area]')].map(x => x.getAttribute('data-ai-area')) };
  el.click();
  return { clicked: true, area: ${JSON.stringify(area)} };
})()`;

const CLICK_HOME = `(() => {
  const el = document.querySelector('[aria-label="返回平台首页与账户"]');
  if (!el) return { clicked: false };
  el.click();
  return { clicked: true };
})()`;

const ROUTES = {
  home: '/workbench',
  onto: '/workbench/ontology/model',
  data: '/workbench/data/catalog',
  ai: '/workbench/ai/knowledge',
  app: '/workbench/application',
  shared: '/workbench/shared',
};

const NAV_CASES = [
  { id: 'home-route', parent: 'home', route: ROUTES.home, shot: 'R7-01-workbench-root.png', label: '工作台根路由 /workbench' },
  { id: 'home-panel', parent: 'home', clickHome: true, shot: 'R7-02-platform-home.png', label: '平台首页（侧边栏入口）' },
  { id: 'onto', parent: 'onto', route: ROUTES.onto, shot: 'R7-03-onto.png', label: '本体中心' },
  { id: 'data-catalog', parent: 'data', route: ROUTES.data, shot: 'R7-04-data-catalog.png', label: '数据中心·数据目录' },
  { id: 'ai-knowledge', parent: 'ai', route: ROUTES.ai, shot: 'R7-05-ai-knowledge.png', label: 'AI 中心·知识库' },
  { id: 'app', parent: 'app', route: ROUTES.app, shot: 'R7-06-app-proposals.png', label: '应用中心' },
  { id: 'shared', parent: 'shared', route: ROUTES.shared, shot: 'R7-07-shared-members.png', label: '共享配置' },
];

const TAB_CASES = [
  { parent: 'data', id: 'data-access', scope: '.moo-data-work-nav', text: '数据接入', shot: 'R7-08-data-access.png' },
  { parent: 'data', id: 'data-objects', scope: '.moo-data-work-nav', text: '业务对象', shot: 'R7-09-data-objects.png' },
  { parent: 'data', id: 'data-issues', scope: '.moo-data-work-nav', text: '待处理', shot: 'R7-10-data-issues.png' },
  { parent: 'data', id: 'data-runs', scope: '.moo-data-work-nav', text: '运行记录', shot: 'R7-11-data-runs.png' },
  { parent: 'data', id: 'data-service', scope: '.moo-data-work-nav', text: '数据服务', shot: 'R7-12-data-service.png' },
  { parent: 'ai', id: 'ai-employees', area: 'employees', shot: 'R7-13-ai-employees.png' },
  { parent: 'ai', id: 'ai-connections', area: 'connections', shot: 'R7-14-ai-connections.png' },
  { parent: 'ai', id: 'ai-tasks', area: 'tasks', shot: 'R7-15-ai-tasks.png' },
  { parent: 'app', id: 'app-authoring', scope: '.moo-app-tabs', text: '应用编排', shot: 'R7-16-app-authoring.png' },
  { parent: 'shared', id: 'shared-roles', scope: '.moo-shared-sidebar', text: '角色与授权', shot: 'R7-17-shared-roles.png' },
  { parent: 'shared', id: 'shared-policies', scope: '.moo-shared-sidebar', text: '执行策略', shot: 'R7-18-shared-policies.png' },
  { parent: 'shared', id: 'shared-dsh', scope: '.moo-shared-sidebar', text: 'dsh 功能开关', shot: 'R7-19-shared-dsh.png' },
  { parent: 'shared', id: 'shared-history', scope: '.moo-shared-sidebar', text: '变更记录', shot: 'R7-20-shared-history.png' },
];

async function main() {
  await mkdir(SHOT_DIR, { recursive: true });
  const chromePath = findChrome();
  const userDataDir = path.join(os.tmpdir(), `r7-ui2-${process.pid}`);
  const chrome = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage',
    '--disable-extensions', '--hide-scrollbars', '--window-size=1440,900', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let chromeStderr = '';
  chrome.stderr.on('data', chunk => { if (chromeStderr.length < 2000) chromeStderr += chunk.toString(); });

  const report = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    screenshotsDir: 'screens-ui7',
    browser: { path: chromePath, mode: 'headless', viewport: '1440x900' },
    auth: null, navCases: [], tabCases: [],
    console: { errors: [], exceptions: [], logErrors: [] },
    network: { failures: [], httpErrors: [], documents: [] },
    chromeStderr: '',
  };

  let cdp = null;
  try {
    let version = null;
    for (let i = 0; i < 100 && !version; i++) {
      try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(250); }
    }
    if (!version) throw new Error('DevTools endpoint did not come up');
    report.browser.version = version.Browser;
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);

    cdp.on('Runtime.consoleAPICalled', p => {
      const text = (p.args ?? []).map(a => a.value ?? a.description ?? a.type).join(' ').slice(0, 400);
      if (p.type === 'error') report.console.errors.push({ text, at: Date.now() });
    });
    cdp.on('Runtime.exceptionThrown', p => {
      const d = p.exceptionDetails ?? {};
      report.console.exceptions.push({
        text: String(d.text ?? '').slice(0, 200),
        description: String(d.exception?.description ?? '').slice(0, 600),
        url: d.url, lineNumber: d.lineNumber, at: Date.now(),
      });
    });
    cdp.on('Log.entryAdded', p => {
      const e = p.entry ?? {};
      if (e.level === 'error') report.console.logErrors.push({ source: e.source, text: String(e.text).slice(0, 400), url: e.url, at: Date.now() });
    });
    cdp.on('Network.loadingFailed', p => {
      if (p.blockedReason || p.errorText === 'net::ERR_ABORTED') return;
      report.network.failures.push({ errorText: p.errorText, type: p.type, at: Date.now() });
    });
    cdp.on('Network.responseReceived', p => {
      const status = p.response?.status ?? 0;
      const url = p.response?.url ?? '';
      if (p.type === 'Document') report.network.documents.push({ status, url: url.slice(0, 300), at: Date.now() });
      if (status >= 400 && !/favicon/.test(url)) report.network.httpErrors.push({ status, url: url.slice(0, 300), at: Date.now() });
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // 1. Login through the dev route: 303 + Set-Cookie, landing on /workbench.
    const loginMark = mark(report);
    const loginNav = await goto(cdp, `${ORIGIN}/metaontoos-platform/auth/dev-login`);
    let authState = null;
    for (let i = 0; i < 60; i++) {
      authState = await snapshot(cdp);
      if (authState && authState.pathname === '/workbench' && authState.bodyLen > 120) break;
      await sleep(500);
    }
    const cookies = (await cdp.send('Network.getAllCookies')).cookies ?? [];
    const sessionCookie = cookies.find(c => c.name === 'metaontoos_session');
    report.auth = {
      entryUrl: `${ORIGIN}/metaontoos-platform/auth/dev-login`,
      navigateTimedOut: loginNav.timedOut,
      landedPath: authState?.pathname ?? null,
      landedHref: authState?.href ?? null,
      authenticated: Boolean(sessionCookie?.value),
      cookie: sessionCookie ? { name: sessionCookie.name, httpOnly: sessionCookie.httpOnly, sameSite: sessionCookie.sameSite, secure: sessionCookie.secure, path: sessionCookie.path } : null,
      documents: report.network.documents.slice(-6),
      errors: caseErrorSlice(report, loginMark),
    };
    await shot(cdp, 'R7-00-login-landing.png');

    // 2. Center / home navigation cases.
    for (const item of NAV_CASES) {
      const m = mark(report);
      let nav = { timedOut: false }, clicked = null, result = await settle(cdp, { timeoutMs: 1000 });
      if (item.clickHome) {
        clicked = await evaluate(cdp, CLICK_HOME);
        await sleep(900);
      } else {
        nav = await goto(cdp, ORIGIN + item.route);
      }
      result = await settle(cdp, { timeoutMs: 30000 });
      if (!item.clickHome && (!result.state || result.timedOut)) {
        await goto(cdp, ORIGIN + item.route);
        result = await settle(cdp, { timeoutMs: 25000 });
      }
      const evidence = await shot(cdp, item.shot);
      report.navCases.push({
        id: item.id, label: item.label, route: item.route ?? null, requestedUrl: item.route ? ORIGIN + item.route : null,
        clickHome: clicked, navigateTimedOut: nav.timedOut,
        finalUrl: result.state?.href ?? null, finalPathname: result.state?.pathname ?? null, finalSearch: result.state?.search ?? null,
        state: result.state, timing: { elapsedMs: result.elapsedMs, timedOut: Boolean(result.timedOut) },
        errors: caseErrorSlice(report, m), documents: report.network.documents.slice(-4), screenshot: evidence,
      });
    }

    // 3. Sub-tabs: navigate to the owning center, then click the tab (no writes).
    for (const item of TAB_CASES) {
      const m = mark(report);
      await goto(cdp, ORIGIN + ROUTES[item.parent]);
      const parentSettle = await settle(cdp, { timeoutMs: 25000, waitNoLoader: true });
      const clickExpr = item.area ? clickArea(item.area) : clickTab(item.scope, item.text);
      const clicked = parentSettle.state ? await evaluate(cdp, clickExpr).catch(e => ({ clicked: false, error: e.message })) : { clicked: false, error: 'parent center did not settle' };
      await sleep(900);
      const result = await settle(cdp, { timeoutMs: 20000, minLen: 100, waitNoLoader: true });
      const evidence = await shot(cdp, item.shot);
      report.tabCases.push({
        id: item.id, parent: item.parent, label: item.text ?? item.area, parentUrl: ROUTES[item.parent],
        parentSettled: Boolean(parentSettle.state), click: clicked,
        finalUrl: result.state?.href ?? null, state: result.state,
        timing: { elapsedMs: result.elapsedMs, timedOut: Boolean(result.timedOut) },
        errors: caseErrorSlice(report, m), screenshot: evidence,
      });
    }

    report.summary = { navCases: report.navCases.length, tabCases: report.tabCases.length };
  } finally {
    report.chromeStderr = chromeStderr.slice(0, 1200);
    if (cdp) cdp.close();
    chrome.kill('SIGKILL');
    await sleep(600);
    await writeFile(path.join(HERE, 'raw-ui7.json'), JSON.stringify(report, null, 2), 'utf8');
  }

  console.log(JSON.stringify({
    browser: report.browser.version,
    auth: { authenticated: report.auth?.authenticated, landed: report.auth?.landedPath },
    nav: report.navCases.map(c => ({
      id: c.id, finalPath: c.finalPathname, search: c.finalSearch, main: c.state?.mainValue,
      home: c.state?.homeVisible, onto: c.state?.ontoVisible, area: c.state?.areaSelected?.id,
      len: c.state?.bodyLen, loading: c.state?.loading, error: c.state?.errorText,
      h1: c.state?.h1?.slice(0, 2), counts: c.state?.objectCounts,
      errs: c.errors.consoleErrors.length + c.errors.exceptions.length, http: c.errors.httpErrors.length,
    })),
    tabs: report.tabCases.map(c => ({
      id: c.id, clicked: c.click?.clicked, active: c.state?.activeNav?.slice(0, 3), area: c.state?.areaSelected?.id,
      pressed: c.state?.pressed, len: c.state?.bodyLen, loading: c.state?.loading, error: c.state?.errorText,
      h1: c.state?.h1?.slice(0, 2), counts: c.state?.objectCounts,
      errs: c.errors.consoleErrors.length + c.errors.exceptions.length, http: c.errors.httpErrors.length,
    })),
  }, null, 2));
}

main().catch(error => {
  console.error('PROBE FAILED:', error.stack ?? error.message);
  writeFile(path.join(HERE, 'raw-ui7.failure.txt'), String(error.stack ?? error), 'utf8').catch(() => {});
  process.exitCode = 1;
});
