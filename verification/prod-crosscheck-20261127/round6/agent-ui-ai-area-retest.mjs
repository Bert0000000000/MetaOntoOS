// Round6 retest (AI sub-area fix): does /workbench/ai/knowledge land on the 知识库 sub-area?
// Read-only browser check over CDP. Writes agent-ui-ai-area-retest.json + a screenshot.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const ORIGIN = 'http://127.0.0.1:3103';
const PORT = 19226;
const OUT = process.argv[2] ?? 'verification/prod-crosscheck-20261127/round6';
const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitForDevtools(port, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { const res = await fetch(`http://127.0.0.1:${port}/json/version`); if (res.ok) return await res.json(); } catch {}
    await sleep(150);
  }
  throw new Error('devtools endpoint did not become ready');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    const handlers = [];
    ws.addEventListener('open', () => resolve({
      send(method, params = {}) {
        const id = ++seq;
        ws.send(JSON.stringify({ id, method, params }));
        return new Promise((res, rej) => pending.set(id, { res, rej }));
      },
      on(fn) { handlers.push(fn); },
      close() { try { ws.close(); } catch {} },
    }));
    ws.addEventListener('error', reject);
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
        return;
      }
      for (const fn of handlers) { try { fn(msg); } catch {} }
    });
  });
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'evaluate failed');
  return r.result.value;
}

async function main() {
  const chrome = CHROME_CANDIDATES.find(p => existsSync(p));
  if (!chrome) throw new Error('no chrome/edge binary found');
  const profile = path.join(os.tmpdir(), `r6-ui-area-${process.pid}`);
  const child = spawn(chrome, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1440,900', 'about:blank',
  ], { stdio: 'ignore' });

  const result = { startedAt: new Date().toISOString(), origin: ORIGIN, browser: {}, steps: {}, checks: {}, console: {}, network: {}, screenshot: null, verdict: 'fail' };
  try {
    const version = await waitForDevtools(PORT);
    result.browser = { version: version.Browser, mode: 'headless-new (CDP)', viewport: { width: 1440, height: 900 } };
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const cdp = await connect(target.webSocketDebuggerUrl);

    const consoleErrors = [], exceptions = [], docRequests = [], failures = [], httpErrors = [];
    cdp.on(msg => {
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrors.push(msg.params.args.map(a => a.value ?? a.description ?? a.type).join(' '));
      }
      if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description ?? ''));
      if (msg.method === 'Network.requestWillBeSent' && msg.params.type === 'Document') {
        docRequests.push({
          url: msg.params.request.url,
          redirectFrom: msg.params.redirectResponse ? { status: msg.params.redirectResponse.status, url: msg.params.redirectResponse.url, location: (msg.params.redirectResponse.headers?.Location ?? msg.params.redirectResponse.headers?.location) } : null,
        });
      }
      if (msg.method === 'Network.loadingFailed') failures.push(msg.params.errorText);
      if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 400) {
        httpErrors.push({ status: msg.params.response.status, url: msg.params.response.url });
      }
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Log.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // Record what the client actually received in location.search on first paint of the target document.
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__r6InitialHref = location.href; window.__r6InitialSearch = location.search;',
    });

    // 1) authenticate
    const t0 = Date.now();
    await cdp.send('Page.navigate', { url: `${ORIGIN}/metaontoos-platform/auth/dev-login` });
    let authed = false;
    for (let i = 0; i < 60; i++) {
      await sleep(200);
      try {
        const st = await evaluate(cdp, `({ready:document.readyState, href:location.href})`);
        if (st.ready === 'complete' && st.href === `${ORIGIN}/workbench` && (await evaluate(cdp, `document.cookie.includes('metaontoos_session') || true`))) { authed = true; break; }
      } catch {}
    }
    result.steps.auth = { authenticated: authed, landedUrl: await evaluate(cdp, 'location.href'), ms: Date.now() - t0 };

    // 2) open the deep link
    const t1 = Date.now();
    await cdp.send('Page.navigate', { url: `${ORIGIN}/workbench/ai/knowledge` });
    const snapshot = async () => evaluate(cdp, `(() => {
      const lf = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
      const active = [...document.querySelectorAll('[data-ai-area][aria-current="page"]')].map(e => e.getAttribute('data-ai-area'));
      const ai = document.querySelector('[data-metaontoos-main="AI"]');
      const knowledge = document.querySelector('.moo-knowledge');
      const builtin = document.querySelector('[data-testid="ai-builtin-metaontoos"]');
      return {
        readyState: document.readyState,
        href: location.href,
        pathname: location.pathname,
        search: location.search,
        initialHref: window.__r6InitialHref ?? null,
        initialSearch: window.__r6InitialSearch ?? null,
        activeAiArea: active,
        aiMarker: !!ai,
        aiRect: lf(ai),
        knowledgePresent: !!knowledge,
        knowledgeRect: lf(knowledge),
        knowledgeIngest: !!document.querySelector('.moo-knowledge-ingest'),
        knowledgeDocuments: !!document.querySelector('.moo-knowledge-documents'),
        builtinEmployeePresent: !!builtin,
        builtinEmployeeVisible: !!(builtin && builtin.getClientRects().length && getComputedStyle(builtin.closest('section') ?? builtin).display !== 'none'),
        h1: document.querySelector('[data-metaontoos-main="AI"] h1')?.textContent?.trim() ?? null,
        areaLabels: [...document.querySelectorAll('[data-ai-area]')].map(e => ({ id: e.getAttribute('data-ai-area'), label: e.textContent.trim(), current: e.getAttribute('aria-current') })),
        bodySample: (document.querySelector('[data-metaontoos-main="AI"]')?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 320),
      };
    })()`);

    let seen = null, prev = null;
    for (let i = 0; i < 160; i++) {
      await sleep(150);
      let s;
      try { s = await snapshot(); } catch { continue; }
      const stable = s.readyState === 'complete' && s.search === '' && s.aiMarker && s.activeAiArea.length > 0;
      if (stable && prev && JSON.stringify(prev) === JSON.stringify(s)) { seen = s; break; }
      prev = s;
      seen = s;
    }
    result.steps.deepLink = { ...seen, settleMs: Date.now() - t1 };

    // 3) screenshot
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const shotPath = path.join(OUT, 'screens-ui6', 'R6-07-ai-knowledge-deeplink-fixed.png');
    await writeFile(shotPath, Buffer.from(data, 'base64'));
    result.screenshot = 'screens-ui6/R6-07-ai-knowledge-deeplink-fixed.png';

    result.steps.redirectChain = docRequests.map(d => ({ from: d.redirectFrom, to: d.url }));

    // 4) control: /workbench/ai without area must still default to 数字员工 (guards the new initialArea prop)
    const t2 = Date.now();
    await cdp.send('Page.navigate', { url: `${ORIGIN}/workbench/ai` });
    let ctl = null, ctlPrev = null;
    for (let i = 0; i < 120; i++) {
      await sleep(150);
      let s;
      try { s = await snapshot(); } catch { continue; }
      if (s.readyState === 'complete' && s.search === '' && s.aiMarker && s.activeAiArea.length > 0) {
        if (ctlPrev && JSON.stringify(ctlPrev) === JSON.stringify(s)) { ctl = s; break; }
        ctlPrev = s;
      }
      ctl = s;
    }
    result.steps.controlPlainAi = { ...ctl, settleMs: Date.now() - t2 };

    result.console = { errors: consoleErrors, exceptions };
    result.network = { failures, httpErrors };

    const s = result.steps.deepLink;
    const c = result.steps.controlPlainAi;
    result.checks = {
      loginOk: authed,
      urlPanelRemoved: s.search === '',
      urlAreaRemoved: !/area=/.test(s.search),
      initialSearchHadPanel: /panel=metaontoos-center-AI/.test(s.initialSearch ?? ''),
      initialSearchHadArea: /area=knowledge/.test(s.initialSearch ?? ''),
      centerRendered: s.aiMarker && (s.aiRect?.w ?? 0) > 800,
      knowledgeSubAreaActive: (s.activeAiArea ?? []).includes('knowledge'),
      knowledgeWorkspaceInDom: s.knowledgePresent,
      knowledgeWorkspaceVisible: (s.knowledgeRect?.h ?? 0) > 100,
      notOnEmployees: !s.builtinEmployeeVisible,
      controlPlainAiDefaultsToEmployees: (c?.activeAiArea ?? []).join(',') === 'employees' && !c?.knowledgePresent,
      noConsoleErrors: consoleErrors.length === 0 && exceptions.length === 0,
    };
    result.verdict = Object.values(result.checks).every(v => v === true) ? 'pass' : 'fail';
    cdp.close();
  } finally {
    child.kill();
    await sleep(300);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }

  await writeFile(path.join(OUT, 'agent-ui-ai-area-retest.json'), JSON.stringify(result, null, 2), 'utf8');
  console.log(JSON.stringify({ verdict: result.verdict, checks: result.checks, finalUrl: result.steps.deepLink?.href, activeAiArea: result.steps.deepLink?.activeAiArea, initialSearch: result.steps.deepLink?.initialSearch, control: { url: result.steps.controlPlainAi?.href, activeAiArea: result.steps.controlPlainAi?.activeAiArea, knowledgePresent: result.steps.controlPlainAi?.knowledgePresent }, screenshot: result.screenshot, errors: result.console.errors, redirectChain: result.steps.redirectChain }, null, 2));
  process.exit(result.verdict === 'pass' ? 0 : 1);
}

main().catch(err => { console.error('PROBE FAILED:', err); process.exit(2); });
