// Second exploration: proper settle + layout/overlay geometry + AI area switch.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const ORIGIN = 'http://127.0.0.1:3103';
const PORT = 19282;
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws; this.nextId = 1; this.pending = new Map();
    ws.addEventListener('message', event => {
      let msg; try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.id === undefined) return;
      const entry = this.pending.get(msg.id); if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(`${msg.error.message} (${msg.error.code})`)); else entry.resolve(msg.result);
    });
  }
  static async connect(url) { const ws = new WebSocket(url); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', () => rej(new Error('ws err')), { once: true }); }); return new Cdp(ws); }
  send(method, params = {}, timeoutMs = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`timeout ${method}`)); }, timeoutMs);
      this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch {} }
}
async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, 20000);
  if (r.exceptionDetails) throw new Error(`eval: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description ?? ''}`);
  return r.result.value;
}
const READY = `(() => {
  const t = s => (s || '').replace(/\\s+/g,' ').trim();
  const main = document.querySelector('[data-metaontoos-main]');
  const home = document.querySelector('[data-testid="platform-home"]');
  const body = t(document.body.innerText);
  return { title: document.title, bodyLen: body.length, main: main?.getAttribute('data-metaontoos-main') ?? null,
    home: !!home, booting: /正在确认登录会话|正在准备工作台|正在初始化/.test(body) || body.includes('登录工作台'),
    sample: body.slice(0,180) };
})()`;

async function settle(cdp, ms = 25000) {
  const start = Date.now(); let last = null; let stable = 0; let prev = -1;
  while (Date.now() - start < ms) {
    try { last = await evaluate(cdp, READY); } catch { last = null; }
    if (last && last.title === 'HuntianOS' && (last.main || last.home) && !last.booting) {
      stable = last.bodyLen === prev ? stable + 1 : 0; prev = last.bodyLen;
      if (stable >= 2) return last;
    }
    await sleep(300);
  }
  return last;
}

const GEOM = `(() => {
  const t = s => (s || '').replace(/\\s+/g,' ').trim();
  const rect = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; };
  const main = document.querySelector('[data-metaontoos-main]');
  const mainVal = main?.getAttribute('data-metaontoos-main') ?? null;
  const scrolls = [...document.querySelectorAll('[data-metaontoos-scroll]')].map(el => ({ cls: String(el.className).slice(0,60), rect: rect(el), sh: el.scrollHeight, ch: el.clientHeight, st: el.scrollTop }));
  const composer = document.querySelector('[class*="composerStack"]');
  let ancestors = []; let node = composer;
  for (let i=0; node && i<8; i++, node=node.parentElement) ancestors.push({ tag: node.tagName, cls: String(node.className).slice(0,80), id: node.id, rect: rect(node), pos: getComputedStyle(node).position, z: getComputedStyle(node).zIndex });
  const chatRoot = document.querySelector('[data-conversation-content]');
  let chatAnc = []; node = chatRoot;
  for (let i=0; node && i<8; i++, node=node.parentElement) chatAnc.push({ tag: node.tagName, cls: String(node.className).slice(0,80), rect: rect(node), pos: getComputedStyle(node).position });
  const areas = [...document.querySelectorAll('[data-ai-area]')].map(b => ({ id: b.getAttribute('data-ai-area'), text: t(b.innerText), current: b.getAttribute('aria-current') }));
  const nav = [...document.querySelectorAll('.moo-data-work-nav button')].map(b => ({ text: t(b.innerText), current: b.getAttribute('aria-current') }));
  // Visible last content element in main (deepest row/card/button bottom).
  const all = main ? [...main.querySelectorAll('table tbody tr, button, a, [role="row"]')] : [];
  const visible = all.map(el => ({ tag: el.tagName, text: t(el.innerText).slice(0,50), rect: rect(el) })).filter(x => x.rect && x.rect.h > 0 && x.rect.w > 0 && x.rect.top < 900 && x.rect.bottom > 0);
  const last = visible.sort((a,b) => b.rect.bottom - a.rect.bottom).slice(0,5);
  return { main: mainVal, mainRect: rect(main), scrolls, composer: rect(composer), ancestors, chatRoot: rect(chatRoot), chatAnc, areas, nav, lastVisible: last, bodyLen: t(document.body.innerText).length };
})()`;

async function scrollMain(cdp) {
  return evaluate(cdp, `(async () => {
    const t = s => (s || '').replace(/\\s+/g,' ').trim();
    const main = document.querySelector('[data-metaontoos-main]');
    const sc = [...(main ? main.querySelectorAll('[data-metaontoos-scroll]') : [])];
    const target = sc[0] || document.scrollingElement;
    target.scrollTop = target.scrollHeight;
    target.dispatchEvent(new Event('scroll', { bubbles: true }));
    await new Promise(r => setTimeout(r, 700));
    return { cls: String(target.className).slice(0,60), st: target.scrollTop, sh: target.scrollHeight, ch: target.clientHeight };
  })()`);
}

async function main() {
  await mkdir(path.join(HERE, 'explore2'), { recursive: true });
  const userDataDir = path.join(os.tmpdir(), `r8-explore2-${process.pid}`);
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage',
    '--disable-extensions', '--hide-scrollbars', '--window-size=1440,900', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let cdp = null; const out = { pages: {} };
  try {
    let version = null;
    for (let i = 0; i < 120 && !version; i++) { try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(250); } }
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const shot = async name => { const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, 20000); await writeFile(path.join(HERE, 'explore2', name), Buffer.from(data, 'base64')); };
    try { await cdp.send('Page.navigate', { url: `${ORIGIN}/metaontoos-platform/auth/dev-login` }, 8000); } catch {}
    await sleep(2500);

    const visit = async (route, name) => {
      try { await cdp.send('Page.navigate', { url: ORIGIN + route }, 8000); } catch {}
      const st = await settle(cdp);
      const g = await evaluate(cdp, GEOM);
      await shot(name);
      return { st, g };
    };

    out.pages.home = await visit('/workbench', 'home.png');
    out.pages.onto = await visit('/workbench/ontology/model', 'onto.png');
    out.pages.data = await visit('/workbench/data/catalog', 'data.png');
    out.pages.data.bottomScroll = await scrollMain(cdp);
    out.pages.data.bottom = await evaluate(cdp, GEOM);
    await shot('data-bottom.png');

    out.pages.ai = await visit('/workbench/ai/knowledge', 'ai-knowledge.png');
    out.pages.ai.bottomScroll = await scrollMain(cdp);
    out.pages.ai.bottom = await evaluate(cdp, GEOM);
    await shot('ai-knowledge-bottom.png');

    // switch to employees
    out.pages.aiEmployeesClick = await evaluate(cdp, `(() => { const b=[...document.querySelectorAll('[data-ai-area]')].find(x=>x.getAttribute('data-ai-area')==='employees'); if(!b) return {clicked:false}; b.click(); return {clicked:true}; })()`);
    await sleep(1200);
    out.pages.aiEmployees = await evaluate(cdp, GEOM);
    await scrollMain(cdp);
    out.pages.aiEmployeesBottom = await evaluate(cdp, GEOM);
    await shot('ai-employees-bottom.png');

    out.pages.app = await visit('/workbench/application', 'app.png');
    out.pages.shared = await visit('/workbench/shared', 'shared.png');
  } finally {
    if (cdp) cdp.close();
    chrome.kill('SIGKILL');
    await sleep(400);
    await writeFile(path.join(HERE, 'explore2', 'explore2.json'), JSON.stringify(out, null, 2), 'utf8');
    console.log('WROTE explore2.json');
  }
}
main().catch(e => { console.error('FAILED', e.stack || e.message); process.exitCode = 1; });
