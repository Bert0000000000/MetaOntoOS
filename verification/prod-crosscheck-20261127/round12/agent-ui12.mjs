#!/usr/bin/env node
// Round 12 UI re-check against the local fixed instance (3103), read-only.
// Chrome headless + raw CDP. No source changes, no restart, no commit.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const BASE = 'http://127.0.0.1:3103';
const DEV_LOGIN = BASE + '/metaontoos-platform/auth/dev-login';
const SHOTS_DIR = path.join(HERE, 'screens-ui12');
const JSON_PATH = path.join(HERE, 'agent-ui12.json');
const MD_PATH = path.join(HERE, 'agent-ui12.md');
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const VIEWPORT = { width: 1440, height: 820 };
const TARGETS = { ONTO: 'ontology', DATA: 'data', AI: 'ai', APP: 'application', SHARED: 'shared' };

fs.mkdirSync(SHOTS_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...args) => console.log('[ui12]', ...args);
const unique = (arr) => [...new Set(arr)];
const isNoiseConsole = (e) => /manifest\.webmanifest|remoteConnection\/loginUrl|favicon\.ico/.test((e.text || '') + ' ' + (e.url || '')) || /Failed to load resource.*\b(401|403)\b/.test(e.text || '');

// ---------------------------------------------------------------------------
// CDP
// ---------------------------------------------------------------------------
class CDP {
  constructor(wsUrl) {
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.closed = false;
    this.ready = new Promise((resolve, reject) => {
      this.ws = new WebSocket(wsUrl);
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', () => reject(new Error('CDP websocket error')));
      this.ws.addEventListener('close', () => {
        this.closed = true;
        for (const [, p] of this.pending) p.reject(new Error('CDP websocket closed'));
        this.pending.clear();
      });
      this.ws.addEventListener('message', (ev) => this.onMessage(ev.data));
    });
  }
  onMessage(data) {
    let msg;
    try { msg = JSON.parse(typeof data === 'string' ? data : data.toString()); } catch { return; }
    if (msg.id) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
      return;
    }
    const list = this.handlers.get(msg.method);
    if (!list) return;
    for (const fn of list) {
      try { fn(msg.params); } catch (e) { log('handler error', e.message); }
    }
  }
  on(method, fn) {
    let list = this.handlers.get(method);
    if (!list) { list = []; this.handlers.set(method, list); }
    list.push(fn);
  }
  send(method, params = {}, timeout = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('CDP timeout: ' + method));
      }, timeout);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      try { this.ws.send(JSON.stringify({ id, method, params })); }
      catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }
}

async function fetchJson(url, timeout = 4000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function waitForChrome(port, timeout = 25000) {
  const end = Date.now() + timeout;
  let lastErr = null;
  while (Date.now() < end) {
    try {
      const info = await fetchJson('http://127.0.0.1:' + port + '/json/version', 2000);
      return info;
    } catch (e) { lastErr = e; await sleep(300); }
  }
  throw new Error('Chrome debug endpoint unavailable: ' + (lastErr && lastErr.message));
}

async function connectPage(port) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    try {
      const list = await fetchJson('http://127.0.0.1:' + port + '/json/list', 2000);
      const page = (list || []).find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        const cdp = new CDP(page.webSocketDebuggerUrl);
        await cdp.ready;
        return cdp;
      }
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error('no page target for CDP');
}

// ---------------------------------------------------------------------------
// In-page probes (serialized with Function.prototype.toString)
// ---------------------------------------------------------------------------
function pageState() {
  const q = (s) => document.querySelector(s);
  const vis = (e) => {
    if (!e) return false;
    const r = e.getBoundingClientRect();
    const st = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && st.visibility !== 'hidden' && st.display !== 'none';
  };
  const text = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const bodyText = (document.body && document.body.innerText ? document.body.innerText : '').replace(/\s+/g, ' ').trim();
  const dock = q('[data-testid="metaontoos-chat-dock"]');
  const dr = dock ? dock.getBoundingClientRect() : null;
  const mains = [...document.querySelectorAll('[data-metaontoos-main]')].filter(vis).map((e) => e.getAttribute('data-metaontoos-main'));
  const h1 = [...document.querySelectorAll('h1')].filter(vis).map(text).filter(Boolean)[0] || '';
  const alerts = [...document.querySelectorAll('[role="alert"]')].filter(vis).map(text).filter(Boolean).slice(0, 6);
  const statuses = [...document.querySelectorAll('[role="status"]')].filter(vis).map(text).filter(Boolean).slice(0, 8);
  const errMatch = bodyText.match(/无法读取[^。]{0,80}|请稍后重试|Service Unavailable|503 Service|登录已失效|页面加载失败|工作台启动超时|页面无响应/);
  const centerWords = ['本体中心', '数据中心', 'AI 中心', '应用中心', '共享配置'];
  const centerLinks = [...document.querySelectorAll('a,button')].filter(vis).map((e) => ({ t: text(e).slice(0, 40), href: e.getAttribute && (e.getAttribute('href') || '') })).filter((x) => x.t && centerWords.some((w) => x.t.includes(w))).slice(0, 12);
  return {
    url: location.href,
    pathname: location.pathname,
    search: location.search,
    title: document.title,
    readyState: document.readyState,
    bodyLen: bodyText.length,
    bodyStart: bodyText.slice(0, 200),
    home: !!q('[data-testid="platform-home"]'),
    homeMain: !!q('[data-metaontoos-main="HOME"]'),
    orbit: !!q('[data-testid="platform-home-orbit"]'),
    onto: !!q('.ontology-model-landing'),
    dataMain: mains.includes('DATA'),
    aiMain: mains.includes('AI'),
    appMain: mains.includes('APP'),
    sharedMain: mains.includes('SHARED'),
    knowledge: !!q('.moo-knowledge'),
    catalog: !!q('.moo-data-center'),
    mains,
    h1,
    alerts,
    statuses,
    error: errMatch ? errMatch[0] : null,
    centerLinks,
    booting: /正在准备工作台|正在启动工作台|Loading plugins|HARNESS Loading|正在加载工作台|正在初始化/.test(bodyText) && bodyText.length < 600,
    dock: dr ? { top: Math.round(dr.top), height: Math.round(dr.height), bottom: Math.round(dr.bottom) } : null,
    scrollables: document.querySelectorAll('[data-metaontoos-scroll]').length,
    controls: [...document.querySelectorAll('button,select,input,textarea')].filter((e) => !e.disabled && vis(e)).length,
    pluginError: /插件.*(失败|错误)|plugin.*(failed|error)/i.test(bodyText)
  };
}

function catalogState() {
  const text = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const rows = [...document.querySelectorAll('.moo-dc-catalog-table tbody tr')];
  const pager = document.querySelector('.moo-dc-pager');
  const pageSize = document.querySelector('.moo-data-page-size select');
  const headers = [...document.querySelectorAll('.moo-dc-catalog-table thead th')].map(text);
  const names = rows.map((r) => text(r.querySelector('button.moo-dc-name strong') || r.querySelector('button.moo-dc-name') || r.cells[0]));
  const coverage = rows.map((r) => text(r.cells[2]));
  const dist = {};
  for (const c of coverage) { const k = c || '(空)'; dist[k] = (dist[k] || 0) + 1; }
  return {
    url: location.href,
    loading: !!document.querySelector('.moo-data-loading'),
    loadingText: text(document.querySelector('.moo-data-loading')),
    pagerText: text(pager),
    pageSize: pageSize ? pageSize.value : null,
    rowCount: rows.length,
    headers,
    names: names.slice(0, 5),
    coverage: coverage.slice(0, 60),
    coverageDist: dist,
    coverageError: !!document.querySelector('[data-testid="data-catalog-coverage-error"]'),
    coverageErrorText: text(document.querySelector('[data-testid="data-catalog-coverage-error"]')),
    legend: text(document.querySelector('.moo-dc-catalog-legend')),
    table: !!document.querySelector('.moo-dc-catalog-table'),
    scroll: !!document.querySelector('.moo-data-table-scroll'),
    alerts: [...document.querySelectorAll('[role="alert"]')].map(text).filter(Boolean),
    emptyText: text(document.querySelector('.moo-dc-empty')),
    heading: text(document.querySelector('.moo-data-page h1, .moo-data-page h2'))
  };
}

function detailState() {
  const text = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const detail = document.querySelector('.moo-dc-detail');
  const article = detail ? detail.querySelector('article') : null;
  const tabs = [...document.querySelectorAll('.moo-dc-tabs [role="tab"]')].map((b) => ({ text: text(b), selected: b.getAttribute('aria-selected') === 'true' }));
  const assoc = document.querySelector('.moo-dc-association');
  const impactStatus = [...document.querySelectorAll('[role="status"]')].map(text).filter((t) => t.includes('影响分析') || t.includes('正在读取'));
  return {
    url: location.href,
    present: !!detail,
    busy: detail ? detail.getAttribute('aria-busy') : null,
    title: article ? text(article.querySelector('h2, h1, .moo-dc-meta')) : '',
    meta: text(document.querySelector('.moo-dc-meta')),
    readiness: [...document.querySelectorAll('.moo-dc-readiness > div')].map(text),
    tabs,
    association: !!assoc,
    associationText: assoc ? text(assoc).slice(0, 700) : '',
    impactStatus,
    alerts: [...document.querySelectorAll('.moo-dc-detail [role="alert"]')].map(text).filter(Boolean),
    loadingText: text(document.querySelector('.moo-dc-detail .moo-data-loading'))
  };
}

function runsState() {
  const text = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const body = text(document.body);
  const gate = document.querySelector('[data-testid="semantic-workspace-gate"]');
  const h1 = [...document.querySelectorAll('h1')].map(text).filter(Boolean)[0] || '';
  return {
    url: location.href,
    h1,
    gate: gate ? text(gate).slice(0, 400) : null,
    items: document.querySelectorAll('.moo-dc-runs-panel .moo-dc-run-list li').length,
    panels: [...new Set([...document.querySelectorAll('.moo-data-center h2')].map(text).filter(Boolean))],
    statuses: [...document.querySelectorAll('[role="status"]')].map(text).filter(Boolean).slice(0, 8),
    alerts: [...document.querySelectorAll('[role="alert"]')].map(text).filter(Boolean),
    loading: /正在读取映射运行|正在读取通知|正在读取调度|正在读取回填/.test(body),
    emptyText: /本页没有映射运行|还没有调度执行记录|还没有通知/.test(body),
    bodyStart: body.slice(0, 500)
  };
}

function serviceState() {
  const text = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const body = text(document.body);
  const models = document.querySelector('.moo-dc-service-models');
  return {
    url: location.href,
    h1: [...document.querySelectorAll('h1')].map(text).filter(Boolean)[0] || '',
    catalog: !!document.querySelector('[data-testid="data-service-catalog"]'),
    engine: /引擎状态|语义内核/.test(body),
    modelsHeading: text(models ? models.querySelector('h2') : null),
    modelsText: models ? text(models).slice(0, 600) : '',
    modelsRows: models ? models.querySelectorAll('tbody tr').length : 0,
    calls: /调用证据/.test(body),
    statuses: [...document.querySelectorAll('[role="status"]')].map(text).filter(Boolean).slice(0, 8),
    alerts: [...document.querySelectorAll('[role="alert"]')].map(text).filter(Boolean),
    loading: /正在读取语义服务状态/.test(body),
    errorText: /数据服务读取失败|语义内核当前不可用|语义内核尚未配置/.test(body),
    bodyStart: body.slice(0, 500)
  };
}

function aiState() {
  const text = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const body = text(document.body);
  const sel = document.querySelector('select[aria-label="数据中心来源"]');
  const opts = sel ? [...sel.options].map((o) => ({ v: o.value, t: text(o) })) : [];
  const docs = [...document.querySelectorAll('.moo-knowledge-list li')];
  const docsRoot = document.querySelector('.moo-knowledge-documents');
  const pager = document.querySelector('.moo-knowledge-pager');
  const area = [...document.querySelectorAll('nav.moo-employee-areas button[data-ai-area]')].map((b) => ({ area: b.getAttribute('data-ai-area'), text: text(b), current: b.getAttribute('aria-current') }));
  const srcErr = [...document.querySelectorAll('[role="alert"]')].map(text).find((t) => t.includes('数据中心来源读取失败')) || '';
  return {
    url: location.href,
    h1: [...document.querySelectorAll('h1')].map(text).filter(Boolean)[0] || '',
    h2: [...document.querySelectorAll('.moo-knowledge h2')].map(text).filter(Boolean).slice(0, 6),
    knowledge: !!document.querySelector('.moo-knowledge'),
    area,
    sourceOptions: opts.length,
    sourceFirst8: opts.slice(0, 8),
    sourceValue: sel ? sel.value : null,
    sourceSelection: text(document.querySelector('[data-testid="knowledge-source-selection"]')),
    sourceError: srcErr,
    docsCount: docs.length,
    docsTitles: docs.slice(0, 5).map((li) => text(li).slice(0, 140)),
    docsTotalText: text(docsRoot ? docsRoot.querySelector('h2') : null),
    pager: text(pager),
    emptyText: text(docsRoot ? docsRoot.querySelector('.moo-ai-empty, .moo-knowledge-empty') : null),
    retrieval: [...document.querySelectorAll('.moo-knowledge button')].map(text).filter(Boolean).slice(0, 12),
    alerts: [...document.querySelectorAll('[role="alert"]')].map(text).filter(Boolean),
    statuses: [...document.querySelectorAll('[role="status"]')].map(text).filter(Boolean).slice(0, 8),
    loading: /正在读取知识库|正在读取数据中心来源/.test(body),
    bodyStart: body.slice(0, 400)
  };
}

function appState() {
  const text = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const body = text(document.body);
  const caps = [...document.querySelectorAll('[data-testid^="application-"]')]
    .filter((e) => e.getAttribute('data-code'))
    .map((e) => ({ testId: e.getAttribute('data-testid'), code: e.getAttribute('data-code'), level: e.getAttribute('data-level'), text: text(e).slice(0, 240) }));
  return {
    url: location.href,
    main: !!document.querySelector('[data-metaontoos-main="APP"]'),
    h1: [...document.querySelectorAll('h1')].map(text).filter(Boolean)[0] || '',
    tabs: [...document.querySelectorAll('nav.moo-app-tabs button')].map(text).filter(Boolean),
    proposals: document.querySelectorAll('.moo-app-list-item').length,
    listError: text(document.querySelector('[data-testid="application-list-error"]')),
    capabilities: caps,
    alerts: [...document.querySelectorAll('[role="alert"]')].map(text).filter(Boolean).slice(0, 5),
    busy: /正在请求业务服务|正在读取当前提案|读取列表/.test(body),
    codes: [...new Set(body.match(/APP_CAPABILITY_NOT_FOUND|INVALID_SEMANTIC_SCOPE|APPLICATION_[A-Z_]{3,}/g) || [])].slice(0, 10),
    bodyStart: body.slice(0, 400)
  };
}

function sharedState() {
  const text = (e) => (e ? (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const body = text(document.body);
  const nav = document.querySelector('nav.moo-shared-sidebar');
  const panel = document.querySelector('[data-testid="dsh-version-panel"]');
  const versionMatch = body.match(/当前运行版本[^。；\n]{0,90}/);
  return {
    url: location.href,
    h1: [...document.querySelectorAll('.moo-shared-main h1, .moo-shared-page h1')].map(text).filter(Boolean)[0] || '',
    main: !!document.querySelector('[data-metaontoos-main="SHARED"]'),
    sidebar: nav ? [...nav.querySelectorAll('button')].map(text).filter(Boolean) : [],
    active: nav ? [...nav.querySelectorAll('button')].filter((b) => b.getAttribute('aria-current') === 'page' || b.getAttribute('aria-pressed') === 'true').map(text) : [],
    dshPanel: text(panel).slice(0, 400),
    versionText: versionMatch ? versionMatch[0] : '',
    statuses: [...document.querySelectorAll('[role="status"]')].map(text).filter(Boolean).slice(0, 8),
    alerts: [...document.querySelectorAll('[role="alert"]')].map(text).filter(Boolean).slice(0, 5),
    loading: /正在读取共享配置/.test(body),
    bodyStart: body.slice(0, 400)
  };
}

function clearanceInPage() {
  const dock = document.querySelector('[data-testid="metaontoos-chat-dock"]');
  const dr = dock ? dock.getBoundingClientRect() : null;
  const visible = (e) => !!e && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0;
  const main = [document.querySelector('[data-metaontoos-main="DATA"]'), ...document.querySelectorAll('[data-metaontoos-main]')].find(visible) || null;
  const scrolls = [...document.querySelectorAll('[data-metaontoos-scroll]')].filter((e) => e.getBoundingClientRect().height > 100);
  const pick = (root) => [...root.querySelectorAll('[data-metaontoos-scroll]')].find((e) => {
    const r = e.getBoundingClientRect();
    const st = getComputedStyle(e);
    return r.width > 0 && r.height > 120 && /(auto|scroll)/.test(st.overflowY);
  });
  let sc = null;
  if (main) sc = pick(main);
  if (!sc) { for (const el of scrolls) { if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) { sc = el; break; } } }
  if (!sc) sc = document.querySelector('.moo-data-page');
  const first = dr ? { dockTop: Math.round(dr.top), dockHeight: Math.round(dr.height) } : { dockTop: null, dockHeight: null };
  if (!sc) return Promise.resolve(Object.assign({ error: 'no scroll container' }, first));
  sc.scrollTop = sc.scrollHeight;
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const sr = sc.getBoundingClientRect();
      const kids = [...sc.children].filter((e) => e.getBoundingClientRect().height > 0);
      let contentBottom = null;
      let lastEl = null;
      for (const k of kids) {
        const r = k.getBoundingClientRect();
        if (r.height > 0 && (contentBottom === null || r.bottom > contentBottom)) { contentBottom = Math.min(r.bottom, innerHeight); lastEl = k; }
      }
      const rows = [...document.querySelectorAll('.moo-dc-catalog-table tbody tr')];
      const lastRow = rows.length ? rows[rows.length - 1].getBoundingClientRect().bottom : null;
      const pager = document.querySelector('.moo-dc-pager');
      const pagerRect = pager ? pager.getBoundingClientRect() : null;
      const pageSize = document.querySelector('.moo-data-page-size');
      const cs = getComputedStyle(sc);
      const cm = main ? getComputedStyle(main) : null;
      resolve({
        scrollContainer: String(sc.className || sc.tagName).slice(0, 80),
        scrollerTop: Math.round(sr.top),
        scrollerBottom: Math.round(sr.bottom),
        scrollTop: Math.round(sc.scrollTop),
        maxScroll: Math.round(sc.scrollHeight - sc.clientHeight),
        atBottom: Math.abs(sc.scrollTop + sc.clientHeight - sc.scrollHeight) <= 2,
        viewportBottom: innerHeight,
        dockTop: dr ? Math.round(dr.top) : null,
        dockHeight: dr ? Math.round(dr.height) : null,
        contentBottom: contentBottom === null ? null : Math.round(contentBottom),
        clearance: (dr && contentBottom !== null) ? Math.round(dr.top - contentBottom) : null,
        lastChild: lastEl ? String(lastEl.className || lastEl.tagName).slice(0, 80) : null,
        lastRowBottom: lastRow === null ? null : Math.round(lastRow),
        pagerBottom: pagerRect ? Math.round(pagerRect.bottom) : null,
        pageSizeBottom: pageSize ? Math.round(pageSize.getBoundingClientRect().bottom) : null,
        dataPaddingBottom: cs.paddingBottom,
        mainPaddingBottom: cm ? cm.paddingBottom : null,
        clearanceVar: cm ? cm.getPropertyValue('--metaontoos-composer-clearance').trim() : null
      });
    }));
  });
}

// ---------------------------------------------------------------------------
// Runtime plumbing
// ---------------------------------------------------------------------------
let cdp = null;
let chrome = null;
const consoleErrors = [];
const pageErrors = [];
const httpErrors = [];
const networkFailures = [];
const responses = [];
const docRequests = [];
const screenshots = [];

async function evaluate(expression, timeout = 30000) {
  const r = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  }, timeout);
  if (r.exceptionDetails) {
    const desc = r.exceptionDetails.exception && r.exceptionDetails.exception.description;
    throw new Error('evaluate failed: ' + (desc || r.exceptionDetails.text));
  }
  return r.result ? r.result.value : undefined;
}

async function readState() {
  return evaluate('(' + pageState.toString() + ')()');
}
async function readCatalog() {
  return evaluate('(' + catalogState.toString() + ')()');
}
async function readDetail() {
  return evaluate('(' + detailState.toString() + ')()');
}
async function readRuns() {
  return evaluate('(' + runsState.toString() + ')()');
}
async function readService() {
  return evaluate('(' + serviceState.toString() + ')()');
}
async function readAi() {
  return evaluate('(' + aiState.toString() + ')()');
}
async function readApp() {
  return evaluate('(' + appState.toString() + ')()');
}
async function readShared() {
  return evaluate('(' + sharedState.toString() + ')()');
}
async function measureClearance() {
  return evaluate('(' + clearanceInPage.toString() + ')()', 30000);
}

async function tryState(fn) {
  let lastErr = null;
  for (let i = 0; i < 4; i++) {
    try { return await fn(); } catch (e) { lastErr = e; await sleep(150); }
  }
  throw lastErr;
}

async function navigate(url) {
  const res = await cdp.send('Page.navigate', { url }, 30000);
  if (res && res.errorText) throw new Error('navigation failed: ' + res.errorText);
}

async function shot(name) {
  try {
    const out = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false }, 30000);
    const rel = 'screens-ui12/' + name;
    fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(out.data, 'base64'));
    screenshots.push(rel);
    return rel;
  } catch (e) {
    log('screenshot failed', name, e.message);
    return null;
  }
}

async function waitReady({ marker, expectMain, timeout = 60000, minBody = 120, interval = 200 }) {
  const t0 = Date.now();
  let streak = 0;
  let last = null;
  while (Date.now() - t0 < timeout) {
    let s = null;
    try { s = await readState(); } catch { await sleep(150); continue; }
    last = s;
    const markerOk = !marker || s[marker];
    const mainOk = !expectMain || s.mains.includes(expectMain);
    const ok = markerOk && mainOk && s.bodyLen >= minBody && !s.booting && s.readyState !== 'loading';
    if (ok) {
      streak += 1;
      if (streak >= 2) return { state: s, ms: Date.now() - t0, timedOut: false };
    } else {
      streak = 0;
    }
    await sleep(interval);
  }
  return { state: last, ms: Date.now() - t0, timedOut: true };
}

async function waitUntil(fn, { timeout = 20000, interval = 250 } = {}) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeout) {
    try { last = await fn(); } catch (e) { last = null; }
    if (last) return { value: last, ms: Date.now() - t0 };
    await sleep(interval);
  }
  return { value: last, ms: Date.now() - t0, timedOut: true };
}

async function clickByText(selector, text, exact = false) {
  const expr = '(() => { const els = [...document.querySelectorAll(' + JSON.stringify(selector) + ')].filter(e => e.getClientRects().length && !e.disabled);'
    + ' const target = ' + JSON.stringify(text) + '; const norm = e => ((e.innerText || e.textContent || "").replace(/\\s+/g, " ").trim());'
    + ' const el = els.find(e => ' + (exact ? 'norm(e) === target' : 'norm(e).includes(target)') + ');'
    + ' if (!el) return { ok: false, seen: els.map(norm).slice(0, 25) };'
    + ' el.scrollIntoView({ block: "center" }); el.click();'
    + ' return { ok: true, clicked: norm(el).slice(0, 80) }; })()';
  return evaluate(expr);
}

// ---------------------------------------------------------------------------
// Checks / findings
// ---------------------------------------------------------------------------
const checks = [];
const states = [];
const timings = {};

function record(spec) {
  const assertions = spec.assertions || [];
  const failed = assertions.filter((a) => !a.ok);
  let state = spec.state;
  if (!state) {
    if (failed.length) state = 'fail';
    else if (assertions.length === 0) state = 'blocked';
    else state = 'pass';
  }
  const check = {
    id: spec.id,
    name: spec.name,
    group: spec.group,
    severity: spec.severity || 'P2',
    state,
    url: spec.url,
    screenshot: spec.screenshot || null,
    classification: spec.classification || (spec.state === 'blocked' ? 'environment' : 'product'),
    repro: spec.repro || [],
    expected: spec.expected || '',
    actual: spec.actual || '',
    assertions,
    detail: spec.detail || ''
  };
  checks.push(check);
  const label = state === 'pass' ? 'PASS' : state === 'fail' ? 'FAIL' : 'BLOCKED';
  log(label, check.id, check.name, failed.map((f) => f.label + '=' + f.actual).join('; '));
  return check;
}

function assert(ok, label, actual, extra) {
  return Object.assign({ ok: !!ok, label, actual: actual === undefined ? '' : String(actual) }, extra || {});
}

function pushState(entry) {
  states.push(entry);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const generatedAt = new Date().toISOString();
  const instancePath = 'D:/Hermes/Runtime/MetaOntoOS/development/instance.json';
  let instance = null;
  try { instance = JSON.parse(fs.readFileSync(instancePath, 'utf8')); } catch (e) { log('instance.json read failed', e.message); }
  const { execFileSync } = await import('node:child_process');
  let headFull = '';
  try { headFull = execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch (e) { log('git head failed', e.message); }
  const headShort = headFull.slice(0, 8);

  let rootStatus = null;
  let devLoginStatus = null;
  let devLoginLocation = null;
  try { const r = await fetch(BASE + '/', { redirect: 'manual' }); rootStatus = r.status; } catch { rootStatus = 'ERR'; }
  try {
    const r = await fetch(DEV_LOGIN, { redirect: 'manual' });
    devLoginStatus = r.status;
    devLoginLocation = r.headers.get('location');
  } catch { devLoginStatus = 'ERR'; }

  // launch chrome with a fresh temp profile (cold browser session)
  const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!chromePath) throw new Error('no Chrome/Edge executable found');
  const port = 19400 + (process.pid % 400);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'moo-ui12-'));
  chrome = spawn(chromePath, [
    '--headless=new',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--window-size=' + VIEWPORT.width + ',' + VIEWPORT.height,
    '--lang=zh-CN',
    'about:blank'
  ], { stdio: 'ignore' });
  await waitForChrome(port);
  cdp = await connectPage(port);

  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type !== 'error') return;
    const text = (p.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.unserializableValue || a.type)).join(' ').replace(/\s+/g, ' ').trim();
    consoleErrors.push({ t: Date.now(), text: text.slice(0, 800) });
  });
  cdp.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    pageErrors.push({ t: Date.now(), text: String((d.exception && d.exception.description) || d.text || '').slice(0, 1200), url: d.url || '', line: d.lineNumber });
  });
  cdp.on('Log.entryAdded', (p) => {
    const e = p.entry || {};
    if (e.level === 'error' && e.source !== 'network') consoleErrors.push({ t: Date.now(), text: ('[log] ' + (e.text || '')).slice(0, 800), source: e.source, url: e.url || '' });
  });
  cdp.on('Network.responseReceived', (p) => {
    const r = p.response || {};
    if (!r.url) return;
    const rec = { t: Date.now(), status: r.status, url: r.url, type: p.type, mime: r.mimeType };
    responses.push(rec);
    if (r.status >= 400) httpErrors.push(rec);
  });
  cdp.on('Network.requestWillBeSent', (p) => {
    const u = p.request && p.request.url;
    if (!u) return;
    if (u.includes('/metaontoos-platform/auth/dev-login')) {
      docRequests.push({ t: Date.now(), url: u, redirectStatus: p.redirectResponse ? p.redirectResponse.status : null, redirectLocation: p.redirectResponse ? p.redirectResponse.headers.location : null });
    }
  });
  cdp.on('Network.loadingFailed', (p) => {
    if (p.canceled) return;
    networkFailures.push({ t: Date.now(), error: p.errorText, type: p.type });
  });

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable', { maxTotalBufferSize: 50000000 });
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: VIEWPORT.width, height: VIEWPORT.height, deviceScaleFactor: 1, mobile: false });

  // ENV-00
  record({
    id: 'ENV-00',
    name: '固定实例与运行版本可用',
    group: 'environment',
    severity: 'P0',
    url: BASE + '/',
    assertions: [
      assert(!!instance, '读取 instance.json', instance ? 'ok' : 'missing'),
      assert(instance && instance.revision === headFull, 'running revision 等于 HEAD', 'HEAD ' + headShort + ' / running ' + (instance && instance.revision ? instance.revision.slice(0, 12) : 'missing')),
      assert(rootStatus === 200, 'GET / 返回 200', rootStatus),
      assert(devLoginStatus === 303 && !!devLoginLocation && /\/workbench$|\/dev-login\/starting$/.test(devLoginLocation), 'GET dev-login 303 到工作台/进度页', devLoginStatus + ' -> ' + devLoginLocation)
    ],
    detail: instance ? 'startedAt ' + instance.startedAt + '; pid ' + instance.platformPid : 'instance.json unreadable'
  });

  // -------------------------------------------------------------------------
  // Cold dev-login
  // -------------------------------------------------------------------------
  const coldT0 = Date.now();
  const coldTrace = [];
  const coldShots = {};
  let coldInteractive = null;
  let coldFirstHome = null;
  let coldError = null;
  const consoleMarker = consoleErrors.length;
  const pageMarker = pageErrors.length;
  let lastSig = '';
  let prevPath = '';
  let firstPaintShot = false;
  let errorShot = false;
  const thresholdShots = new Set();

  await navigate(DEV_LOGIN);
  while (Date.now() - coldT0 < 90000) {
    const t = Date.now() - coldT0;
    let s = null;
    try { s = await readState(); } catch { await sleep(150); continue; }
    if (s.pathname !== prevPath) { coldTrace.push({ t, event: 'path', path: s.pathname }); prevPath = s.pathname; }
    const ready = s.pathname.startsWith('/workbench') && (s.home || s.homeMain) && s.bodyLen >= 120 && !s.booting;
    if (ready && coldFirstHome === null) { coldFirstHome = t; coldTrace.push({ t, event: 'home-visible' }); }
    if (ready && coldInteractive === null) coldInteractive = t;
    if (s.error && !coldError) {
      coldError = { t, text: s.error, path: s.pathname, url: s.url };
      coldTrace.push({ t, event: 'error', text: s.error, path: s.pathname });
      if (!errorShot) { coldShots.error = await shot('cold-02-error.png'); errorShot = true; }
    }
    if (!firstPaintShot && s.bodyLen > 60) {
      coldShots.firstPaint = await shot('cold-00-first-paint.png');
      firstPaintShot = true;
    }
    for (const th of [1500, 4000, 8000]) {
      if (t >= th && !thresholdShots.has(th) && s.bodyLen > 0 && !ready) {
        thresholdShots.add(th);
        coldShots['t' + th] = await shot('cold-01-' + th + 'ms.png');
      }
    }
    const sig = [s.pathname, Math.round(s.bodyLen / 100), s.home, s.homeMain, s.onto, s.mains.join('|'), s.h1, s.error, s.alerts.length].join('||');
    if (sig !== lastSig) {
      lastSig = sig;
      coldTrace.push({ t, event: 'state', path: s.pathname, bodyLen: s.bodyLen, home: s.home, homeMain: s.homeMain, onto: s.onto, mains: s.mains, h1: s.h1, error: s.error, alerts: s.alerts.slice(0, 2), statuses: s.statuses.slice(0, 2) });
    }
    if (coldInteractive !== null) { await sleep(600); break; }
    await sleep(200);
  }
  const coldMs = coldInteractive !== null ? coldInteractive : (Date.now() - coldT0);
  const coldHome = await readState().catch(() => null);
  coldShots.home = await shot('00-cold-home.png');
  const coldConsole = consoleErrors.slice(consoleMarker).filter((e) => !isNoiseConsole(e));
  const coldPage = pageErrors.slice(pageMarker);
  const coldDoc = responses.filter((r) => /dev-login|\/workbench/.test(r.url)).slice(0, 12);
  timings.coldDevLogin = { interactiveMs: coldMs, firstHomeMs: coldFirstHome, reached: coldInteractive !== null, error: coldError };
  pushState({
    id: 'cold-home',
    label: '冷浏览器 dev-login 后 HOME',
    group: 'home',
    url: DEV_LOGIN,
    finalUrl: coldHome && coldHome.url,
    ms: coldMs,
    screenshot: coldShots.home,
    main: coldHome && coldHome.mains.join(','),
    h1: coldHome && coldHome.h1,
    bodyLen: coldHome && coldHome.bodyLen,
    alerts: coldHome && coldHome.alerts,
    error: coldError,
    notes: 'firstHome@' + coldFirstHome + 'ms; docs=' + coldDoc.map((d) => d.status + ' ' + d.url).slice(0, 4).join(', ')
  });

  record({
    id: 'COLD-01',
    name: '首次 dev-login（冷浏览器）到 HOME 可交互',
    group: 'cold',
    severity: 'P1',
    url: DEV_LOGIN,
    screenshot: coldShots.home,
    repro: ['新开无会话浏览器', '访问 ' + DEV_LOGIN, '等待重定向并记录可交互时间'],
    expected: '重定向到 /workbench 并渲染 HOME；无“无法读取/请稍后重试”；≤15s',
    actual: 'interactive=' + coldMs + 'ms, firstHome=' + coldFirstHome + 'ms, error=' + (coldError ? coldError.text + '@' + coldError.t + 'ms' : 'none'),
    assertions: [
      assert(coldInteractive !== null, '进入 /workbench 且 HOME 可交互', coldInteractive !== null),
      assert(coldMs <= 15000, '可交互耗时 ≤ 15000ms', coldMs + 'ms'),
      assert(!coldError, '无“无法读取 / 请稍后重试 / 503”等文案', coldError ? (coldError.text + ' @' + coldError.t + 'ms') : '无'),
      assert(coldConsole.length === 0, '冷启动期间无 console.error', coldConsole.length ? coldConsole.map((e) => e.text).join(' | ').slice(0, 300) : '0'),
      assert(coldPage.length === 0, '冷启动期间无 pageerror', coldPage.length ? coldPage.map((e) => e.text).join(' | ').slice(0, 300) : '0')
    ],
    detail: coldTrace.filter((x) => x.event !== 'state').map((x) => x.t + 'ms ' + x.event + (x.path ? ':' + x.path : '') + (x.text ? ':' + x.text : '')).join('; ')
  });

  // HOME content
  const homeState = await readState();
  record({
    id: 'HOME-10',
    name: '平台首页 HOME 渲染（星图/五中心入口）',
    group: 'home',
    severity: 'P1',
    url: BASE + '/workbench',
    screenshot: coldShots.home,
    assertions: [
      assert(!!(homeState && homeState.home), '[data-testid=platform-home] 存在', homeState && homeState.home),
      assert(!!(homeState && homeState.homeMain), '[data-metaontoos-main=HOME] 存在', homeState && homeState.homeMain),
      assert(!!(homeState && homeState.orbit), '星图 iframe (platform-home-orbit) 存在', homeState && homeState.orbit),
      assert(!!(homeState && homeState.bodyLen >= 120), '正文非空 ≥120 字符', homeState && homeState.bodyLen),
      assert(!!(homeState && homeState.centerLinks.length >= 3), '可见五中心入口 ≥3', homeState ? homeState.centerLinks.length : 0)
    ],
    detail: homeState ? 'centerLinks=' + homeState.centerLinks.map((l) => l.t).join(' | ') : ''
  });

  // -------------------------------------------------------------------------
  // Hot paths
  // -------------------------------------------------------------------------
  const hotT0 = Date.now();
  await navigate(DEV_LOGIN);
  const hot = await waitReady({ marker: 'home', timeout: 60000 });
  const hotMs = Date.now() - hotT0;
  timings.hotDevLogin = { ms: hotMs, ready: !hot.timedOut, state: hot.state && { pathname: hot.state.pathname, h1: hot.state.h1 } };
  record({
    id: 'COLD-02',
    name: '已有会话时 dev-login 热路径',
    group: 'cold',
    severity: 'P1',
    url: DEV_LOGIN,
    assertions: [
      assert(!hot.timedOut && !!(hot.state && hot.state.home), '复用会话进入 HOME', hot.timedOut ? 'timeout' : 'ok'),
      assert(hotMs <= 8000, '热路径可交互 ≤8000ms', hotMs + 'ms'),
      assert(!(hot.state && hot.state.error), '无错误文案', hot.state && hot.state.error)
    ],
    detail: 'same browser session, second dev-login'
  });

  const directT0 = Date.now();
  await navigate(BASE + '/workbench');
  const direct = await waitReady({ marker: 'home', timeout: 60000 });
  const directMs = Date.now() - directT0;
  timings.directWorkbench = { ms: directMs, ready: !direct.timedOut };
  record({
    id: 'COLD-03',
    name: '直接访问 /workbench（会话有效）',
    group: 'cold',
    severity: 'P1',
    url: BASE + '/workbench',
    assertions: [
      assert(!direct.timedOut, '直接进入 HOME', direct.timedOut ? 'timeout' : 'ok'),
      assert(directMs <= 8000, '加载 ≤8000ms', directMs + 'ms'),
      assert(!(direct.state && direct.state.error), '无错误文案', direct.state && direct.state.error)
    ]
  });

  // -------------------------------------------------------------------------
  // Five center deep links
  // -------------------------------------------------------------------------
  const deepLinks = [];
  const centerSpecs = [
    { id: 'ONTO', path: '/workbench/ontology', marker: 'onto', expectMain: null, severity: 'P0', timeout: 120000, limit: 60000 },
    { id: 'DATA', path: '/workbench/data', marker: 'dataMain', expectMain: 'DATA', severity: 'P0', timeout: 60000, limit: 20000 },
    { id: 'AI', path: '/workbench/ai', marker: 'aiMain', expectMain: 'AI', severity: 'P0', timeout: 60000, limit: 20000 },
    { id: 'APP', path: '/workbench/application', marker: 'appMain', expectMain: 'APP', severity: 'P0', timeout: 60000, limit: 20000 },
    { id: 'SHARED', path: '/workbench/shared', marker: 'sharedMain', expectMain: 'SHARED', severity: 'P0', timeout: 60000, limit: 20000 }
  ];
  const centerStates = {};
  for (const spec of centerSpecs) {
    const t0 = Date.now();
    await navigate(BASE + spec.path);
    const ready = await waitReady({ marker: spec.marker, expectMain: spec.expectMain, timeout: spec.timeout, minBody: 200 });
    const ms = Date.now() - t0;
    const s = ready.state;
    const finalPath = s ? new URL(s.url).pathname.replace(/\/$/, '') : '';
    const expectPath = spec.path.replace(/\/$/, '');
    const normalized = finalPath !== expectPath;
    const fileName = ({ ONTO: '01-center-ontology.png', DATA: '02-center-data.png', AI: '03-center-ai.png', APP: '04-center-application.png', SHARED: '05-center-shared.png' })[spec.id];
    const screenshot = await shot(fileName);
    const info = {
      id: 'CENTER-' + spec.id,
      name: '五中心深链 · ' + spec.id,
      group: 'centers',
      severity: spec.severity,
      url: BASE + spec.path,
      screenshot,
      repro: ['新导航到 ' + BASE + spec.path],
      expected: '落地 ' + spec.id + ' 中心（' + (spec.expectMain || 'ontology landing') + '），无错误文案',
      actual: 'ms=' + ms + '; main=' + (s ? s.mains.join(',') : 'none') + '; h1=' + (s ? s.h1 : '') + '; final=' + finalPath,
      assertions: [
        assert(!ready.timedOut && !!s, '页面在超时内可交互', ready.timedOut ? 'timeout after ' + spec.timeout + 'ms' : 'ok'),
        assert(!!(s && s[spec.marker]), '中心内容标记出现 (' + spec.marker + ')', s && s[spec.marker]),
        assert(!spec.expectMain || !!(s && s.mains.includes(spec.expectMain)), 'data-metaontoos-main=' + spec.expectMain, s ? s.mains.join(',') : 'none'),
        assert(ms <= spec.limit, '落地耗时 ≤' + spec.limit + 'ms', ms + 'ms'),
        assert(!(s && s.error), '无错误文案', s && s.error)
      ],
      detail: 'finalUrl=' + (s ? s.url : '') + (normalized ? ' (URL 归一化)' : '')
    };
    record(info);
    deepLinks.push({ id: spec.id, requested: spec.path, finalPath, normalized, ms, main: s ? s.mains : [], h1: s ? s.h1 : '', screenshot });
    timings['center_' + spec.id] = ms;
    centerStates[spec.id] = s;
    pushState({
      id: 'center-' + spec.id.toLowerCase(),
      label: '五中心深链 ' + spec.id,
      group: 'centers',
      url: BASE + spec.path,
      finalUrl: s && s.url,
      ms,
      screenshot,
      main: s && s.mains.join(','),
      h1: s && s.h1,
      bodyLen: s && s.bodyLen,
      alerts: s && s.alerts,
      error: s && s.error,
      notes: normalized ? 'URL normalized to ' + finalPath : 'URL kept'
    });
    if (normalized) log('URL normalized', spec.id, finalPath);
  }

  // -------------------------------------------------------------------------
  // Data center: catalog, pagination, clearance, business association
  // -------------------------------------------------------------------------
  // The deep-link loop ends on SHARED; re-enter DATA and open 数据目录 explicitly.
  await navigate(BASE + '/workbench/data');
  await waitUntil(async () => {
    const s = await readState().catch(() => null);
    return s && s.dataMain && s.bodyLen > 100 && !s.booting ? s : null;
  }, { timeout: 45000 }).catch(() => {});
  await clickByText('.moo-data-work-nav button', '数据目录', true).catch((e) => log('open catalog click failed', e.message));
  await waitUntil(async () => {
    const s = await readState().catch(() => null);
    return s && s.catalog && s.dataMain ? s : null;
  }, { timeout: 15000 }).catch(() => {});
  const catalogReady = await waitUntil(async () => {
    const c = await readCatalog().catch(() => null);
    if (!c) return null;
    if (c.loading) return null;
    if (c.coverageError) return c;
    if (/正在读取各数据的业务关联状态/.test(c.loadingText)) return null;
    return c.rowCount > 0 ? c : null;
  }, { timeout: 30000 });
  let catalog = catalogReady.value;
  const catalogShot = await shot('10-data-catalog.png');
  const catalogErrorShot = null;
  record({
    id: 'DATA-20',
    name: '数据目录加载与列表结构',
    group: 'data',
    severity: 'P0',
    url: BASE + '/workbench/data',
    screenshot: catalogShot,
    repro: [BASE + '/workbench/data', '等待“正在读取数据目录…”结束'],
    expected: '目录表格渲染、分页显示、含“业务关联”列、无错误',
    actual: catalog ? 'rows=' + catalog.rowCount + '; pager=' + catalog.pagerText + '; coverageErr=' + catalog.coverageError : 'no catalog state',
    assertions: [
      assert(!!catalog, '目录数据已返回', !!catalog),
      assert(!!(catalog && catalog.table), '目录表格存在', catalog && catalog.table),
      assert(!!(catalog && catalog.rowCount > 0), '当前页有数据行', catalog && catalog.rowCount),
      assert(!!(catalog && catalog.headers.includes('业务关联')), '表头含“业务关联”', catalog && catalog.headers.join('|')),
      assert(!!(catalog && /第\s*\d+\s*\/\s*\d+\s*页/.test(catalog.pagerText)), '分页文案可见', catalog && catalog.pagerText),
      assert(!(catalog && catalog.loading), '无残留加载提示', catalog && catalog.loadingText),
      assert(!(catalog && catalog.coverageError), '业务关联列读取无错误', catalog && catalog.coverageErrorText),
      assert(!(catalog && catalog.alerts.length), '目录无错误 alert', catalog && catalog.alerts.join(' | '))
    ],
    detail: catalog ? 'pageSize=' + catalog.pageSize + '; legend=' + catalog.legend : ''
  });
  pushState({ id: 'data-catalog', label: '数据目录', group: 'data', url: BASE + '/workbench/data', finalUrl: catalog && catalog.url, screenshot: catalogShot, main: 'DATA', h1: catalog && catalog.heading, bodyLen: null, alerts: catalog && catalog.alerts, notes: catalog && catalog.pagerText });

  // clearance at initial load (bottom)
  const clear1 = await measureClearance();
  const clearShot1 = await shot('10b-data-catalog-bottom.png');
  timings.clearanceInitial = clear1;
  pushState({ id: 'data-catalog-bottom', label: '数据目录滚到底（composer clearance）', group: 'data', url: BASE + '/workbench/data', screenshot: clearShot1, notes: 'clearance=' + (clear1 && clear1.clearance) + 'px; dockTop=' + (clear1 && clear1.dockTop) + '; pagerBottom=' + (clear1 && clear1.pagerBottom) });

  // pagination next / back
  const page1 = catalog;
  let pagination = { nextOk: false, backOk: false, page2: null, page1Again: null, error: null };
  if (catalog && /第\s*1\s*\/\s*\d+\s*页/.test(catalog.pagerText)) {
    const clickNext = await clickByText('.moo-dc-pager button', '下一页', true).catch((e) => ({ ok: false, error: e.message }));
    const page2Wait = await waitUntil(async () => {
      const c = await readCatalog().catch(() => null);
      if (!c || c.loading) return null;
      if (c.pagerText === page1.pagerText) return null;
      if (c.names[0] === page1.names[0]) return null;
      return c;
    }, { timeout: 25000 });
    pagination.page2 = page2Wait.value;
    pagination.nextOk = !!(page2Wait.value && /页/.test(page2Wait.value.pagerText));
    const page2Shot = pagination.page2 ? await shot('11-data-catalog-page2.png') : null;
    const clear2 = pagination.page2 ? await measureClearance() : null;
    const clearShot2 = pagination.page2 ? await shot('11b-data-catalog-page2-bottom.png') : null;
    timings.clearancePage2 = clear2;
    if (pagination.page2) {
      pushState({ id: 'data-catalog-page2', label: '数据目录第 2 页', group: 'data', url: BASE + '/workbench/data', screenshot: page2Shot, notes: pagination.page2.pagerText + '; first=' + pagination.page2.names[0] });
      pushState({ id: 'data-catalog-page2-bottom', label: '数据目录第 2 页滚到底', group: 'data', url: BASE + '/workbench/data', screenshot: clearShot2, notes: 'clearance=' + (clear2 && clear2.clearance) + 'px' });
    }
    const clickPrev = pagination.page2 ? await clickByText('.moo-dc-pager button', '上一页', true).catch((e) => ({ ok: false, error: e.message })) : null;
    const backWait = pagination.page2 ? await waitUntil(async () => {
      const c = await readCatalog().catch(() => null);
      if (!c || c.loading) return null;
      if (c.pagerText !== page1.pagerText) return null;
      if (c.names[0] !== page1.names[0]) return null;
      return c;
    }, { timeout: 25000 }) : { value: null };
    pagination.page1Again = backWait.value;
    pagination.backOk = !!(backWait.value && backWait.value.pagerText === page1.pagerText);
    if (pagination.page1Again) {
      const clear3 = await measureClearance();
      const clearShot3 = await shot('12-data-catalog-back.png');
      timings.clearanceBack = clear3;
      pushState({ id: 'data-catalog-back', label: '数据目录返回第 1 页', group: 'data', url: BASE + '/workbench/data', screenshot: clearShot3, notes: 'clearance=' + (clear3 && clear3.clearance) + 'px; ' + pagination.page1Again.pagerText });
    }
    record({
      id: 'DATA-21',
      name: '数据目录分页往返（1→2→1）',
      group: 'data',
      severity: 'P0',
      url: BASE + '/workbench/data',
      screenshot: pagination.page2 ? 'screens-ui12/11-data-catalog-page2.png' : catalogShot,
      repro: ['数据目录第 1 页', '点击“下一页”', '点击“上一页”'],
      expected: '页码/首行随页变化，返回后恢复',
      actual: 'next=' + (pagination.page2 ? pagination.page2.pagerText + ' first=' + pagination.page2.names[0] : 'none') + '; back=' + (pagination.page1Again ? pagination.page1Again.pagerText : 'none'),
      assertions: [
        assert(!!clickNext.ok, '点击“下一页”可用', clickNext.ok ? 'ok' : JSON.stringify(clickNext).slice(0, 200)),
        assert(pagination.nextOk, '第 2 页页码与首行变化', pagination.page2 ? pagination.page2.pagerText + ' / ' + pagination.page2.names[0] : 'no page2'),
        assert(!!(clickPrev && clickPrev.ok), '点击“上一页”可用', clickPrev ? clickPrev.ok : 'n/a'),
        assert(pagination.backOk, '返回第 1 页且首行恢复', pagination.page1Again ? pagination.page1Again.pagerText + ' / ' + pagination.page1Again.names[0] : 'no page1'),
        assert(!(pagination.page2 && pagination.page2.alerts.length), '翻页过程无 alert', pagination.page2 && pagination.page2.alerts.join(' | '))
      ]
    });
  } else {
    record({
      id: 'DATA-21',
      name: '数据目录分页往返（1→2→1）',
      group: 'data',
      severity: 'P0',
      state: 'blocked',
      url: BASE + '/workbench/data',
      classification: 'product',
      repro: ['数据目录'],
      expected: '页码/首行随页变化，返回后恢复',
      actual: 'pager not on page 1: ' + (catalog && catalog.pagerText),
      assertions: []
    });
  }

  // coverage / business association column
  const coverageCells = catalog ? catalog.coverage || [] : [];
  const badCoverage = coverageCells.filter((c) => /状态未知|读取失败/.test(c));
  record({
    id: 'DATA-22',
    name: '数据目录“业务关联”列状态',
    group: 'data',
    severity: 'P1',
    url: BASE + '/workbench/data',
    screenshot: catalogShot,
    repro: ['数据目录', '查看“业务关联”列与图例'],
    expected: '列有值（已关联/待确认/未登记），无“状态未知/读取失败”',
    actual: catalog ? JSON.stringify(catalog.coverageDist) : 'no state',
    assertions: [
      assert(!!(catalog && catalog.headers.includes('业务关联')), '表头含“业务关联”', catalog && catalog.headers.join('|')),
      assert(!badCoverage.length, '无“状态未知/读取失败”单元格', badCoverage.slice(0, 5).join(' | ')),
      assert(!!(catalog && catalog.legend.includes('业务关联')), '业务关联图例存在', catalog && catalog.legend),
      assert(!(catalog && catalog.coverageError), '无 coverage 读取错误条', catalog && catalog.coverageErrorText)
    ],
    detail: 'coverageDist=' + (catalog ? JSON.stringify(catalog.coverageDist) : '')
  });

  // clearance
  const clearances = [clear1, timings.clearancePage2 || null, timings.clearanceBack || null].filter(Boolean);
  const clearanceFailures = [];
  for (const c of clearances) {
    if (c.clearance === null || c.clearance < 24) clearanceFailures.push('clearance=' + c.clearance);
    if (c.dockTop !== null && c.pagerBottom !== null && c.pagerBottom > c.dockTop) clearanceFailures.push('pager occluded');
    if (c.dockTop !== null && c.pageSizeBottom !== null && c.pageSizeBottom > c.dockTop) clearanceFailures.push('page-size occluded');
    if (c.atBottom === false) clearanceFailures.push('not scrolled to bottom');
  }
  record({
    id: 'DATA-23',
    name: '数据目录底部 clearance（composer 不遮挡）',
    group: 'data',
    severity: 'P0',
    url: BASE + '/workbench/data',
    screenshot: 'screens-ui12/10b-data-catalog-bottom.png',
    repro: ['数据目录', '等待加载完成', '滚动到底部，比较分页与 composer 顶边'],
    expected: 'clearance ≥24px，分页/每页数据均不被 composer 遮住',
    actual: clearances.map((c, i) => ['initial', 'page2', 'back'][i] + ': clearance=' + c.clearance + ' dockTop=' + c.dockTop + ' pagerBottom=' + c.pagerBottom + ' pageSizeBottom=' + c.pageSizeBottom + ' atBottom=' + c.atBottom).join(' | '),
    assertions: [
      assert(clearances.length === 3, '三次测量（首载/第2页/返回）', clearances.length),
      assert(clearances.every((c) => c.clearance !== null && c.clearance >= 24), '每次 clearance ≥24px', clearances.map((c) => c.clearance).join(',')),
      assert(clearances.every((c) => c.dockTop === null || c.pagerBottom === null || c.pagerBottom <= c.dockTop), '分页条不被 composer 遮挡', clearances.map((c) => c.pagerBottom + '/' + c.dockTop).join(',')),
      assert(clearances.every((c) => c.dockTop === null || c.pageSizeBottom === null || c.pageSizeBottom <= c.dockTop), '每页数据选择器不被遮挡', clearances.map((c) => c.pageSizeBottom + '/' + c.dockTop).join(','))
    ],
    detail: clearances.map((c) => JSON.stringify(c)).join(' || ')
  });

  // asset detail -> business association tab
  let detail = null;
  let detailShot = null;
  try {
    await evaluate('window.scrollTo(0,0)');
    const open = await evaluate('(() => { const b=document.querySelector(".moo-dc-catalog-table tbody tr button.moo-dc-name"); if(!b) return {ok:false}; b.click(); return {ok:true, label:(b.getAttribute("aria-label")||"").slice(0,80)}; })()');
    const detailWait = await waitUntil(async () => {
      const d = await readDetail().catch(() => null);
      if (!d || !d.present) return null;
      if (d.busy === 'true') return null;
      if (d.loadingText) return null;
      return d;
    }, { timeout: 25000 });
    detail = detailWait.value;
    if (detail) {
      const tab = await clickByText('.moo-dc-tabs [role="tab"]', '业务关联');
      const assocWait = await waitUntil(async () => {
        const d = await readDetail().catch(() => null);
        if (!d || !d.association) return null;
        if (d.impactStatus.some((t) => t.includes('正在读取'))) return null;
        return d;
      }, { timeout: 25000 });
      detail = assocWait.value || detail;
      detailShot = await shot('13-data-asset-business.png');
      record({
        id: 'DATA-24',
        name: '数据详情“业务关联”页',
        group: 'data',
        severity: 'P1',
        url: BASE + '/workbench/data',
        screenshot: detailShot,
        repro: ['数据目录', '点击首行数据名称', '切换到“业务关联”页'],
        expected: '详情打开，业务关联页渲染（映射/消费者/空态），无读取失败',
        actual: 'tabs=' + detail.tabs.map((t) => t.text + (t.selected ? '*' : '')).join(',') + '; assoc=' + (detail.association ? 'rendered' : 'missing') + '; alerts=' + detail.alerts.join(' | '),
        assertions: [
          assert(!!open.ok, '打开首行数据详情', open.ok ? open.label : JSON.stringify(open).slice(0, 200)),
          assert(!!(detail && detail.tabs.some((t) => t.text.includes('业务关联'))), '详情含“业务关联”页签', detail && detail.tabs.map((t) => t.text).join('|')),
          assert(!!(detail && detail.association), '业务关联容器渲染', detail && detail.association),
          assert(!(detail && detail.alerts.length), '业务关联页无 alert', detail && detail.alerts.join(' | '))
        ],
        detail: detail ? detail.associationText.slice(0, 500) : ''
      });
      pushState({ id: 'data-asset-business', label: '数据详情 · 业务关联', group: 'data', url: BASE + '/workbench/data', screenshot: detailShot, notes: detail && detail.associationText.slice(0, 200) });
    } else {
      record({ id: 'DATA-24', name: '数据详情“业务关联”页', group: 'data', severity: 'P1', state: 'fail', url: BASE + '/workbench/data', repro: ['点击首行数据名称'], expected: '详情打开', actual: 'detail did not render', assertions: [] });
    }
  } catch (e) {
    record({ id: 'DATA-24', name: '数据详情“业务关联”页', group: 'data', severity: 'P1', state: 'blocked', url: BASE + '/workbench/data', repro: ['点击首行数据名称'], expected: '详情打开', actual: e.message, assertions: [] });
  }

  // -------------------------------------------------------------------------
  // Runs
  // -------------------------------------------------------------------------
  const navRuns = await clickByText('.moo-data-work-nav button', '运行记录', true);
  await waitUntil(async () => { const s = await readRuns().catch(() => null); return s && s.h1.includes('运行记录') && !s.loading ? s : null; }, { timeout: 30000 });
  await sleep(1200);
  const runs = await readRuns();
  const runsShot = await shot('20-data-runs.png');
  if (runs.gate) {
    record({
      id: 'RUN-30',
      name: '数据中心 · 运行记录',
      group: 'runs',
      severity: 'P0',
      url: BASE + '/workbench/data',
      state: 'blocked',
      classification: 'environment',
      screenshot: runsShot,
      repro: ['数据中心', '点击“运行记录”'],
      expected: '运行记录列表渲染',
      actual: 'SemanticWorkspaceGate: ' + runs.gate.slice(0, 200),
      assertions: []
    });
  } else {
    record({
      id: 'RUN-30',
      name: '数据中心 · 运行记录',
      group: 'runs',
      severity: 'P0',
      url: BASE + '/workbench/data',
      screenshot: runsShot,
      repro: ['数据中心', '点击“运行记录”'],
      expected: '运行记录面板加载完成，无错误',
      actual: 'items=' + runs.items + '; panels=' + runs.panels.slice(0, 8).join('|'),
      assertions: [
        assert(!!navRuns.ok, '点击“运行记录”', navRuns.ok ? navRuns.clicked : JSON.stringify(navRuns).slice(0, 200)),
        assert(runs.h1.includes('运行记录'), '标题为“运行记录”', runs.h1),
        assert(!runs.loading, '无“正在读取映射运行…”残留', runs.loading),
        assert(runs.items > 0 || runs.emptyText, '运行列表或空态可见', 'items=' + runs.items + ', empty=' + runs.emptyText),
        assert(!runs.alerts.length, '无错误 alert', runs.alerts.join(' | '))
      ],
      detail: runs.bodyStart.slice(0, 300)
    });
  }
  pushState({ id: 'data-runs', label: '数据中心 · 运行记录', group: 'runs', url: BASE + '/workbench/data', screenshot: runsShot, h1: runs.h1, alerts: runs.alerts, notes: 'items=' + runs.items + '; panels=' + runs.panels.join('|').slice(0, 160), error: runs.gate });

  // -------------------------------------------------------------------------
  // Data service
  // -------------------------------------------------------------------------
  const navSvc = await clickByText('.moo-data-work-nav button', '数据服务', true);
  await waitUntil(async () => { const s = await readService().catch(() => null); return s && s.h1.includes('数据服务') && !s.loading ? s : null; }, { timeout: 30000 });
  await sleep(1200);
  const service = await readService();
  const svcShot = await shot('21-data-service.png');
  record({
    id: 'SVC-31',
    name: '数据中心 · 数据服务',
    group: 'service',
    severity: 'P0',
    url: BASE + '/workbench/data',
    screenshot: svcShot,
    repro: ['数据中心', '点击“数据服务”'],
    expected: '数据服务页：引擎状态/已发布本体版本/调用证据，无读取失败',
    actual: 'catalog=' + service.catalog + '; models=' + service.modelsRows + '; heading=' + service.modelsHeading + '; error=' + service.errorText,
    assertions: [
      assert(!!navSvc.ok, '点击“数据服务”', navSvc.ok ? navSvc.clicked : JSON.stringify(navSvc).slice(0, 200)),
      assert(service.h1.includes('数据服务'), '标题为“数据服务”', service.h1),
      assert(service.catalog, '数据服务目录面板存在', service.catalog),
      assert(service.engine, '引擎/语义状态可见', service.engine),
      assert(service.modelsRows > 0 || /尚无生效的已发布本体版本|还没有已发布的本体版本/.test(service.modelsText), '已发布本体版本表格或明确空态', 'rows=' + service.modelsRows),
      assert(!service.loading, '无加载残留', service.loading),
      assert(!service.errorText, '无数据服务读取失败', service.errorText),
      assert(!service.alerts.length, '无错误 alert', service.alerts.join(' | '))
    ],
    detail: service.modelsText.slice(0, 300)
  });
  pushState({ id: 'data-service', label: '数据中心 · 数据服务', group: 'service', url: BASE + '/workbench/data', screenshot: svcShot, h1: service.h1, alerts: service.alerts, notes: 'modelsRows=' + service.modelsRows + '; heading=' + service.modelsHeading });

  // -------------------------------------------------------------------------
  // AI knowledge deep link
  // -------------------------------------------------------------------------
  const aiT0 = Date.now();
  await navigate(BASE + '/workbench/ai/knowledge');
  const aiReady = await waitReady({ marker: 'knowledge', expectMain: 'AI', timeout: 60000, minBody: 300 });
  const aiMs = Date.now() - aiT0;
  const ai = await (async () => {
    const w = await waitUntil(async () => {
      const a = await readAi().catch(() => null);
      if (!a) return null;
      if (a.loading) return null;
      if (a.sourceOptions <= 1 && !a.sourceError) return null;
      return a;
    }, { timeout: 30000 });
    return w.value || await readAi().catch(() => null);
  })();
  const aiShot = await shot('30-ai-knowledge.png');
  timings.aiKnowledge = aiMs;
  record({
    id: 'AI-40',
    name: 'AI 中心 · 知识库深链与来源读取',
    group: 'ai',
    severity: 'P0',
    url: BASE + '/workbench/ai/knowledge',
    screenshot: aiShot,
    repro: ['导航到 ' + BASE + '/workbench/ai/knowledge'],
    expected: '知识库区域激活、来源下拉读取完成、文档/空态可见，无来源读取失败',
    actual: 'ms=' + aiMs + '; area=' + (ai ? ai.area.map((a) => a.area + (a.current === 'page' ? '*' : '')).join(',') : '') + '; sources=' + (ai ? ai.sourceOptions : '') + '; docs=' + (ai ? ai.docsCount : ''),
    assertions: [
      assert(!aiReady.timedOut && !!(aiReady.state && aiReady.state.knowledge), '知识库区域渲染', aiReady.timedOut ? 'timeout' : 'ok'),
      assert(!!(ai && ai.area.some((a) => a.area === 'knowledge' && a.current === 'page')), '知识库区域激活', ai && ai.area.map((a) => a.area + ':' + a.current).join(',')),
      assert(!!(ai && ai.h2.some((h) => h.includes('知识库'))), '知识库标题', ai && ai.h2.join('|')),
      assert(!!(ai && (ai.sourceOptions > 1 || ai.sourceError)), '来源下拉已结束读取', ai && (ai.sourceOptions + ' options; error=' + ai.sourceError)),
      assert(!(ai && ai.sourceError), '无“数据中心来源读取失败”', ai && ai.sourceError),
      assert(!!(ai && (ai.docsCount > 0 || ai.emptyText || ai.docsTotalText)), '文档列表或空态可见', ai && (ai.docsTotalText + '; ' + ai.emptyText)),
      assert(!(ai && ai.alerts.length), '知识库无错误 alert', ai && ai.alerts.join(' | '))
    ],
    detail: ai ? 'sourceFirst8=' + JSON.stringify(ai.sourceFirst8) + '; retrieval=' + ai.retrieval.join('|') : ''
  });
  pushState({ id: 'ai-knowledge', label: 'AI 中心 · 知识库', group: 'ai', url: BASE + '/workbench/ai/knowledge', finalUrl: ai && ai.url, ms: aiMs, screenshot: aiShot, h1: ai && ai.h1, alerts: ai && ai.alerts, notes: 'sources=' + (ai && ai.sourceOptions) + '; docs=' + (ai && ai.docsCount) + '; ' + (ai && ai.pager) });

  // select first real source and observe source reading
  let aiSource = null;
  let aiSourceShot = null;
  if (ai && ai.sourceOptions > 1) {
    const pick = await evaluate('(() => { const s=document.querySelector(\'select[aria-label="数据中心来源"]\'); if(!s) return {ok:false}; const opt=[...s.options].find(o=>o.value); if(!opt) return {ok:false}; s.value=opt.value; s.dispatchEvent(new Event("input",{bubbles:true})); s.dispatchEvent(new Event("change",{bubbles:true})); return {ok:true, label:opt.textContent.trim().slice(0,120)}; })()');
    await sleep(2500);
    aiSource = await readAi().catch(() => null);
    aiSourceShot = await shot('31-ai-knowledge-source.png');
    record({
      id: 'AI-41',
      name: 'AI 知识库 · 选择数据中心来源',
      group: 'ai',
      severity: 'P1',
      url: BASE + '/workbench/ai/knowledge',
      screenshot: aiSourceShot,
      repro: ['AI 中心 → 知识库', '在“数据中心来源”选择首个来源'],
      expected: '已选来源提示出现，无读取失败',
      actual: 'pick=' + (pick.ok ? pick.label : JSON.stringify(pick).slice(0, 160)) + '; selection=' + (aiSource && aiSource.sourceSelection) + '; error=' + (aiSource && aiSource.sourceError),
      assertions: [
        assert(!!pick.ok, '选择来源', pick.ok ? pick.label : JSON.stringify(pick).slice(0, 160)),
        assert(!!(aiSource && (aiSource.sourceSelection || aiSource.sourceValue)), '已选来源状态可见', aiSource && (aiSource.sourceSelection || aiSource.sourceValue)),
        assert(!(aiSource && aiSource.sourceError), '无来源读取失败', aiSource && aiSource.sourceError),
        assert(!(aiSource && aiSource.alerts.length), '无错误 alert', aiSource && aiSource.alerts.join(' | '))
      ],
      detail: aiSource ? aiSource.sourceFirst8.map((o) => o.t).join(' | ') : ''
    });
    pushState({ id: 'ai-knowledge-source', label: 'AI 知识库 · 已选来源', group: 'ai', url: BASE + '/workbench/ai/knowledge', screenshot: aiSourceShot, notes: aiSource && aiSource.sourceSelection });
  } else {
    record({ id: 'AI-41', name: 'AI 知识库 · 选择数据中心来源', group: 'ai', severity: 'P1', state: 'blocked', classification: 'environment', url: BASE + '/workbench/ai/knowledge', expected: '有可选来源', actual: 'no real source option (options=' + (ai && ai.sourceOptions) + ')', assertions: [], detail: ai ? JSON.stringify(ai.sourceFirst8) : '' });
  }

  // -------------------------------------------------------------------------
  // Application center
  // -------------------------------------------------------------------------
  const appT0 = Date.now();
  await navigate(BASE + '/workbench/application');
  const appReady = await waitReady({ marker: 'appMain', expectMain: 'APP', timeout: 60000, minBody: 300 });
  await sleep(1500);
  const app = await readApp();
  const appMs = Date.now() - appT0;
  const appShot = await shot('40-application-center.png');
  timings.application = appMs;
  record({
    id: 'APP-50',
    name: '应用中心深链落点',
    group: 'app',
    severity: 'P0',
    url: BASE + '/workbench/application',
    screenshot: appShot,
    repro: ['导航到 ' + BASE + '/workbench/application'],
    expected: '应用中心 main=APP，提案/编排视图渲染',
    actual: 'ms=' + appMs + '; h1=' + app.h1 + '; tabs=' + app.tabs.join('|') + '; proposals=' + app.proposals,
    assertions: [
      assert(!appReady.timedOut && !!app.main, 'APP main 渲染', appReady.timedOut ? 'timeout' : 'ok'),
      assert(app.h1.includes('提案'), '标题含“提案”', app.h1),
      assert(app.tabs.some((t) => t.includes('业务提案')), '业务提案视图入口', app.tabs.join('|')),
      assert(!app.busy, '无残留加载', app.busy),
      assert(!app.listError, '提案列表读取无错误', app.listError)
    ],
    detail: app.bodyStart.slice(0, 300)
  });
  pushState({ id: 'application', label: '应用中心', group: 'app', url: BASE + '/workbench/application', finalUrl: app.url, ms: appMs, screenshot: appShot, h1: app.h1, alerts: app.alerts, notes: 'proposals=' + app.proposals });

  const badCodes = app.codes.filter((c) => c === 'APP_CAPABILITY_NOT_FOUND' || c === 'INVALID_SEMANTIC_SCOPE');
  record({
    id: 'APP-51',
    name: '应用中心业务能力读取（已知 P1 回归）',
    group: 'app',
    severity: 'P1',
    url: BASE + '/workbench/application',
    screenshot: appShot,
    repro: ['应用中心', '读取动作能力/提案列表'],
    expected: '无 APP_CAPABILITY_NOT_FOUND / INVALID_SEMANTIC_SCOPE',
    actual: badCodes.length ? badCodes.join(',') + ' | ' + app.capabilities.map((c) => c.code + ':' + c.text.slice(0, 80)).join(' || ') : 'no known error code in visible text',
    assertions: [
      assert(badCodes.length === 0, '无 APP_CAPABILITY_NOT_FOUND / INVALID_SEMANTIC_SCOPE', badCodes.join(',') || '无')
    ],
    detail: app.capabilities.length ? JSON.stringify(app.capabilities).slice(0, 500) : 'capability notices: none'
  });

  // -------------------------------------------------------------------------
  // Shared settings
  // -------------------------------------------------------------------------
  const shT0 = Date.now();
  await navigate(BASE + '/workbench/shared');
  const shReady = await waitReady({ marker: 'sharedMain', expectMain: 'SHARED', timeout: 60000, minBody: 300 });
  await sleep(1200);
  const shared = await readShared();
  const shMs = Date.now() - shT0;
  const shShot = await shot('41-shared.png');
  timings.shared = shMs;
  record({
    id: 'SHARED-60',
    name: '共享配置深链落点与主题',
    group: 'shared',
    severity: 'P0',
    url: BASE + '/workbench/shared',
    screenshot: shShot,
    repro: ['导航到 ' + BASE + '/workbench/shared'],
    expected: 'SHARED main、侧栏主题、标题渲染',
    actual: 'ms=' + shMs + '; h1=' + shared.h1 + '; sidebar=' + shared.sidebar.length + '; active=' + shared.active.join('|'),
    assertions: [
      assert(!shReady.timedOut && shared.main, 'SHARED main 渲染', shReady.timedOut ? 'timeout' : 'ok'),
      assert(shared.sidebar.length >= 6, '侧栏主题 ≥6', shared.sidebar.length),
      assert(!!shared.h1, '标题可见', shared.h1),
      assert(!shared.loading, '无“正在读取共享配置…”残留', shared.loading),
      assert(!shared.alerts.length, '无错误 alert', shared.alerts.join(' | '))
    ],
    detail: shared.sidebar.join(' | ')
  });
  pushState({ id: 'shared', label: '共享配置', group: 'shared', url: BASE + '/workbench/shared', finalUrl: shared.url, ms: shMs, screenshot: shShot, h1: shared.h1, alerts: shared.alerts, notes: shared.sidebar.join(',') });

  // dsh feature flags panel + running version
  const clickDsh = await clickByText('nav.moo-shared-sidebar button', 'dsh 功能开关');
  const dshWait = await waitUntil(async () => {
    const s = await readShared().catch(() => null);
    if (!s) return null;
    const panel = s.dshPanel || '';
    if (/正在读取 dsh 版本/.test(panel)) return null;
    if ((s.statuses || []).some((t) => t.includes('正在读取 dsh 版本'))) return null;
    if (s.versionText || /v\d+\.\d+\.\d+/.test(panel)) return s;
    return null;
  }, { timeout: 20000 });
  await sleep(500);
  const sharedDsh = dshWait.value || await readShared().catch(() => null);
  const dshShot = await shot('42-shared-dsh.png');
  record({
    id: 'SHARED-61',
    name: '共享配置 · dsh 功能开关/运行版本',
    group: 'shared',
    severity: 'P1',
    url: BASE + '/workbench/shared',
    screenshot: dshShot,
    repro: ['共享配置', '点击“dsh 功能开关”'],
    expected: '功能开关面板打开，显示 DSH 运行版本',
    actual: 'click=' + (clickDsh.ok ? clickDsh.clicked : JSON.stringify(clickDsh).slice(0, 160)) + '; version=' + (sharedDsh && sharedDsh.versionText) + '; panel=' + (sharedDsh && sharedDsh.dshPanel).slice(0, 160),
    assertions: [
      assert(!!clickDsh.ok, '点击“dsh 功能开关”', clickDsh.ok ? clickDsh.clicked : JSON.stringify(clickDsh).slice(0, 160)),
      assert(!!(sharedDsh && (sharedDsh.dshPanel || sharedDsh.versionText)), 'dsh 面板/版本可见', sharedDsh && (sharedDsh.dshPanel || sharedDsh.versionText)),
      assert(!!(sharedDsh && (sharedDsh.versionText || /v\d+\.\d+\.\d+/.test(sharedDsh.dshPanel))), '包含运行版本号', sharedDsh && (sharedDsh.versionText || sharedDsh.dshPanel)),
      assert(!(sharedDsh && sharedDsh.alerts.length), '无错误 alert', sharedDsh && sharedDsh.alerts.join(' | '))
    ],
    detail: sharedDsh ? 'h1=' + sharedDsh.h1 + '; statuses=' + sharedDsh.statuses.join(' | ') : ''
  });
  pushState({ id: 'shared-dsh', label: '共享配置 · dsh 功能开关', group: 'shared', url: BASE + '/workbench/shared', screenshot: dshShot, h1: sharedDsh && sharedDsh.h1, alerts: sharedDsh && sharedDsh.alerts, notes: sharedDsh && (sharedDsh.versionText || sharedDsh.dshPanel.slice(0, 200)) });

  // -------------------------------------------------------------------------
  // Console / network aggregation
  // -------------------------------------------------------------------------
  const noise = (u) => /favicon\.ico|chrome-extension:\/\/|\.map(\?|$)|manifest\.webmanifest|\.well-known|remoteConnection\/loginUrl/.test(u);
  const consoleNoise = (e) => isNoiseConsole(e);
  const productConsole = consoleErrors.filter((e) => !consoleNoise(e));
  const productHttp = httpErrors.filter((e) => !noise(e.url));
  const serverErrors = productHttp.filter((e) => e.status >= 500);
  const apiErrors = productHttp.filter((e) => e.status >= 400 && /\/api\/|data-api|knowledge-api|semantic-api|metaontoos-platform/.test(e.url));
  record({
    id: 'LOG-70',
    name: '浏览器日志与网络错误',
    group: 'logs',
    severity: 'P2',
    url: BASE + '/workbench',
    assertions: [
      assert(productConsole.length === 0, 'console.error 为 0（不含 manifest/登录探测噪声）', productConsole.length + (productConsole.length ? ': ' + productConsole.map((e) => e.text).join(' | ').slice(0, 400) : '')),
      assert(pageErrors.length === 0, 'pageerror 为 0', pageErrors.length + (pageErrors.length ? ': ' + pageErrors.map((e) => e.text).join(' | ').slice(0, 400) : '')),
      assert(serverErrors.length === 0, '无 5xx 响应', serverErrors.map((e) => e.status + ' ' + e.url).join(' | ')),
      assert(apiErrors.length === 0, '业务 API 无 4xx', apiErrors.map((e) => e.status + ' ' + e.url).join(' | ')),
      assert(networkFailures.length === 0, '无失败请求', networkFailures.map((e) => e.error + ' ' + e.type).join(' | '))
    ],
    detail: 'responses=' + responses.length + '; httpErrors=' + httpErrors.length + '; noise=' + (httpErrors.length - productHttp.length) + '; consoleNoise=' + (consoleErrors.length - productConsole.length)
  });

  // URL normalization observation
  const normalizedLinks = deepLinks.filter((d) => d.normalized);
  const findings = [];
  for (const c of checks) {
    if (c.state === 'pass') continue;
    const failedAssertions = c.assertions.filter((a) => !a.ok);
    findings.push({
      id: 'F-' + c.id,
      check: c.id,
      severity: c.severity,
      status: c.state === 'blocked' ? 'blocked' : 'open',
      classification: c.classification,
      title: c.name,
      url: c.url,
      repro: c.repro,
      expected: c.expected,
      actual: c.actual,
      screenshot: c.screenshot,
      assertions: failedAssertions.map((a) => a.label + ' => ' + a.actual)
    });
  }
  if (normalizedLinks.length) {
    findings.push({
      id: 'F-NAV-16',
      check: null,
      severity: 'P3',
      status: 'observation',
      classification: 'product',
      title: '五中心深链 URL 被工作台 shell 归一化回 /workbench',
      url: BASE + '/workbench/ontology',
      repro: ['直接导航到 /workbench/ontology、/workbench/data 等深链', '等待页面可交互后读取地址栏'],
      expected: '地址栏保留深链 path（刷新/分享可回到同一中心）',
      actual: normalizedLinks.map((d) => d.id + ': ' + d.requested + ' -> ' + d.finalPath).join(' | '),
      screenshot: deepLinks.find((d) => d.normalized) && deepLinks.find((d) => d.normalized).screenshot
    });
  }
  if (!deepLinks.length) {
    // defensive; no-op
  }
  const uiHeadVisible = !!(coldHome && (coldHome.bodyStart + coldHome.title).includes(headShort));
  if (!uiHeadVisible) {
    findings.push({
      id: 'F-VER-80',
      check: null,
      severity: 'P3',
      status: 'observation',
      classification: 'product',
      title: 'UI 未展示平台 git revision（沿用 round11 U11-82）',
      url: BASE + '/workbench',
      repro: ['打开任意中心', '在页面文本中检索当前 HEAD 短 SHA'],
      expected: '页脚/共享配置显示当前运行 revision',
      actual: '页面文本未包含 ' + headShort + '；从 instance.json 读到 revision ' + (instance && instance.revision),
      screenshot: shShot
    });
  }

  const failMajor = checks.some((c) => c.state === 'fail' && (c.severity === 'P0' || c.severity === 'P1'));
  const blockMajor = checks.some((c) => c.state === 'blocked' && (c.severity === 'P0' || c.severity === 'P1'));
  const counts = {
    total: checks.length,
    pass: checks.filter((c) => c.state === 'pass').length,
    fail: checks.filter((c) => c.state === 'fail').length,
    blocked: checks.filter((c) => c.state === 'blocked').length
  };
  const severityCounts = {};
  for (const f of findings) { if (f.status !== 'observation') severityCounts[f.severity] = (severityCounts[f.severity] || 0) + 1; }
  let instanceAtEnd = null;
  try { instanceAtEnd = JSON.parse(fs.readFileSync(instancePath, 'utf8')); } catch { /* ignore */ }

  const out = {
    round: 'round12',
    generatedAt,
    head: headShort,
    headFull,
    instanceRevision: instance && instance.revision,
    instanceStartedAt: instance && instance.startedAt,
    instanceRevisionAtFinish: instanceAtEnd && instanceAtEnd.revision,
    instanceStartedAtFinish: instanceAtEnd && instanceAtEnd.startedAt,
    restartedDuringRun: !!(instance && instanceAtEnd && instance.startedAt !== instanceAtEnd.startedAt),
    base: BASE,
    devLogin: DEV_LOGIN,
    browser: chromePath,
    viewport: VIEWPORT,
    durationMs: Date.now() - coldT0,
    summary: {
      status: failMajor ? 'fail' : blockMajor ? 'blocked' : 'pass',
      checks: counts,
      severityCounts,
      p0: checks.filter((c) => c.severity === 'P0' && c.state !== 'pass').length,
      p1: checks.filter((c) => c.severity === 'P1' && c.state !== 'pass').length,
      highestPriority: findings.filter((f) => f.status !== 'observation' && (f.severity === 'P0' || f.severity === 'P1')).map((f) => f.severity + ' ' + f.title)[0] || '无 P0/P1 问题',
      coldInteractiveMs: coldMs,
      hotDevLoginMs: hotMs,
      directWorkbenchMs: directMs,
      normalizedDeepLinks: normalizedLinks.map((d) => d.id + ':' + d.finalPath)
    },
    environment: {
      rootStatus,
      devLoginStatus,
      devLoginLocation,
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
      httpErrors: httpErrors.length,
      networkFailures: networkFailures.length,
      coldDocRequests: docRequests,
      coldDocResponses: coldDoc
    },
    timings,
    checks,
    findings,
    states,
    deepLinks,
    measurements: {
      clearanceInitial: clear1,
      clearancePage2: timings.clearancePage2 || null,
      clearanceBack: timings.clearanceBack || null
    },
    coldTrace,
    consoleErrors,
    pageErrors,
    httpErrors,
    networkFailures,
    screenshots: unique(screenshots)
  };

  fs.writeFileSync(JSON_PATH, JSON.stringify(out, null, 2));

  // markdown
  const md = [];
  md.push('# Round 12 · 本地 3103 UI 复测（agent-ui12）');
  md.push('');
  md.push('- 时间：' + generatedAt);
  md.push('- HEAD：`' + headShort + '`；运行 revision：`' + (instance && instance.revision) + '`；实例启动：' + (instance && instance.startedAt));
  md.push('- 入口：' + BASE + '；浏览器：' + path.basename(chromePath) + ' headless，viewport ' + VIEWPORT.width + 'x' + VIEWPORT.height);
  md.push('- 结论：**' + out.summary.status.toUpperCase() + '**（检查 ' + counts.total + '：pass ' + counts.pass + ' / fail ' + counts.fail + ' / blocked ' + counts.blocked + '）');
  md.push('- 最高优先级：' + out.summary.highestPriority);
  md.push('');
  md.push('## 关键耗时');
  md.push('');
  md.push('| 路径 | 可交互耗时 |');
  md.push('| --- | --- |');
  md.push('| 冷浏览器 dev-login → HOME | ' + coldMs + ' ms（HOME 首现 ' + coldFirstHome + ' ms） |');
  md.push('| 热 dev-login → HOME | ' + hotMs + ' ms |');
  md.push('| 直接 /workbench → HOME | ' + directMs + ' ms |');
  for (const [id, ms] of Object.entries(timings)) {
    if (id.startsWith('center_')) md.push('| 深链 ' + id.replace('center_', '') + ' | ' + ms + ' ms |');
  }
  md.push('| 应用中心深链 | ' + appMs + ' ms |');
  md.push('| 共享配置深链 | ' + shMs + ' ms |');
  md.push('');
  md.push('## 检查结果');
  md.push('');
  md.push('| id | 级别 | 结果 | 说明 |');
  md.push('| --- | --- | --- | --- |');
  for (const c of checks) {
    const failed = c.assertions.filter((a) => !a.ok).map((a) => a.label + '=' + a.actual).join('; ');
    md.push('| ' + c.id + ' | ' + c.severity + ' | ' + (c.state === 'pass' ? 'PASS' : c.state === 'fail' ? 'FAIL' : 'BLOCKED') + ' | ' + (failed || c.name).replace(/\|/g, '\\|').slice(0, 240) + ' |');
  }
  md.push('');
  md.push('## Findings');
  md.push('');
  if (!findings.length) md.push('无失败项。');
  for (const f of findings) {
    md.push('### ' + f.id + ' · ' + f.severity + ' · ' + f.title + '（' + f.status + '）');
    md.push('');
    md.push('- 分类：' + f.classification);
    md.push('- URL：' + f.url);
    md.push('- 复现：' + (f.repro && f.repro.length ? f.repro.join(' → ') : '—'));
    md.push('- 期望：' + f.expected);
    md.push('- 实际：' + f.actual);
    if (f.assertions && f.assertions.length) md.push('- 断言：' + f.assertions.join('；'));
    if (f.screenshot) md.push('- 截图：[' + f.screenshot + '](' + f.screenshot + ')');
    md.push('');
  }
  md.push('## 页面状态与截图');
  md.push('');
  md.push('| 状态 | URL | 耗时 | main / h1 | 截图 |');
  md.push('| --- | --- | --- | --- | --- |');
  for (const s of states) {
    md.push('| ' + s.id + ' | ' + (s.finalUrl || s.url) + ' | ' + (s.ms === undefined ? '—' : s.ms + ' ms') + ' | ' + ((s.main || '') + ' / ' + (s.h1 || '')).replace(/\|/g, '\\|').slice(0, 100) + ' | ' + (s.screenshot ? '[' + s.screenshot.split('/').pop() + '](' + s.screenshot + ')' : '—') + ' |');
  }
  md.push('');
  md.push('## 数据目录 clearance 原始值');
  md.push('');
  md.push('```json');
  md.push(JSON.stringify(out.measurements, null, 2));
  md.push('```');
  md.push('');
  md.push('## 冷启动轨迹（关键节点）');
  md.push('');
  md.push('```json');
  md.push(JSON.stringify(coldTrace.filter((x) => x.event !== 'state').slice(0, 30), null, 2));
  md.push('```');
  md.push('');
  md.push('## 浏览器日志');
  md.push('');
  md.push('- console.error：' + consoleErrors.length + '；pageerror：' + pageErrors.length + '；HTTP ≥400：' + httpErrors.length + '；失败请求：' + networkFailures.length);
  if (consoleErrors.length) md.push('- console.error 摘要：' + consoleErrors.map((e) => e.text).join(' | ').slice(0, 1500));
  if (pageErrors.length) md.push('- pageerror 摘要：' + pageErrors.map((e) => e.text).join(' | ').slice(0, 1500));
  if (httpErrors.length) md.push('- HTTP ≥400 摘要：' + httpErrors.map((e) => e.status + ' ' + e.url).join(' | ').slice(0, 2000));
  if (networkFailures.length) md.push('- 失败请求摘要：' + networkFailures.map((e) => e.error + ' ' + e.type).join(' | ').slice(0, 1200));
  md.push('');
  md.push('> 本文件由 `agent-ui12.mjs` 生成；浏览器为全新临时 profile（无旧会话），截图均为本轮生成。未重启实例、未改源码、未 commit。');
  fs.writeFileSync(MD_PATH, md.join('\n') + '\n');

  log('summary', JSON.stringify(out.summary));
  log('output', JSON_PATH, MD_PATH);
  return out;
}

let result = null;
try {
  result = await main();
} catch (e) {
  console.error('[ui12] FATAL', e && e.stack ? e.stack : e);
  try {
    fs.writeFileSync(JSON_PATH, JSON.stringify({ round: 'round12', generatedAt: new Date().toISOString(), error: String(e && e.message || e), checks: [], findings: [], states: [], screenshots }, null, 2));
  } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  try { if (cdp) cdp.ws.close(); } catch { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch { /* ignore */ }
  await sleep(500);
  try {
    const dir = chrome && chrome.spawnargs ? chrome.spawnargs.find((a) => a.startsWith('--user-data-dir=')) : null;
    if (dir) fs.rmSync(dir.slice('--user-data-dir='.length), { recursive: true, force: true });
  } catch { /* ignore */ }
}
if (process.exitCode) process.exit(process.exitCode);
