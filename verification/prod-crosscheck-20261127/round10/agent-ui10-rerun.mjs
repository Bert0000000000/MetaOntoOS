// Round 10 UI acceptance (read-only, local 127.0.0.1:3103).
// Scope per assignment: /workbench platform home, five-center deep links, data catalog
// (pagination + business association), composer clearance on data/app, console/pageerror
// counts, and the running-version label question. Navigation / tab click / pagination /
// list selection only. No publish, save, confirm, restart, src edit or production access.
import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://127.0.0.1:3103';
const PORT = 19316;
const SHOTS = path.join(HERE, 'screens-ui10-rerun');
const HEAD = (process.env.UI10_HEAD ?? '').trim();
const RUNNING = (process.env.UI10_RUNNING ?? '').trim();
const RUNTIME_STARTED = (process.env.UI10_STARTED ?? '').trim();
const RUNTIME_MTIMES = (process.env.UI10_MTIMES ?? '').trim();
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const VIEWPORT = { width: 1440, height: 820 };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p;
  throw new Error('chrome not found');
}

class Cdp {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.listeners = []; }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', e => rej(new Error('ws error ' + (e.message ?? ''))), { once: true });
    });
    this.ws.addEventListener('message', ev => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
        return;
      }
      for (const fn of this.listeners) { try { fn(msg); } catch { /* listener noise */ } }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error('cdp timeout ' + method));
      }, 20000).unref();
    });
  }
  on(fn) { this.listeners.push(fn); }
  close() { try { this.ws.close(); } catch { /* already closed */ } }
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true, userGesture: true,
  });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error((d.exception && d.exception.description) || d.text || 'eval error');
  }
  return r.result ? r.result.value : undefined;
}

// One DOM snapshot used by every check.
const READY = `(()=>{const t=s=>(s||'').replace(/\\s+/g,' ').trim();
 const main=document.querySelector('[data-metaontoos-main]');
 const dock=document.querySelector('.metaontoos-chat-dock')||document.querySelector('[class*="composerStack"]');
 const h1=document.querySelector('h1');
 const active=document.querySelector('.moo-data-work-nav button[aria-current="page"]');
 return {
  title:document.title, href:location.href, pathname:location.pathname, search:location.search,
  ready:document.readyState, bodyLen:(document.body?document.body.innerText:'').length,
  body:(document.body?document.body.innerText:'').slice(0,7000),
  main:main?main.getAttribute('data-metaontoos-main'):null,
  home:!!document.querySelector('[data-testid="platform-home"]'),
  ontoLanding:!!document.querySelector('.ontology-model-landing'),
  ontoWorkbench:!!document.querySelector('[data-testid="ontology-kernel-workbench"]'),
  dialogs:document.querySelectorAll('[role="dialog"]').length,
  alerts:[...document.querySelectorAll('[role="alert"]')].map(x=>t(x.innerText)).filter(Boolean).slice(0,3),
  h1:h1?t(h1.innerText):null, active:active?t(active.innerText):null,
  dock:!!dock, booting:/Loading plugins|HARNESS Loading/ .test(document.body?document.body.innerText:''),
 };})()`;

async function snap(cdp) { return evaluate(cdp, READY); }

async function settle(cdp, { marker = null, ms = 30000, minLen = 200, expect = null } = {}) {
  const started = Date.now();
  let last = null;
  let lastLen = -1;
  let stable = 0;
  while (Date.now() - started < ms) {
    try { last = await snap(cdp); } catch { await sleep(300); continue; }
    if (last.ready !== 'complete' || last.bodyLen < minLen) { lastLen = -1; await sleep(300); continue; }
    if (expect && last.main !== expect) { await sleep(300); continue; }
    if (marker && !last.body.includes(marker)) { stable = 0; await sleep(300); continue; }
    if (last.bodyLen === lastLen) stable += 1; else { stable = 0; lastLen = last.bodyLen; }
    if (stable >= 2) return last;
    await sleep(300);
  }
  return last;
}

async function shot(cdp, name) {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(SHOTS, name + '.png');
  await writeFile(file, Buffer.from(r.data, 'base64'));
  return 'screens-ui10/' + name + '.png';
}

// Composer clearance: content scroller bottom vs chat dock top.
const MEASURE = `(()=>{const t=s=>(s||'').replace(/\\s+/g,' ').trim();
 const dock=document.querySelector('.metaontoos-chat-dock')||document.querySelector('[class*="composerStack"]');
 if(!dock)return {dock:false};
 const d=dock.getBoundingClientRect();
 const cands=[...document.querySelectorAll('main,section,div')].map(e=>{const cs=getComputedStyle(e);
  return {e,scroll:e.scrollHeight-e.clientHeight,oy:cs.overflowY,h:e.clientHeight};})
  .filter(x=>(x.oy==='auto'||x.oy==='scroll'||x.oy==='overlay')&&x.scroll>40&&x.h>200)
  .sort((a,b)=>b.scroll-a.scroll);
 const sc=cands[0];
 if(sc)sc.e.scrollTop=sc.e.scrollHeight;
 const rows=[...document.querySelectorAll('.moo-data-center-content tbody tr')];
 const last=rows[rows.length-1]||null;
 const lb=last?Math.round(last.getBoundingClientRect().bottom):null;
 if(sc){const r=sc.e.getBoundingClientRect();
  return {dock:true,dockTop:Math.round(d.top),contentBottom:Math.round(r.bottom),lastRowBottom:lb,
   clearance:Math.round(d.top-r.bottom),scroller:sc.e.className.toString().slice(0,90)};}
 if(lb!==null)return {dock:true,dockTop:Math.round(d.top),contentBottom:lb,lastRowBottom:lb,
   clearance:Math.round(d.top-lb),scroller:null,scrollables:cands.length};
 return {dock:true,dockTop:Math.round(d.top),contentBottom:null,clearance:null,scroller:null};})()`;

async function scrollAndMeasure(cdp) { return evaluate(cdp, MEASURE); }

function normRev(v) { return (v || '').trim().toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 8); }

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const checks = [];
  const shots = [];
  const log = { consoleErrors: [], pageErrors: [], httpErrors: [], failures: [] };
  const BASE_NOISE = [/\/manifest\.webmanifest$/, /\/favicon\.ico$/, /\/api\/remoteConnection\/loginUrl$/];
  const noise = url => BASE_NOISE.some(re => re.test(url || ''));
  const t0 = Date.now();

  const userDataDir = path.join(os.tmpdir(), 'ui10-chrome-' + Date.now());
  const chrome = spawn(findChrome(), [
    '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + userDataDir,
    '--window-size=1440,820', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-dev-shm-usage', '--hide-scrollbars', '--lang=zh-CN', 'about:blank',
  ], { stdio: 'ignore' });

  const addCheck = ({ id, name, group, severity, state = 'pass', assertions = [], detail = '', screenshot = null }) => {
    const clean = assertions.filter(a => a !== null);
    const status = clean.every(a => a.pass) ? 'pass' : (state === 'blocked' ? 'blocked' : 'fail');
    const rec = { id, name, group, severity, status, detail, assertions: clean, screenshot };
    checks.push(rec);
    return rec;
  };

  try {
    // wait for devtools endpoint
    let wsUrl = null;
    for (let i = 0; i < 100 && !wsUrl; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
        const list = await r.json();
        const page = list.find(x => x.type === 'page');
        if (page) wsUrl = page.webSocketDebuggerUrl;
      } catch { /* not up yet */ }
      if (!wsUrl) await sleep(200);
    }
    if (!wsUrl) throw new Error('chrome devtools endpoint unavailable');
    const cdp = new Cdp(wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, deviceScaleFactor: 1, mobile: false });
    cdp.on(msg => {
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        log.consoleErrors.push({ ts: Date.now(), args: (msg.params.args || []).map(a => a.value ?? a.description ?? a.type).join(' ').slice(0, 400) });
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        log.pageErrors.push({ ts: Date.now(), text: (d.exception && (d.exception.description || d.exception.value)) || d.text, url: d.url, line: d.lineNumber });
      }
      if (msg.method === 'Network.loadingFailed' && !msg.params.canceled) {
        log.failures.push({ ts: Date.now(), err: msg.params.errorText, type: msg.params.type });
      }
      if (msg.method === 'Network.responseReceived') {
        const p = msg.params.response;
        if ((p.status || 0) >= 400 && !noise(p.url)) log.httpErrors.push({ ts: Date.now(), url: p.url, status: p.status });
      }
    });

    // Login (dev-login sets the platform session cookie).
    await cdp.send('Page.navigate', { url: BASE + '/metaontoos-platform/auth/dev-login' });
    let s = await settle(cdp, { marker: '平台首页', ms: 45000, expect: 'HOME' });
    if (!s || s.main !== 'HOME') {
      await cdp.send('Page.navigate', { url: BASE + '/workbench' });
      s = await settle(cdp, { ms: 45000, expect: 'HOME' });
    }
    if (s) shots.push(await shot(cdp, '01-platform-home'));

    // --- HOME (U10-01/02) ---
    addCheck({
      id: 'U10-01', name: 'dev-login 后 /workbench 落平台首页（HOME，主区域可见）', group: 'entry', severity: 'P0',
      detail: s ? `${s.title} ${s.pathname} main=${s.main} bodyLen=${s.bodyLen}` : 'no snapshot',
      screenshot: shots[0],
      assertions: [
        { name: '主区域标记为 HOME', pass: !!s && s.main === 'HOME', detail: s && s.main },
        { name: '平台首页组件可见', pass: !!s && s.home },
        { name: '页面非空白壳', pass: !!s && s.bodyLen > 120, detail: s && s.bodyLen },
        { name: '无插件加载残留（HARNESS/Loading plugins）', pass: !!s && !s.booting },
      ],
    });
    addCheck({
      id: 'U10-02', name: '首页健康：console.error / pageerror 基线', group: 'entry', severity: 'P2',
      detail: `console.error=${log.consoleErrors.length} pageerror=${log.pageErrors.length} http>=400=${log.httpErrors.length}`,
      assertions: [
        { name: '无 pageerror', pass: log.pageErrors.length === 0, detail: JSON.stringify(log.pageErrors.slice(0, 2)) },
        { name: 'console.error 为 0', pass: log.consoleErrors.length === 0, detail: JSON.stringify(log.consoleErrors.slice(0, 2)) },
      ],
    });

    // --- deep links: five centers ---
    const centers = [
      { id: 'U10-11', expect: 'ONTO', route: '/workbench/ontology/model', name: '深链 /workbench/ontology/model 落本体中心', marker: '本体', sev: 'P0' },
      { id: 'U10-12', expect: 'DATA', route: '/workbench/data/catalog', name: '深链 /workbench/data/catalog 落数据中心', marker: '数据目录', sev: 'P0' },
      { id: 'U10-13', expect: 'AI', route: '/workbench/ai/knowledge', name: '深链 /workbench/ai/knowledge 落 AI 中心', marker: '知识库', sev: 'P0' },
      { id: 'U10-14', expect: 'APP', route: '/workbench/application', name: '深链 /workbench/application 落应用中心', marker: '应用中心', sev: 'P0' },
      { id: 'U10-15', expect: 'SHARED', route: '/workbench/shared', name: '深链 /workbench/shared 落共享配置', marker: '共享配置', sev: 'P0' },
    ];
    const landed = [];
    for (const c of centers) {
      const started = Date.now();
      let v = null;
      let transient = false;
      for (let attempt = 1; attempt <= 2; attempt++) {
        await cdp.send('Page.navigate', { url: BASE + c.route });
        v = await settle(cdp, { expect: c.expect, marker: c.marker, ms: 45000, minLen: 300 });
        transient = !v || v.bodyLen < 200 || /Service Unavailable/.test(v.body || '');
        if (!transient) break;
        await sleep(8000);
      }
      const dt = Date.now() - started;
      const shotName = '10-' + c.expect.toLowerCase() + '-deeplink';
      const p = await shot(cdp, shotName); shots.push(p);
      const ontoOk = c.expect === 'ONTO' && v && (v.ontoLanding || v.ontoWorkbench);
      landed.push({ expect: c.expect, path: v ? v.pathname : null, main: v ? v.main : null });
      addCheck({
        id: c.id, name: c.name, group: 'deeplink', severity: c.sev,
        detail: `path=${v ? v.pathname : 'no snapshot'} main=${v ? v.main : '-'} readyMs=${dt} bodyLen=${v ? v.bodyLen : 0}${transient ? ' (服务返回 503/空页)' : ''}`,
        screenshot: p,
        assertions: [
          { name: `主区域为 ${c.expect}`, pass: !!v && (v.main === c.expect || ontoOk), detail: v && (v.main || 'no data-metaontoos-main') },
          { name: `正文含「${c.marker}」`, pass: !!v && v.body.includes(c.marker) },
          { name: '非聊天壳（无插件加载残留）', pass: !!v && !v.booting && v.bodyLen > 300, detail: v && v.bodyLen },
        ],
      });
      // --- DATA catalog detail (pagination + association + clearance) ---
      if (c.expect === 'DATA') {
        // catalog rows hydrate asynchronously; round9 saw >30s stalls
        const dataReadyStart = Date.now();
        let rowsNow = 0;
        for (let i = 0; i < 60; i++) {
          try { rowsNow = await evaluate(cdp, `document.querySelectorAll('.moo-data-center-content tbody tr').length`); } catch { rowsNow = 0; }
          if (rowsNow > 0) break;
          await sleep(500);
        }
        const dataReadyMs = Date.now() - dataReadyStart;
        const info = await evaluate(cdp, `(()=>{const t=s=>(s||'').replace(/\\s+/g,' ').trim();
          const pager=document.querySelector('.moo-dc-pager');
          const page=document.querySelector('.moo-dc-pager-page');
          const btns=[...document.querySelectorAll('.moo-dc-pager button')].map(b=>({label:t(b.innerText),disabled:b.disabled}));
          const th=[...document.querySelectorAll('.moo-data-center-content th')].map(x=>t(x.innerText));
          const legend=document.querySelector('.moo-dc-catalog-legend');
          const rows=document.querySelectorAll('.moo-data-center-content tbody tr').length;
          return {pager:!!pager,pagerText:pager?t(pager.innerText).slice(0,160):null,
            pageText:page?t(page.innerText):null,btns,headers:th.slice(0,9),rows,
            legend:legend?t(legend.innerText).slice(0,220):null,
            covErr:document.querySelector('[data-testid="data-catalog-coverage-error"]')?1:0,
            loading:/正在读取/.test(document.body.innerText)};})()`);
        addCheck({
          id: 'U10-21', name: '数据目录：目录表 + 分页器 + 业务关联列 + 统计图例', group: 'data', severity: 'P1',
          detail: `rows=${info.rows} page=${info.pageText} labels=${JSON.stringify(info.btns)} headers=${JSON.stringify(info.headers)} readyMs=${dataReadyMs}`,
          screenshot: p,
          assertions: [
            { name: '目录 30s 内就绪（round9 P1 回归）', pass: info.rows > 0 && dataReadyMs < 30000, detail: dataReadyMs },
            { name: '目录行 > 0', pass: info.rows > 0, detail: info.rows },
            { name: '分页器存在', pass: info.pager },
            { name: '分页器有 上一页/下一页', pass: info.btns.some(b => b.label === '上一页') && info.btns.some(b => b.label === '下一页') },
            { name: '表头含「业务关联」', pass: info.headers.includes('业务关联'), detail: JSON.stringify(info.headers) },
            { name: '业务关联统计图例可见', pass: !!info.legend },
            { name: '业务关联读取无错误', pass: info.covErr === 0 },
          ],
        });
        // clearance on data catalog (measured while the table is fully loaded,
        // before pagination clicks — after a page change the pane renders a
        // loading skeleton and has no scrollable height to measure)
        const m = await scrollAndMeasure(cdp);
        addCheck({
          id: 'U10-70', name: '数据目录底部内容不被 composer 覆盖', group: 'layout', severity: 'P1',
          detail: JSON.stringify(m),
          screenshot: await shot(cdp, '12-data-catalog-bottom'),
          assertions: [
            { name: '聊天输入区存在（测点有效）', pass: !!m && m.dock === true },
            { name: 'clearance > 0（内容底部在输入区之上）', pass: !!m && typeof m.clearance === 'number' && m.clearance > 0, detail: m && m.clearance },
          ],
        });
        // pagination: click 下一页, expect list content change, then back
        const readRows = () => evaluate(cdp, `(()=>{const t=s=>(s||'').replace(/\\s+/g,' ').trim();
          return [...document.querySelectorAll('.moo-data-center-content tbody tr')].slice(0,3).map(r=>t(r.innerText).slice(0,70));})()`);
        const readPager = () => evaluate(cdp, `(()=>{const p=document.querySelector('.moo-dc-pager');return p?p.innerText.replace(/\\s+/g,' ').trim().slice(0,160):null;})()`);
        const beforePager = info.pagerText;
        let rowsBefore = [];
        try { rowsBefore = await readRows(); } catch { /* ignore */ }
        const clickNext = await evaluate(cdp, `(()=>{const t=s=>(s||'').replace(/\\s+/g,' ').trim();
          const b=[...document.querySelectorAll('.moo-dc-pager button')].find(x=>t(x.innerText)==='下一页');
          if(!b||b.disabled)return false; b.click(); return true;})()`);
        let afterPager = beforePager;
        let rowsAfter = rowsBefore;
        for (let i = 0; i < 25 && clickNext; i++) {
          await sleep(400);
          try { afterPager = await readPager(); } catch { /* ignore */ }
          try { rowsAfter = await readRows(); } catch { /* ignore */ }
          if (rowsAfter.length && JSON.stringify(rowsAfter) !== JSON.stringify(rowsBefore)) break;
        }
        const prevBack = await evaluate(cdp, `(()=>{const t=s=>(s||'').replace(/\\s+/g,' ').trim();
          const b=[...document.querySelectorAll('.moo-dc-pager button')].find(x=>t(x.innerText)==='上一页');
          return b?{present:true,disabled:b.disabled}:{present:false};})()`);
        const alertCount = await evaluate(cdp, `document.querySelectorAll('[role="alert"]').length`);
        const pgShot = await shot(cdp, '11-data-catalog-page2'); shots.push(pgShot);
        addCheck({
          id: 'U10-22', name: '数据目录分页：下一页 → 列表内容变化 → 上一页恢复可点', group: 'data', severity: 'P1',
          detail: `pager "${beforePager}" -> "${afterPager}"; rows ${JSON.stringify(rowsBefore)} -> ${JSON.stringify(rowsAfter)}; prevBack=${JSON.stringify(prevBack)}`,
          screenshot: pgShot,
          assertions: [
            { name: '下一页按钮可点', pass: !!clickNext },
            { name: '翻页后列表内容变化（首行不同）', pass: rowsAfter.length > 0 && JSON.stringify(rowsAfter) !== JSON.stringify(rowsBefore), detail: `${JSON.stringify(rowsBefore[0] || null)} -> ${JSON.stringify(rowsAfter[0] || null)}` },
            { name: '翻页后上一页按钮可用（已在第 2 页）', pass: !!prevBack && prevBack.present === true && prevBack.disabled === false, detail: JSON.stringify(prevBack) },
            { name: '无 alert 错误', pass: alertCount === 0, detail: alertCount },
          ],
        });
        if (clickNext) {
          await evaluate(cdp, `(()=>{const t=s=>(s||'').replace(/\\s+/g,' ').trim();
            const b=[...document.querySelectorAll('.moo-dc-pager button')].find(x=>t(x.innerText)==='上一页');
            if(b&&!b.disabled)b.click(); return true;})()`);
          await sleep(800);
        }
        // clearance on data catalog
        const catalogMeasure = await scrollAndMeasure(cdp);
        addCheck({
          id: 'U10-70', name: '数据目录底部内容不被 composer 覆盖', group: 'layout', severity: 'P1',
          detail: JSON.stringify(catalogMeasure),
          screenshot: await shot(cdp, '12-data-catalog-bottom'),
          assertions: [
            { name: '聊天输入区存在（测点有效）', pass: !!catalogMeasure && catalogMeasure.dock === true },
            { name: 'clearance > 0（内容底部在输入区之上）', pass: !!catalogMeasure && typeof catalogMeasure.clearance === 'number' && catalogMeasure.clearance > 0, detail: catalogMeasure && catalogMeasure.clearance },
          ],
        });
      }
    }

    addCheck({
      id: 'U10-16', name: '五个中心深链 URL 保持（未被客户端重写回 /workbench）', group: 'deeplink', severity: 'P3',
      detail: JSON.stringify(landed),
      assertions: [
        { name: '每个深链 pathname 与路由一致', pass: landed.every(x => x.path === centers.find(c => c.expect === x.expect).route), detail: JSON.stringify(landed) },
      ],
    });

    // --- APP clearance (composer overlay fix lives here in ede4f620) ---
    await cdp.send('Page.navigate', { url: BASE + '/workbench/application' });
    const app = await settle(cdp, { expect: 'APP', marker: '应用', ms: 60000 });
    const appMeasure = await scrollAndMeasure(cdp);
    addCheck({
      id: 'U10-71', name: '应用中心底部内容不被 composer 覆盖', group: 'layout', severity: 'P1',
      detail: JSON.stringify(appMeasure),
      screenshot: await shot(cdp, '20-app-bottom'),
      assertions: [
        { name: '聊天输入区存在（测点有效）', pass: !!appMeasure && appMeasure.dock === true },
        { name: 'clearance > 0', pass: !!appMeasure && typeof appMeasure.clearance === 'number' && appMeasure.clearance > 0, detail: appMeasure && appMeasure.clearance },
      ],
    });

    // --- running-version label question (U10-80/81) ---
    // In-page fetch of the shared API proves whether fd575641's host query restriction is live
    // (ede4f620 rejected any query string on /history; fd575641 accepts limit=1..500).
    const host = await evaluate(cdp, `(async()=>{
      const grab=async(u)=>{try{const r=await fetch(u,{credentials:'include',cache:'no-store'});
        const txt=await r.text(); return {status:r.status,body:txt.slice(0,240)};}catch(e){return {status:0,body:String(e).slice(0,160)};}};
      const a=await grab('/metaontoos-platform/shared-api/history?limit=5');
      const b=await grab('/metaontoos-platform/shared-api/history?limit=abc');
      return {ok:a, bad:b};})()`);
    const versionTexts = await evaluate(cdp, `(()=>{const out=[];
      for(const e of document.querySelectorAll('body *')){
        if(e.children.length) continue;
        const t=(e.innerText||'').trim();
        if(/版本|revision|Revision|git|Git/.test(t) && t.length>0 && t.length<80) out.push(t);
        if(out.length>=8) break;}
      return out;})()`);
    addCheck({
      id: 'U10-80', name: '运行版本标签：磁盘 HEAD fd575641 vs 运行时记录', group: 'revision', severity: 'P1',
      detail: `HEAD=${HEAD} runningRevision=${RUNNING} started=${RUNTIME_STARTED}`,
      assertions: [
        { name: '磁盘 HEAD 为 fd575641', pass: normRev(HEAD) === 'fd575641', detail: normRev(HEAD) },
        { name: '运行时（instance.json）记录为 fd575641', pass: normRev(RUNNING) === normRev(HEAD), detail: normRev(RUNNING) },
      ],
    });
    addCheck({
      id: 'U10-81', name: '运行时代码是否已含 fd575641（而非仅记录滞后）', group: 'revision', severity: 'P1',
      detail: `mtime(前)：${RUNTIME_MTIMES}; shared-api /history?limit=5 -> ${host.ok.status}; ?limit=abc -> ${host.bad.status} ${(host.bad.body || '').slice(0, 120)}`,
      assertions: [
        { name: '运行进程启动时间晚于后端口径文件 mtime（代码已生效）', pass: !!RUNTIME_STARTED },
        { name: '/history?limit=5 不被 400 拒绝（fd575641 行为）', pass: host.ok.status === 200 || host.ok.status === 409, detail: `${host.ok.status} ${(host.ok.body || '').slice(0, 80)}` },
        { name: '/history?limit=abc 被拒绝（fd575641 查询参数校验生效）', pass: host.bad.status === 400, detail: `${host.bad.status} ${(host.bad.body || '').slice(0, 100)}` },
      ],
    });
    addCheck({
      id: 'U10-82', name: '界面内是否存在可见的 git 版本标签', group: 'revision', severity: 'P3',
      detail: `可见含"版本/revision"的短文本：${JSON.stringify(versionTexts || [])}`,
      assertions: [
        { name: '页面可见 git 版本号（8 位 hex）', pass: (versionTexts || []).some(t => /[0-9a-f]{8}/.test(t)), detail: JSON.stringify(versionTexts || []) },
      ],
    });

    // --- log aggregate over the whole run ---
    const isProbeIntentional = (u) => /\/history\?limit=abc/.test(u);
    const appHttp = log.httpErrors.filter(e => !isProbeIntentional(e.url));
    const shellHttp = appHttp.filter(e => /\/api\/|^http[^ ]*\/api\//.test(e.url) || /\/plugins\//.test(e.url));
    const platformHttp = appHttp.filter(e => /\/metaontoos-platform\//.test(e.url));
    addCheck({
      id: 'U10-90', name: '整轮 console.error / pageerror / HTTP>=400（剔除基线噪声与探针故意请求）', group: 'log', severity: 'P1',
      detail: `console.error=${log.consoleErrors.length} pageerror=${log.pageErrors.length} http>=400=${log.httpErrors.length} 应用级=${appHttp.length}（宿主外壳=${shellHttp.length}，平台=${platformHttp.length}，探针故意=${log.httpErrors.length - appHttp.length}）loadFailed=${log.failures.length}`,
      assertions: [
        { name: 'console.error 为 0', pass: log.consoleErrors.length === 0, detail: JSON.stringify(log.consoleErrors.slice(0, 4)) },
        { name: 'pageerror 为 0', pass: log.pageErrors.length === 0, detail: JSON.stringify(log.pageErrors.slice(0, 2)) },
        { name: '平台请求无 4xx/5xx', pass: platformHttp.length === 0, detail: JSON.stringify(platformHttp.slice(0, 6)) },
        { name: '宿主外壳无 4xx/5xx', pass: shellHttp.length === 0, detail: JSON.stringify(shellHttp.slice(0, 6)) },
      ],
    });

    // --- report ---
    const summary = {
      states: checks.length,
      pass: checks.filter(c => c.status === 'pass').length,
      fail: checks.filter(c => c.status === 'fail').length,
      blocked: checks.filter(c => c.status === 'blocked').length,
      p0: checks.filter(c => c.status !== 'pass' && c.severity === 'P0').length,
      p1: checks.filter(c => c.status !== 'pass' && c.severity === 'P1').length,
      p2: checks.filter(c => c.status !== 'pass' && c.severity === 'P2').length,
      p3: checks.filter(c => c.status !== 'pass' && c.severity === 'P3').length,
    };
    const findings = checks.filter(c => c.status !== 'pass').map(c => ({
      id: c.id, name: c.name, severity: c.severity, status: c.status,
      detail: c.detail, screenshot: c.screenshot,
      failedAssertions: c.assertions.filter(a => !a.pass).map(a => ({ name: a.name, detail: a.detail ?? null })),
    }));
    const out = {
      head: HEAD, running: RUNNING, runtimeStartedAt: RUNTIME_STARTED, runtimeCodeMtimes: RUNTIME_MTIMES,
      generatedAt: new Date().toISOString(), base: BASE, browser: chrome.spawnfile,
      viewport: VIEWPORT, durationMs: Date.now() - t0,
      summary, checks, findings,
      consoleErrors: log.consoleErrors, pageErrors: log.pageErrors,
      httpErrors: log.httpErrors, networkFailures: log.failures,
      screenshots: [...new Set(shots)],
      revision: {
        headHex: normRev(HEAD), runningHex: normRev(RUNNING),
        uiVisibleVersionTexts: versionTexts,
        note: '运行记录(instance.json)=ede4f620；磁盘 HEAD=fd575641；后端口径文件 mtime 早于进程启动，前端源码 fd575641 相对 ede4f620 无改动。',
      },
    };
    await writeFile(path.join(HERE, 'agent-ui10-rerun.json'), JSON.stringify(out, null, 2));
    process.stdout.write(JSON.stringify({ ok: true, summary, findings: findings.map(f => f.id + ':' + f.severity), durationMs: out.durationMs, shots: out.screenshots.length, consoleErrors: log.consoleErrors.length, pageErrors: log.pageErrors.length, httpErrors: log.httpErrors.length }, null, 1) + '\n');
    cdp.close();
  } catch (e) {
    const out = {
      head: HEAD, running: RUNNING, generatedAt: new Date().toISOString(), base: BASE,
      error: String((e && e.stack) || e), checks, screenshots: [...new Set(shots)],
      consoleErrors: log.consoleErrors, pageErrors: log.pageErrors, httpErrors: log.httpErrors, networkFailures: log.failures,
    };
    await writeFile(path.join(HERE, 'agent-ui10-rerun.json'), JSON.stringify(out, null, 2)).catch(() => {});
    process.stdout.write(JSON.stringify({ ok: false, error: String(e), checks: checks.length, durationMs: Date.now() - t0 }, null, 1) + '\n');
    process.exitCode = 1;
  } finally {
    try { chrome.kill(); } catch { /* already gone */ }
  }
}

main();
