#!/usr/bin/env node
// Focused probe: cold browser profile -> dev-login -> workbench HOME.
// Records phase transitions (progress page / shell boot / home) with timestamps.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://127.0.0.1:3103';
const DEV_LOGIN = BASE + '/metaontoos-platform/auth/dev-login';
const OUT = path.join(HERE, 'probe-ui12-cold.json');
const SHOTS = path.join(HERE, 'screens-ui12');
fs.mkdirSync(SHOTS, { recursive: true });
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const unique = (a) => [...new Set(a)];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'moo-probe12-'));
const port = 19800 + (process.pid % 100);
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,820', '--lang=zh-CN', 'about:blank'], { stdio: 'ignore' });
const records = [];
const shots = [];
const consoleErrors = [];
const httpErrors = [];
const failures = [];
let seq = 0;

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}
async function waitEndpoint() {
  for (let i = 0; i < 100; i++) {
    try { return await fetchJson('http://127.0.0.1:' + port + '/json/list'); } catch { await sleep(200); }
  }
  throw new Error('chrome endpoint unavailable');
}

class CDP {
  constructor(url) {
    this.pending = new Map();
    this.handlers = new Map();
    this.ws = new WebSocket(url);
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
const list = await waitEndpoint();
const page = list.find((t) => t.type === 'page');
const cdp = new CDP(page.webSocketDebuggerUrl);
await cdp.open();
cdp.on('Runtime.consoleAPICalled', (p) => {
  if (p.type !== 'error') return;
  const text = (p.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ').replace(/\s+/g, ' ').trim();
  if (!text) return;
  consoleErrors.push({ at: Date.now(), text: text.slice(0, 500) });
});
cdp.on('Network.responseReceived', (p) => {
  const r = p.response || {};
  if (r.url && r.status >= 400) httpErrors.push({ at: Date.now(), status: r.status, url: r.url });
});
cdp.on('Network.loadingFailed', (p) => { if (!p.canceled) failures.push({ at: Date.now(), error: p.errorText, type: p.type }); });
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Network.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });

async function ev(expr) {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, 20000);
  if (r.exceptionDetails) return { error: r.exceptionDetails.text };
  return r.result.value;
}
async function state() {
  return ev(`(() => {
    const t = (document.body && document.body.innerText || '').replace(/\\s+/g,' ').trim();
    const q = (s) => !!document.querySelector(s);
    return {
      url: location.href, path: location.pathname, title: document.title, readyState: document.readyState,
      bodyLen: t.length, bodyStart: t.slice(0,180), h1: (document.querySelector('h1')||{}).innerText||'',
      home: q('[data-testid="platform-home"]'), homeMain: q('[data-metaontoos-main="HOME"]'),
      starting: /个人工作台正在启动|正在准备工作台/.test(t),
      elapsed: (document.getElementById('elapsed')||{}).textContent||'',
      boot: /Loading plugins|HARNESS Loading|正在加载工作台|正在初始化/.test(t),
      login: /登录|账号/.test(t) && !q('[data-testid="platform-home"]'),
      error: (t.match(/无法读取[^。]{0,60}|请稍后重试|Service Unavailable|503|登录状态已过期/)||[])[0]||null,
      active: [...document.querySelectorAll('[data-metaontoos-main]')].map(e=>e.getAttribute('data-metaontoos-main'))
    };
  })()`);
}
const t0 = Date.now();
const marks = [];
const img = await cdp.send('Page.captureScreenshot', { format: 'png' });
async function shot(name) {
  const out = await cdp.send('Page.captureScreenshot', { format: 'png' }, 30000);
  const rel = 'probe-ui12-cold/' + name;
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(out.data, 'base64'));
  shots.push(rel);
}
await cdp.send('Page.navigate', { url: DEV_LOGIN });
let lastSig = '';
const phases = [];
let prev = '';
let lastShot = -1;
const shotAt = [800, 2500, 6000, 12000, 25000, 50000, 90000];
while (Date.now() - t0 < 180000) {
  const t = Date.now() - t0;
  let s;
  try { s = await state(); } catch (e) { await sleep(250); continue; }
  if (!s || s.error === 'evaluate failed') { await sleep(250); continue; }
  if (s.path !== prev) { phases.push({ t, phase: 'path', path: s.path, title: s.title }); prev = s.path; }
  const phase = s.home ? 'home' : s.starting ? 'starting' : s.boot ? 'shell-boot' : 'other';
  const sig = [s.path, phase, s.bodyLen > 0, s.bodyStart.slice(0, 30)].join('|');
  if (sig !== lastSig) {
    lastSig = sig;
    marks.push({ t, phase, path: s.path, title: s.title, bodyLen: s.bodyLen, bodyStart: s.bodyStart, h1: s.h1, elapsed: s.elapsed, error: s.error, active: s.active });
  }
  const idx = shotAt.findIndex((ms) => t >= ms && lastShot < ms);
  if (idx >= 0 && t < 30000) { lastShot = shotAt[idx]; await shot('cold-' + shotAt[idx] + 'ms.png'); }
  if (phase === 'home') { await shot('cold-home.png'); break; }
  await sleep(200);
}
const final = await state().catch(() => null);
const totalMs = Date.now() - t0;
if (final) await shot('cold-final.png');
const report = {
  generatedAt: new Date().toISOString(),
  url: DEV_LOGIN,
  head: fs.existsSync(path.join(HERE, '..')) ? undefined : undefined,
  totalMs,
  reachedHome: !!(final && final.home),
  phaseMarks: marks,
  pathChanges: phases,
  final,
  screenshots: shots,
  consoleErrors: consoleErrors.filter((e) => !/manifest\.webmanifest/.test(e.text)),
  manifestWarnings: consoleErrors.filter((e) => /manifest\.webmanifest/.test(e.text)).length,
  httpErrors: httpErrors.filter((e) => !/manifest\.webmanifest|favicon/.test(e.url)),
  failures
};
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ totalMs, reachedHome: report.reachedHome, marks: marks.map((m) => m.t + 'ms ' + m.phase + ' ' + m.path + ' ' + m.bodyStart.slice(0, 60)), httpErrors: report.httpErrors, consoleErrors: report.consoleErrors, failures: report.failures.slice(0, 5) }, null, 2));
try { cdp.ws.close(); } catch {}
try { chrome.kill(); } catch {}
await sleep(400);
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
