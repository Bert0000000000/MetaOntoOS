// Round 9 discovery: dump center navigation structure of the local workbench (read-only).
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const BASE = 'http://127.0.0.1:3103';
const PORT = 19291;
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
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
  close() { try { this.ws.close(); } catch { /* closed */ } }
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, 25000);
  if (result.exceptionDetails) throw new Error(`evaluate: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`);
  return result.result.value;
}

const DUMP = `(() => {
  const t = s => (s || '').replace(/\\s+/g, ' ').trim();
  const main = document.querySelector('[data-metaontoos-main]');
  const attr = main ? main.getAttribute('data-metaontoos-main') : null;
  const within = main || document.body;
  const navButtons = [...within.querySelectorAll('button, [role="tab"], a')].filter(el => el.getClientRects().length).map(el => ({
    tag: el.tagName,
    cls: String(el.className).slice(0, 90),
    text: t(el.innerText).slice(0, 40),
    current: el.getAttribute('aria-current'),
    pressed: el.getAttribute('aria-pressed'),
    selected: el.getAttribute('aria-selected'),
    disabled: el.disabled === true,
    data: Object.fromEntries([...el.attributes].filter(a => a.name.startsWith('data-')).map(a => [a.name, a.value.slice(0, 60)])),
  })).filter(x => x.text);
  const testids = [...new Set([...within.querySelectorAll('[data-testid]')].map(el => el.getAttribute('data-testid')))];
  const dataAttrs = [...new Set([...within.querySelectorAll('*')].flatMap(el => [...el.attributes].map(a => a.name)).filter(n => n.startsWith('data-') && !['data-testid'].includes(n)))];
  const classes = [...new Set([...within.querySelectorAll('*')].map(el => String(el.className)).filter(c => typeof c === 'string' && c.includes('moo-')).flatMap(c => c.split(/\\s+/)).filter(Boolean))].slice(0, 80);
  const tables = [...within.querySelectorAll('table')].map(el => ({ rows: el.querySelectorAll('tbody tr').length, heads: [...el.querySelectorAll('thead th')].map(x => t(x.innerText)) }));
  const inputs = [...within.querySelectorAll('input')].filter(el => el.getClientRects().length).map(el => ({ type: el.type, placeholder: el.placeholder, value: el.value.slice(0, 40), name: el.name }));
  const scrolling = [...within.querySelectorAll('*')].filter(el => { const cs = getComputedStyle(el); return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4; }).map(el => ({ cls: String(el.className).slice(0, 70), sh: el.scrollHeight, ch: el.clientHeight, scroll: el.hasAttribute('data-metaontoos-scroll') }));
  return {
    url: location.pathname + location.search,
    title: document.title,
    main: attr,
    bodyLen: t(document.body.innerText).length,
    body: t(document.body.innerText).slice(0, 2600),
    navButtons,
    testids,
    dataAttrs,
    classes,
    tables,
    inputs,
    scrolling,
  };
})()`;

async function main() {
  const userDataDir = path.join(os.tmpdir(), `r9-disc-${process.pid}-${Date.now()}`);
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage',
    '--disable-extensions', '--hide-scrollbars', '--window-size=1440,900', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let cdp = null;
  const out = { generatedAt: new Date().toISOString(), states: [] };
  try {
    let version = null;
    for (let i = 0; i < 140 && !version; i++) {
      try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(250); }
    }
    if (!version) throw new Error('chrome devtools not ready');
    out.browser = version.Browser;
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    await cdp.send('Page.navigate', { url: `${BASE}/metaontoos-platform/auth/dev-login` }, 8000).catch(() => {});
    await sleep(5000);

    const routes = [
      ['home', '/workbench'],
      ['ontology', '/workbench/ontology/model'],
      ['data', '/workbench/data/catalog'],
      ['application', '/workbench/application'],
      ['shared', '/workbench/shared'],
      ['ai', '/workbench/ai/knowledge'],
    ];
    for (const [name, route] of routes) {
      await cdp.send('Page.navigate', { url: BASE + route }, 8000).catch(() => {});
      await sleep(4200);
      const state = await evaluate(cdp, DUMP);
      out.states.push({ name, route, ...state });
      console.log(`\n##### ${name} ${state.url} main=${state.main} bodyLen=${state.bodyLen}`);
      console.log('nav: ' + state.navButtons.map(b => `${b.text}${b.current ? `[cur]` : ''}${b.pressed === 'true' ? '[on]' : ''}${b.disabled ? '[dis]' : ''}`).join(' | ').slice(0, 1400));
      console.log('testids: ' + state.testids.join(', ').slice(0, 600));
      console.log('tables: ' + JSON.stringify(state.tables).slice(0, 500));
      console.log('inputs: ' + JSON.stringify(state.inputs).slice(0, 400));
      console.log('body: ' + state.body.slice(0, 1100));
    }
    await mkdir(HERE, { recursive: true });
    await writeFile(path.join(HERE, 'discover9.json'), JSON.stringify(out, null, 2), 'utf8');
    console.log('\nWROTE discover9.json');
  } catch (error) {
    console.log('DISCOVER FAILED:', error.stack || error.message);
    process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    chrome.kill('SIGKILL');
    await sleep(300);
  }
}

main();
