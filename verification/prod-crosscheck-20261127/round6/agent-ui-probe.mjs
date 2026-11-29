// Round6 UI probe (v2): browser-level verification of #104 center deep links.
// Drives a local Chrome over the DevTools Protocol (no Playwright/Puppeteer dependency).
// Assertions are per-center because the ONTO main page does not carry data-metaontoos-main.
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ORIGIN = 'http://127.0.0.1:3103';
const OUT_DIR = process.argv[2] ?? '.';
const SHOT_DIR = path.join(OUT_DIR, 'screens-ui6');
const PORT = 19222;

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

const CASES = [
  {
    id: 'ONTO',
    url: `${ORIGIN}/workbench/ontology/model`,
    centerName: '本体中心',
    expectedPanel: 'metaontoos-center-ONTO',
    primarySelector: '.ontology-center-page',
    markerSelector: null,
    expectedHeading: '本体列表',
    subAreaSelector: null,
    note: 'ONTO 主页面不渲染 data-metaontoos-main，改用 .ontology-center-page + 标题断言',
  },
  {
    id: 'DATA',
    url: `${ORIGIN}/workbench/data/catalog`,
    centerName: '数据中心',
    expectedPanel: 'metaontoos-center-DATA',
    primarySelector: '[data-metaontoos-main="DATA"]',
    markerSelector: '[data-metaontoos-main="DATA"]',
    expectedHeading: '数据目录',
    subAreaSelector: null,
    note: '数据目录是数据中心默认入口，与 /data/catalog 语义一致',
  },
  {
    id: 'AI',
    url: `${ORIGIN}/workbench/ai/knowledge`,
    centerName: 'AI 中心',
    expectedPanel: 'metaontoos-center-AI',
    primarySelector: '[data-metaontoos-main="AI"]',
    markerSelector: '[data-metaontoos-main="AI"]',
    expectedHeading: 'AI 中心',
    subAreaSelector: '[data-ai-area="knowledge"][aria-current="page"]',
    note: 'AI 中心可用；但 /ai/knowledge 的第二段 knowledge 未被消费（AiHubPage 固定 employees）',
  },
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) if (existsSync(candidate)) return candidate;
  throw new Error('No local Chromium-based browser found');
}

async function waitForDevtools(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return await res.json();
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('Chrome DevTools endpoint did not come up');
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else entry.resolve(msg.result);
        return;
      }
      const handlers = this.listeners.get(msg.method);
      if (handlers) for (const handler of handlers) handler(msg.params);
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
  on(method, handler) {
    const list = this.listeners.get(method) ?? [];
    list.push(handler);
    this.listeners.set(method, list);
  }
  send(method, params = {}, timeoutMs = 45000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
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

async function newTarget(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
  if (!res.ok) throw new Error(`Cannot open CDP target: ${res.status}`);
  return await res.json();
}

const probeScript = c => `(() => {
  const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
  const visible = el => {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 120 && rect.height > 40 && el.getClientRects().length > 0;
  };
  const primary = document.querySelector(${JSON.stringify(c.primarySelector)});
  const marker = ${c.markerSelector ? `document.querySelector(${JSON.stringify(c.markerSelector)})` : 'null'};
  const subArea = ${c.subAreaSelector ? `document.querySelector(${JSON.stringify(c.subAreaSelector)})` : 'null'};
  const bodyText = norm(document.body?.innerText);
  const navItems = [...document.querySelectorAll('[aria-current="page"]')]
    .map(el => norm(el.innerText || el.textContent)).filter(Boolean).slice(0, 10);
  const headingEl = primary ? primary.querySelector('h1, h2, [class*="heading"] h1') : null;
  return {
    href: location.href,
    search: location.search,
    pathname: location.pathname,
    title: document.title,
    readyState: document.readyState,
    hasPanelParam: new URLSearchParams(location.search).has('panel'),
    primaryPresent: !!primary,
    primaryVisible: visible(primary),
    primaryText: primary ? norm(primary.innerText).slice(0, 600) : null,
    primaryRect: primary ? (r => ({ w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) }))(primary.getBoundingClientRect()) : null,
    markerPresent: !!marker,
    markerVisible: visible(marker),
    markerValue: marker ? marker.getAttribute('data-metaontoos-main') : null,
    subAreaSelected: !!subArea,
    headingText: headingEl ? norm(headingEl.innerText) : null,
    navItems,
    hasSelectWorkspace: bodyText.includes('选择工作区'),
    hasEmptyChatComposer: bodyText.includes('描述你想要构建的内容'),
    hasCenterName: bodyText.includes(${JSON.stringify(c.centerName)}),
    hasExpectedHeading: bodyText.includes(${JSON.stringify(c.expectedHeading)}),
    bodyLength: bodyText.length,
    bodySample: bodyText.slice(0, 900),
  };
})()`;

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(`page evaluate failed: ${result.exceptionDetails.text}`);
  return result.result.value;
}

async function settle(cdp, { expectMarker = null, timeoutMs = 30000 } = {}) {
  const started = Date.now();
  let last = null;
  let readyAt = null;
  while (Date.now() - started < timeoutMs) {
    try { last = await evaluate(cdp, probeScript(SETTLE_CASE)); } catch { /* navigating */ }
    if (last) {
      const isReady = last.readyState === 'complete'
        && (last.primaryVisible || (expectMarker && last.markerValue === expectMarker) || Date.now() - started > 14000)
        && !last.hasPanelParam;
      if (isReady && readyAt === null) readyAt = Date.now() - started;
      // Require the state to hold across two consecutive samples.
      if (readyAt !== null && Date.now() - started - readyAt > 900) {
        await sleep(500);
        return { state: await evaluate(cdp, probeScript(SETTLE_CASE)), timing: { readyAtMs: readyAt, totalMs: Date.now() - started } };
      }
    }
    await sleep(250);
  }
  return { state: last, timing: { readyAtMs: readyAt, totalMs: Date.now() - started, timedOut: true } };
}

let SETTLE_CASE = CASES[0];

async function screenshot(cdp, file) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(file, Buffer.from(data, 'base64'));
}

async function main() {
  await mkdir(SHOT_DIR, { recursive: true });
  const chromePath = findChrome();
  const userDataDir = path.join(os.tmpdir(), `r6-ui2-${process.pid}`);
  await rm(userDataDir, { recursive: true, force: true });

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    '--hide-scrollbars',
    '--window-size=1440,900',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let chromeStderr = '';
  chrome.stderr.on('data', chunk => { chromeStderr += chunk.toString().slice(0, 400); });

  const t0 = Date.now();
  const ELAPSED = () => Date.now() - t0;
  const report = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    commit: null,
    browser: { path: chromePath, mode: 'headless', viewport: '1440x900' },
    auth: null,
    cases: [],
    console: { errors: [], warnings: [], exceptions: [], logErrors: [] },
    network: { failures: [], httpErrors: [] },
  };

  try {
    const version = await waitForDevtools(PORT);
    report.browser.version = version.Browser;
    report.browser.protocol = version['Protocol-Version'];

    const target = await newTarget(PORT);
    const cdp = await Cdp.connect(target.webSocketDebuggerUrl);

    const documentRequests = [];
    cdp.on('Runtime.consoleAPICalled', p => {
      const text = (p.args ?? []).map(a => a.value ?? a.description ?? a.type).join(' ');
      const entry = { type: p.type, text: text.slice(0, 400), at: ELAPSED() };
      if (p.type === 'error') report.console.errors.push(entry);
      else if (p.type === 'warning') report.console.warnings.push(entry);
    });
    cdp.on('Runtime.exceptionThrown', p => {
      const d = p.exceptionDetails ?? {};
      report.console.exceptions.push({
        text: String(d.text ?? '').slice(0, 200),
        description: String(d.exception?.description ?? '').slice(0, 500),
        url: d.url, lineNumber: d.lineNumber, at: ELAPSED(),
      });
    });
    cdp.on('Log.entryAdded', p => {
      const e = p.entry ?? {};
      if (e.level === 'error') report.console.logErrors.push({ source: e.source, text: String(e.text).slice(0, 300), url: e.url, at: ELAPSED() });
    });
    cdp.on('Network.requestWillBeSent', p => {
      if (p.type !== 'Document') return;
      documentRequests.push({
        url: p.request?.url,
        redirectFrom: p.redirectResponse ? { status: p.redirectResponse.status, url: p.redirectResponse.url } : null,
        at: ELAPSED(),
      });
    });
    cdp.on('Network.loadingFailed', p => {
      if (p.blockedReason || p.errorText === 'net::ERR_ABORTED') return;
      report.network.failures.push({ errorText: p.errorText, type: p.type, at: ELAPSED() });
    });
    cdp.on('Network.responseReceived', p => {
      const status = p.response?.status ?? 0;
      const url = p.response?.url ?? '';
      if (status >= 400 && !/favicon/.test(url)) {
        report.network.httpErrors.push({ status, url: url.slice(0, 260), at: ELAPSED() });
      }
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // 1. Authenticate through the dev login route.
    SETTLE_CASE = { primarySelector: '.__never__', centerName: '', expectedHeading: '', title: '' };
    await cdp.send('Page.navigate', { url: `${ORIGIN}/metaontoos-platform/auth/dev-login` });
    const auth = await settle(cdp, { timeoutMs: 30000 });
    const cookies = await cdp.send('Network.getAllCookies');
    const sessionCookie = (cookies.cookies ?? []).find(c => c.name === 'metaontoos_session');
    report.auth = {
      entryUrl: `${ORIGIN}/metaontoos-platform/auth/dev-login`,
      landedUrl: auth.state?.href ?? null,
      authenticated: Boolean(sessionCookie?.value),
      cookieName: sessionCookie?.name ?? null,
      cookieHttpOnly: sessionCookie?.httpOnly ?? null,
      cookieSameSite: sessionCookie?.sameSite ?? null,
      documentRedirects: documentRequests.filter(r => r.redirectFrom),
      timing: auth.timing,
    };
    await screenshot(cdp, path.join(SHOT_DIR, 'R6-00-dev-login-landing.png'));

    // 2. Each center deep link.
    for (const [index, item] of CASES.entries()) {
      SETTLE_CASE = item;
      const caseStart = Date.now();
      const marks = {
        errors: report.console.errors.length,
        exceptions: report.console.exceptions.length,
        logErrors: report.console.logErrors.length,
        failures: report.network.failures.length,
        httpErrors: report.network.httpErrors.length,
        requests: documentRequests.length,
      };

      let navigationError = null;
      try {
        await cdp.send('Page.navigate', { url: item.url });
      } catch (error) {
        navigationError = error.message;
      }
      const { state, timing } = await settle(cdp, { timeoutMs: 40000 });
      const chain = documentRequests.slice(marks.requests);

      const centerRendered = Boolean(state?.primaryPresent && state?.primaryVisible) || Boolean(state?.markerValue === item.id && state?.markerVisible);
      const markerOk = item.markerSelector === null ? null : state?.markerValue === item.id;
      const checks = {
        urlPanelRemoved: state ? state.hasPanelParam === false : false,
        centerRendered,
        headingRendered: Boolean(state?.hasExpectedHeading),
        notStuckAtSelectWorkspace: state ? !(state.hasSelectWorkspace && !centerRendered) : false,
        redirectSetPanel: chain.some(r => (r.url ?? '').includes(`panel=${item.expectedPanel}`)),
      };
      const verdict = navigationError ? 'fail'
        : (checks.urlPanelRemoved && checks.centerRendered && checks.headingRendered && checks.notStuckAtSelectWorkspace) ? 'pass'
        : 'fail';

      const shotName = `R6-0${index + 1}-${item.id.toLowerCase()}.png`;
      await screenshot(cdp, path.join(SHOT_DIR, shotName));

      report.cases.push({
        id: item.id,
        requestedUrl: item.url,
        expectedPanel: item.expectedPanel,
        expectedHeading: item.expectedHeading,
        note: item.note,
        verdict,
        finalUrl: state?.href ?? null,
        finalPathname: state?.pathname ?? null,
        finalSearch: state?.search ?? null,
        pageTitle: state?.title ?? null,
        markerValue: state?.markerValue ?? null,
        markerOk,
        primarySelector: item.primarySelector,
        primaryVisible: state?.primaryVisible ?? null,
        primaryRect: state?.primaryRect ?? null,
        primaryTextSample: state?.primaryText ?? null,
        headingText: state?.headingText ?? null,
        navItems: state?.navItems ?? null,
        subAreaSelector: item.subAreaSelector,
        subAreaSelected: state?.subAreaSelected ?? null,
        checks,
        hasSelectWorkspace: state?.hasSelectWorkspace ?? null,
        hasEmptyChatComposer: state?.hasEmptyChatComposer ?? null,
        redirectChain: chain,
        consoleErrors: report.console.errors.slice(marks.errors),
        exceptions: report.console.exceptions.slice(marks.exceptions),
        logErrors: report.console.logErrors.slice(marks.logErrors),
        networkFailures: report.network.failures.slice(marks.failures),
        httpErrors: report.network.httpErrors.slice(marks.httpErrors),
        timing: { ...timing, elapsedMs: Date.now() - caseStart },
        screenshot: `screens-ui6/${shotName}`,
        navigationError,
      });
    }

    // 3. Baseline: plain /workbench shows the chat shell, not a center.
    SETTLE_CASE = { primarySelector: '.__never__', centerName: '', expectedHeading: '', title: '' };
    const plainMark = documentRequests.length;
    await cdp.send('Page.navigate', { url: `${ORIGIN}/workbench` });
    const plain = await settle(cdp, { timeoutMs: 30000 });
    report.baseline = {
      purpose: '对照组：不带 panel 的 /workbench 应停在聊天壳，说明深链成功不是"默认就渲染中心"',
      finalUrl: plain.state?.href ?? null,
      primaryVisible: plain.state?.primaryVisible ?? null,
      hasSelectWorkspace: plain.state?.hasSelectWorkspace ?? null,
      hasEmptyChatComposer: plain.state?.hasEmptyChatComposer ?? null,
      navItems: plain.state?.navItems ?? null,
      bodyLength: plain.state?.bodyLength ?? null,
      bodySample: plain.state?.bodySample ?? null,
      documentRequests: documentRequests.slice(plainMark),
    };
    await screenshot(cdp, path.join(SHOT_DIR, 'R6-04-baseline-plain-workbench.png'));

    const summary = {
      total: report.cases.length,
      pass: report.cases.filter(c => c.verdict === 'pass').length,
      fail: report.cases.filter(c => c.verdict === 'fail').length,
      blocked: 0,
    };
    report.summary = summary;

    cdp.close();
    console.log(JSON.stringify({
      browser: report.browser.version,
      auth: report.auth,
      summary,
      cases: report.cases.map(c => ({
        id: c.id, verdict: c.verdict, finalUrl: c.finalUrl, marker: c.markerValue,
        checks: c.checks, heading: c.headingText, subAreaSelected: c.subAreaSelected,
        consoleErrors: c.consoleErrors.length, exceptions: c.exceptions.length,
        timing: c.timing,
      })),
      baseline: report.baseline && { finalUrl: report.baseline.finalUrl, selectWorkspace: report.baseline.hasSelectWorkspace, emptyChat: report.baseline.hasEmptyChatComposer },
    }, null, 2));
  } finally {
    report.chromeStderr = chromeStderr.slice(0, 800);
    chrome.kill('SIGKILL');
    await sleep(600);
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    await writeFile(path.join(OUT_DIR, 'agent-ui-raw.json'), JSON.stringify(report, null, 2), 'utf8');
  }
}

main().catch(error => {
  console.error('PROBE FAILED:', error.stack ?? error.message);
  process.exitCode = 1;
});
