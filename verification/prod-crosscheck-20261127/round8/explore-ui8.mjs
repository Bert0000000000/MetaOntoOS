// One-off exploration for round8 UI verification: dump DOM markers after dev-login.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const ORIGIN = 'http://127.0.0.1:3103';
const PORT = 19281;
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws; this.nextId = 1; this.pending = new Map();
    ws.addEventListener('message', event => {
      let msg; try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.id === undefined) return;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
      else entry.resolve(msg.result);
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('cdp socket error')), { once: true });
    });
    return new Cdp(ws);
  }
  send(method, params = {}, timeoutMs = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, timeoutMs);
      this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch {} }
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, 20000);
  if (result.exceptionDetails) throw new Error(`evaluate failed: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`);
  return result.result.value;
}

const TOKEN = process.env.PROBE_TOKEN || 'explore';
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), `explore-${TOKEN}.json`);

const DECOMP = `(() => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const rect = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) }; };
  const main = document.querySelector('[data-metaontoos-main]');
  const home = document.querySelector('[data-testid="platform-home"]');
  const iframe = document.querySelector('iframe[data-testid="platform-home-orbit"]');
  let iframeTitle = null, iframeText = null, iframeLen = null;
  try { iframeTitle = iframe?.contentDocument?.title ?? null; iframeText = iframe?.contentDocument?.body?.innerText?.replace(/\\s+/g,' ').trim().slice(0,400) ?? null; iframeLen = iframe?.contentDocument?.body?.innerText?.length ?? null; } catch (e) { iframeText = 'ERR:' + e.message; }
  const nav = [...document.querySelectorAll('.moo-data-work-nav button')].map(b => ({ text: t(b.innerText), current: b.getAttribute('aria-current'), disabled: b.disabled }));
  const areas = [...document.querySelectorAll('[data-ai-area]')].map(b => ({ id: b.getAttribute('data-ai-area'), text: t(b.innerText), current: b.getAttribute('aria-current') }));
  const appTabs = [...document.querySelectorAll('.moo-app-tabs button')].map(b => ({ text: t(b.innerText), current: b.getAttribute('aria-current') }));
  const shared = [...document.querySelectorAll('.moo-shared-sidebar button, .moo-shared-sidebar a')].map(b => ({ text: t(b.innerText), current: b.getAttribute('aria-current'), tag: b.tagName }));
  const composerCandidates = [...document.querySelectorAll('[data-conversation-content], [class*=composer], [class*=Composer], footer, [class*=floating]')].map(el => ({ cls: String(el.className).slice(0,120), tag: el.tagName, rect: rect(el) })).filter(x => x.rect && x.rect.height > 20 && x.rect.width > 100);
  const scrolls = [...document.querySelectorAll('[data-metaontoos-scroll]')].map(el => ({ tag: el.tagName, cls: String(el.className).slice(0,80), scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, rect: rect(el) }));
  const tables = [...document.querySelectorAll('main table, .moo-data-center-content table')].map(el => ({ rows: el.querySelectorAll('tbody tr').length, rect: rect(el) }));
  const buttons = [...document.querySelectorAll('main button, [data-metaontoos-main] button')].map(b => ({ text: t(b.innerText).slice(0,40), rect: rect(b) })).filter(x => x.rect);
  return {
    href: location.href, pathname: location.pathname, search: location.search, title: document.title, ready: document.readyState,
    bodyLen: document.body.innerText.replace(/\\s+/g,' ').trim().length,
    bodyText: document.body.innerText.replace(/\\s+/g,' ').trim().slice(0, 1200),
    main: main ? { value: main.getAttribute('data-metaontoos-main'), rect: rect(main), textLen: t(main.innerText).length, text: t(main.innerText).slice(0, 500) } : null,
    home: home ? { rect: rect(home), visible: !!home.getClientRects().length } : null,
    iframe: iframe ? { rect: rect(iframe), title: iframeTitle, bodyLen: iframeLen, text: iframeText } : null,
    nav, areas, appTabs, shared,
    selectWorkspace: document.body.innerText.includes('选择工作区'),
    platformHomeText: document.body.innerText.includes('平台首页'),
    composerCandidates, scrolls, tables, buttons: buttons.slice(0, 30),
    viewport: { w: innerWidth, h: innerHeight },
  };
})()`;

async function main() {
  const userDataDir = path.join(os.tmpdir(), `r8-explore-${process.pid}`);
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage',
    '--disable-extensions', '--hide-scrollbars', '--window-size=1440,900', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = ''; chrome.stderr.on('data', c => { if (stderr.length < 1500) stderr += c.toString(); });
  let cdp = null;
  const out = { generatedAt: new Date().toISOString(), pages: {}, stderr: '' };
  try {
    let version = null;
    for (let i = 0; i < 120 && !version; i++) { try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(250); } }
    if (!version) throw new Error('no devtools');
    out.browser = version.Browser;
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    try { await cdp.send('Page.navigate', { url: `${ORIGIN}/metaontoos-platform/auth/dev-login` }, 8000); } catch { /* timeout */ }

    const routes = (process.env.PROBE_ROUTES || '/workbench,/workbench/ontology/model,/workbench/data/catalog,/workbench/ai/knowledge,/workbench/application,/workbench/shared').split(',');
    for (const route of routes) {
      try { await cdp.send('Page.navigate', { url: ORIGIN + route }, 8000); } catch { /* timeout */ }
      let snap = null;
      for (let i = 0; i < 80; i++) {
        await sleep(300);
        try { snap = await evaluate(cdp, DECOMP); } catch (e) { snap = { error: e.message }; }
        if (snap && snap.ready === 'complete' && snap.bodyLen > 100 && !/正在读取|正在初始化|正在准备工作台/.test(snap.bodyText || '')) break;
      }
      out.pages[route] = snap;
    }
  } finally {
    out.stderr = stderr.slice(0, 1200);
    if (cdp) cdp.close();
    chrome.kill('SIGKILL');
    await sleep(500);
    await writeFile(OUT, JSON.stringify(out, null, 2), 'utf8');
    console.log('WROTE', OUT);
  }
}
main().catch(e => { console.error('EXPLORE FAILED', e.stack || e.message); process.exitCode = 1; });
