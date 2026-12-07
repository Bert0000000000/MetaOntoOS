// Round 11 UI acceptance (read-only, local 127.0.0.1:3103, single lane).
// Assignment: re-verify /workbench HOME + five-center deep links, and close out the
// round10 "data catalog bottom occlusion" gap (U10-70) in a quiet window.
// Fixes vs round10 rerun:
//   1) clearance is measured at three points: first catalog load, page 2, page 1 restored;
//   2) clearance compares the LAST REAL CONTENT element bottom (not the scroller box bottom)
//      against the composer dock top, and records the reserved padding / spacer as evidence;
//   3) every navigation retries once after 5 s on 503 / empty page;
//   4) version facts are read from the filesystem + git, not env.
// Navigation / tab click / pagination / list selection only. No edit, save, publish, confirm,
// restart, src change or production access.
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const BASE = 'http://127.0.0.1:3103';
const PORT = 19317;
const SHOTS = path.join(HERE, 'screens-ui11');
const VIEWPORT = { width: 1440, height: 820 };
const EXPECT_HEAD = '5bf24a43';
const EXPECT_RUNNING = (process.env.UI11_EXPECT_RUNNING || '6da0c0a2').trim();
const INSTANCE_JSON = 'D:/Hermes/Runtime/MetaOntoOS/development/instance.json';
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p;
  throw new Error('chrome not found');
}
function git(...args) {
  const r = spawnSync('git', ['-C', REPO, ...args], { encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
function normRev(v) { return (v || '').trim().toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 8); }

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
      }, 30000).unref();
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

const T = `const t=s=>(s||'').replace(/\\s+/g,' ').trim();`;

const READY = `(()=>{${T}
 const main=document.querySelector('[data-metaontoos-main]');
 const dock=document.querySelector('[data-testid="metaontoos-chat-dock"]')||document.querySelector('.metaontoos-chat-dock');
 const h1=document.querySelector('h1');
 const body=document.body?document.body.innerText:'';
 return {
  title:document.title, href:location.href, pathname:location.pathname, search:location.search,
  ready:document.readyState, bodyLen:body.length, body:body.slice(0,7000),
  main:main?main.getAttribute('data-metaontoos-main'):null,
  home:!!document.querySelector('[data-testid="platform-home"]'),
  ontoLanding:!!document.querySelector('.ontology-model-landing'),
  ontoWorkbench:!!document.querySelector('[data-testid="ontology-kernel-workbench"]'),
  alerts:[...document.querySelectorAll('[role="alert"]')].map(x=>t(x.innerText)).filter(Boolean).slice(0,3),
  h1:h1?t(h1.innerText):null,
  dock:!!dock,
  booting:/Loading plugins|HARNESS Loading/.test(body),
  serviceUnavailable:/Service Unavailable|503/.test(body),
 };})()`;

async function snap(cdp) { return evaluate(cdp, READY); }

async function settle(cdp, { marker = null, ms = 45000, minLen = 200, expect = null } = {}) {
  const started = Date.now();
  let last = null, lastLen = -1, stable = 0;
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
  await writeFile(path.join(SHOTS, name + '.png'), Buffer.from(r.data, 'base64'));
  return 'screens-ui11/' + name + '.png';
}

// Clearance: scroll the page-level scroller to its end, then compare the LAST REAL CHILD
// bottom with the composer dock top. Also records what reserves the space (padding or spacer).
const MEASURE = `(()=>{${T}
 const dock=document.querySelector('[data-testid="metaontoos-chat-dock"]')||document.querySelector('.metaontoos-chat-dock');
 if(!dock)return {dock:false};
 const d=dock.getBoundingClientRect();
 const mainEl=document.querySelector('[data-metaontoos-main]');
 let sc=null,kind=null;
 if(mainEl){
   const c=[...mainEl.querySelectorAll('[data-metaontoos-scroll]')].filter(e=>{const s=getComputedStyle(e);return /(auto|scroll)/.test(s.overflowY)&&e.clientHeight>120;});
   if(c.length){sc=c[0];kind='data-metaontoos-scroll';}
 }
 if(!sc){
   const c=[...document.querySelectorAll('main,section,div')].filter(e=>{const s=getComputedStyle(e);
     return /(auto|scroll)/.test(s.overflowY)&&e.scrollHeight-e.clientHeight>40&&e.clientHeight>200;})
     .sort((a,b)=>(b.scrollHeight-b.clientHeight)-(a.scrollHeight-a.clientHeight));
   if(c[0]){sc=c[0];kind='overflow-fallback';}
 }
 let scroller=null;
 if(sc){
   sc.scrollTop=sc.scrollHeight;
   const r=sc.getBoundingClientRect(), s=getComputedStyle(sc);
   const padB=parseFloat(s.paddingBottom)||0;
   const kids=[...sc.children].filter(e=>{const cs=getComputedStyle(e);const b=e.getBoundingClientRect();return cs.display!=='none'&&cs.visibility!=='hidden'&&b.height>0;});
   const last=kids[kids.length-1]||null;
   const lb=last?Math.round(last.getBoundingClientRect().bottom):null;
   const afterH=s.height&&s.content?0:0;
   scroller={kind,cls:String(sc.className).slice(0,90),scrollTop:Math.round(sc.scrollTop),
     scrollHeight:sc.scrollHeight,clientHeight:sc.clientHeight,
     atBottom:Math.round(sc.scrollHeight-sc.clientHeight-sc.scrollTop)<=1,
     boxBottom:Math.round(r.bottom),padBottom:Math.round(padB),
     contentBoxBottom:Math.round(r.bottom-padB),
     lastChild:last?{tag:last.tagName,cls:String(last.className).slice(0,60),bottom:lb,text:t(last.innerText).slice(0,70)}:null,
     lastChildBottom:lb};
 }
 const mainRect=mainEl?mainEl.getBoundingClientRect():null;
 const mainPad=mainEl?parseFloat(getComputedStyle(mainEl).paddingBottom)||0:null;
 const varRoot=getComputedStyle(document.documentElement).getPropertyValue('--metaontoos-composer-clearance').trim();
 const contentBottom=scroller?(scroller.lastChildBottom!==null?scroller.lastChildBottom:scroller.contentBoxBottom):null;
 return {dock:true,presentation:dock.getAttribute('data-presentation'),dockPosition:getComputedStyle(dock).position,
   dockTop:Math.round(d.top),dockHeight:Math.round(d.height),clearanceVar:varRoot,
   scroller,
   main:{rectBottom:mainRect?Math.round(mainRect.bottom):null,padBottom:mainPad,
     contentBoxBottom:mainRect?Math.round(mainRect.bottom-mainPad):null,
     clearanceVarOnMain:mainEl?getComputedStyle(mainEl).getPropertyValue('--metaontoos-composer-clearance').trim():null},
   contentBottom,
   clearance:contentBottom===null?null:Math.round(d.top-contentBottom),
   mainClearance:mainRect?Math.round(d.top-(Math.round(mainRect.bottom-mainPad))):null,
 };})()`;

const measure = cdp => evaluate(cdp, MEASURE);

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const checks = [];
  const shots = [];
  const log = { consoleErrors: [], pageErrors: [], httpErrors: [], failures: [] };
  const retries = [];
  const BASE_NOISE = [/\/manifest\.webmanifest$/, /\/favicon\.ico$/, /\/api\/remoteConnection\/loginUrl$/];
  const noise = url => BASE_NOISE.some(re => re.test(url || ''));
  const t0 = Date.now();

  const headHex = normRev(git('rev-parse', 'HEAD').out);
  let instance = null;
  try { instance = JSON.parse(await readFile(INSTANCE_JSON, 'utf8')); } catch { /* recorded below */ }
  const runningFull = instance?.revision ?? '';
  const runningHex = normRev(runningFull);
  const diffNameStatus = (headHex && runningHex && headHex !== runningHex)
    ? git('diff', '--name-status', runningFull, git('rev-parse', 'HEAD').out)
    : { ok: true, out: '' };
  const diffPaths = diffNameStatus.out ? diffNameStatus.out.split(/\r?\n/).filter(Boolean) : [];
  const diffTouchesProduct = diffPaths.some(line => {
    const p = line.split('\t').pop() || '';
    return !/^(verification|docs)\//.test(p);
  });

  const userDataDir = path.join(os.tmpdir(), 'ui11-chrome-' + Date.now());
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

  // navigation with one 5 s retry on transient 503 / empty shell
  async function navTo(cdp, route, opt) {
    let v = null, transient = false, attempts = 0, ms = 0;
    for (let attempt = 1; attempt <= 2; attempt++) {
      attempts = attempt;
      const started = Date.now();
      await cdp.send('Page.navigate', { url: BASE + route });
      v = await settle(cdp, opt);
      ms = Date.now() - started;
      // ONTO landing renders without data-metaontoos-main by design, so main mismatch is only
      // transient evidence for the four centers that do set it.
      transient = !v || v.bodyLen < 200 || v.serviceUnavailable || (!opt.mainOptional && opt.expect && v.main !== opt.expect);
      if (!transient) break;
      if (attempt < 2) { retries.push({ route, attempt, at: new Date().toISOString(), reason: v ? `bodyLen=${v.bodyLen} 503=${v.serviceUnavailable} main=${v.main}` : 'no snapshot' }); await sleep(5000); }
    }
    return { v, transient, attempts, ms };
  }

  try {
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
        if ((p.status || 0) >= 400 && !noise(p.url)) log.httpErrors.push({ ts: Date.now(), url: p.url.slice(0, 300), status: p.status });
      }
    });

    // ---- login -> HOME ----
    await cdp.send('Page.navigate', { url: BASE + '/metaontoos-platform/auth/dev-login' });
    let s = await settle(cdp, { marker: '平台首页', ms: 45000, expect: 'HOME' });
    const homeViaDevLogin = !!(s && s.main === 'HOME');
    if (!homeViaDevLogin) {
      await sleep(5000);
      await cdp.send('Page.navigate', { url: BASE + '/metaontoos-platform/auth/dev-login' });
      s = await settle(cdp, { marker: '平台首页', ms: 45000, expect: 'HOME' });
    }
    if (!s || s.main !== 'HOME') {
      const r = await navTo(cdp, '/workbench', { ms: 45000, expect: 'HOME', marker: '平台首页' });
      s = r.v;
    }
    if (s) shots.push(await shot(cdp, '01-platform-home'));
    addCheck({
      id: 'U11-01', name: 'dev-login 后 /workbench 落平台首页（HOME，非“选择工作区”聊天壳）', group: 'entry', severity: 'P0',
      state: (s && s.main === 'HOME') ? 'pass' : 'blocked',
      detail: s ? `${s.title} ${s.pathname} main=${s.main} bodyLen=${s.bodyLen} homeComponent=${s.home}` : 'no snapshot',
      screenshot: shots[0],
      assertions: [
        { name: '主区域标记为 HOME', pass: !!s && s.main === 'HOME', detail: s && s.main },
        { name: '平台首页组件可见（data-testid=platform-home）', pass: !!s && s.home },
        { name: '页面非空白壳', pass: !!s && s.bodyLen > 120, detail: s && s.bodyLen },
        { name: '无“选择工作区”聊天壳 / 插件加载残留', pass: !!s && !s.booting && !/选择工作区/.test(s.body), detail: s && s.booting },
      ],
    });

    // ---- five centers deep links ----
    const centers = [
      { id: 'U11-11', expect: 'ONTO', route: '/workbench/ontology/model', name: '深链 /workbench/ontology/model 落本体中心', marker: '本体', mainOptional: true },
      { id: 'U11-12', expect: 'DATA', route: '/workbench/data/catalog', name: '深链 /workbench/data/catalog 落数据中心', marker: '数据目录' },
      { id: 'U11-13', expect: 'AI', route: '/workbench/ai/knowledge', name: '深链 /workbench/ai/knowledge 落 AI 中心', marker: '知识库' },
      { id: 'U11-14', expect: 'APP', route: '/workbench/application', name: '深链 /workbench/application 落应用中心', marker: '应用中心' },
      { id: 'U11-15', expect: 'SHARED', route: '/workbench/shared', name: '深链 /workbench/shared 落共享配置', marker: '共享配置' },
    ];
    const landed = [];
    for (const c of centers) {
      const { v, transient, attempts, ms } = await navTo(cdp, c.route, { expect: c.expect, marker: c.marker, ms: 45000, minLen: 300, mainOptional: c.mainOptional });
      const shotName = '10-' + c.expect.toLowerCase() + '-deeplink';
      const p = await shot(cdp, shotName); shots.push(p);
      const ontoOk = c.expect === 'ONTO' && v && (v.ontoLanding || v.ontoWorkbench);
      landed.push({ expect: c.expect, route: c.route, path: v ? v.pathname : null, search: v ? v.search : null, main: v ? v.main : null, title: v ? v.title : null, ms });
      addCheck({
        id: c.id, name: c.name, group: 'deeplink', severity: 'P0',
        state: transient ? (attempts === 2 ? 'fail' : 'blocked') : 'pass',
        detail: `path=${v ? v.pathname : 'no snapshot'} main=${v ? v.main : '-'} readyMs=${ms} attempts=${attempts} bodyLen=${v ? v.bodyLen : 0}${transient ? ' (503/空壳，5s 重试后仍失败)' : ''}`,
        screenshot: p,
        assertions: [
          { name: `主区域为 ${c.expect}`, pass: !!v && (v.main === c.expect || ontoOk), detail: v && (v.main || 'no data-metaontoos-main') },
          { name: `正文含「${c.marker}」`, pass: !!v && v.body.includes(c.marker) },
          { name: '非聊天壳（无插件加载残留）', pass: !!v && !v.booting && v.bodyLen > 300, detail: v && v.bodyLen },
        ],
      });
    }
    addCheck({
      id: 'U11-16', name: '五个中心深链 URL 保持（未被客户端重写回 /workbench）', group: 'deeplink', severity: 'P3',
      detail: JSON.stringify(landed),
      assertions: [
        { name: '每个深链 pathname 与路由一致', pass: landed.every(x => x.path === x.route), detail: JSON.stringify(landed.map(x => `${x.expect}:${x.path}`)) },
      ],
    });

    // landing latency: the ontology model center has been the slow one since round10 (46.7 s)
    const slowLandings = landed.filter(x => x.ms > 15000);
    addCheck({
      id: 'U11-17', name: '五个中心深链首屏可读耗时（单路无并发窗口，阈值 15s）', group: 'performance', severity: 'P2',
      state: slowLandings.length === 0 ? 'pass' : 'fail',
      detail: landed.map(x => `${x.expect}=${x.ms}ms`).join(' / ') + `；超 15s：${JSON.stringify(slowLandings.map(x => [x.expect, x.ms]))}`,
      assertions: landed.map(x => ({ name: `${x.expect} 首屏可读 < 15000ms`, pass: x.ms < 15000, detail: `${x.ms}ms` })),
    });

    // ---- data catalog detail ----
    await cdp.send('Page.navigate', { url: BASE + '/workbench/data/catalog' });
    const loadStart = Date.now();
    let seenLoading = false, readyRows = 0, firstLoadText = null;
    const rowCount = () => evaluate(cdp, `document.querySelectorAll('.moo-data-center-content tbody tr').length`).catch(() => 0);
    const loadingNow = () => evaluate(cdp, `(()=>{const e=[...document.querySelectorAll('[role="status"],.moo-data-loading')].map(x=>x.innerText).join(' ');return /正在读取数据目录/.test(e)||/正在读取/.test(document.body?document.body.innerText:'');})()`).catch(() => false);
    for (let i = 0; i < 200; i++) {
      const loading = await loadingNow();
      if (loading) seenLoading = true;
      readyRows = await rowCount();
      if (readyRows > 0 && !loading) { firstLoadText = await evaluate(cdp, `document.body.innerText.slice(0,600)`).catch(() => null); break; }
      await sleep(150);
    }
    const dataReadyMs = Date.now() - loadStart;
    const info = await evaluate(cdp, `(()=>{${T}
      const pager=document.querySelector('.moo-dc-pager');
      const page=document.querySelector('.moo-dc-pager-page');
      const btns=[...document.querySelectorAll('.moo-dc-pager button')].map(b=>({label:t(b.innerText),disabled:b.disabled}));
      const th=[...document.querySelectorAll('.moo-data-center-content th')].map(x=>t(x.innerText));
      const legend=document.querySelector('.moo-dc-catalog-legend');
      const rows=document.querySelectorAll('.moo-data-center-content tbody tr').length;
      const pageSize=document.querySelector('.moo-data-page-size');
      return {pager:!!pager,pagerText:pager?t(pager.innerText).slice(0,200):null,
        pageText:page?t(page.innerText):null,btns,headers:th.slice(0,9),rows,
        legend:legend?t(legend.innerText).slice(0,240):null,
        pageSize:pageSize?t(pageSize.innerText).slice(0,60):null,
        covErr:document.querySelector('[data-testid="data-catalog-coverage-error"]')?1:0,
        loading:/正在读取/.test(document.body.innerText),
        alerts:[...document.querySelectorAll('[role="alert"]')].map(x=>t(x.innerText)).slice(0,2)};})()`);
    addCheck({
      id: 'U11-21', name: '数据目录：等待“正在读取数据目录…”结束（≤30s）+ 目录表/分页器/业务关联列/统计图例', group: 'data', severity: 'P1',
      state: (info.rows > 0 && dataReadyMs < 30000) ? 'pass' : 'fail',
      detail: `seenLoading=${seenLoading} readyMs=${dataReadyMs} rows=${info.rows} page=${info.pageText} pageSize=${info.pageSize} labels=${JSON.stringify(info.btns)} headers=${JSON.stringify(info.headers)}`,
      screenshot: shots.find(x => x.includes('data-deeplink')) || null,
      assertions: [
        { name: '“正在读取数据目录…”出现并在 30s 内结束', pass: info.rows > 0 && !info.loading && dataReadyMs < 30000, detail: `${dataReadyMs}ms seen=${seenLoading}` },
        { name: '目录行 > 0', pass: info.rows > 0, detail: info.rows },
        { name: '分页器存在且有 上一页/下一页', pass: info.pager && info.btns.some(b => b.label === '上一页') && info.btns.some(b => b.label === '下一页'), detail: JSON.stringify(info.btns) },
        { name: '表头含「业务关联」', pass: info.headers.includes('业务关联'), detail: JSON.stringify(info.headers) },
        { name: '业务关联统计图例可见', pass: !!info.legend },
        { name: '业务关联读取无错误 + 无 alert', pass: info.covErr === 0 && info.alerts.length === 0, detail: JSON.stringify(info.alerts) },
      ],
    });

    // clearance #1: first load (the measurement point round10 never ran)
    const m1 = await measure(cdp);
    const shot1 = await shot(cdp, '12-data-catalog-bottom'); shots.push(shot1);
    addCheck({
      id: 'U11-70', name: '数据目录底部：首屏加载完成后滚到底，内容不被 composer 覆盖', group: 'layout', severity: 'P1',
      state: (m1 && m1.dock && typeof m1.clearance === 'number') ? 'pass' : 'blocked',
      detail: JSON.stringify(m1),
      screenshot: shot1,
      assertions: [
        { name: '聊天输入区存在（测点有效）', pass: !!m1 && m1.dock === true },
        { name: '滚动区已到真正底部', pass: !!m1 && m1.scroller && m1.scroller.atBottom === true, detail: m1 && m1.scroller && m1.scroller.atBottom },
        { name: 'clearance > 0（最后一个真实内容元素在 composer 之上）', pass: !!m1 && typeof m1.clearance === 'number' && m1.clearance > 0, detail: m1 && m1.clearance },
      ],
    });

    // pagination: 1 -> 2 -> 1
    const readRows = () => evaluate(cdp, `(()=>{${T}return [...document.querySelectorAll('.moo-data-center-content tbody tr')].slice(0,3).map(r=>t(r.innerText).slice(0,80));})()`);
    const readPager = () => evaluate(cdp, `(()=>{const p=document.querySelector('.moo-dc-pager');return p?p.innerText.replace(/\\s+/g,' ').trim().slice(0,200):null;})()`);
    const clickPager = label => evaluate(cdp, `(()=>{const t=s=>(s||'').replace(/\\s+/g,' ').trim();
      const b=[...document.querySelectorAll('.moo-dc-pager button')].find(x=>t(x.innerText)==='${label}');
      if(!b||b.disabled)return {clicked:false}; b.click(); return {clicked:true};})()`);
    const waitCatalog = async (prevPager, ms = 30000) => {
      const started = Date.now();
      let rows = [], pager = null, loading = true;
      while (Date.now() - started < ms) {
        loading = await loadingNow();
        rows = await readRows().catch(() => []);
        pager = await readPager().catch(() => null);
        if (!loading && rows.length > 0 && pager && pager !== prevPager) break;
        await sleep(200);
      }
      return { rows, pager, loading, ms: Date.now() - started };
    };
    const page1Pager = info.pagerText;
    const rowsPage1 = await readRows().catch(() => []);
    const next = await clickPager('下一页');
    const p2 = await waitCatalog(page1Pager);
    const shotP2 = await shot(cdp, '13-data-catalog-page2'); shots.push(shotP2);
    addCheck({
      id: 'U11-22a', name: '数据目录分页 1→2：等待读取结束后列表内容与分页器变化', group: 'data', severity: 'P1',
      state: p2.rows.length > 0 && p2.pager !== page1Pager ? 'pass' : 'fail',
      detail: `clicked=${JSON.stringify(next)} waitMs=${p2.ms} pager "${page1Pager}" -> "${p2.pager}" rows ${JSON.stringify(rowsPage1[0] || null)} -> ${JSON.stringify(p2.rows[0] || null)}`,
      screenshot: shotP2,
      assertions: [
        { name: '下一页按钮可点', pass: !!next && next.clicked === true },
        { name: '翻页后读取态结束', pass: p2.loading === false },
        { name: '翻页后分页器页码变化', pass: !!p2.pager && p2.pager !== page1Pager, detail: p2.pager },
        { name: '翻页后首行不同', pass: p2.rows.length > 0 && JSON.stringify(p2.rows) !== JSON.stringify(rowsPage1), detail: `${JSON.stringify(rowsPage1[0] || null)} -> ${JSON.stringify(p2.rows[0] || null)}` },
      ],
    });

    // clearance #2 on page 2 (also proves the occlusion question is answerable mid-pagination)
    const m2 = await measure(cdp);
    const shot2 = await shot(cdp, '13-data-catalog-page2-bottom'); shots.push(shot2);

    const prev = await clickPager('上一页');
    const back = await waitCatalog(p2.pager);
    const m3 = await measure(cdp);
    const shot3 = await shot(cdp, '14-data-catalog-page1-restored-bottom'); shots.push(shot3);
    addCheck({
      id: 'U11-22b', name: '数据目录分页 2→1：回到第 1 页且首行恢复', group: 'data', severity: 'P1',
      state: (back.rows.length > 0 && JSON.stringify(back.rows) === JSON.stringify(rowsPage1)) ? 'pass' : 'fail',
      detail: `clicked=${JSON.stringify(prev)} waitMs=${back.ms} pager="${p2.pager}" -> "${back.pager}" rowsNow=${JSON.stringify(back.rows[0] || null)}`,
      screenshot: shot3,
      assertions: [
        { name: '上一页按钮可点', pass: !!prev && prev.clicked === true },
        { name: '回到第 1 页且读取态结束', pass: back.loading === false && !!back.pager && back.pager === page1Pager, detail: back.pager },
        { name: '首行恢复为第 1 页首行', pass: JSON.stringify(back.rows) === JSON.stringify(rowsPage1), detail: JSON.stringify(back.rows[0] || null) },
      ],
    });
    addCheck({
      id: 'U11-70b', name: '数据目录底部：翻页往返后再次滚到底，内容仍不被 composer 覆盖（round10 未测成的时点）', group: 'layout', severity: 'P1',
      state: (m3 && m3.dock && typeof m3.clearance === 'number') ? 'pass' : 'blocked',
      detail: `page2=${JSON.stringify({ clearance: m2 && m2.clearance, lastChild: m2 && m2.scroller && m2.scroller.lastChild, atBottom: m2 && m2.scroller && m2.scroller.atBottom })} | restored=${JSON.stringify(m3)}`,
      screenshot: shot3,
      assertions: [
        { name: '翻页往返后滚动区仍存在（测点有效）', pass: !!m3 && m3.dock === true && !!m3.scroller, detail: m3 && m3.scroller && m3.scroller.cls },
        { name: '滚动区已到真正底部', pass: !!m3 && m3.scroller && m3.scroller.atBottom === true },
        { name: 'clearance > 0', pass: !!m3 && typeof m3.clearance === 'number' && m3.clearance > 0, detail: m3 && m3.clearance },
      ],
    });

    // ---- app center clearance (cross-check, same method) ----
    const appNav = await navTo(cdp, '/workbench/application', { expect: 'APP', marker: '应用', ms: 60000 });
    const appMeasure = await measure(cdp);
    const appShot = await shot(cdp, '20-app-bottom'); shots.push(appShot);
    addCheck({
      id: 'U11-71', name: '应用中心底部内容不被 composer 覆盖（同法交叉验证）', group: 'layout', severity: 'P1',
      state: (appMeasure && appMeasure.dock && typeof appMeasure.clearance === 'number') ? 'pass' : 'blocked',
      detail: JSON.stringify(appMeasure),
      screenshot: appShot,
      assertions: [
        { name: '聊天输入区存在（测点有效）', pass: !!appMeasure && appMeasure.dock === true },
        { name: '滚动区已到真正底部', pass: !!appMeasure && appMeasure.scroller && appMeasure.scroller.atBottom === true },
        { name: 'clearance > 0', pass: !!appMeasure && typeof appMeasure.clearance === 'number' && appMeasure.clearance > 0, detail: appMeasure && appMeasure.clearance },
      ],
    });
    if (appNav.transient) retries.push({ route: '/workbench/application', phase: 'layout', transient: true });

    // ---- version label ----
    const sharedNav = await navTo(cdp, '/workbench/shared', { expect: 'SHARED', marker: '共享配置', ms: 60000 });
    const dshTab = await evaluate(cdp, `(()=>{const t=s=>(s||'').replace(/\\s+/g,' ').trim();
      const b=[...document.querySelectorAll('.moo-shared-sidebar button')].find(x=>t(x.innerText)==='dsh 功能开关');
      if(!b)return {clicked:false,labels:[...document.querySelectorAll('.moo-shared-sidebar button')].map(x=>t(x.innerText))};
      b.click(); return {clicked:true};})()`);
    let dshPanel = null;
    for (let i = 0; i < 60; i++) {
      dshPanel = await evaluate(cdp, `(()=>{const p=document.querySelector('[data-testid="dsh-version-panel"]');
        return p?p.innerText.replace(/\\s+/g,' ').trim().slice(0,600):null;})()`).catch(() => null);
      if (dshPanel && !/正在读取/.test(dshPanel)) break;
      await sleep(400);
    }
    const sharedShot = await shot(cdp, '30-shared-dsh-version'); shots.push(sharedShot);
    const versionTexts = await evaluate(cdp, `(()=>{const out=[];
      for(const e of document.querySelectorAll('body *')){
        if(e.children.length) continue;
        const t=(e.innerText||'').trim();
        if(/版本|revision|Revision|git\\b|Git/.test(t) && t.length>0 && t.length<90) out.push(t);
        if(out.length>=12) break;}
      return out;})()`);
    const historyProbe = await evaluate(cdp, `(async()=>{
      const grab=async(u)=>{try{const r=await fetch(u,{credentials:'include',cache:'no-store'});
        const txt=await r.text(); return {status:r.status,body:txt.slice(0,160)};}catch(e){return {status:0,body:String(e).slice(0,160)};}};
      return {ok:await grab('/metaontoos-platform/shared-api/history?limit=5'), bad:await grab('/metaontoos-platform/shared-api/history?limit=abc')};})()`);

    addCheck({
      id: 'U11-80', name: '运行版本标签：磁盘 HEAD vs instance.json 记录 vs 两者差异是否含产品代码', group: 'revision', severity: 'P1',
      detail: `HEAD=${headHex} instanceRevision=${runningHex} full=${runningFull} started=${instance?.startedAt ?? '-'} diff=${JSON.stringify(diffPaths.slice(0, 5))}`,
      assertions: [
        { name: `磁盘 HEAD 为 ${EXPECT_HEAD}（任务前提）`, pass: headHex === EXPECT_HEAD, detail: headHex },
        { name: `instance.json revision 为 ${EXPECT_RUNNING}，或已重启到与磁盘 HEAD 一致（${headHex}）`, pass: runningHex === EXPECT_RUNNING || runningHex === headHex, detail: runningHex },
        { name: 'HEAD 与运行版本的差异不含产品代码（仅 verification/docs）', pass: diffTouchesProduct === false, detail: JSON.stringify(diffPaths.slice(0, 6)) },
      ],
    });
    addCheck({
      id: 'U11-81', name: '运行时代码行为证据：宿主 /history 查询参数白名单在线生效', group: 'revision', severity: 'P1',
      detail: `limit=5 -> ${historyProbe.ok.status}; limit=abc -> ${historyProbe.bad.status} ${(historyProbe.bad.body || '').slice(0, 100)}`,
      assertions: [
        { name: '/history?limit=5 返回 200（不被 400 拒绝）', pass: [200, 409].includes(historyProbe.ok.status), detail: `${historyProbe.ok.status} ${(historyProbe.ok.body || '').slice(0, 80)}` },
        { name: '/history?limit=abc 被 400 拒绝（参数校验生效）', pass: historyProbe.bad.status === 400, detail: `${historyProbe.bad.status} ${(historyProbe.bad.body || '').slice(0, 100)}` },
      ],
    });
    addCheck({
      id: 'U11-82', name: '共享配置 / 运行记录中可读的运行版本标签（UI 内 git SHA 是否存在）', group: 'revision', severity: 'P2',
      detail: `dshVersionPanel=${dshTab.clicked ? (dshPanel || 'not rendered') : 'tab not found ' + JSON.stringify(dshTab.labels)}；页面可见版本短文本=${JSON.stringify(versionTexts || [])}`,
      screenshot: sharedShot,
      assertions: [
        { name: '“dsh 功能开关”标签可点开', pass: !!dshTab && dshTab.clicked === true },
        { name: '“版本与更新”面板可读（当前运行版本）', pass: !!dshPanel && /当前运行版本/.test(dshPanel), detail: dshPanel ? dshPanel.slice(0, 200) : null },
        { name: 'UI 内存在 git SHA（8 位 hex）标签', pass: (versionTexts || []).some(t => /[0-9a-f]{8}/.test(t)), detail: JSON.stringify(versionTexts || []) },
      ],
    });

    // ---- aggregate logs ----
    const isProbeIntentional = u => /\/history\?limit=abc/.test(u);
    const appHttp = log.httpErrors.filter(e => !isProbeIntentional(e.url));
    const platformHttp = appHttp.filter(e => /\/metaontoos-platform\//.test(e.url));
    const shellHttp = appHttp.filter(e => /\/assets\/|\/plugins\/|\/api\//.test(e.url));
    addCheck({
      id: 'U11-90', name: '整轮 console.error / pageerror / HTTP>=400（平台前缀单列）', group: 'log', severity: 'P1',
      state: (log.consoleErrors.length === 0 && log.pageErrors.length === 0 && platformHttp.length === 0) ? 'pass' : 'fail',
      detail: `console.error=${log.consoleErrors.length} pageerror=${log.pageErrors.length} http>=400=${log.httpErrors.length} 平台前缀=${platformHttp.length} 宿主外壳=${shellHttp.length} 探针故意=${log.httpErrors.length - appHttp.length} loadFailed=${log.failures.length}`,
      assertions: [
        { name: 'console.error 为 0', pass: log.consoleErrors.length === 0, detail: JSON.stringify(log.consoleErrors.slice(0, 4)) },
        { name: 'pageerror 为 0', pass: log.pageErrors.length === 0, detail: JSON.stringify(log.pageErrors.slice(0, 2)) },
        { name: '/metaontoos-platform/* 无 4xx/5xx', pass: platformHttp.length === 0, detail: JSON.stringify(platformHttp.slice(0, 6)) },
      ],
    });

    // instance may be restarted by another agent while this acceptance runs; record both ends
    let instanceEnd = null;
    try { instanceEnd = JSON.parse(await readFile(INSTANCE_JSON, 'utf8')); } catch { /* keep null */ }
    const restartedDuringRun = normRev(instanceEnd?.revision) !== runningHex
      || (instanceEnd?.startedAt ?? null) !== (instance?.startedAt ?? null);
    const uncommittedProductPaths = git('status', '--porcelain').out.split(/\r?\n/).filter(Boolean)
      .map(l => l.slice(2).trim().replace(/^"|"$/g, ''))
      .filter(p => !/^(verification|docs)\//.test(p) && !/^\.rsi\//.test(p));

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
      round: 'round11',
      head: headHex, running: runningHex, runningFull, runtimeStartedAt: instance?.startedAt ?? null,
      instanceRevisionAtFinish: instanceEnd?.revision ?? null, restartedDuringRun,
      uncommittedProductPaths,
      generatedAt: new Date().toISOString(), base: BASE, browser: chrome.spawnfile,
      viewport: VIEWPORT, durationMs: Date.now() - t0,
      summary, checks, findings,
      measurements: {
        dataCatalogFirstLoad: m1,
        dataCatalogPage2: m2,
        dataCatalogRestored: m3,
        application: appMeasure,
      },
      revision: {
        headHex, runningHex, runningFull,
        diffBetweenRunningAndHead: diffPaths,
        diffTouchesProduct,
        dshVersionPanel: dshPanel,
        uiVisibleVersionTexts: versionTexts,
        note: runningHex === headHex
          ? '运行版本与磁盘 HEAD 相同；工作树是否存在他人未提交的产品改动见 uncommittedProductPaths。'
          : diffTouchesProduct
            ? '差异含产品代码，需以“运行进程已加载新代码”另行论证。'
            : '运行版本与磁盘 HEAD 的唯一差异是 verification/ 下的验证报告，产品代码一致。',
      },
      consoleErrors: log.consoleErrors, pageErrors: log.pageErrors,
      httpErrors: log.httpErrors, networkFailures: log.failures,
      navRetries: retries,
      screenshots: [...new Set(shots)],
    };
    await writeFile(path.join(HERE, 'agent-ui11.json'), JSON.stringify(out, null, 2));
    process.stdout.write(JSON.stringify({
      ok: true, summary, findings: findings.map(f => f.id + ':' + f.severity + ':' + f.status),
      durationMs: out.durationMs, shots: out.screenshots.length,
      clearance: { first: m1 && m1.clearance, page2: m2 && m2.clearance, restored: m3 && m3.clearance, app: appMeasure && appMeasure.clearance },
      consoleErrors: log.consoleErrors.length, pageErrors: log.pageErrors.length,
      httpErrors: log.httpErrors.length, retries: retries.length,
    }, null, 1) + '\n');
    cdp.close();
  } catch (e) {
    const out = {
      round: 'round11', head: headHex, running: runningHex, generatedAt: new Date().toISOString(), base: BASE,
      error: String((e && e.stack) || e), checks, screenshots: [...new Set(shots)],
      consoleErrors: log.consoleErrors, pageErrors: log.pageErrors, httpErrors: log.httpErrors,
      networkFailures: log.failures, navRetries: retries,
    };
    await writeFile(path.join(HERE, 'agent-ui11.json'), JSON.stringify(out, null, 2)).catch(() => {});
    process.stdout.write(JSON.stringify({ ok: false, error: String(e), checks: checks.length, durationMs: Date.now() - t0 }, null, 1) + '\n');
    process.exitCode = 1;
  } finally {
    try { chrome.kill(); } catch { /* already gone */ }
  }
}

main();
