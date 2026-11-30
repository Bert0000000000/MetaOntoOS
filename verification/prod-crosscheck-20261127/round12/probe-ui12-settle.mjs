#!/usr/bin/env node
// Focused probe (read-only): cold dev-login -> HOME settle (composer model / session binding),
// then ontology deep link -> version list content. Supplements agent-ui12 measurements.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://127.0.0.1:3103';
const DEV_LOGIN = BASE + '/metaontoos-platform/auth/dev-login';
const OUT = path.join(HERE, 'probe-ui12-settle.json');
const SHOTS = path.join(HERE, 'screens-ui12');
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'moo-settle12-'));
const port = 20000 + (process.pid % 200);
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,820', '--lang=zh-CN', 'about:blank'], { stdio: 'ignore' });
let seq = 0;
async function fetchJson(url) { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
async function endpoint() { for (let i = 0; i < 100; i++) { try { return await fetchJson('http://127.0.0.1:' + port + '/json/list'); } catch { await sleep(200); } } throw new Error('chrome unavailable'); }
class CDP {
  constructor(url) {
    this.pending = new Map(); this.handlers = new Map(); this.ws = new WebSocket(url);
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
      if (m.id) { const p = this.pending.get(m.id); if (p) { this.pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } return; }
      for (const fn of this.handlers.get(m.method) || []) fn(m.params);
    });
    this.ws.addEventListener('close', () => { for (const p of this.pending.values()) p.reject(new Error('closed')); this.pending.clear(); });
  }
  async open() { await new Promise((res, rej) => { this.ws.addEventListener('open', res); this.ws.addEventListener('error', rej); }); }
  on(m, f) { const a = this.handlers.get(m) || []; a.push(f); this.handlers.set(m, a); }
  send(method, params = {}, timeout = 30000) {
    const id = ++seq;
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.pending.delete(id); rej(new Error('timeout ' + method)); }, timeout);
      this.pending.set(id, { resolve: (v) => { clearTimeout(t); res(v); }, reject: (e) => { clearTimeout(t); rej(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}
const list = await endpoint();
const page = list.find((t) => t.type === 'page');
const cdp = new CDP(page.webSocketDebuggerUrl);
await cdp.open();
const consoleErrors = []; const httpErrors = []; const failures = [];
cdp.on('Runtime.consoleAPICalled', (p) => {
  if (p.type !== 'error') return;
  const text = (p.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ').replace(/\s+/g, ' ').trim();
  if (text) consoleErrors.push({ at: Date.now(), text: text.slice(0, 600) });
});
cdp.on('Network.responseReceived', (p) => { const r = p.response || {}; if (r.url && r.status >= 400) httpErrors.push({ at: Date.now(), status: r.status, url: r.url }); });
cdp.on('Network.loadingFailed', (p) => { if (!p.canceled) failures.push({ at: Date.now(), error: p.errorText, type: p.type }); });
await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });
async function ev(expr) {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, 20000);
  if (r.exceptionDetails) throw new Error('evaluate: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  return r.result.value;
}
async function state() {
  return ev(`(() => {
    const t = (document.body && document.body.innerText || '').replace(/\\s+/g, ' ').trim();
    return {
      url: location.href, path: location.pathname, bodyLen: t.length,
      home: !!document.querySelector('[data-testid="platform-home"]'),
      ontoLanding: !!document.querySelector('.ontology-model-landing'),
      modelLoading: /正在加载模型/.test(t),
      binding: /正在绑定当前会话|绑定当前会话|重试绑定/.test(t),
      ontoLoading: /正在读取当前生效的本体版本|正在读取生效版本/.test(t),
      ontoRows: document.querySelectorAll('.ontology-model-landing table tbody tr, .ontology-model-list tbody tr').length,
      ontoEmpty: /暂无|还没有|没有本体/.test(t),
      alerts: [...document.querySelectorAll('[role="alert"]')].map(e => (e.innerText || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 5),
      error: (t.match(/无法读取[^。]{0,60}|请稍后重试|Service Unavailable|503/) || [])[0] || null,
      bodyStart: t.slice(0, 220)
    };
  })()`);
}
async function shot(name) { const out = await cdp.send('Page.captureScreenshot', { format: 'png' }, 30000); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(out.data, 'base64')); }
const t0 = Date.now();
await cdp.send('Page.navigate', { url: DEV_LOGIN });
let homeMs = null;
const trace = [];
let last = '';
while (Date.now() - t0 < 30000) {
  const t = Date.now() - t0;
  let s; try { s = await state(); } catch { await sleep(200); continue; }
  if (s.home && homeMs === null) { homeMs = t; trace.push({ t, event: 'home-visible' }); }
  const sig = [s.home, s.modelLoading, s.binding, s.error].join('|');
  if (sig !== last) { last = sig; trace.push({ t, home: s.home, modelLoading: s.modelLoading, binding: s.binding, error: s.error, bodyStart: s.bodyStart }); }
  if (s.home && !s.modelLoading && !s.binding) break;
  await sleep(200);
}
const homeFinal = await state().catch(() => null);
const homeSettledMs = Date.now() - t0;
await shot('00b-cold-home-settled.png');

await cdp.send('Page.navigate', { url: BASE + '/workbench/ontology' });
let ontoMs = null; let ontoContentMs = null; let ontoFinal = null;
const ontoT0 = Date.now();
while (Date.now() - ontoT0 < 30000) {
  let s; try { s = await state(); } catch { await sleep(200); continue; }
  if (s.ontoLanding && ontoMs === null) ontoMs = Date.now() - ontoT0;
  if (s.ontoLanding && !s.ontoLoading && (s.ontoRows > 0 || s.ontoEmpty)) { ontoContentMs = Date.now() - ontoT0; ontoFinal = s; break; }
  await sleep(250);
}
if (!ontoFinal) ontoFinal = await state().catch(() => null);
await shot('01b-ontology-loaded.png');
const report = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  home: { homeMs, settledMs: homeSettledMs, state: homeFinal, trace },
  ontology: { landingMs: ontoMs, contentMs: ontoContentMs, state: ontoFinal },
  consoleErrors, httpErrors, failures
};
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  homeMs, homeSettledMs,
  settled: homeFinal && { modelLoading: homeFinal.modelLoading, binding: homeFinal.binding, bodyLen: homeFinal.bodyLen },
  ontoMs, ontoContentMs,
  onto: ontoFinal && { rows: ontoFinal.ontoRows, loading: ontoFinal.ontoLoading, empty: ontoFinal.ontoEmpty, alerts: ontoFinal.alerts },
  trace: trace.map((x) => x.t + 'ms ' + JSON.stringify({ h: x.home, m: x.modelLoading, b: x.binding, e: x.error })),
  httpErrors: httpErrors.filter((e) => !/manifest|favicon/.test(e.url)),
  consoleErrors: consoleErrors.filter((e) => !/manifest\.webmanifest|loginUrl/.test(e.text))
}, null, 2));
try { cdp.ws.close(); } catch {}
try { chrome.kill(); } catch {}
await sleep(400);
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
