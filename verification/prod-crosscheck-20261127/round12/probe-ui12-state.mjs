#!/usr/bin/env node
// Debug probe: evaluate the exact pageState() body from agent-ui12.mjs on a live HOME page.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(HERE, 'agent-ui12.mjs'), 'utf8');
const start = SRC.indexOf('function pageState()');
const end = SRC.indexOf('function catalogState()');
if (start < 0 || end < 0) throw new Error('pageState not found');
const fnText = SRC.slice(start, end).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'moo-dbg12-'));
const port = 19950;
const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--disable-gpu', '--window-size=1440,820', 'about:blank'], { stdio: 'ignore' });
let wsUrl = null;
for (let i = 0; i < 60 && !wsUrl; i++) {
  try {
    const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    const p = list.find((t) => t.type === 'page');
    if (p) wsUrl = p.webSocketDebuggerUrl;
  } catch { /* ignore */ }
  if (!wsUrl) await sleep(250);
}
class C {
  constructor(u) { this.ws = new WebSocket(u); this.id = 0; this.p = new Map(); this.ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id) { const q = this.p.get(m.id); this.p.delete(m.id); m.error ? q.rej(new Error(m.error.message)) : q.res(m.result); } }); }
  async open() { await new Promise((r) => this.ws.addEventListener('open', r)); }
  send(method, params = {}) { const id = ++this.id; return new Promise((res, rej) => { this.p.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
}
const c = new C(wsUrl); await c.open();
await c.send('Page.enable'); await c.send('Runtime.enable');
await c.send('Page.navigate', { url: 'http://127.0.0.1:3103/metaontoos-platform/auth/dev-login' });
for (let i = 0; i < 60; i++) {
  await sleep(500);
  const r = await c.send('Runtime.evaluate', { expression: 'location.pathname + "|" + (document.body.innerText||"").length', returnByValue: true });
  if (r.result && r.result.value && String(r.result.value).startsWith('/workbench')) break;
}
await sleep(4000);
const results = {};
for (const [name, expr] of Object.entries({
  simple: 'JSON.stringify({p:location.pathname,len:(document.body.innerText||"").length,home:!!document.querySelector(\'[data-testid="platform-home"]\'),hm:!!document.querySelector(\'[data-metaontoos-main="HOME"]\')})',
  full: '(' + fnText + ')()'
})) {
  const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  results[name] = { exception: r.exceptionDetails ? (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text : null, result: r.result && r.result.value };
}
console.log(JSON.stringify(results, null, 2));
try { c.ws.close(); } catch {}
try { chrome.kill(); } catch {}
await sleep(300);
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
