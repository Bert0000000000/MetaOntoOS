#!/usr/bin/env node
// MetaOntoOS · 本体全生命周期真实浏览器端到端回归（正式入口：工作台 → 本体中心 → 本体工作室 .ols）
//
// 设计约束
// - 只在本地固定实例（loopback）上运行；创建独立本体容器 `ontology-e2e-<ts>`，绝不改动设备运营等种子本体。
// - 运行前用 Neo4j 直接为本体子图拍快照（备份 JSON 落盘）；无论通过或失败，finally 里按快照精确回滚
//   （删除本次新增节点/关系、还原被改动的基线节点、清理幂等操作标记）并做摘要级相等校验。
// - 任何断言失败都会记录在 report.json 的 checks 里并以非 0 退出；UI 断言全部走真实浏览器（Playwright/Chromium）。
// - 会话参数：METAONTOOS_E2E_BASE_URL / METAONTOOS_E2E_BACKEND_CONFIG（默认本机开发配置）/
//   METAONTOOS_E2E_OUTPUT（报告与截图目录）/ METAONTOOS_E2E_KEEP=true（仅调试：不回滚）/ --restore-backup=<file>。
//
// 用法：
//   node integrations/dsh-workbench/scripts/test-ontology-full-lifecycle-browser.mjs
//   node integrations/dsh-workbench/scripts/test-ontology-full-lifecycle-browser.mjs --restore-backup=verification/ontology-full-lifecycle/latest/baseline-graph.json

import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const KERNEL_API = '/metaontoos-platform/ontology-kernel-api';
const args = process.argv.slice(2);
const configPath = process.env.METAONTOOS_E2E_BACKEND_CONFIG || process.env.METAONTOOS_API_CONFIG || 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const baseUrl = (process.env.METAONTOOS_E2E_BASE_URL || config.webOrigin || 'http://127.0.0.1:3103').replace(/\/+$/, '');
const outDir = resolve(process.env.METAONTOOS_E2E_OUTPUT || join(repoRoot, 'verification/ontology-full-lifecycle/latest'));

// ───────────────────────────────────────────── Neo4j 子图快照/回滚（与 verification 阶段验证过的算法一致） ─────────────────────────────────────────────
function kernelScope() {
  const k = config.ontologyKernel;
  return { k, ns: k.namespace, ws: config.workspaceId };
}
function makeNeo4j(k) {
  const authorization = `Basic ${Buffer.from(`${k.username}:${k.password}`).toString('base64')}`;
  return async function neo4j(statement, parameters = {}) {
    const r = await fetch(`${k.origin}/db/neo4j/tx/commit`, { method: 'POST', headers: { authorization, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ statements: [{ statement, parameters }] }) });
    const p = await r.json();
    if (!r.ok || p.errors?.length) throw new Error('neo4j: ' + JSON.stringify(p.errors || p).slice(0, 800));
    return p.results[0].data.map(d => d.row);
  };
}
const stable = (value) => {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  return JSON.stringify(value);
};
const propsDigest = (props) => stable(props);
async function ownNodes(neo4j, { ns, ws }, id) {
  const rows = await neo4j(`MATCH (n) WHERE n.namespace=$ns AND n.workspaceId=$ws AND (n.modelId=$id OR (n.key IS NOT NULL AND n.key CONTAINS $needle)) RETURN n.key AS key, labels(n) AS labels, properties(n) AS props`, { ns, ws, id, needle: id });
  const out = [];
  for (const [key, labels, props] of rows) {
    let belongs = props.modelId === id;
    if (!belongs && typeof key === 'string') {
      try { const arr = JSON.parse(key); belongs = Array.isArray(arr) && arr[0] === ns && arr[1] === ws && arr[3] === id && arr[2] !== 'operation'; } catch { belongs = false; }
    }
    if (belongs) out.push({ key, labels: [...labels].sort(), props });
  }
  return out;
}
async function snapshotOntologyGraph(neo4j, scope, id) {
  const { ns, ws } = scope;
  const nodes = await ownNodes(neo4j, scope, id);
  const keys = nodes.map(n => n.key);
  const rels = keys.length ? await neo4j(`MATCH (a)-[r]->(b) WHERE a.key IN $keys AND b.key IN $keys RETURN a.key AS from, type(r) AS type, b.key AS to, properties(r) AS props`, { keys }) : [];
  const operations = await neo4j(`MATCH (o:OntoKernelOperation {namespace:$ns, workspaceId:$ws}) RETURN o.key AS key`, { ns, ws });
  const workspaceCounts = await neo4j(`MATCH (n) WHERE n.namespace=$ns AND n.workspaceId=$ws RETURN count(n) AS total`, { ns, ws });
  return {
    ontologyId: id, namespace: ns, workspaceId: ws, capturedAt: new Date().toISOString(),
    nodes: nodes.sort((a, b) => String(a.key).localeCompare(String(b.key))),
    relationships: rels.map(([from, type, to, props]) => ({ from, type, to, props })).sort((a, b) => (a.from + a.type + a.to).localeCompare(b.from + b.type + b.to)),
    operationKeys: operations.map(r => r[0]).sort(),
    workspaceNodeCount: Number(workspaceCounts[0]?.[0] ?? 0),
  };
}
function graphSignature(graph) {
  return {
    nodeCount: graph.nodes.length,
    relCount: graph.relationships.length,
    nodesDigest: stable(graph.nodes.map(n => [n.key, n.labels, propsDigest(n.props)])),
    relsDigest: stable(graph.relationships.map(r => [r.from, r.type, r.to, propsDigest(r.props)])),
  };
}
async function restoreOntologyGraph(neo4j, scope, backup, log = () => {}) {
  const { ns, ws } = scope;
  const id = backup.ontologyId;
  const current = await snapshotOntologyGraph(neo4j, scope, id);
  const backupKeys = new Set(backup.nodes.map(n => n.key));
  const currentKeys = new Set(current.nodes.map(n => n.key));
  const extraKeys = current.nodes.filter(n => !backupKeys.has(n.key)).map(n => n.key);
  for (let i = 0; i < extraKeys.length; i += 50) {
    await neo4j(`UNWIND $keys AS k MATCH (n {key:k}) DETACH DELETE n`, { keys: extraKeys.slice(i, i + 50) });
  }
  log(`restore[${id}]: removed ${extraKeys.length} test-created nodes`);
  const changed = backup.nodes.filter(n => { const cur = current.nodes.find(c => c.key === n.key); return !cur || propsDigest(cur.props) !== propsDigest(n.props); });
  for (const node of changed) {
    const exists = currentKeys.has(node.key);
    if (exists) {
      await neo4j(`MATCH (n {key:$key}) SET n = $props`, { key: node.key, props: node.props });
    } else {
      if (!node.labels.every(l => /^[A-Za-z][A-Za-z0-9_]*$/.test(l))) throw new Error('unexpected label');
      await neo4j(`CREATE (n:${node.labels.join(':')}) SET n = $props`, { props: node.props });
    }
  }
  log(`restore[${id}]: reset ${changed.length} baseline nodes`);
  const afterNodes = await snapshotOntologyGraph(neo4j, scope, id);
  const relKey = (r) => `${r.from}\u0000${r.type}\u0000${r.to}`;
  const backupRels = new Map(backup.relationships.map(r => [relKey(r), r]));
  const currentRels = new Map(afterNodes.relationships.map(r => [relKey(r), r]));
  for (const [rk, r] of currentRels) {
    if (!backupRels.has(rk)) await neo4j(`MATCH (a {key:$from})-[r:${r.type}]->(b {key:$to}) DELETE r`, { from: r.from, to: r.to });
  }
  for (const [rk, r] of backupRels) {
    const cur = currentRels.get(rk);
    if (!cur) await neo4j(`MATCH (a {key:$from}), (b {key:$to}) CREATE (a)-[r:${r.type}]->(b) SET r = $props`, { from: r.from, to: r.to, props: r.props });
    else if (propsDigest(cur.props) !== propsDigest(r.props)) await neo4j(`MATCH (a {key:$from})-[r:${r.type}]->(b {key:$to}) SET r = $props`, { from: r.from, to: r.to, props: r.props });
  }
  const backupOps = new Set(backup.operationKeys);
  const extraOps = afterNodes.operationKeys.filter(k => !backupOps.has(k));
  for (let i = 0; i < extraOps.length; i += 200) await neo4j(`UNWIND $keys AS k MATCH (o:OntoKernelOperation {key:k}) DETACH DELETE o`, { keys: extraOps.slice(i, i + 200) });
  log(`restore[${id}]: removed ${extraOps.length} test operation markers`);
  const final = await snapshotOntologyGraph(neo4j, scope, id);
  const want = graphSignature(backup), got = graphSignature(final);
  const extraOpsLeft = final.operationKeys.filter(k => !backupOps.has(k));
  const problems = [];
  if (want.nodeCount !== got.nodeCount) problems.push(`nodeCount ${got.nodeCount} != ${want.nodeCount}`);
  if (want.relCount !== got.relCount) problems.push(`relCount ${got.relCount} != ${want.relCount}`);
  if (want.nodesDigest !== got.nodesDigest) problems.push('node properties differ');
  if (want.relsDigest !== got.relsDigest) problems.push('relationship properties differ');
  if (extraOpsLeft.length) problems.push(`${extraOpsLeft.length} extra operation markers remain`);
  if (problems.length) throw new Error(`graph restore verification failed for ${id}: ${problems.join('; ')}`);
  log(`restore[${id}]: verified ${got.nodeCount} nodes / ${got.relCount} relationships identical to baseline (${want.nodesDigest.slice(0, 16)}…)`);
  return { nodes: got.nodeCount, rels: got.relCount, removedNodes: extraKeys.length, removedOperations: extraOps.length, baselineWorkspaceNodeCount: backup.workspaceNodeCount, finalWorkspaceNodeCount: final.workspaceNodeCount };
}

// ───────────────────────────────────────────── 仅回滚模式 ─────────────────────────────────────────────
const restoreArg = args.find(a => a.startsWith('--restore-backup='));
if (restoreArg) {
  const file = resolve(restoreArg.slice('--restore-backup='.length));
  const backup = JSON.parse(readFileSync(file, 'utf8'));
  const { k, ns, ws } = kernelScope();
  const neo4j = makeNeo4j(k);
  const res = await restoreOntologyGraph(neo4j, { ns, ws }, backup, (m) => console.log(m));
  console.log(JSON.stringify({ restoredFrom: file, ...res }, null, 2));
  process.exit(0);
}

// ───────────────────────────────────────────── 基础工具 ─────────────────────────────────────────────
for (const bad of ['dev:restart', 'dev:stop', 'production']) { if (args.includes('--' + bad)) throw new Error('unsupported flag'); }
const url = new URL(baseUrl);
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname)) throw new Error(`Refusing to run against non-loopback base URL ${baseUrl}: this E2E writes and rolls back the kernel on the local fixed instance only.`);
if (!config.auth?.devLogin?.email || !config.auth?.devLogin?.password) throw new Error('backend-config.json is missing auth.devLogin credentials required for the isolated browser login.');
mkdirSync(outDir, { recursive: true });
const logFile = join(outDir, 'run.log');
writeFileSync(logFile, '');
function log(message) { const line = String(message); console.log(line); appendFileSync(logFile, line + '\n'); }

function loadPlaywright() {
  const candidates = [process.env.METAONTOOS_PLAYWRIGHT_PACKAGE, join(repoRoot, '.github/ci/package.json'), join(repoRoot, 'integrations/dsh-workbench/package.json')].filter(Boolean);
  for (const candidate of candidates) {
    try { const req = createRequire(candidate); return req('playwright'); } catch { /* try next */ }
  }
  return createRequire(import.meta.url)('playwright');
}
const { chromium } = loadPlaywright();

const runTag = Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
const S = {
  ontologyId: `ontology-e2e-${runTag}`,
  name: 'E2E 全生命周期回归本体',
  domain: '平台与示例',
  description: '端到端自动回归：覆盖目录、对象、属性、接口、关系、动作、版本、发布与回读。',
};
const report = {
  startedAt: new Date().toISOString(), baseUrl, runtime: { runningRevision: null, startedAt: null, builtAt: null }, ontologyId: S.ontologyId,
  checks: [], evidence: {}, cleanup: null, pageErrors: [], consoleErrors: [], commands: [], warnings: [], artifactsDir: outDir,
};
try { Object.assign(report.runtime, JSON.parse(readFileSync(join(repoRoot, 'integrations/dsh-workbench/.local/development/instance.json'), 'utf8'))); } catch { /* optional */ }

const { k: neo4jCfg, ns: namespace, ws: workspaceId } = kernelScope();
const scope = { ns: namespace, ws: workspaceId };
const neo4j = makeNeo4j(neo4jCfg);
const baseline = await snapshotOntologyGraph(neo4j, scope, S.ontologyId);
if (baseline.nodes.length > 0) throw new Error(`Test ontology id ${S.ontologyId} already exists in the kernel graph (${baseline.nodes.length} nodes); refusing to run.`);
const backupFile = join(outDir, 'baseline-graph.json');
writeFileSync(backupFile, JSON.stringify(baseline, null, 2));
report.backupFile = backupFile;
log(`[setup] run tag=${runTag} ontologyId=${S.ontologyId} baseUrl=${baseUrl}`);
log(`[setup] baseline ontology subgraph nodes=${baseline.nodes.length} workspaceNodes=${baseline.workspaceNodeCount} operations=${baseline.operationKeys.length} → ${backupFile}`);

// ───────────────────────────────────────────── 断言与等待 ─────────────────────────────────────────────
const normVersion = (v) => String(v ?? '').replace(/^v(?=\d)/, '');
const versionLabel = (v) => `v${normVersion(v)}`;
function expect(cond, message) { if (!cond) throw new Error(message); }
function expectEq(actual, expected, message) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`); }
function expectIncludes(haystack, needle, message) { if (!String(haystack).includes(needle)) throw new Error(`${message}: 期望包含 ${JSON.stringify(needle)}，实际 ${JSON.stringify(String(haystack).slice(0, 600))}`); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function waitUntil(fn, { timeout = 20000, interval = 120, label = '条件', describe = null } = {}) {
  const start = Date.now(); let last;
  while (Date.now() - start < timeout) {
    try { last = await fn(); if (last) return last; } catch (e) { last = 'err:' + (e?.message || e); }
    await sleep(interval);
  }
  let extra = ''; if (describe) { try { extra = '；现场: ' + JSON.stringify(await describe()); } catch { /* ignore */ } }
  throw new Error(`等待超时(${timeout}ms): ${label}（last=${typeof last === 'string' ? last : JSON.stringify(last)}）${extra}`);
}
function slim(value) {
  try { return JSON.parse(JSON.stringify(value, (key, v) => (key === 'definition' ? '[definition omitted]' : v))); } catch { return String(value).slice(0, 500); }
}

let browser = null, context = null, page = null;
let ols, dialog;
const shot = async (name) => { try { if (page && !page.isClosed()) await page.screenshot({ path: join(outDir, `${name}.png`) }); } catch { /* screenshot is best-effort */ } };
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();

const commandsLog = [];
// ── 内核请求统计（E2E 证据）───────────────────────────────────────────────────────────────
// backend/src/app.ts 对 /api/ontology/kernel/* 与 /api/data/semantic/* 共用「每会话 60s 内 120 次」
// 的限流（429 RATE_LIMITED + Retry-After）。这里记录浏览器发出的全部内核请求（studio 自身 + 脚本
// 通过 page.evaluate 发出的直连请求），用于报告实际配额占用；不改后端限流。
const requestStats = { total: 0, byMethod: {}, bySurface: {}, statuses: {}, rateLimited429: 0, events429: [], timeline: [] };
// 限流闸门：开发运行时对「每会话 60s 内 120 次」配额耗尽后返回 429 + Retry-After；配额窗口未重置前，
// 继续点击“恢复读回/重试/发布”只会得到新的 429。这里跟踪最近一次 Retry-After 给出的解禁时刻，
// 让恢复动作等到窗口重置后再发出（模拟真实用户“稍后重试”），而不是在窗口内空转。
let rateLimitedUntil = 0;
function noteRateLimited(retryAfter) {
  const sec = Number(retryAfter);
  const waitMs = Number.isFinite(sec) && sec > 0 ? sec * 1000 : 60000;
  rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + waitMs + 500);
}
const rateGateMs = () => Math.max(0, rateLimitedUntil - Date.now());
const kernelPathOf = (url) => {
  try { const u = new URL(url); const i = u.pathname.indexOf(KERNEL_API); return i < 0 ? null : (u.pathname.slice(i + KERNEL_API.length) || '/'); } catch { return null; }
};
const kernelSurfaceOf = (method, p) => {
  if (p === '/commands') return 'POST /commands';
  if (p.startsWith('/models/active-overview')) return 'GET /models/active-overview';
  if (p.startsWith('/models/active')) return 'GET /models/active';
  if (p.startsWith('/operations/')) return 'GET /operations/:id';
  if (p === '/models') return 'GET /models?directory';
  if (p.startsWith('/models/') && p.includes('/versions/')) return p.includes('/check') ? 'POST /models/:id/versions/:version/check' : 'GET /models/:id/versions/:version';
  return method + ' ' + p;
};
function attachNetworkCapture(pg) {
  // 配额耗尽时同一会话下的 /workbench 文档与静态资源也会收到 429 JSON；凡 429 都刷新限流闸门。
  pg.on('response', (res) => { try { if (res.status() === 429) noteRateLimited(res.headers()['retry-after']); } catch { /* ignore */ } });
  pg.on('request', (req) => {
    const p = kernelPathOf(req.url()); if (p === null) return;
    requestStats.total += 1; requestStats.timeline.push(Date.now());
    const m = req.method(); requestStats.byMethod[m] = (requestStats.byMethod[m] || 0) + 1;
    const surface = kernelSurfaceOf(m, p); requestStats.bySurface[surface] = (requestStats.bySurface[surface] || 0) + 1;
  });
  pg.on('response', (res) => {
    try {
      const p = kernelPathOf(res.url()); if (p === null) return;
      const st = String(res.status()); requestStats.statuses[st] = (requestStats.statuses[st] || 0) + 1;
      if (res.status() === 429) {
        requestStats.rateLimited429 += 1;
        const ev = { at: new Date().toISOString(), surface: kernelSurfaceOf(res.request().method(), p), retryAfter: res.headers()['retry-after'] ?? null };
        if (requestStats.events429.length < 80) requestStats.events429.push(ev);
        if (report.warnings.length < 120) report.warnings.push({ type: 'browser-429', ...ev });
      }
    } catch { /* ignore */ }
  });
  pg.on('response', async (res) => {
    try {
      const req = res.request();
      if (req.method() !== 'POST' || !res.url().includes(KERNEL_API + '/commands')) return;
      let payload = null; try { payload = req.postDataJSON(); } catch { /* ignore */ }
      let body = null; try { body = await res.json(); } catch { /* ignore */ }
      commandsLog.push({ at: new Date().toISOString(), httpStatus: res.status(), operationId: payload?.operationId, kind: payload?.kind, expectedRevision: payload?.expectedRevision, request: payload, response: body });
      report.commands.push({ at: new Date().toISOString(), httpStatus: res.status(), operationId: payload?.operationId, kind: payload?.kind, expectedRevision: payload?.expectedRevision, response: slim(body) });
    } catch { /* ignore */ }
  });
}

// API via the logged-in browser page (same-origin fetch carries the real session cookie).
// 脚本直连只用于核对；studio 自身在保存/发布后要读回修订并刷新目录，二者共享同一 120 次/60s 限流窗口。
// 因此脚本直连做「最小间隔 + 滚动 60s 预算」节流；遇到 429 按 Retry-After 退避后重试（GET 无副作用，
// /commands 携带 operationId，同载荷重放由内核保证幂等），开发运行时短暂 503 也只对 GET 退避重试。
const apiPacing = {
  // 脚本直连与 studio 自身共用同一 120 次/60s 配额：默认只占 ~11 次/分钟（间隔 800ms、滚动预算 14），
  // 给 studio 保存/发布后的读回与目录/版本刷新留足余量，避免脚本自己把会话打进 429。
  minGapMs: Number(process.env.METAONTOOS_E2E_MIN_GAP_MS || 800),
  budgetPerMinute: Number(process.env.METAONTOOS_E2E_BUDGET_PER_MINUTE || 14),
  nextSlotAt: 0, recentCalls: [], directCalls: 0, retries429: 0, retryWaits: [],
};
async function paceDirectCall() {
  const now = Date.now();
  apiPacing.recentCalls = apiPacing.recentCalls.filter(t => now - t < 60000);
  let wait = Math.max(0, apiPacing.nextSlotAt - now);
  if (apiPacing.recentCalls.length >= apiPacing.budgetPerMinute) wait = Math.max(wait, apiPacing.recentCalls[0] + 60000 - now + 150);
  if (wait > 0) await sleep(wait);
  const t = Date.now(); apiPacing.recentCalls.push(t); apiPacing.nextSlotAt = t + apiPacing.minGapMs; apiPacing.directCalls += 1;
}
async function api(path, { method = 'GET', body } = {}) {
  const retryableWrite = path === '/commands';
  let attempt = 0;
  let netAttempt = 0;
  for (;;) {
    await paceDirectCall();
    let res;
    try {
      res = await page.evaluate(async ({ base, path: p, method: m, body: b }) => {
        const res = await fetch(base + p, { method: m, credentials: 'include', headers: { Accept: 'application/json', ...(b !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) });
        const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { j = null; }
        return { status: res.status, body: j ?? t.slice(0, 600), retryAfter: res.headers.get('retry-after') };
      }, { base: baseUrl + KERNEL_API, path, method, body });
    } catch (e) {
      // 传输层失败（运行时短暂不可用/页面 fetch 被中止）：不是业务响应，记录后按有界退避重试。
      // POST /commands 携带 operationId，同载荷重放由内核幂等；其它业务错误（4xx）绝不重试。
      res = { status: 0, body: null, retryAfter: null, networkError: String(e?.message || e).split('\n')[0].slice(0, 160) };
    }
    if (res.status === 0 && (method === 'GET' || retryableWrite) && netAttempt < 30) {
      netAttempt += 1;
      const waitMs = Math.min(8000, 1000 + netAttempt * 750);
      if (report.warnings.length < 200) report.warnings.push({ type: 'script-network-retry', at: new Date().toISOString(), method, path, error: res.networkError, waitMs, attempt: netAttempt });
      log(`[network] ${method} ${path} → ${res.networkError}（运行时可能正在恢复）；等待 ${waitMs}ms 后重试（第 ${netAttempt} 次）`);
      await sleep(waitMs); continue;
    }
    const code = res.body && typeof res.body === 'object' ? res.body.code : undefined;
    const transient = res.status === 502 || res.status === 503 || res.status === 504 || code === 'PERSONAL_RUNTIME_UNAVAILABLE';
    const limited = res.status === 429 || code === 'RATE_LIMITED';
    if (limited && (method === 'GET' || retryableWrite) && attempt < 8) {
      const headerSec = Number(res.retryAfter);
      const waitMs = (Number.isFinite(headerSec) && headerSec > 0 ? headerSec * 1000 : 6000) + 400 + attempt * 200;
      noteRateLimited(res.retryAfter);
      apiPacing.retries429 += 1; apiPacing.retryWaits.push({ at: new Date().toISOString(), method, path, retryAfter: res.retryAfter ?? null, waitMs, attempt: attempt + 1 });
      if (report.warnings.length < 120) report.warnings.push({ type: 'script-429-retry', method, path, retryAfter: res.retryAfter ?? null, waitMs, attempt: attempt + 1 });
      log(`[rate-limit] ${method} ${path} → 429 RATE_LIMITED（Retry-After=${res.retryAfter ?? 'n/a'}）；等待 ${waitMs}ms 后重试（第 ${attempt + 1} 次）`);
      attempt += 1; await sleep(waitMs); continue;
    }
    if (transient && (method === 'GET' || retryableWrite) && netAttempt < 30) {
      netAttempt += 1;
      const waitMs = Math.min(8000, 1000 + netAttempt * 750);
      if (report.warnings.length < 200) report.warnings.push({ type: 'script-transient-retry', at: new Date().toISOString(), method, path, status: res.status, waitMs, attempt: netAttempt });
      log(`[network] ${method} ${path} → HTTP ${res.status}（运行时暂时不可用）；等待 ${waitMs}ms 后重试（第 ${netAttempt} 次）`);
      await sleep(waitMs); continue;
    }
    return res;
  }
}
async function listModels(modelId) {
  const res = await api(`/models?page=1&pageSize=50&modelId=${encodeURIComponent(modelId)}`);
  if (res.status !== 200 || !Array.isArray(res.body?.items)) throw new Error('GET /models 失败: ' + JSON.stringify(res).slice(0, 500));
  return res.body.items;
}
async function readRecord(modelId, version, revision) {
  const res = await api(`/models/${encodeURIComponent(modelId)}/versions/${encodeURIComponent(version)}${revision === undefined ? '' : `?revision=${revision}`}`);
  if (res.status !== 200 || !res.body?.definition) throw new Error(`GET model ${modelId}@${version}#${revision} 失败: ${JSON.stringify(res).slice(0, 500)}`);
  return res.body;
}
async function sendCommand(command) {
  const res = await api('/commands', { method: 'POST', body: command });
  const b = res.body && typeof res.body === 'object' ? res.body : {};
  return {
    httpStatus: res.status, state: b.state ?? (res.status >= 400 ? 'http-error' : undefined), code: b.code ?? b.error?.code ?? b.errorCode, already: b.already === true,
    revision: b.receipt?.revision ?? b.revision, actualRevision: b.actualRevision ?? b.actual, receipt: b.receipt, raw: slim(b), operationId: command.operationId,
  };
}
const latestByVersion = (items) => {
  const map = new Map();
  for (const it of items) { const key = normVersion(it.version); const cur = map.get(key); if (!cur || it.revision > cur.revision) map.set(key, it); }
  return map;
};

// ───────────────────────────────────────────── UI helpers ─────────────────────────────────────────────
async function statusText() { const l = ols.locator('[data-ols="status"]'); return (await l.count()) ? await text(l) : ''; }
async function wsError() { const l = ols.locator('[data-ols="error"]'); return (await l.count()) && await l.isVisible() ? await text(l) : ''; }
async function noticeText() { const l = ols.locator('[data-ols="notice"]'); return (await l.count()) && await l.isVisible() ? await text(l) : ''; }
async function openOlTab(id) {
  await ols.locator(`[data-ols-tab="${id}"]`).click();
  await ols.locator(`[data-ols-panel="${id}"]`).waitFor({ state: 'visible', timeout: 10000 });
}
async function waitDialogOpen(expectedTitle) {
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  const label = await dialog.getAttribute('aria-label');
  expectEq(label, expectedTitle, '对话框标题');
}
async function dialogDiagnostics() {
  const dialogs = await dialog.evaluateAll(es => es.map(e => ({ label: e.getAttribute('aria-label'), visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length), alert: [...e.querySelectorAll('[role="alert"]')].map(a => a.innerText).join(' | '), fields: [...e.querySelectorAll('input,textarea,select')].map(i => `${i.getAttribute('aria-label') || i.closest('label')?.innerText?.split('\n')[0] || '?'}=${String(i.value).slice(0, 30)}`) })));
  return { dialogs, status: await statusText(), wsError: await wsError(), notice: await noticeText() };
}
async function waitDialogClosed() { await waitUntil(async () => (await dialog.count()) === 0 || !(await dialog.first().isVisible().catch(() => false)), { label: '对话框关闭', describe: dialogDiagnostics }); }
async function waitDialogError(expected) {
  await waitUntil(async () => { const a = dialog.locator('[role="alert"]'); return (await a.count()) > 0 && (await a.first().innerText()).includes(expected); }, { timeout: 8000, label: `对话框校验错误包含「${expected}」`, describe: async () => await dialog.locator('[role="alert"]').allInnerTexts() });
}
function dialogField(labelText) { return dialog.locator('label').filter({ hasText: labelText }).locator('input, textarea, select').first(); }
// 创建新版本在提交时要先向内核读取被复制的基线版本；运行时短暂不可用或 429 会让对话框留在原地并显示错误。
// 仅对传输级错误/429 做有界等待后重新提交（记录 warning），其他校验/业务错误照常失败。
async function submitVersionDialogAndWait() {
  let alertText = '';
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const submit = dialog.locator('[data-ols="create-version-submit"]');
    if (!(await submit.isDisabled().catch(() => true))) await submit.click().catch(() => {});
    let closed = false;
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      const visible = await dialog.first().isVisible().catch(() => false);
      if (!visible) { closed = true; break; }
      const alerts = dialog.locator('[role="alert"]');
      const alert = (await alerts.count()) ? (await alerts.allInnerTexts()).join(' | ') : '';
      const dtext = await dialog.first().innerText().catch(() => '');
      alertText = alert || dtext;
      if (/Failed to fetch|HTTP 50[234]|服务暂时|暂时不可用|timeout|timed out|RATE_LIMITED|请求过于频繁|稍后重试/i.test(alertText)) break;
      await sleep(300);
    }
    if (closed) return;
    const limited = /RATE_LIMITED|请求过于频繁|稍后重试/.test(alertText);
    if (!/Failed to fetch|HTTP 50[234]|服务暂时|暂时不可用|timeout|timed out|RATE_LIMITED|请求过于频繁|稍后重试/i.test(alertText)) {
      throw new Error('创建版本对话框未关闭且不是瞬时错误: ' + alertText.slice(0, 300));
    }
    const waitMs = limited ? Math.max(rateGateMs() + 1200, 3000) : Math.min(8000, 1500 + attempt * 750);
    if (report.warnings.length < 200) report.warnings.push({ type: limited ? 'version-open-429-retry' : 'version-open-network-retry', at: new Date().toISOString(), alert: alertText.split('\n')[0].slice(0, 160), waitMs, attempt });
    log(`[version-open] 第 ${attempt} 次提交遇到瞬时错误「${alertText.split('\n')[0].slice(0, 90)}」；等待 ${waitMs}ms 后重新提交`);
    await sleep(waitMs);
    alertText = '';
  }
  throw new Error('创建版本多次遇到瞬时错误仍未成功: ' + alertText.slice(0, 300));
}
async function waitWsError(expected) {
  await waitUntil(async () => (await wsError()).includes(expected), { timeout: 8000, label: `工作区错误提示包含「${expected}」`, describe: async () => ({ status: await statusText(), notice: await noticeText() }) });
}
// Inline add-forms (property / interface property) report validation errors next to the form.
async function waitInlineError(scope, expected) {
  await waitUntil(async () => (await scope.locator('[role="alert"]').allInnerTexts()).some(t => t.includes(expected)), { timeout: 8000, label: `内联校验错误包含「${expected}」`, describe: async () => await scope.locator('[role="alert"]').allInnerTexts() });
}
async function clickListItem(panel, name) {
  const items = panel.locator('.ols-nav-list li button');
  for (const b of await items.all()) { const strong = await b.locator('strong').first().innerText(); if (strong.trim() === name) { await b.click(); return; } }
  throw new Error(`列表中没有「${name}」；现有: ${JSON.stringify(await items.allInnerTexts())}`);
}
async function rowByStrong(rows, name) {
  for (const r of await rows.all()) { const strong = await r.locator('strong').first().innerText(); if (strong.trim() === name) return r; }
  throw new Error(`没有名称为「${name}」的行；现有: ${JSON.stringify(await rows.allInnerTexts())}`);
}
async function selectObject(name) {
  const panel = ols.locator('[data-ols-panel="objects"]');
  await waitUntil(async () => (await panel.locator('.ols-nav-list li button').allInnerTexts()).some(t => t.replace(/\s+/g, ' ').includes(name)), { label: `对象列表包含「${name}」` });
  for (const b of await panel.locator('.ols-nav-list li button').all()) { if ((await b.locator('strong').first().innerText()).trim() === name) { await b.click(); break; } }
  await waitUntil(async () => (await panel.locator('.ols-detail-head h2').innerText()).trim() === name, { label: `选中对象「${name}」` });
  return await text(panel.locator('.ols-detail-head code'));
}
const objectsPanel = () => ols.locator('[data-ols-panel="objects"]');
const objDetail = () => ols.locator('[data-ols-panel="objects"] .ols-detail-pane');
const propRows = () => objDetail().locator('.ols-subsection').first().locator('tbody tr');
async function chooseType(select, keyword) {
  const options = await select.locator('option').evaluateAll(os => os.map(o => ({ value: o.value, label: (o.textContent || '').trim() })));
  const hit = options.find(o => o.label.includes(keyword));
  expect(hit, `类型下拉应包含“${keyword}”：${JSON.stringify(options)}`);
  await select.selectOption(hit.value);
  return hit;
}
// Robustly land on the ontology catalog: after a reload the workbench may restore the last center/view
// asynchronously, so clicking the ONTO nav button once can race with hydration or toggle an already-open view.
async function ensureCatalog() {
  for (let i = 0; i < 90; i++) {
    if (await ols.locator('[data-ols="catalog"]').isVisible().catch(() => false)) {
      // 目录加载完成（或已有可用摘要）后才会渲染搜索框；加载中等待，429 限流错误态只有提示 +「重试」。
      if (await ols.locator('[data-ols="catalog-search"]').isVisible().catch(() => false)) return;
      const alert = ols.locator('[data-ols="catalog"] [role="alert"]');
      if (await alert.count() && await alert.first().isVisible().catch(() => false)) {
        const alertText = await text(alert.first()).catch(() => '');
        const limited = /请求过于频繁|稍后重试|RATE_LIMITED/.test(alertText);
        // 429 错误态：等到 Retry-After 窗口重置后再点“重试”，窗口内重复点击只会继续 429。
        const waitMs = limited ? Math.max(1500, rateGateMs() + 500) : 1500;
        log(`[catalog] 目录处于错误态「${alertText.slice(0, 60)}」，等待 ${Math.min(waitMs, 80000)}ms 后点击“重试”（第 ${i + 1} 次）`);
        await sleep(Math.min(waitMs, 80000));
        await alert.first().getByRole('button', { name: '重试', exact: true }).click().catch(() => {});
        await sleep(1500);
        continue;
      }
      await sleep(500); continue;
    }
    if (await ols.locator('[data-ols="workspace"]').isVisible().catch(() => false)) {
      const back = ols.locator('[data-ols="back-catalog"]');
      if (await back.count()) { await back.first().click().catch(() => {}); await sleep(500); continue; }
    }
    const nav = page.locator('[data-testid="metaontoos-center-ONTO"]');
    if (await nav.isVisible().catch(() => false)) await nav.click().catch(() => {});
    await sleep(600);
  }
  const loading = await ols.locator('.ols-loading').allInnerTexts().catch(() => []);
  const catalogAlerts = await ols.locator('[data-ols="catalog"] [role="alert"]').allInnerTexts().catch(() => []);
  throw new Error('无法回到领域本体目录并完成加载（[data-ols="catalog-search"] 不可见）: ' + JSON.stringify({ loading, catalogAlerts }));
}
// 刷新整个工作台壳：配额耗尽时 /workbench 文档与静态插件请求也会收到 JSON 429（浏览器报 MIME type
// 'application/json'），页面不会渲染任何工作台入口；等待 Retry-After 窗口重置后重新加载即可恢复。
async function reloadWorkbench(label) {
  let lastBody = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const gate = rateGateMs();
    if (gate > 0) {
      log(`[reload] ${label}: 限流窗口未重置，等待 ${gate + 400}ms 后刷新工作台（第 ${attempt + 1} 次）`);
      await sleep(gate + 400);
    }
    const resp = await page.goto(baseUrl + '/workbench', { waitUntil: 'domcontentloaded' }).catch((e) => ({ status: () => 0, headers: () => ({}), error: String(e?.message || e) }));
    const status = resp && typeof resp.status === 'function' ? resp.status() : 0;
    const headers = resp && typeof resp.headers === 'function' ? resp.headers() : {};
    if (status === 429) {
      noteRateLimited(headers['retry-after']);
      report.warnings.push({ type: 'reload-429', label, attempt: attempt + 1, retryAfter: headers['retry-after'] ?? null });
      log(`[reload] ${label}: /workbench 返回 429（Retry-After=${headers['retry-after'] ?? 'n/a'}），等待后重试（第 ${attempt + 1} 次）`);
      continue;
    }
    const ok = await page.locator('[data-testid="metaontoos-center-ONTO"]').waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false);
    if (ok) return;
    lastBody = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 100);
    report.warnings.push({ type: 'reload-not-ready', label, attempt: attempt + 1, status, body: lastBody });
    log(`[reload] ${label}: 工作台壳未就绪（HTTP ${status}，body="${lastBody}"），等待后重试（第 ${attempt + 1} 次）`);
    await sleep(Math.max(2000, rateGateMs() + 400));
  }
  throw new Error(`刷新工作台后壳未就绪（可能被 429 限流阻断）: ${lastBody}`);
}
async function searchCatalogFor(query) {
  await ensureCatalog();
  const input = ols.locator('[data-ols="catalog-search"]'); await input.waitFor({ state: 'visible', timeout: 15000 });
  await input.fill(query);
  const sr = ols.locator('[data-ols="search-results"]'); await sr.waitFor({ state: 'visible', timeout: 10000 });
  return sr;
}
// Catalog summaries are loaded by the studio in one pinned overview read; the development runtime can be
// briefly busy right after restarts. Wait for the card to become ready; if the studio surfaced its
// "重试" banner, click it (bounded) and record how many retries were needed.
async function waitCatalogCardReady(card, label) {
  const notice = ols.locator('[data-ols="details-notice"]');
  let retries = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await waitUntil(async () => (await card.getAttribute('data-loaded')) === 'true', {
        timeout: 25000, label: `${label}：目录卡片结构读取完成`,
        describe: async () => ({ state: await card.getAttribute('data-summary-state').catch(() => ''), card: (await text(card).catch(() => '')).slice(0, 200), notice: (await notice.count()) ? await text(notice).catch(() => '') : '' }),
      });
      return retries;
    } catch (e) {
      if (!(await notice.count()) || !(await notice.isVisible().catch(() => false))) throw e;
      retries += 1;
      const message = await text(notice).catch(() => '');
      const rateLimited = /读取较频繁|请求过于频繁|RATE_LIMITED/.test(message);
      const waitMs = rateLimited ? Math.min(85000, Math.max(2000, rateGateMs() + 500)) : 3000;
      if (rateLimited) {
        report.warnings.push({ type: 'catalog-summary-rate-limit', label, attempt: retries, waitMs, notice: message.slice(0, 160) });
        log(`[retry] ${label}: 摘要读取触发 429 限流，等待 ${waitMs}ms 窗口后点击“重试”（第 ${retries} 次）`);
        await sleep(waitMs);
      } else {
        log(`[retry] ${label}: 摘要读取失败，点击“重试”（第 ${retries} 次）`);
      }
      await notice.getByRole('button', { name: '重试', exact: true }).click().catch(() => {});
      await sleep(rateLimited ? 1000 : 3000);
      await card.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    }
  }
  await waitUntil(async () => (await card.getAttribute('data-loaded')) === 'true', { timeout: 25000, label: `${label}：目录卡片结构读取完成（重试后）` });
  return retries;
}
async function openOntologyFromCatalog(modelId) {
  // 打开本体需要读取带修订号的模型记录；若这一次读请求撞上开发运行时的 429 限流，工作区会直接呈现
  // 错误提示而没有编辑器。真实用户可以返回目录稍后重试，脚本按同样方式有界重试（记录到 report.warnings）。
  let lastOpenError = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const sr = await searchCatalogFor(modelId);
    const card = sr.locator(`[data-ols="ontology-card"][data-model-id="${modelId}"]`);
    await card.waitFor({ state: 'visible', timeout: 10000 });
    await card.click();
    await ols.locator(`[data-ols="workspace"][data-model-id="${modelId}"]`).waitFor({ state: 'visible', timeout: 15000 });
    let opened = false;
    for (let i = 0; i < 50; i++) {
      if ((await ols.locator('.ols-hero h1').count()) > 0 && (await ols.locator('.ols-loading').count()) === 0 && (await ols.locator('[data-ols="status"]').isVisible().catch(() => false))) { opened = true; break; }
      if (await wsError().catch(() => '')) break;
      await sleep(300);
    }
    if (opened) return;
    const err = await wsError().catch(() => '');
    lastOpenError = err;
    if (attempt < 4 && /请求过于频繁|RATE_LIMITED|稍后重试|Failed to fetch|暂时/.test(err)) {
      // The studio reports 429 as an inline loading/error state (「尚未打开本体。重新读取」) rather than a
      // disabled button; like a real user we wait for the rate-limit window (Retry-After) to elapse,
      // then go back to the catalog and reopen. A fixed short sleep would just hit the same 429 window.
      const waitMs = Math.min(85000, Math.max(3000, rateGateMs() + 900, Number(process.env.METAONTOOS_E2E_OPEN_RETRY_WAIT_MS || 0)));
      report.warnings.push({ type: 'open-read-retry', modelId, attempt: attempt + 1, error: err.slice(0, 160), waitMs });
      log(`[retry] 打开本体 ${modelId} 时读取修订失败（${err.slice(0, 60)}），等待限流窗口 ${waitMs}ms 后返回目录重新打开（第 ${attempt + 1} 次）`);
      await sleep(waitMs);
      continue;
    }
    throw new Error(`打开本体 ${modelId} 后编辑器未就绪: ` + JSON.stringify({ error: err, loading: await ols.locator('.ols-loading').allInnerTexts().catch(() => []) }));
  }
  throw new Error(`打开本体 ${modelId} 后编辑器未就绪（重试耗尽）: ` + lastOpenError.slice(0, 200));
}
// 浏览器里的 studio 在「提交已确认但读回失败（例如读回请求撞上 429）」时会进入 pending 阶段并显示
// “恢复读回”按钮（见 OntologyLifecycleStudio pending banner）；真实用户会点击它重读已提交修订。
// E2E 在这里模拟这一合法恢复动作（同一时刻最多每 8s 一次，并写入 report.warnings 供审计），不重新提交。
let lastPendingRecoveryAt = 0;
async function maybeRecoverPending(label) {
  if (Date.now() - lastPendingRecoveryAt < 4000) return false;
  // phase='committed'（已提交待读回）→「恢复读回」；phase='unknown'（命令结果未确认）→「核对原操作」。
  // 两者都是组件 pending 横幅上的恢复按钮，只重读/核对原操作，不会提交新命令。
  const btn = ols.locator('.ols-alert--warning button').filter({ hasText: /^(恢复读回|核对原操作)$/ });
  if (!(await btn.count()) || !(await btn.first().isVisible().catch(() => false)) || (await btn.first().isDisabled().catch(() => true))) return false;
  // 配额窗口尚未重置：此刻点击恢复只会再拿一个 429，等窗口解禁后再点。
  if (rateGateMs() > 0) return false;
  lastPendingRecoveryAt = Date.now();
  const btnText = (await btn.first().innerText().catch(() => '恢复读回')).trim();
  report.warnings.push({ type: btnText === '核对原操作' ? 'pending-operation-reconcile' : 'pending-readback-recovery', label, at: new Date().toISOString() });
  log(`[recover] ${label}: 提交结果待恢复（例如 RATE_LIMITED），点击“${btnText}”让 studio 重新核对/读取已提交修订`);
  await btn.first().click({ timeout: 5000 }).catch(() => {});
  await sleep(1200);
  return true;
}
const TRANSIENT_READ_ERR = /请求过于频繁|RATE_LIMITED|稍后重试|Failed to fetch|暂时|服务繁忙|timeout|timed out/i;
async function clickSaveAndWait() {
  const btn = ols.locator('[data-ols="save"]');
  for (let attempt = 0; attempt < 4; attempt++) {
    await waitUntil(async () => !(await btn.isDisabled()), { timeout: 15000, label: '保存按钮可用', describe: async () => ({ status: await statusText(), error: await wsError(), notice: await noticeText() }) });
    const idx = commandsLog.length;
    await btn.click();
    try {
      // 超时覆盖「提交已确认 → 读回遇 429 → 等 Retry-After 窗口 → 点击恢复读回 → 读回成功」整条恢复链。
      await waitUntil(async () => { if (await maybeRecoverPending('save')) return false; const t = await statusText(); return t === '草稿' || t === '已发布'; }, { timeout: 150000, label: '保存完成且状态为 草稿/已发布', describe: async () => ({ status: await statusText(), error: await wsError(), notice: await noticeText() }) });
    } catch (e) {
      const err = await wsError().catch(() => '');
      const pendingBtn = ols.locator('.ols-alert--warning button').filter({ hasText: /^(恢复读回|核对原操作)$/ });
      const pendingVisible = (await pendingBtn.count()) > 0 && await pendingBtn.first().isVisible().catch(() => false);
      if (attempt < 3 && !pendingVisible && TRANSIENT_READ_ERR.test(err)) {
        report.warnings.push({ type: 'save-retry', attempt: attempt + 1, error: err.slice(0, 160) });
        log(`[retry] 保存请求失败（${err.slice(0, 60)}），保留输入等待限流窗口后重新保存（第 ${attempt + 1} 次）`);
        await sleep(Math.max(Number(process.env.METAONTOOS_E2E_SAVE_RETRY_WAIT_MS || 6000), rateGateMs() + 500));
        continue;
      }
      throw e;
    }
    await waitUntil(async () => commandsLog.slice(idx).some(c => c.kind === 'saveModel'), { timeout: 10000, label: '捕获 saveModel 命令响应' });
    const cmd = commandsLog.slice(idx).filter(c => c.kind === 'saveModel').at(-1);
    expect(cmd.response?.state === 'committed', `saveModel 应返回 committed，实际: ${JSON.stringify(slim(cmd.response)).slice(0, 500)}`);
    return cmd;
  }
}
async function validateDraft() {
  const btn = ols.locator('[data-ols="validate"]');
  // 校验结果卡片（.ols-check[data-ols="check-result"]）只渲染在「总览与结构图」面板；
  // 从对象/接口等页签点击校验后需要切回总览才能看到结果卡片（按钮本身在 hero 中跨页签可用）。
  const result = ols.locator('.ols-check[data-ols="check-result"]');
  for (let attempt = 0; attempt < 4; attempt++) {
    await waitUntil(async () => !(await btn.isDisabled()), { timeout: 15000, label: '校验草稿按钮可用', describe: async () => ({ status: await statusText(), error: await wsError() }) });
    await btn.click();
    let settled = false; let err = '';
    for (let i = 0; i < 120; i++) {
      if ((await result.count()) > 0 && await result.isVisible().catch(() => false)) { settled = true; break; }
      if (i === 4) await ols.locator('[data-ols-tab="overview"]').click().catch(() => {});
      err = await wsError().catch(() => '');
      if (err) break;
      await sleep(250);
    }
    if (settled) {
      const t = await text(result);
      expectIncludes(t, '校验通过', '草稿发布校验应通过');
      return t;
    }
    if (attempt < 4 && TRANSIENT_READ_ERR.test(err)) {
      report.warnings.push({ type: 'validate-retry', attempt: attempt + 1, error: err.slice(0, 160) });
      log(`[retry] 校验请求失败（${err.slice(0, 60)}），等待限流窗口后重新校验（第 ${attempt + 1} 次）`);
      await sleep(Math.max(Number(process.env.METAONTOOS_E2E_VALIDATE_RETRY_WAIT_MS || 6000), rateGateMs() + 500));
      continue;
    }
    throw new Error('校验结果卡片不可见: ' + JSON.stringify({ error: err, notice: await noticeText(), overview: (await text(ols.locator('[data-ols-panel="overview"]')).catch(() => '')).slice(0, 240) }));
  }
}
async function publishDraft() {
  const btn = ols.locator('[data-ols="publish"]');
  for (let attempt = 0; attempt < 4; attempt++) {
    await waitUntil(async () => !(await btn.isDisabled()), { timeout: 15000, label: '发布生效按钮可用', describe: async () => ({ status: await statusText(), error: await wsError(), notice: await noticeText() }) });
    const idx = commandsLog.length;
    await btn.click();
    try {
      // publishModel 提交成功但读回/目录刷新撞上 429 时，studio 进入 pending 并提示“提交已确认，读回待恢复”。
      // 此时绝不能再点“发布生效”（按钮在 pending 期间被禁用，且重复提交不是用户该做的事）；正确恢复是等
      // Retry-After 窗口重置后点击“恢复读回”，让 studio 读回已提交修订并解除 pending。超时覆盖 2 个窗口。
      await waitUntil(async () => { if (await maybeRecoverPending('publish')) return false; return (await statusText()) === '已发布'; }, { timeout: 150000, label: '发布完成（状态=已发布）', describe: async () => ({ status: await statusText(), error: await wsError(), notice: await noticeText() }) });
    } catch (e) {
      const err = await wsError().catch(() => '');
      const pendingBtn = ols.locator('.ols-alert--warning button').filter({ hasText: /^(恢复读回|核对原操作)$/ });
      const pendingVisible = (await pendingBtn.count()) > 0 && await pendingBtn.first().isVisible().catch(() => false);
      if (attempt < 3 && !pendingVisible && TRANSIENT_READ_ERR.test(err)) {
        report.warnings.push({ type: 'publish-retry', attempt: attempt + 1, error: err.slice(0, 160) });
        log(`[retry] 发布请求被拒绝或未送达（${err.slice(0, 60)}），等待限流窗口后重新发布（第 ${attempt + 1} 次）`);
        await sleep(Math.max(Number(process.env.METAONTOOS_E2E_PUBLISH_RETRY_WAIT_MS || 6000), rateGateMs() + 500));
        try { await validateDraft(); } catch { /* 重新校验失败则交给下一次点击后的校验/发布条件判断 */ }
        continue;
      }
      throw e;
    }
    await waitUntil(async () => commandsLog.slice(idx).some(c => c.kind === 'publishModel'), { timeout: 10000, label: '捕获 publishModel 命令响应' });
    const cmd = commandsLog.slice(idx).filter(c => c.kind === 'publishModel').at(-1);
    expect(cmd.response?.state === 'committed', `publishModel 应返回 committed，实际: ${JSON.stringify(slim(cmd.response)).slice(0, 500)}`);
    return cmd;
  }
}
async function versionRow(label) {
  const rows = ols.locator('[data-ols-panel="versions"] tbody tr');
  for (const r of await rows.all()) { const cells = await r.locator('td').allInnerTexts(); if ((cells[0] || '').trim() === label) return r; }
  throw new Error(`版本表没有 ${label}；现有: ${JSON.stringify(await rows.allInnerTexts())}`);
}
async function waitVersionsLoaded() {
  // 版本历史读取失败时面板只显示错误文案（无重试按钮）；切到其他页签再回到“版本与发布”会触发组件
  // 重新读取（useEffect 依赖 tab）。429 时这是真实用户可用的恢复路径，脚本有界重试并记录 warning。
  // 注意竞态：切回页签的首帧仍是上一次的 versions 状态（有旧行、无 spinner），React effect 随后才会
  // setVersionsBusy(true)+setVersions(null)。因此必须先等 spinner 出现再等它消失，最后以
  // versions-summary / 错误提示为“读取已结算”的信号，不能只看某一帧里有没有行。
  const panel = ols.locator('[data-ols-panel="versions"]');
  const spinner = panel.locator('.ols-loading');
  const summary = panel.locator('[data-ols="versions-summary"]');
  const settled = async () => (await summary.count()) > 0 && await summary.first().isVisible().catch(() => false);
  for (let attempt = 0; attempt < 4; attempt++) {
    const busyShown = await spinner.first().waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false);
    if (busyShown) {
      await waitUntil(async () => (await panel.locator('.ols-loading').count()) === 0, { timeout: 45000, label: '版本历史加载完成', describe: async () => await panel.allInnerTexts() });
    } else {
      // No pending read observed (already finished): give the effect one tick to render its result.
      await waitUntil(async () => (await settled()) || (await panel.locator('[data-ols="versions-error"]').count()) > 0 || (await panel.locator('.ols-empty-inline').count()) > 0, { timeout: 8000, label: '版本历史结果渲染', describe: async () => (await panel.innerText().catch(() => '')).slice(0, 200) }).catch(() => {});
    }
    const rows = panel.locator('tbody tr');
    if (await settled()) {
      // versions-summary 已渲染 = 读取完成（可能 0 行，此时由调用方断言具体版本）
      if ((await rows.count()) === 0) await waitUntil(async () => (await settled()), { timeout: 2000, label: '版本摘要就绪' }).catch(() => {});
      return;
    }
    // 仍在加载（例如刚切回页签、effect 还未把 busy 置真）：等到 spinner 出现或结果出现。
    await waitUntil(async () => (await panel.locator('.ols-loading').count()) === 0, { timeout: 45000, label: '版本历史加载结束', describe: async () => await panel.allInnerTexts() });
    if (await settled()) return;
    const alerts = await panel.locator('.ols-alert').allInnerTexts().catch(() => []);
    const panelText = (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    if (attempt < 3) {
      report.warnings.push({ type: 'versions-read-retry', attempt: attempt + 1, alerts, panelText });
      log(`[retry] 版本历史暂不可读（${(alerts.join(' | ') || panelText || '无数据行').slice(0, 80)}），切换页签后重新进入“版本与发布”（第 ${attempt + 1} 次）`);
      const waitMs = Math.min(85000, Math.max(Number(process.env.METAONTOOS_E2E_VERSIONS_RETRY_WAIT_MS || 4000), rateGateMs() + 900));
      await sleep(waitMs);
      await openOlTab('overview'); await sleep(500); await openOlTab('versions'); await sleep(500);
      continue;
    }
    throw new Error(`版本历史未能加载出记录: ` + JSON.stringify({ alerts, panelText }));
  }
}

// ───────────────────────────────────────────── 定义保真断言 ─────────────────────────────────────────────
function workingOf(def) {
  const w = def?.sections?.source?.working;
  if (!w) throw new Error('definition.sections.source.working 缺失；definition keys=' + Object.keys(def || {}) + ' sections=' + Object.keys(def?.sections || {}));
  return w;
}
function assertWorkbenchDefinition(def, tag, opts = {}) {
  const w = workingOf(def);
  const objs = w.objects || []; const ifaces = w.interfaces || []; const rels = w.relations || []; const acts = w.actions || [];
  const expectedObjects = opts.objectCount ?? 2;
  expectEq(objs.length, expectedObjects, `${tag}: working.objects 数量`);
  const expectedIds = opts.objectIds || [S.obj1Id, S.obj2Id];
  expectEq(objs.map(o => o.id).sort(), [...expectedIds].sort(), `${tag}: 对象 id 必须保持原值（不得被重写/重新生成）`);
  const o1 = objs.find(o => o.id === S.obj1Id); const o2 = objs.find(o => o.id === S.obj2Id);
  expect(o1 && o2, `${tag}: 缺少原始对象`);
  expectEq(o1.name, '研发项目', `${tag}: 对象1名称`);
  expectEq(o2.name, '研发需求', `${tag}: 对象2名称`);
  // Keys are normalized by the platform (`typeKey`: lower-case ASCII key) and must stay stable.
  expectEq(o1.key, o1.key.toLowerCase(), `${tag}: 对象1 key 已规范化（小写）`);
  expectEq(o1.key, opts.o1Key ?? S.o1Key, `${tag}: 对象1 key 保留`);
  expectEq(o2.key, 'e2erequirement', `${tag}: 对象2 key 保留（规范化小写）`);
  expectIncludes(o1.description, '端到端回归编辑后的说明', `${tag}: 对象1说明编辑已保存`);
  // 对象1：3 个自有属性 + 1 个接口继承属性
  const p1 = Object.fromEntries((o1.properties || []).map(p => [p.name, p]));
  expectEq(Object.keys(p1).sort(), ['项目预算', '项目编号', '项目阶段', '评审状态'].sort(), `${tag}: 研发项目属性集合`);
  expectEq(p1['项目编号'].type, 'string', `${tag}: 项目编号类型`); expectEq(p1['项目编号'].required, true, `${tag}: 项目编号必填`);
  expectEq(p1['项目预算'].type, 'number', `${tag}: 项目预算类型`); expectEq(p1['项目预算'].required, false, `${tag}: 项目预算非必填`);
  expectEq(p1['项目阶段'].type, 'enum', `${tag}: 项目阶段类型`); expectEq(p1['项目阶段'].required, true, `${tag}: 项目阶段必填`);
  expectEq(p1['评审状态'].type, 'string', `${tag}: 评审状态类型`); expectEq(p1['评审状态'].required, true, `${tag}: 评审状态必填（接口约定）`);
  expectIncludes(String(p1['评审状态'].origin), `interface:${S.ifaceId}`, `${tag}: 评审状态来源为接口继承`);
  expect(!p1['临时字段'] && !p1['废弃字段'], `${tag}: 已删除/放弃的临时属性不应残留`);
  expectEq(Object.keys(p1).length, 4, `${tag}: 研发项目属性数量（无重复项）`);
  // 对象2：需求优先级仅在 opts.obj2Priority
  const p2 = Object.values(Object.fromEntries((o2.properties || []).map(p => [p.name, p])));
  const p2names = p2.map(p => p.name).sort();
  expectEq(p2names, opts.obj2Priority ? ['需求优先级'] : [], `${tag}: 研发需求属性集合`);
  if (opts.obj2Priority) { expectEq(p2[0].type, opts.priorityType ?? 'number', `${tag}: 需求优先级类型`); expectEq(p2[0].required, false, `${tag}: 需求优先级非必填`); expectEq(p2[0].origin, 'source', `${tag}: 需求优先级来源`); }
  // 接口
  expectEq(ifaces.length, 1, `${tag}: 接口数量`);
  expectEq(ifaces[0].id, S.ifaceId, `${tag}: 接口 id`); expectEq(ifaces[0].name, '可评审', `${tag}: 接口名称`);
  expectEq(ifaces[0].description, '可评审对象共享的评审属性约定。', `${tag}: 接口说明`);
  expectEq((ifaces[0].properties || []).map(p => [p.name, p.type, p.required]), [['评审状态', 'string', true]], `${tag}: 接口属性约定（评审人已移除、重复项未叠加）`);
  // 实现关系
  const o1Impl = o1.implements || o1.interfaces || [];
  expect(o1Impl.includes(S.ifaceId), `${tag}: 研发项目应实现接口 可评审（implements=${JSON.stringify(o1Impl)}）`);
  // 关系
  expectEq(rels.length, 2, `${tag}: 关系数量`);
  const r1 = rels.find(r => r.name === '包含研发需求'); const r2 = rels.find(r => r.name === '关联项目');
  expect(r1 && r2, `${tag}: 关系名称已编辑并保留（包含研发需求 / 关联项目）`);
  expectEq([r1.id, r1.from, r1.to, r1.cardinality], [S.rel1Id, S.obj1Id, S.obj2Id, '1:n'], `${tag}: 关系1 端点/基数`);
  expectIncludes(r1.description, '一个研发项目包含多条研发需求', `${tag}: 关系1说明`);
  expectEq([r2.id, r2.from, r2.to, r2.cardinality], [S.rel2Id, S.obj2Id, S.obj1Id, 'n:n'], `${tag}: 关系2 跨对象反序端点/基数`);
  expectEq(r2.description, '需求可选关联多个项目（已编辑）。', `${tag}: 关系2说明已编辑`);
  expect(!rels.some(r => r.name === '临时关系'), `${tag}: 临时关系已删除`);
  // 动作
  expectEq(acts.length, 1, `${tag}: 动作数量`);
  expectEq([acts[0].id, acts[0].name, acts[0].objectId, acts[0].description], [S.actionId, '变更阶段', S.obj1Id, '变更研发项目的阶段（已编辑）。'], `${tag}: 动作字段`);
  // 规则与函数（S09B 新建后应随每次保存保真）
  const rules = w.rules || []; const identityRules = w.identityRules || []; const valueRules = w.valueRules || []; const functions = w.functions || [];
  expectEq(rules.length, 1, `${tag}: 业务规则数量`); expectEq(identityRules.length, 1, `${tag}: 身份识别规则数量`); expectEq(valueRules.length, 1, `${tag}: 取值规则数量`); expectEq(functions.length, 1, `${tag}: 函数数量`);
  const business = rules[0]; const identityRule = identityRules[0]; const valueRule = valueRules[0]; const fn = functions[0];
  expectEq([business.id, business.name, business.objectId, business.kind, business.priority, business.expression], [S.businessRuleId, '预算超阈值需复核', S.obj1Id, 'business', 80, 'WHEN 项目预算 > 1000000 THEN 必须财务复核'], `${tag}: 业务规则字段保真`);
  expectEq(business.propertyIds, [p1['项目预算'].id], `${tag}: 业务规则引用属性 id`); expectEq(business.exceptionHandling, '阻断提交并通知项目负责人', `${tag}: 业务规则异常处理`);
  expectEq([identityRule.id, identityRule.name, identityRule.objectId, identityRule.kind, identityRule.matchPolicy], [S.identityRuleId, '项目唯一身份', S.obj1Id, 'identity', 'normalized'], `${tag}: 身份识别规则字段保真`);
  expectEq(identityRule.keys, [p1['项目编号'].id], `${tag}: 身份规则关键属性 id`); expectEq(identityRule.runtime, { kind: 'exact-tuple', version: 1 }, `${tag}: 身份规则运行时声明`);
  expectEq([valueRule.id, valueRule.name, valueRule.objectId, valueRule.kind, valueRule.propertyId, valueRule.fallback], [S.valueRuleId, '预算取值规则', S.obj1Id, 'value', p1['项目预算'].id, '以财务系统月度关账数据为准'], `${tag}: 取值规则字段保真`);
  expect(!valueRule.authoritativeSourceId, `${tag}: 取值规则未指定权威来源不应伪造来源`);
  expectEq([fn.id, fn.name, fn.objectId, fn.returns, fn.expression, fn.status, fn.executable], [S.functionId, '计算预算余量', S.obj1Id, 'number', 'budget_approved - budget_committed', 'defined', false], `${tag}: 函数定义保真（仅定义、不可执行）`);
  // 语义口径：随模型快照保存的草稿定义（versions 为空，不代表已独立发布）
  const semantics = def?.sections?.source?.semantics?.items || [];
  expectEq(semantics.length, 1, `${tag}: 语义口径数量`); expectEq(semantics[0].versions, [], `${tag}: 语义口径尚无独立已发布版本`);
  const semantic = semantics[0].draft || {};
  expectEq([semantics[0].id, semantic.name, semantic.kind, semantic.status, semantic.version, semantic.ownerObjectId], [S.semanticId, '项目预算执行偏差率', 'metric', 'draft', '0.1.0', S.obj1Id], `${tag}: 语义口径草稿字段保真`);
  expectEq(semantic.definition, '（实际支出 - 批准预算）/ 批准预算 × 100%。', `${tag}: 语义业务定义`); expectEq(semantic.synonyms, ['预算偏差', '预算执行偏差'], `${tag}: 语义同义词去重`); expectEq(semantic.linkedProperties, [p1['项目预算'].id], `${tag}: 语义关联属性 id`);
  // 数据源绑定：来源与两条属性映射
  const bindings = w.bindings || []; expectEq(bindings.length, 1, `${tag}: 数据源绑定数量`); const binding = bindings[0];
  expectEq([binding.id, binding.name, binding.objectId, binding.sourceName, binding.sourceType, binding.sourceEntity, binding.sourceKey, binding.revision], [S.bindingId, 'MES 项目台账绑定', S.obj1Id, 'MES 项目台账', 'MES', 'rd_project_master', 'project_id', 'rev-2026-12'], `${tag}: 绑定来源与主键字段保真`);
  expectEq((binding.mappings || []).map(m => [m.propertyId, m.sourceField, m.transform || 'direct']).sort(), [[p1['项目编号'].id, 'rd_project_code', 'direct'], [p1['项目预算'].id, 'rd_budget', 'direct']].sort(), `${tag}: 绑定字段映射保真`);
  // 可选：额外对象（1.2 版本）
  if (opts.extraObject) {
    const extra = objs.find(o => o.name === '研发缺陷');
    expect(extra, `${tag}: 1.2 版本应包含新增对象 研发缺陷`);
    expectEq(extra.key, 'e2edefect', `${tag}: 研发缺陷 key（规范化小写）`);
    expectEq(extra.id, S.obj3Id, `${tag}: 研发缺陷 id`);
  }
  // typed core 保真：id 一一对应 + typed property kind/required + 关系角色/基数
  const typedObjs = def.objectTypes || [];
  expectEq(typedObjs.map(o => o.id).sort(), objs.map(o => o.id).sort(), `${tag}: typed objectTypes 与 working.objects id 集合一致`);
  const t1 = typedObjs.find(o => o.id === S.obj1Id);
  const tp = Object.fromEntries((t1.properties || []).map(p => [p.name, p]));
  expectEq(tp['项目编号']?.kind, 'string', `${tag}: typed kind 项目编号`); expectEq(tp['项目预算']?.kind, 'number', `${tag}: typed kind 项目预算`);
  expectEq(tp['项目阶段']?.kind, 'enum', `${tag}: typed kind 项目阶段`); expectEq(tp['评审状态']?.kind, 'string', `${tag}: typed kind 评审状态`);
  expectEq([tp['项目编号']?.required, tp['项目预算']?.required, tp['项目阶段']?.required, tp['评审状态']?.required], [true, false, true, true], `${tag}: typed required 标志`);
  const typedRels = def.relationTypes || [];
  expectEq(typedRels.map(r => r.id).sort(), [S.rel1Id, S.rel2Id].sort(), `${tag}: typed relationTypes id 集合`);
  const tr1 = typedRels.find(r => r.id === S.rel1Id); const tr2 = typedRels.find(r => r.id === S.rel2Id);
  expectEq([tr1.from, tr1.to, tr1.cardinality, tr1.name], [S.obj1Id, S.obj2Id, '1:n', '包含研发需求'], `${tag}: typed 关系1`);
  expectEq([tr2.from, tr2.to, tr2.cardinality, tr2.name], [S.obj2Id, S.obj1Id, 'n:n', '关联项目'], `${tag}: typed 关系2`);
  expectEq(tr1.roles?.map(r => [r.id, r.objectTypeIds, r.max === 1]), [['from', [S.obj1Id], true], ['to', [S.obj2Id], false]], `${tag}: typed 关系1角色（from 基数1 / to 无界）`);
  expectEq(tr2.roles?.map(r => [r.id, r.objectTypeIds, r.max === 1]), [['from', [S.obj2Id], false], ['to', [S.obj1Id], false]], `${tag}: typed 关系2角色（跨对象端点反序、双端无界）`);
  return { objects: objs.length, interfaces: ifaces.length, relations: rels.length, actions: acts.length, businessRules: rules.length, identityRules: identityRules.length, valueRules: valueRules.length, functions: functions.length, semantics: semantics.length, bindings: bindings.length, obj1Props: Object.keys(p1).length, obj2Props: p2names };
}

// ───────────────────────────────────────────── 主流程 ─────────────────────────────────────────────
const checks = [];
async function step(id, title, fn) {
  const entry = { id, title, status: 'pass', durationMs: 0 };
  const t0 = Date.now();
  try { await fn(); } catch (e) { entry.status = 'fail'; entry.error = String(e?.message || e); await shot(`FAIL-${id}`); try { if (page && !page.isClosed()) { await page.keyboard.press('Escape').catch(() => {}); } } catch { /* ignore */ } }
  entry.durationMs = Date.now() - t0; checks.push(entry);
  log(`[${entry.status === 'pass' ? 'PASS' : 'FAIL'}] ${id} ${title} (${entry.durationMs}ms)${entry.error ? '\n       -> ' + entry.error : ''}`);
  return entry.status === 'pass';
}

try {
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: 'zh-CN' });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  attachNetworkCapture(page);
  page.on('pageerror', (err) => report.pageErrors.push(String(err?.message || err).slice(0, 500)));
  page.on('console', (msg) => { if (msg.type() === 'error') { const t = msg.text(); if (!/loginUrl|Failed to load resource/.test(t)) report.consoleErrors.push(t.slice(0, 400)); } });
  ols = page.locator('.ols').first(); dialog = page.locator('.ols [role="dialog"]');

  // ── 登录并进入本体中心（真实账号会话） ──
  await page.goto(baseUrl + '/login', { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).pathname !== '/workbench') {
    let hasForm = false;
    try { await page.getByLabel('工作邮箱', { exact: true }).waitFor({ state: 'visible', timeout: 6000 }); hasForm = true; } catch { /* maybe already redirected */ }
    if (hasForm) {
      await page.getByLabel('工作邮箱', { exact: true }).fill(config.auth.devLogin.email);
      await page.getByLabel('密码', { exact: true }).fill(config.auth.devLogin.password);
      await page.getByRole('button', { name: '登录并进入工作台', exact: true }).click();
    }
    await page.waitForURL(u => u.pathname === '/workbench', { waitUntil: 'domcontentloaded', timeout: 60000 });
  }
  await page.locator('[data-testid="metaontoos-center-ONTO"]').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('[data-testid="metaontoos-center-ONTO"]').click();
  await ols.locator('[data-ols="domain-card"]').first().waitFor({ state: 'visible', timeout: 30000 });
  await waitUntil(async () => (await ols.locator('[data-ols="catalog"] h1').first().innerText()).includes('领域本体总览'), { timeout: 10000, label: '本体中心目录加载' });
  log('[setup] logged in; ONTO center catalog ready');

  await step('S01', '领域目录：领域卡片折叠/展开、本体预览与搜索入口', async () => {
    const cards = ols.locator('[data-ols="domain-card"]');
    const count = await cards.count(); expect(count >= 2, `领域目录应至少包含 2 个领域，实际 ${count}`);
    const first = cards.first(); const toggle = first.locator('[data-ols="domain-toggle"]');
    const before = await toggle.getAttribute('aria-expanded');
    await toggle.click();
    await waitUntil(async () => (await toggle.getAttribute('aria-expanded')) !== before, { label: '点击领域标题后展开状态切换' });
    const after = await toggle.getAttribute('aria-expanded');
    if (after === 'true') { expect(await first.locator('.ols-domain-body').isVisible(), '展开后应显示领域本体列表'); expect((await first.locator('[data-ols="ontology-card"]').count()) >= 1, '展开后应有本体卡片'); }
    else { expect((await first.locator('[data-ols="ontology-chip"]').count()) >= 1, '收起时应显示本体预览芯片'); }
    await toggle.click();
    await waitUntil(async () => (await toggle.getAttribute('aria-expanded')) === before, { label: '再次点击后恢复初始展开状态' });
    expect(await ols.locator('[data-ols="catalog-search"]').isVisible(), '目录应显示搜索框');
    report.evidence.S01 = { domainCards: count, firstDomain: (await text(first.locator('.ols-domain-name'))).trim(), initialExpanded: before };
  });

  await step('S02', '目录搜索：关键词命中、清空搜索、无结果提示', async () => {
    const input = ols.locator('[data-ols="catalog-search"]');
    const sr = ols.locator('[data-ols="search-results"]');
    await input.fill('研发'); await sr.waitFor({ state: 'visible', timeout: 8000 });
    const summary = await waitUntil(async () => { const t = await text(sr.locator('header p')); return /找到 (\d+) 个匹配/.test(t) ? t : null; }, { label: '搜索摘要包含匹配数量' });
    const matched = Number(/找到 (\d+) 个匹配/.exec(summary)[1]); expect(matched >= 1, `搜索“研发”应有命中: ${summary}`);
    const cards = sr.locator('[data-ols="ontology-card"]'); const shown = await cards.count();
    expectEq(shown, Math.min(matched, 24), '结果卡片数量应等于命中数（单页上限 24）');
    const ids = await cards.evaluateAll(els => els.map(e => e.getAttribute('data-model-id')));
    expect(ids.includes('ontology-rd-ops') || (await text(sr)).includes('研发'), '搜索“研发”的结果应包含研发相关本体');
    await sr.getByRole('button', { name: '清空搜索', exact: true }).click();
    await waitUntil(async () => !(await sr.isVisible().catch(() => false)) && (await input.inputValue()) === '' && (await ols.locator('[data-ols="domain-card"]').count()) >= 2, { label: '清空搜索后恢复领域目录' });
    await input.fill('zzzz-不存在的本体-zzzz');
    await sr.waitFor({ state: 'visible', timeout: 8000 });
    await waitUntil(async () => { const t = await text(sr); return t.includes('找到 0 个匹配') && t.includes('没有匹配的本体'); }, { label: '无结果提示' });
    await input.fill('');
    await waitUntil(async () => !(await sr.isVisible().catch(() => false)) && (await ols.locator('[data-ols="domain-card"]').count()) >= 2, { label: '再次清空恢复目录' });
    report.evidence.S02 = { query: '研发', matched, shown, ids };
  });

  await step('S03', '领域视图：进入领域本体列表并返回总览', async () => {
    const first = ols.locator('[data-ols="domain-card"]').first();
    const domainName = (await text(first.locator('.ols-domain-name'))).trim();
    await first.getByRole('button', { name: /查看领域/ }).click();
    const back = ols.locator('[data-ols="back-overview"]'); await back.waitFor({ state: 'visible', timeout: 8000 });
    expectEq(await ols.locator('[data-ols="domain-card"]').count(), 0, '领域视图中不应继续显示总览领域卡片');
    expect(await ols.locator('[data-ols="new-ontology"]').isVisible(), '领域视图应保留新建本体入口');
    const heading = (await text(ols.locator('[data-ols="catalog"] h1').first())).trim(); expectEq(heading, domainName, '领域视图标题应为领域名');
    await shot('01-domain-view');
    await back.click();
    await waitUntil(async () => (await ols.locator('[data-ols="domain-card"]').count()) >= 2 && (await text(ols.locator('[data-ols="catalog"] h1').first())).includes('领域本体总览'), { label: '返回领域总览' });
    report.evidence.S03 = { domainName, heading };
  });

  await step('S04', '新建本体：表单校验（空名/非法标识/重复标识）→ 创建隔离本体容器', async () => {
    await ols.locator('[data-ols="new-ontology"]').first().click();
    await waitDialogOpen('新建本体容器');
    const submit = dialog.locator('[data-ols="create-ontology-submit"]');
    await submit.click(); await waitDialogError('请填写本体名称。');
    await dialogField('本体名称').fill(S.name);
    await dialogField('本体标识').fill('bad-id-1'); await submit.click(); await waitDialogError('ontology-');
    await dialogField('本体标识').fill('ontology-rd-ops'); await submit.click(); await waitDialogError('已存在');
    await dialogField('本体标识').fill(S.ontologyId);
    await dialogField('所属业务领域').fill(S.domain);
    await dialogField('本体说明').fill(S.description);
    await dialogField('初始对象类型').fill('研发项目');
    await shot('02-new-ontology-dialog');
    await submit.click();
    await waitDialogClosed();
    await ols.locator(`[data-ols="workspace"][data-model-id="${S.ontologyId}"]`).waitFor({ state: 'visible', timeout: 15000 });
    await waitUntil(async () => (await ols.locator('.ols-hero h1').count()) > 0 && (await ols.locator('.ols-loading').count()) === 0, { timeout: 15000, label: '新本体编辑器渲染' });
    const meta = await text(ols.locator('.ols-hero-meta')); expectIncludes(meta, S.ontologyId, 'hero 展示本体标识'); expectIncludes(meta, '版本 v1.0', '新建本体默认版本 v1.0');
    expectEq((await text(ols.locator('.ols-hero h1'))).trim(), S.name, 'hero 标题为本体名称');
    const items = await listModels(S.ontologyId); expectEq(items.length, 0, '尚未保存前内核中不应存在该本体的记录');
    report.evidence.S04 = { meta, initialStatus: await statusText() };
  });

  await step('S05', '对象类型：查看初始对象、新增对象、重名拦截、选择切换', async () => {
    await openOlTab('objects');
    const panel = objectsPanel(); const items = panel.locator('.ols-nav-list li button');
    await waitUntil(async () => (await items.count()) === 1, { label: '新本体仅含初始对象类型' });
    expectIncludes(await text(items.first()), '研发项目', '初始对象名称');
    S.obj1Id = await selectObject('研发项目');
    expect(S.obj1Id.startsWith('obj-'), `初始对象 id 应以 obj- 开头: ${S.obj1Id}`);
    await panel.locator('[data-ols="add-object"]').click();
    await waitDialogOpen('添加对象类型');
    const submit = dialog.locator('[data-ols="create-object-submit"]');
    await submit.click(); await waitDialogError('请填写对象类型名称。');
    await dialogField('对象类型名称').fill('研发需求');
    await dialogField('对象标识（可选）').fill('');
    await dialogField('英文 key（可选）').fill('E2ERequirement');
    await dialogField('说明').fill('研发需求对象：端到端生命周期回归。');
    await submit.click(); await waitDialogClosed();
    await waitUntil(async () => (await items.count()) === 2, { label: '对象列表变为 2 项' });
    await waitUntil(async () => (await text(panel.locator('.ols-detail-head h2'))).trim() === '研发需求', { label: '新对象自动选中' });
    S.obj2Id = await text(panel.locator('.ols-detail-head code'));
    expect(S.obj2Id.startsWith('obj-') && S.obj2Id !== S.obj1Id, `新对象应自动生成唯一 obj- id: ${S.obj2Id}`);
    expectIncludes(await text(items.filter({ hasText: '研发需求' }).first()), 'e2erequirement', '列表展示新对象 key（规范化小写）');
    S.o1Key = 'object_type_' + S.ontologyId.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    // 重名拦截
    await panel.locator('[data-ols="add-object"]').click(); await waitDialogOpen('添加对象类型');
    await dialogField('对象类型名称').fill('研发需求'); await submit.click(); await waitDialogError('已存在同名对象类型');
    await dialog.getByRole('button', { name: '取消', exact: true }).click(); await waitDialogClosed();
    expectEq(await items.count(), 2, '重名创建被拦截后对象数不变');
    await selectObject('研发项目'); await selectObject('研发需求');
    report.evidence.S05 = { obj1Id: S.obj1Id, obj2Id: S.obj2Id };
  });

  await step('S06', '属性：空名/重名校验、六种类型选项、必填标记、新增 3 个自有属性、移除临时属性、对象改名与说明编辑', async () => {
    await openOlTab('objects');
    await selectObject('研发项目');
    const detail = objDetail(); const rows = propRows();
    const addProp = detail.locator('[data-ols="add-property"]');
    const nameInput = detail.getByLabel('新属性名称', { exact: true }); const typeSelect = detail.getByLabel('新属性类型', { exact: true });
    const reqCheck = detail.locator('.ols-inline-form input[type="checkbox"]');
    const optionTexts = await typeSelect.locator('option').allInnerTexts();
    expectEq(optionTexts.map(t => t.trim()), ['文本', '数值', '布尔', '日期', '枚举', '对象引用'], '属性类型下拉应提供 6 种类型');
    // 空名
    await addProp.click(); await waitInlineError(detail, '请填写属性名称。'); expectEq(await rows.count(), 0, '空名不应新增属性');
    // 文本 + 必填
    await nameInput.fill('项目编号'); await chooseType(typeSelect, '文本'); if (!(await reqCheck.isChecked())) await reqCheck.check();
    await addProp.click(); await waitUntil(async () => (await rows.count()) === 1, { label: '新增属性 项目编号' });
    let r = await rowByStrong(rows, '项目编号'); let rt = await text(r);
    expectIncludes(rt, '文本', '项目编号类型列'); expectEq((await r.locator('td').nth(3).innerText()).trim(), '是', '项目编号必填列'); expectIncludes(rt, '本体定义', '项目编号来源列');
    expectEq(await nameInput.inputValue(), '', '添加成功后名称输入应清空'); expectEq(await reqCheck.isChecked(), false, '添加成功后必填勾选应重置');
    // 重名拦截（不同 key 生成策略也不能叠加）
    await nameInput.fill('项目编号'); await chooseType(typeSelect, '数值'); await addProp.click(); await waitInlineError(detail, '该对象类型下已存在同名或同 key 的属性。');
    expectEq(await rows.count(), 1, '重名属性被拦截后行数不变');
    // 数值 + 非必填
    await nameInput.fill('项目预算'); await chooseType(typeSelect, '数值'); if (await reqCheck.isChecked()) await reqCheck.uncheck();
    await addProp.click(); await waitUntil(async () => (await rows.count()) === 2, { label: '新增属性 项目预算' });
    r = await rowByStrong(rows, '项目预算'); rt = await text(r); expectIncludes(rt, '数值', '项目预算类型列'); expectEq((await r.locator('td').nth(3).innerText()).trim(), '否', '项目预算必填列');
    // 枚举 + 必填
    await nameInput.fill('项目阶段'); await chooseType(typeSelect, '枚举'); await reqCheck.check();
    await addProp.click(); await waitUntil(async () => (await rows.count()) === 3, { label: '新增属性 项目阶段' });
    r = await rowByStrong(rows, '项目阶段'); rt = await text(r); expectIncludes(rt, '枚举', '项目阶段类型列'); expectEq((await r.locator('td').nth(3).innerText()).trim(), '是', '项目阶段必填列');
    // 布尔临时属性 → 移除
    await nameInput.fill('临时字段'); await chooseType(typeSelect, '布尔'); if (await reqCheck.isChecked()) await reqCheck.uncheck();
    await addProp.click(); await waitUntil(async () => (await rows.count()) === 4, { label: '新增临时属性' });
    r = await rowByStrong(rows, '临时字段'); expectIncludes(await text(r), '布尔', '临时字段类型列');
    await r.getByRole('button', { name: '移除', exact: true }).click();
    await waitUntil(async () => (await rows.count()) === 3 && !(await text(detail)).includes('临时字段'), { label: '移除临时属性后表格恢复 3 行' });
    // 对象编辑：改名 → 复原，说明改写
    const nameField = detail.getByLabel('对象类型名称', { exact: true });
    await nameField.fill('研发项目（临时改名）');
    await waitUntil(async () => (await text(objectsPanel().locator('.ols-nav-list'))).includes('研发项目（临时改名）'), { label: '改名实时反映到对象列表' });
    await nameField.fill('研发项目');
    await waitUntil(async () => (await text(objectsPanel().locator('.ols-nav-list'))).includes('研发项目') && (await text(detail.locator('.ols-detail-head h2'))).trim() === '研发项目', { label: '对象名复原' });
    await detail.getByLabel('对象类型说明', { exact: true }).fill('研发项目对象类型：端到端回归编辑后的说明。');
    expectIncludes(await statusText(), '有未保存修改', '编辑后状态为有未保存修改');
    expect(!(await ols.locator('[data-ols="save"]').isDisabled()), '有未保存修改时保存草稿按钮应可用');
    report.evidence.S06 = { typeOptions: optionTexts.map(t => t.trim()), status: await statusText() };
  });

  await step('S07', '接口：新增接口与属性、必填切换/移除/重名拦截、对象实现接口并继承属性、继承属性不可直接移除、被实现接口删除保护、临时接口删除', async () => {
    await openOlTab('interfaces');
    const panel = ols.locator('[data-ols-panel="interfaces"]');
    const listItems = panel.locator('.ols-nav-list li button');
    await panel.locator('[data-ols="add-interface"]').click(); await waitDialogOpen('添加接口');
    const submitI = dialog.locator('[data-ols="create-interface-submit"]');
    await submitI.click(); await waitDialogError('请填写接口名称。');
    await dialogField('接口名称').fill('可评审'); await dialogField('接口说明').fill('可评审对象共享的评审属性约定。');
    await submitI.click(); await waitDialogClosed();
    await waitUntil(async () => (await listItems.count()) === 1, { label: '接口列表出现 1 项' });
    await waitUntil(async () => (await text(panel.locator('.ols-detail-head h2'))).trim() === '可评审', { label: '新接口自动选中' });
    S.ifaceId = await text(panel.locator('.ols-detail-head code')); expect(S.ifaceId.startsWith('iface-'), `接口 id 应以 iface- 开头: ${S.ifaceId}`);
    const detailI = panel.locator('.ols-detail-pane'); const rowsI = detailI.locator('.ols-subsection').first().locator('tbody tr');
    const iName = detailI.getByLabel('接口属性名称', { exact: true }); const iType = detailI.getByLabel('接口属性类型', { exact: true });
    const iAdd = detailI.locator('[data-ols="add-interface-property"]'); const iReq = detailI.locator('.ols-inline-form input[type="checkbox"]');
    expectEq((await iType.locator('option').allInnerTexts()).map(t => t.trim()), ['文本', '数值', '布尔', '日期', '枚举', '对象引用'], '接口属性类型选项 6 种');
    await iAdd.click(); await waitInlineError(detailI, '请填写接口属性名称。'); expectEq(await rowsI.count(), 0, '空名不新增接口属性');
    await iName.fill('评审状态'); expect(await iReq.isChecked(), '接口属性默认必填');
    await iAdd.click(); await waitUntil(async () => (await rowsI.count()) === 1, { label: '新增接口属性 评审状态' });
    let ir = await rowByStrong(rowsI, '评审状态'); let irt = await text(ir); expectIncludes(irt, '文本', '评审状态类型'); expectEq((await ir.locator('td').nth(3).innerText()).trim(), '是', '评审状态必填');
    await iName.fill('评审人'); await iReq.uncheck(); await iAdd.click(); await waitUntil(async () => (await rowsI.count()) === 2, { label: '新增接口属性 评审人' });
    ir = await rowByStrong(rowsI, '评审人'); expectEq((await ir.locator('td').nth(3).innerText()).trim(), '否', '评审人非必填');
    await ir.getByRole('button', { name: '移除', exact: true }).click(); await waitUntil(async () => (await rowsI.count()) === 1 && !(await text(detailI)).includes('评审人'), { label: '移除评审人后仅剩 1 项约定' });
    await iName.fill('评审状态'); await iAdd.click(); await waitInlineError(detailI, '该接口下已存在同名或同 key 的属性。'); expectEq(await rowsI.count(), 1, '接口属性重名被拦截');
    // 对象实现接口
    await openOlTab('objects'); await selectObject('研发项目');
    const detail = objDetail(); const rows = propRows();
    const ifaceCheck = detail.locator('label.ols-interface-check').filter({ hasText: '可评审' }).locator('input[type="checkbox"]');
    expectEq(await ifaceCheck.count(), 1, '对象详情应提供接口「可评审」的实现勾选');
    expect(!(await ifaceCheck.isChecked()), '默认未实现接口');
    await ifaceCheck.check();
    await waitUntil(async () => (await rows.count()) === 4 && (await text(rows.filter({ hasText: '评审状态' }).first())).includes('接口继承'), { label: '实现接口后继承 评审状态 属性', describe: async () => ({ rows: await rows.allInnerTexts(), checked: await ifaceCheck.isChecked(), wsError: await wsError(), notice: await noticeText(), status: await statusText(), focus: await page.evaluate(() => document.activeElement?.outerHTML?.slice(0, 160)) }) });
    expectEq(await detail.locator('label.ols-interface-check').filter({ hasText: '可评审' }).locator('input[type="checkbox"]').isChecked(), true, '实现勾选生效');
    // 继承属性不可直接移除
    await (await rowByStrong(rows, '评审状态')).getByRole('button', { name: '移除', exact: true }).click();
    await waitWsError('由接口约定继承'); expectEq(await rows.count(), 4, '继承属性移除被拦截，行数不变');
    // 取消实现 → 继承属性消失；重新实现 → 恢复
    await ifaceCheck.uncheck(); await waitUntil(async () => (await rows.count()) === 3 && !(await text(detail)).includes('接口继承'), { label: '取消实现接口后继承属性移除' });
    await ifaceCheck.check(); await waitUntil(async () => (await rows.count()) === 4 && (await text(rows.filter({ hasText: '评审状态' }).first())).includes('接口继承'), { label: '重新实现接口后继承属性恢复且不重复' });
    // 证据必须在对象面板仍挂载时采集：后续切到「接口」页签会卸载 [data-ols-panel="objects"]。
    const inheritedRowText = await text(rows.filter({ hasText: '评审状态' }).first());
    // 被实现接口删除保护
    await openOlTab('interfaces'); await clickListItem(panel, '可评审');
    await waitUntil(async () => (await text(panel.locator('.ols-detail-head h2'))).trim() === '可评审', { label: '重选接口 可评审' });
    await panel.locator('.ols-detail-pane').getByRole('button', { name: '删除接口', exact: true }).click();
    await waitWsError('正在实现该接口'); expectIncludes(await wsError(), '无法删除', '删除保护提示'); expectEq(await listItems.count(), 1, '被实现的接口未被删除');
    // 临时接口可删除
    await panel.locator('[data-ols="add-interface"]').click(); await waitDialogOpen('添加接口');
    await dialogField('接口名称').fill('临时接口'); await dialog.locator('[data-ols="create-interface-submit"]').click(); await waitDialogClosed();
    await waitUntil(async () => (await listItems.count()) === 2, { label: '临时接口创建成功' });
    await clickListItem(panel, '临时接口');
    await waitUntil(async () => (await text(panel.locator('.ols-detail-head h2'))).trim() === '临时接口', { label: '选中临时接口' });
    await panel.locator('.ols-detail-pane').getByRole('button', { name: '删除接口', exact: true }).click();
    await waitUntil(async () => (await listItems.count()) === 1 && !(await text(panel.locator('.ols-nav-list'))).includes('临时接口'), { label: '临时接口已删除仅剩 可评审' });
    report.evidence.S07 = { ifaceId: S.ifaceId, inheritedRow: inheritedRowText };
  });

  await step('S08', '关系类型：新增（1:n 正向、n:n 跨对象反序端点）、空名校验、编辑名称/说明、删除临时关系', async () => {
    await openOlTab('relations');
    const panel = ols.locator('[data-ols-panel="relations"]'); const rows = panel.locator('tbody tr');
    const rowByName = async (name) => { for (const r of await rows.all()) { if ((await r.locator('input[aria-label="关系名称"]').inputValue()) === name) return r; } throw new Error(`未找到关系「${name}」；现有: ${JSON.stringify(await rows.allInnerTexts())}`); };
    // 空名
    await panel.locator('[data-ols="add-relation"]').click(); await waitDialogOpen('添加关系类型');
    const submitR = dialog.locator('[data-ols="create-relation-submit"]');
    await submitR.click(); await waitDialogError('请填写关系名称。');
    // 关系1：研发项目 -> 研发需求 1:n
    await dialogField('关系名称').fill('包含需求');
    await dialogField('起点对象').selectOption(S.obj1Id); await dialogField('终点对象').selectOption(S.obj2Id);
    await dialogField('基数').selectOption('1:n'); await dialogField('说明').fill('一个研发项目包含多条研发需求。');
    await submitR.click(); await waitDialogClosed();
    await waitUntil(async () => (await rows.count()) === 1, { label: '新增关系1' });
    let r1 = await rowByName('包含需求');
    expectEq(await r1.locator('select[aria-label="关系起点"]').inputValue(), S.obj1Id, '关系1起点'); expectEq(await r1.locator('select[aria-label="关系终点"]').inputValue(), S.obj2Id, '关系1终点'); expectEq(await r1.locator('select[aria-label="关系基数"]').inputValue(), '1:n', '关系1基数');
    S.rel1Id = (await text(r1.locator('code'))).trim().replace(/\s+/g, '');
    // 关系2：研发需求 -> 研发项目 n:n（跨对象反序端点）
    await panel.locator('[data-ols="add-relation"]').click(); await waitDialogOpen('添加关系类型');
    await dialogField('关系名称').fill('关联项目'); await dialogField('起点对象').selectOption(S.obj2Id); await dialogField('终点对象').selectOption(S.obj1Id);
    await dialogField('基数').selectOption('n:n'); await dialogField('说明').fill('需求可选关联多个项目（跨对象端点反序）。');
    await submitR.click(); await waitDialogClosed(); await waitUntil(async () => (await rows.count()) === 2, { label: '新增关系2' });
    let r2 = await rowByName('关联项目');
    expectEq(await r2.locator('select[aria-label="关系起点"]').inputValue(), S.obj2Id, '关系2起点（反序）'); expectEq(await r2.locator('select[aria-label="关系终点"]').inputValue(), S.obj1Id, '关系2终点（反序）'); expectEq(await r2.locator('select[aria-label="关系基数"]').inputValue(), 'n:n', '关系2基数');
    const opt1 = await r2.locator('select[aria-label="关系起点"] option:checked').innerText(); expectEq(opt1.trim(), '研发需求', '关系2起点下拉显示对象名');
    S.rel2Id = (await text(r2.locator('code'))).trim().replace(/\s+/g, '');
    // 编辑关系1名称
    await r1.locator('input[aria-label="关系名称"]').fill('包含研发需求');
    r1 = await rowByName('包含研发需求');
    // 编辑关系2说明
    await r2.locator('input[aria-label="关系说明"]').fill('需求可选关联多个项目（已编辑）。');
    expectEq(await (await rowByName('关联项目')).locator('input[aria-label="关系说明"]').inputValue(), '需求可选关联多个项目（已编辑）。', '关系2说明已编辑');
    // 临时关系 → 删除
    await panel.locator('[data-ols="add-relation"]').click(); await waitDialogOpen('添加关系类型');
    await dialogField('关系名称').fill('临时关系'); await dialogField('起点对象').selectOption(S.obj1Id); await dialogField('终点对象').selectOption(S.obj2Id);
    await dialog.locator('[data-ols="create-relation-submit"]').click(); await waitDialogClosed(); await waitUntil(async () => (await rows.count()) === 3, { label: '新增临时关系' });
    await (await rowByName('临时关系')).getByRole('button', { name: '删除', exact: true }).click();
    await waitUntil(async () => (await rows.count()) === 2 && !(await text(panel)).includes('临时关系'), { label: '删除临时关系后恢复 2 行' });
    await shot('03-relations');
    report.evidence.S08 = { rel1Id: S.rel1Id, rel2Id: S.rel2Id, rows: await rows.allInnerTexts() };
  });

  await step('S09', '动作类型：空名校验、新增并绑定对象、编辑名称/绑定/说明、删除临时动作', async () => {
    await openOlTab('actions');
    const panel = ols.locator('[data-ols-panel="actions"]'); const cards = panel.locator('article.ols-action-card');
    const cardByName = async (name) => { for (const c of await cards.all()) { if ((await c.locator('h3').innerText()).trim() === name) return c; } throw new Error(`未找到动作卡片「${name}」`); };
    await panel.locator('[data-ols="add-action"]').click(); await waitDialogOpen('添加动作类型');
    const submitA = dialog.locator('[data-ols="create-action-submit"]');
    await submitA.click(); await waitDialogError('请填写动作名称。');
    await dialogField('动作名称').fill('变更阶段'); await dialogField('绑定对象类型').selectOption(S.obj1Id); await dialogField('说明').fill('变更研发项目的阶段。');
    await submitA.click(); await waitDialogClosed(); await waitUntil(async () => (await cards.count()) === 1, { label: '新增动作1' });
    let c1 = await cardByName('变更阶段');
    expectEq((await c1.locator('select[aria-label="动作绑定对象"]').inputValue()), S.obj1Id, '动作1绑定对象');
    S.actionId = (await text(c1.locator('code'))).trim().replace(/\s+/g, '');
    // 动作2：临时 → 删除
    await panel.locator('[data-ols="add-action"]').click(); await waitDialogOpen('添加动作类型');
    await dialogField('动作名称').fill('拆分需求'); await dialogField('绑定对象类型').selectOption(S.obj2Id); await dialogField('说明').fill('将研发需求拆分为更小的需求项。');
    await dialog.locator('[data-ols="create-action-submit"]').click(); await waitDialogClosed(); await waitUntil(async () => (await cards.count()) === 2, { label: '新增动作2' });
    let c2 = await cardByName('拆分需求'); expectEq(await c2.locator('select[aria-label="动作绑定对象"]').inputValue(), S.obj2Id, '动作2绑定对象');
    await c2.locator('textarea[aria-label="动作说明"]').fill('将研发需求拆分为更小的需求项（编辑验证）。');
    expectEq(await (await cardByName('拆分需求')).locator('textarea[aria-label="动作说明"]').inputValue(), '将研发需求拆分为更小的需求项（编辑验证）。', '动作2说明已编辑');
    await (await cardByName('拆分需求')).getByRole('button', { name: '删除', exact: true }).click();
    await waitUntil(async () => (await cards.count()) === 1 && !(await text(panel)).includes('拆分需求'), { label: '删除临时动作后仅剩 变更阶段' });
    c1 = await cardByName('变更阶段');
    await c1.locator('textarea[aria-label="动作说明"]').fill('变更研发项目的阶段（已编辑）。');
    expectEq(await (await cardByName('变更阶段')).locator('textarea[aria-label="动作说明"]').inputValue(), '变更研发项目的阶段（已编辑）。', '动作1说明已编辑');
    await shot('04-actions');
    report.evidence.S09 = { actionId: S.actionId, cards: await cards.allInnerTexts() };
  });

  await step('S09B', '规则与函数：三大规则分组逐项新建（业务/身份/取值）与函数新建，校验提示、卡片内容与运行时标记', async () => {
    await openOlTab('rules');
    const panel = ols.locator('[data-ols-panel="rules"]');
    const cards = panel.locator('[data-ols="rule-card"]');
    expectEq(await cards.count(), 0, '初始没有规则卡片');
    expectEq(await panel.locator('[data-ols="function-card"]').count(), 0, '初始没有函数卡片');
    // 业务规则：空名称被拦截 → 创建带引用属性和优先级的规则
    await panel.locator('[data-ols="add-rule"]').click(); await waitDialogOpen('新建规则');
    await dialog.locator('[data-ols="create-rule-submit"]').click(); await waitDialogError('请填写规则名称。');
    await dialog.getByLabel('规则分组', { exact: true }).selectOption('business');
    await dialog.getByLabel('规则归属对象', { exact: true }).selectOption(S.obj1Id);
    await dialog.getByLabel('规则名称', { exact: true }).fill('预算超阈值需复核');
    await dialog.getByLabel('规则说明', { exact: true }).fill('项目预算超过阈值时必须进入财务复核。');
    await dialog.getByLabel('业务规则表达式', { exact: true }).fill('WHEN 项目预算 > 1000000 THEN 必须财务复核');
    await dialog.getByLabel('引用属性 项目预算', { exact: true }).check();
    await dialog.getByLabel('规则优先级', { exact: true }).fill('80');
    await dialog.getByLabel('异常处理', { exact: true }).fill('阻断提交并通知项目负责人');
    await dialog.locator('[data-ols="create-rule-submit"]').click(); await waitDialogClosed();
    await waitUntil(async () => (await cards.count()) === 1, { label: '业务规则创建成功' });
    const bCard = cards.filter({ hasText: '预算超阈值需复核' });
    const bText = await text(bCard); expectIncludes(bText, '预算超阈值需复核', '业务规则卡片名称'); expectIncludes(bText, 'WHEN 项目预算 > 1000000 THEN 必须财务复核', '业务规则表达式展示'); expectIncludes(bText, '项目预算', '业务规则引用属性标签'); expectIncludes(bText, '优先级 80', '业务规则优先级');
    S.businessRuleId = await bCard.getAttribute('data-rule-id');
    // 身份识别规则：必须选择关键属性 → normalized 策略 + 精确元组运行时 v1
    await panel.locator('[data-ols="add-rule"]').click(); await waitDialogOpen('新建规则');
    await dialog.getByLabel('规则分组', { exact: true }).selectOption('identity');
    await dialog.getByLabel('规则归属对象', { exact: true }).selectOption(S.obj1Id);
    await dialog.getByLabel('规则名称', { exact: true }).fill('项目唯一身份');
    await dialog.locator('[data-ols="create-rule-submit"]').click(); await waitDialogError('身份识别规则至少选择一个关键属性。');
    await dialog.getByLabel('关键属性 项目编号', { exact: true }).check();
    await dialog.getByLabel('匹配策略', { exact: true }).selectOption('normalized');
    await dialog.locator('[data-ols="create-rule-submit"]').click(); await waitDialogClosed();
    await waitUntil(async () => (await cards.count()) === 2, { label: '身份规则创建成功' });
    const iCard = cards.filter({ hasText: '项目唯一身份' });
    const iText = await text(iCard); expectIncludes(iText, '项目编号', '身份规则关键属性'); expectIncludes(iText, '精确元组运行时 v1', '身份规则运行时标记'); expectIncludes(iText, '匹配策略 normalized', '身份规则匹配策略');
    S.identityRuleId = await iCard.getAttribute('data-rule-id');
    // 取值规则：选择取值属性、权威来源留空、回退语义
    await panel.locator('[data-ols="add-rule"]').click(); await waitDialogOpen('新建规则');
    await dialog.getByLabel('规则分组', { exact: true }).selectOption('value');
    await dialog.getByLabel('规则归属对象', { exact: true }).selectOption(S.obj1Id);
    await dialog.getByLabel('规则名称', { exact: true }).fill('预算取值规则');
    await chooseType(dialog.getByLabel('取值属性', { exact: true }), '项目预算');
    await dialog.getByLabel('回退取值', { exact: true }).fill('以财务系统月度关账数据为准');
    await dialog.locator('[data-ols="create-rule-submit"]').click(); await waitDialogClosed();
    await waitUntil(async () => (await cards.count()) === 3, { label: '取值规则创建成功' });
    const vCard = cards.filter({ hasText: '预算取值规则' });
    const vText = await text(vCard); expectIncludes(vText, '项目预算', '取值规则属性'); expectIncludes(vText, '未指定权威来源', '取值规则权威来源'); expectIncludes(vText, '以财务系统月度关账数据为准', '取值规则回退语义');
    S.valueRuleId = await vCard.getAttribute('data-rule-id');
    expectEq(await panel.locator('[data-ols="rule-card"][data-rule-kind="business"]').count(), 1, '业务规则 1 条'); expectEq(await panel.locator('[data-ols="rule-card"][data-rule-kind="identity"]').count(), 1, '身份规则 1 条'); expectEq(await panel.locator('[data-ols="rule-card"][data-rule-kind="value"]').count(), 1, '取值规则 1 条');
    expectEq((await text(panel.locator('[data-ols-rule-count="business"]'))).trim(), '1', '业务规则分组计数'); expectEq((await text(panel.locator('[data-ols-rule-count="identity"]'))).trim(), '1', '身份规则分组计数'); expectEq((await text(panel.locator('[data-ols-rule-count="value"]'))).trim(), '1', '取值规则分组计数');
    // 函数：空名称被拦截 → 新建
    await panel.locator('[data-ols="add-function"]').click(); await waitDialogOpen('添加函数');
    await dialog.locator('[data-ols="create-function-submit"]').click(); await waitDialogError('请填写函数名称。');
    await dialog.getByLabel('函数归属对象', { exact: true }).selectOption(S.obj1Id);
    await dialog.getByLabel('函数返回类型', { exact: true }).fill('number');
    await dialog.getByLabel('函数名称', { exact: true }).fill('计算预算余量');
    await dialog.getByLabel('函数说明', { exact: true }).fill('以批准预算减去已占用预算得到预算余量。');
    await dialog.getByLabel('函数表达式', { exact: true }).fill('budget_approved - budget_committed');
    await dialog.locator('[data-ols="create-function-submit"]').click(); await waitDialogClosed();
    await waitUntil(async () => (await panel.locator('[data-ols="function-card"]').count()) === 1, { label: '函数创建成功' });
    const fCard = panel.locator('[data-ols="function-card"]');
    const fText = await text(fCard); expectIncludes(fText, '计算预算余量', '函数卡片名称'); expectIncludes(fText, '已定义 · 未执行', '函数只定义不执行标记'); expectIncludes(fText, '归属 研发项目', '函数归属'); expectIncludes(fText, '返回 number', '函数返回类型'); expectIncludes(fText, 'budget_approved - budget_committed', '函数表达式展示');
    S.functionId = await fCard.getAttribute('data-function-id');
    const ruleIds = [S.businessRuleId, S.identityRuleId, S.valueRuleId, S.functionId];
    expect(ruleIds.every(id => typeof id === 'string' && id.length > 2), `规则与函数应带稳定 id: ${JSON.stringify(ruleIds)}`);
    await shot('04b-rules-functions');
    report.evidence.S09B = { businessRuleId: S.businessRuleId, identityRuleId: S.identityRuleId, valueRuleId: S.valueRuleId, functionId: S.functionId, cards: await cards.allInnerTexts(), functions: await panel.locator('[data-ols="function-card"]').allInnerTexts() };
  });

  await step('S09C', '语义口径与数据源绑定：新建并核对业务定义/同义词/关联属性、来源与字段映射/覆盖率，总览统计实时汇总', async () => {
    // 语义口径
    await openOlTab('semantics');
    const semPanel = ols.locator('[data-ols-panel="semantics"]');
    await semPanel.locator('[data-ols="add-semantic"]').click(); await waitDialogOpen('添加语义口径');
    await dialog.locator('[data-ols="create-semantic-submit"]').click(); await waitDialogError('请填写语义口径名称。');
    await dialog.getByLabel('语义口径名称', { exact: true }).fill('项目预算执行偏差率');
    await dialog.getByLabel('语义类型', { exact: true }).selectOption('metric');
    await dialog.getByLabel('语义归属对象', { exact: true }).selectOption(S.obj1Id);
    await dialog.getByLabel('语义业务定义', { exact: true }).fill('（实际支出 - 批准预算）/ 批准预算 × 100%。');
    await dialog.getByLabel('语义同义词', { exact: true }).fill('预算偏差，预算执行偏差,预算偏差');
    await dialog.getByLabel('关联属性 项目预算', { exact: true }).check();
    await dialog.locator('[data-ols="create-semantic-submit"]').click(); await waitDialogClosed();
    await waitUntil(async () => (await semPanel.locator('[data-ols="semantic-card"]').count()) === 1, { label: '语义口径创建成功' });
    const semCard = semPanel.locator('[data-ols="semantic-card"]');
    const semText = await text(semCard); expectIncludes(semText, '项目预算执行偏差率', '语义卡片名称'); expectIncludes(semText, '指标', '语义类型标签'); expectIncludes(semText, '草稿 0.1.0', '语义随模型保存的草稿状态'); expectIncludes(semText, '项目预算', '语义关联属性'); expectIncludes(semText, '预算偏差', '语义同义词'); expectIncludes(semText, '归属 研发项目', '语义归属对象'); expectIncludes(semText, '（实际支出 - 批准预算）/ 批准预算 × 100%。', '语义词义定义');
    S.semanticId = await semCard.getAttribute('data-semantic-id');
    expect(S.semanticId.startsWith('semantic-'), `语义 id 应以 semantic- 开头: ${S.semanticId}`);
    // 数据源绑定（当前本体无来源目录 → 手填来源与来源字段）
    await openOlTab('bindings');
    const bindPanel = ols.locator('[data-ols-panel="bindings"]');
    await bindPanel.locator('[data-ols="add-binding"]').click(); await waitDialogOpen('添加数据源绑定');
    await dialog.locator('[data-ols="create-binding-submit"]').click(); await waitDialogError('请填写绑定名称。');
    await dialog.getByLabel('绑定名称', { exact: true }).fill('MES 项目台账绑定');
    await dialog.getByLabel('绑定目标对象', { exact: true }).selectOption(S.obj1Id);
    await dialog.getByLabel('绑定说明', { exact: true }).fill('从 MES 研发项目台账同步预算主数据。');
    await dialog.getByLabel('来源名称', { exact: true }).fill('MES 项目台账');
    await dialog.getByLabel('来源类型', { exact: true }).selectOption('MES');
    await dialog.getByLabel('来源实体或表', { exact: true }).fill('rd_project_master');
    await dialog.getByLabel('源主键', { exact: true }).fill('project_id');
    await dialog.getByLabel('来源修订', { exact: true }).fill('rev-2026-12');
    await dialog.getByLabel('映射属性 项目阶段', { exact: true }).uncheck();
    await dialog.getByLabel('映射属性 评审状态', { exact: true }).uncheck();
    await dialog.getByLabel('源字段 项目编号', { exact: true }).fill('rd_project_code');
    await dialog.getByLabel('源字段 项目预算', { exact: true }).fill('rd_budget');
    await dialog.locator('[data-ols="create-binding-submit"]').click(); await waitDialogClosed();
    await waitUntil(async () => (await bindPanel.locator('[data-ols="binding-card"]').count()) === 1, { label: '数据源绑定创建成功' });
    const bindCard = bindPanel.locator('[data-ols="binding-card"]');
    const bindText = await text(bindCard);
    for (const needle of ['MES 项目台账绑定', 'MES', 'MES 项目台账', 'rd_project_master', '主键 project_id', '修订 rev-2026-12', '研发项目', 'rd_project_code', 'rd_budget', '2/4', '50%']) expectIncludes(bindText, needle, `绑定卡片包含 ${needle}`);
    expectEq(await bindCard.locator('.ols-binding-coverage').getAttribute('aria-label'), '属性映射覆盖率 50%', '绑定覆盖率标签');
    expectEq(await bindCard.locator('tbody tr').count(), 2, '绑定只包含选中的 2 条映射');
    expect(!(await text(bindCard)).includes('项目阶段') && !(await text(bindCard)).includes('评审状态'), '未勾选的属性不应出现在映射表');
    S.bindingId = await bindCard.getAttribute('data-binding-id');
    expect(S.bindingId.startsWith('binding-'), `绑定 id 应以 binding- 开头: ${S.bindingId}`);
    await shot('04c-semantics-bindings');
    // 总览七项统计应从真实工作草稿实时汇总
    await openOlTab('overview');
    await ols.locator('[data-ols="overview-stats"]').waitFor({ state: 'visible', timeout: 10000 });
    const stat = async (key) => (await text(ols.locator(`[data-ols-stat="${key}"] strong`))).trim();
    const stats = { objects: await stat('objects'), interfaces: await stat('interfaces'), relations: await stat('relations'), actions: await stat('actions'), rules: await stat('rules'), semantics: await stat('semantics'), bindings: await stat('bindings') };
    expectEq(stats, { objects: '2', interfaces: '1', relations: '2', actions: '1', rules: '4', semantics: '1', bindings: '1' }, '本体概览实时统计（规则与函数合并计数）');
    expectIncludes(await text(ols.locator('[data-ols-stat="rules"]')), '3 条规则 · 1 个函数', '总览规则统计拆分说明');
    const tabs = await ols.locator('[data-ols-tab]').evaluateAll(els => els.map(el => ({ id: el.getAttribute('data-ols-tab'), text: (el.innerText || '').replace(/\s+/g, ' ').trim() })));
    expectEq(tabs.map(t => t.id), ['overview', 'objects', 'interfaces', 'relations', 'actions', 'rules', 'semantics', 'bindings', 'versions'], '九个页签的固定顺序');
    expect(tabs.find(t => t.id === 'rules')?.text.includes('4'), '规则与函数页签计数应为 4'); expect(tabs.find(t => t.id === 'semantics')?.text.includes('1'), '语义口径页签计数应为 1'); expect(tabs.find(t => t.id === 'bindings')?.text.includes('1'), '数据源绑定页签计数应为 1');
    report.evidence.S09C = { semanticId: S.semanticId, bindingId: S.bindingId, bindingText: bindText, stats, tabs };
  });

  await step('S10', '保存草稿 #1：UI 保存 → 内核命令 committed → API 目录/记录读回并逐项核对定义保真', async () => {
    expectIncludes(await statusText(), '有未保存修改', '保存前状态');
    const cmd = await clickSaveAndWait();
    const notice = await noticeText(); expect(/读回修订/.test(notice) || notice.length > 0, `保存后应有明确回执提示，实际: ${JSON.stringify(notice)}`);
    const saveMeta = cmd.response?.receipt || {};
    let draft; let items;
    await waitUntil(async () => { items = await listModels(S.ontologyId); draft = items.find(i => i.status === 'draft'); return draft && (saveMeta.revision === undefined || draft.revision === saveMeta.revision); }, { timeout: 10000, label: 'API 目录出现草稿记录且修订与回执一致', describe: () => items.map(i => ({ version: i.version, revision: i.revision, status: i.status, active: i.active })) });
    expectEq(normVersion(draft.version), '1.0', '新本体首个版本应为 1.0'); expectEq(items.length, 1, '此时仅应有 1 条版本记录');
    S.ver10 = draft.version;
    const rec = await readRecord(S.ontologyId, draft.version, draft.revision);
    expectEq(rec.status, 'draft', '内核记录状态为 draft'); expectEq(rec.revision, draft.revision, '按修订读回一致');
    const shape = assertWorkbenchDefinition(rec.definition, '保存#1');
    S.firstRevision = draft.revision;
    report.evidence.S10 = { command: { httpStatus: cmd.httpStatus, state: cmd.response?.state, receipt: saveMeta }, notice, directoryItem: { version: draft.version, revision: draft.revision, status: draft.status, active: draft.active, activeInModel: draft.activeInModel }, shape };
    await shot('05-draft-saved');
  });

  await step('S11', '未保存修改保护与放弃修改：dirty 时返回目录被拦截；放弃修改恢复已保存内容并清除临时属性', async () => {
    await openOlTab('objects'); await selectObject('研发项目');
    const detail = objDetail(); const rows = propRows();
    await detail.getByLabel('新属性名称', { exact: true }).fill('废弃字段');
    await chooseType(detail.getByLabel('新属性类型', { exact: true }), '文本');
    await detail.locator('[data-ols="add-property"]').click(); await waitUntil(async () => (await rows.count()) === 5, { label: '临时属性 废弃字段 已添加（dirty）' });
    expectIncludes(await statusText(), '有未保存修改', 'dirty 状态');
    await ols.locator('[data-ols="back-catalog"]').click();
    await waitWsError('未保存修改');
    expect(await ols.locator('[data-ols="workspace"]').isVisible(), 'dirty 时返回目录被拦截，仍停留在工作区');
    expectEq(await ols.locator('[data-ols="catalog"]').count(), 0, 'dirty 时不应显示目录');
    const discard = ols.getByRole('button', { name: '放弃修改', exact: true }); await discard.waitFor({ state: 'visible', timeout: 5000 });
    await discard.click();
    await waitUntil(async () => (await statusText()) === '草稿' && (await rows.count()) === 4 && !(await text(detail)).includes('废弃字段'), { timeout: 10000, label: '放弃修改后恢复已保存的 4 个属性且状态为草稿', describe: async () => ({ status: await statusText(), error: await wsError() }) });
    expect(!(await ols.locator('[data-ols="save"]').isDisabled()) === false, '放弃后无 dirty，保存按钮应禁用');
    expect(!(await ols.getByRole('button', { name: '放弃修改', exact: true }).count()) || !(await ols.getByRole('button', { name: '放弃修改', exact: true }).isVisible().catch(() => false)), '放弃修改按钮应隐藏');
    report.evidence.S11 = { status: await statusText(), errorCleared: await wsError() };
  });

  await step('S12', '发布校验（校验草稿）：通过后启用“发布生效”；修改后校验失效需重新校验', async () => {
    const resultText = await validateDraft();
    expect(/校验通过/.test(resultText), '校验结果应为通过');
    expect(!(await ols.locator('[data-ols="publish"]').isDisabled()), '校验通过且草稿干净时发布按钮应可用');
    // 修改 → 发布按钮重新禁用；放弃修改 → 校验状态被清除，需重新校验
    await openOlTab('objects'); await selectObject('研发需求');
    const detail = objDetail();
    await detail.getByLabel('对象类型说明', { exact: true }).fill('临时说明（将放弃）');
    await waitUntil(async () => (await ols.locator('[data-ols="publish"]').isDisabled()), { label: '编辑后发布按钮禁用' });
    expect(!(await ols.locator('[data-ols="validate"]').isDisabled()) === false, 'dirty 时校验按钮应禁用');
    await ols.getByRole('button', { name: '放弃修改', exact: true }).click();
    // 切回总览再断言校验结果已清空（.ols-check 只在总览面板渲染；在别的页签 count()===0 会是假阴性）。
    await openOlTab('overview');
    await waitUntil(async () => (await statusText()) === '草稿' && (await ols.locator('.ols-check[data-ols="check-result"]').count()) === 0, { label: '放弃修改后校验结果清空' });
    expect(await ols.locator('[data-ols="publish"]').isDisabled(), '放弃修改后需重新校验才能发布');
    const again = await validateDraft();
    expect(!(await ols.locator('[data-ols="publish"]').isDisabled()), '重新校验通过后发布按钮可用');
    report.evidence.S12 = { resultText, again };
  });

  await step('S13', '创建新版本 v1.1（复制当前草稿）→ 保存草稿 #2 → 内核出现 1.0/1.1 两个草稿且 id/属性/接口/关系/动作全部保真', async () => {
    await ols.locator('[data-ols="new-version"]').click(); await waitDialogOpen('创建新版本');
    const vInput = dialogField('新版本号'); expectEq(await vInput.inputValue(), '1.1', '新版本号默认按次版本号 +1');
    await vInput.fill('1.1');
    await submitVersionDialogAndWait();
    await waitUntil(async () => (await text(ols.locator('.ols-hero-meta'))).includes('版本 v1.1'), { label: '工作区切到新版本 v1.1' });
    let items = await listModels(S.ontologyId); expectEq(items.map(i => normVersion(i.version)).sort(), ['1.0'], '创建新版本未保存前内核目录不应出现 1.1');
    const cmd = await clickSaveAndWait();
    let d11;
    await waitUntil(async () => { items = await listModels(S.ontologyId); d11 = items.find(i => normVersion(i.version) === '1.1'); return d11 && d11.status === 'draft' && (cmd.response?.receipt?.revision === undefined || d11.revision === cmd.response.receipt.revision); }, { timeout: 10000, label: '内核目录出现 1.1 草稿', describe: () => items.map(i => ({ version: i.version, revision: i.revision, status: i.status, active: i.active })) });
    S.d11 = [{ version: d11.version, revision: d11.revision }];
    const d10 = items.find(i => normVersion(i.version) === '1.0');
    expectEq([normVersion(d11.version), d11.status, d11.active], ['1.1', 'draft', false], '1.1 草稿条目');
    expectEq([d10.status, d10.revision], ['draft', S.firstRevision], '旧草稿 1.0 保持原样');
    const rec11 = await readRecord(S.ontologyId, d11.version, d11.revision);
    const shape = assertWorkbenchDefinition(rec11.definition, '保存#2(1.1草稿)');
    report.evidence.S13 = { command: { httpStatus: cmd.httpStatus, state: cmd.response?.state, receipt: cmd.response?.receipt }, directory: items.map(i => ({ version: i.version, revision: i.revision, status: i.status, active: i.active })), shape };
  });

  await step('S14', '校验并发布 v1.1：内核 1.1 → published 且生效（active）、1.0 仍为草稿未生效、对象 id 未被重写', async () => {
    await openOlTab('overview');
    await validateDraft();
    const pub = await publishDraft();
    const items = await listModels(S.ontologyId); const map = latestByVersion(items);
    const d10 = map.get('1.0'); const d11 = map.get('1.1');
    expectEq([d11.status, d11.active, d11.activeInModel], ['published', true, true], '1.1 发布后应为 published 且生效');
    expectEq([normVersion(d10.version), d10.status, d10.active], ['1.0', 'draft', false], '1.0 旧草稿仍为草稿且不生效');
    expectEq(d11.revision, S.d11[0].revision + 1, '发布产生 +1 修订');
    const rec = await readRecord(S.ontologyId, d11.version, d11.revision);
    expectEq(rec.status, 'published', '1.1 内核记录状态');
    const shape = assertWorkbenchDefinition(rec.definition, '发布@1.1');
    const rec10 = await readRecord(S.ontologyId, d10.version, d10.revision);
    expectEq(rec10.status, 'draft', '1.0 记录未受影响');
    S.d11rev = d11.revision; S.d11digest = rec.digest;
    report.evidence.S14 = { command: { httpStatus: pub.httpStatus, state: pub.response?.state, receipt: pub.response?.receipt }, directory: items.map(i => ({ version: i.version, revision: i.revision, status: i.status, active: i.active, activeInModel: i.activeInModel })), shape };
    await shot('06-published');
  });

  await step('S15', '发布后不可变保护：UI 只读（输入/删除/校验/发布/保存禁用）+ API saveModel 拒绝篡改且摘要不变 + 重复发布幂等不产生新修订', async () => {
    expectEq(await statusText(), '已发布', '发布后状态徽标');
    await openOlTab('objects'); await selectObject('研发项目');
    const detail = objDetail();
    const checks = {
      nameInputDisabled: await detail.getByLabel('对象类型名称', { exact: true }).isDisabled(),
      addObjectDisabled: await objectsPanel().locator('[data-ols="add-object"]').isDisabled(),
      deleteObjectDisabled: await objectsPanel().locator('[data-ols="delete-object"]').isDisabled(),
      addPropertyDisabled: await detail.locator('[data-ols="add-property"]').isDisabled(),
      propNameDisabled: await detail.getByLabel('新属性名称', { exact: true }).isDisabled(),
      removePropertyDisabled: await propRows().first().getByRole('button', { name: '移除', exact: true }).isDisabled(),
    };
    for (const [key, val] of Object.entries(checks)) expect(val === true, `发布后应只读: ${key} 应为 disabled，实际 ${val}`);
    expect(await ols.locator('[data-ols="save"]').isDisabled(), '发布后保存草稿按钮应禁用');
    expect(await ols.locator('[data-ols="validate"]').isDisabled(), '发布后校验按钮应禁用');
    expect(await ols.locator('[data-ols="publish"]').isDisabled(), '已发布版本发布按钮应禁用');
    for (const tab of ['interfaces', 'relations', 'actions']) { await openOlTab(tab); expect(!(await ols.locator(`[data-ols-panel="${tab}"]`).getByRole('button', { name: /添加|删除/ }).first().isEnabled().catch(() => false)) , `${tab} 页签在已发布版本中新增/删除按钮应禁用`); }
    // API：saveModel 篡改已发布版本 → MODEL_IMMUTABLE / 拒绝，摘要不变
    const items = await listModels(S.ontologyId); const d11 = latestByVersion(items).get('1.1');
    const before = await readRecord(S.ontologyId, d11.version, d11.revision);
    const tampered = JSON.parse(JSON.stringify(before.definition));
    tampered.sections.source.working.objects[0].name = '被篡改的对象名';
    const tamper = await sendCommand({ operationId: randomUUID(), expectedRevision: before.revision, kind: 'saveModel', payload: tampered });
    expect(tamper.state !== 'committed', `saveModel 不应改写已发布版本，实际: ${JSON.stringify(tamper.raw).slice(0, 400)}`);
    expect(/MODEL_IMMUTABLE|IMMUTABLE|PUBLISH/i.test(String(tamper.code || '')), `已发布版本保存应被明确拒绝（MODEL_IMMUTABLE），实际 code=${tamper.code} http=${tamper.httpStatus}`);
    const after = await readRecord(S.ontologyId, d11.version, d11.revision);
    expectEq([after.digest, after.revision, after.status, after.definition.sections.source.working.objects[0].name], [before.digest, before.revision, 'published', '研发项目'], '被拒绝的篡改不得改变已发布记录');
    expectEq((await listModels(S.ontologyId)).length, items.length, '被拒绝的篡改不得新增修订记录');
    // API：重复发布已发布版本 → 幂等（already=true，不产生新修订）
    const republish = await sendCommand({ operationId: randomUUID(), expectedRevision: before.revision, kind: 'publishModel', payload: { modelId: S.ontologyId, version: d11.version } });
    expect(republish.state === 'committed' && republish.already === true && republish.revision === before.revision, `重复发布应为幂等成功（already=true，修订不变），实际: ${JSON.stringify(republish.raw).slice(0, 400)}`);
    expectEq((await listModels(S.ontologyId)).length, items.length, '重复发布不得新增修订记录');
    report.evidence.S15 = { uiReadonly: checks, tamper: { httpStatus: tamper.httpStatus, state: tamper.state, code: tamper.code }, republish: { httpStatus: republish.httpStatus, state: republish.state, already: republish.already, revision: republish.revision, receipt: republish.receipt }, digestUnchanged: after.digest === before.digest };
  });

  await step('S16', '版本历史：列出 1.0 草稿 / 1.1 已发布；“查看此版本”打开的是钉住修订的只读历史快照', async () => {
    await openOlTab('versions'); await waitVersionsLoaded();
    const rows = await ols.locator('[data-ols-panel="versions"] tbody tr').allInnerTexts();
    expect(rows.some(t => /v1\.0/.test(t) && /草稿/.test(t)), `版本表应包含 v1.0 草稿: ${JSON.stringify(rows)}`);
    expect(rows.some(t => /v1\.1/.test(t) && /已发布/.test(t) && /当前打开/.test(t)), `版本表应包含 v1.1 已发布(当前打开): ${JSON.stringify(rows)}`);
    await shot('07-versions');
    const row10 = await versionRow('v1.0');
    expect(await row10.getByRole('button', { name: '查看此版本', exact: true }).isEnabled(), '非当前版本行应可点击“查看此版本”');
    await row10.getByRole('button', { name: '查看此版本', exact: true }).click();
    await waitUntil(async () => (await text(ols.locator('.ols-hero-meta'))).includes('版本 v1.0'), { timeout: 15000, label: '切换到 v1.0 历史快照' });
    await waitUntil(async () => (await ols.locator('.ols-loading').count()) === 0, { label: '历史快照加载完成' });
    await openOlTab('objects'); await selectObject('研发项目');
    const detail = objDetail();
    const historical = { nameDisabled: await detail.getByLabel('对象类型名称', { exact: true }).isDisabled(), addPropertyDisabled: await detail.locator('[data-ols="add-property"]').isDisabled(), saveDisabled: await ols.locator('[data-ols="save"]').isDisabled(), validateDisabled: await ols.locator('[data-ols="validate"]').isDisabled(), statusBadge: await statusText() };
    expect(historical.nameDisabled && historical.addPropertyDisabled, `历史版本应以只读方式打开（不得编辑）: ${JSON.stringify(historical)}`);
    expect(historical.saveDisabled && historical.validateDisabled, `历史版本保存/校验按钮应禁用: ${JSON.stringify(historical)}`);
    expectEq(historical.statusBadge, '草稿', '历史草稿快照徽标仍为草稿但只读');
    await shot('08-historical-readonly');
    report.evidence.S16 = { rows, historical };
    // 返回目录（干净状态允许）
    await ols.locator('[data-ols="back-catalog"]').click();
    await waitUntil(async () => (await ols.locator('[data-ols="catalog"]').isVisible().catch(() => false)) && (await ols.locator('[data-ols="domain-card"]').count()) >= 2, { timeout: 15000, label: '返回领域目录' });
  });

  await step('S17', '刷新后持久化 + P0-1 回归：目录卡片反映内核状态；从目录重新打开草稿可继续编辑（非只读），保存 #3 后 1.0 修订递增', async () => {
    await reloadWorkbench('S17');
    await page.locator('[data-testid="metaontoos-center-ONTO"]').click();
    const sr = await searchCatalogFor(S.ontologyId);
    const card = sr.locator(`[data-ols="ontology-card"][data-model-id="${S.ontologyId}"]`);
    await card.waitFor({ state: 'visible', timeout: 10000 });
    const summaryRetries = await waitCatalogCardReady(card, 'S17');
    const cardText = await text(card);
    expectIncludes(cardText, S.name, '目录卡片应显示本体名称');
    expectEq([/草稿/.test(cardText), /v1\.0/.test(cardText), /2 对象类型/.test(cardText), /2 关系/.test(cardText), /1 接口/.test(cardText)], [true, true, true, true, true], `目录卡片应反映内核草稿 1.0 的结构（2 对象类型/2 关系/1 接口）: ${cardText}`);
    await shot('09-catalog-after-reload');
    await card.click();
    await ols.locator(`[data-ols="workspace"][data-model-id="${S.ontologyId}"]`).waitFor({ state: 'visible', timeout: 15000 });
    await waitUntil(async () => (await ols.locator('.ols-hero h1').count()) > 0 && (await ols.locator('.ols-loading').count()) === 0, { timeout: 20000, label: '刷新后重开草稿编辑器加载完成' });
    const reentry = { statusBadge: await statusText(), heroMeta: await text(ols.locator('.ols-hero-meta')) };
    await openOlTab('objects'); await selectObject('研发项目');
    reentry.nameInputDisabled = await objDetail().getByLabel('对象类型名称', { exact: true }).isDisabled();
    reentry.addObjectDisabled = await objectsPanel().locator('[data-ols="add-object"]').isDisabled();
    reentry.addPropertyDisabled = await objDetail().locator('[data-ols="add-property"]').isDisabled();
    reentry.saveDisabled = await ols.locator('[data-ols="save"]').isDisabled();
    report.evidence.S17 = { cardText, cardLoaded: true, summaryRetries, reentry };
    expectIncludes(reentry.heroMeta, '版本 v1.0', '目录重新打开应指向最新草稿版本 1.0');
    expectIncludes(reentry.heroMeta, `修订 ${S.firstRevision}`, '重新打开应读到 1.0 的最新修订');
    expectEq(reentry.statusBadge, '草稿', 'P0-1: 从目录重新打开草稿后状态应为「草稿」，而非被钉死的只读历史快照');
    expect(reentry.nameInputDisabled === false && reentry.addObjectDisabled === false && reentry.addPropertyDisabled === false, `P0-1: 从目录重新打开草稿后编辑器不应只读（输入/添加按钮被禁用）: ${JSON.stringify(reentry)}`);
    // 继续编辑：为 研发需求 增加 需求优先级（数值，非必填）
    await selectObject('研发需求');
    const detail = objDetail(); const rows = propRows();
    await detail.getByLabel('新属性名称', { exact: true }).fill('需求优先级'); await chooseType(detail.getByLabel('新属性类型', { exact: true }), '数值');
    if (await detail.locator('.ols-inline-form input[type="checkbox"]').isChecked()) await detail.locator('.ols-inline-form input[type="checkbox"]').uncheck();
    await detail.locator('[data-ols="add-property"]').click();
    await waitUntil(async () => (await rows.count()) === 1 && (await text(rows.first())).includes('需求优先级'), { label: '为研发需求新增属性 需求优先级' });
    expectIncludes(await statusText(), '有未保存修改', '重开后编辑应进入 dirty 状态');
    const cmd = await clickSaveAndWait(); S.cmdSave3 = { operationId: cmd.operationId, request: cmd.request, response: cmd.response };
    let d10;
    await waitUntil(async () => { const map = latestByVersion(await listModels(S.ontologyId)); d10 = map.get('1.0'); return d10 && d10.revision === S.firstRevision + 1; }, { timeout: 10000, label: '1.0 草稿修订号递增' });
    const rec = await readRecord(S.ontologyId, d10.version, d10.revision);
    const shape = assertWorkbenchDefinition(rec.definition, '保存#3(重开草稿后继续编辑)', { obj2Priority: true });
    const map = latestByVersion(await listModels(S.ontologyId));
    expectEq([map.get('1.1').status, map.get('1.1').active], ['published', true], '重开草稿编辑保存不得影响生效版本 1.1');
    S.d10 = { version: d10.version, revision: d10.revision }; S.rev10 = d10.revision;
    report.evidence.S17 = { ...report.evidence.S17, command: { httpStatus: cmd.httpStatus, state: cmd.response?.state, receipt: cmd.response?.receipt }, shape, d10: { revision: d10.revision } };
    await shot('10-reopened-draft-edited');
  });

  await step('S18', '幂等与操作查询：重放同一 saveModel 命令（同 operationId）返回原回执、不产生新修订；同 operationId 不同载荷被拒绝；GET /operations/{id} 可查', async () => {
    const original = S.cmdSave3;
    const itemsBefore = (await listModels(S.ontologyId)).map(i => ({ version: i.version, revision: i.revision, status: i.status }));
    const replay = await sendCommand(original.request);
    expectEq(replay.state, 'committed', '重放已完成命令应返回 committed');
    // 内核契约（backend/src/ontology-kernel/service.ts:63-81,160）：同 operationId + 同 digest 直接返回
    // prior.result（即原始回执，不附带 already 字段）；already:true 只用于「对一个已 published 版本用新
    // operationId 再次 publishModel」（service.ts:101，已由 S15 断言）。因此这里断言重放结果与原回执逐字段相同。
    expectEq({ state: replay.state, operationId: replay.operationId, receipt: replay.receipt }, { state: 'committed', operationId: original.operationId, receipt: original.response.receipt }, '重放响应应与原回执逐字段一致（state/operationId/receipt）');
    expectEq(replay.revision, original.response.receipt.revision, '重放回执修订应与原回执一致');
    expectEq((await listModels(S.ontologyId)).map(i => ({ version: i.version, revision: i.revision, status: i.status })), itemsBefore, '重放不得新增任何修订记录');
    // 同 operationId 不同载荷 → OPERATION_CONFLICT
    const divergent = JSON.parse(JSON.stringify(original.request)); divergent.expectedRevision = 0;
    const conflictOp = await sendCommand(divergent);
    expect(conflictOp.state !== 'committed' && String(conflictOp.code).includes('OPERATION_CONFLICT'), `同 operationId 不同载荷应被拒绝为 OPERATION_CONFLICT，实际: ${JSON.stringify(conflictOp.raw).slice(0, 400)}`);
    const opRes = await api(`/operations/${encodeURIComponent(original.operationId)}`);
    expectEq(opRes.status, 200, 'GET /operations/{id} 应返回 200');
    const opText = JSON.stringify(opRes.body);
    expectIncludes(opText, original.operationId, '操作记录应包含 operationId');
    expectEq((await listModels(S.ontologyId)).map(i => ({ version: i.version, revision: i.revision, status: i.status })), itemsBefore, '冲突重放不得改变目录');
    report.evidence.S18 = { replay: { state: replay.state, operationId: replay.operationId, already: replay.already, revision: replay.revision, receipt: replay.receipt, originalReceipt: original.response.receipt, note: '内核同 operationId 重放返回 prior.result（无 already）；already:true 仅用于新 operationId 重复发布已发布版本，见 S15' }, operationConflict: { state: conflictOp.state, code: conflictOp.code }, operationLookup: { status: opRes.status, keys: Object.keys(opRes.body || {}) } };
  });

  await step('S19', '基于草稿 1.0 创建版本 v1.2：复制内容（含需求优先级）并新增对象 研发缺陷 → 保存草稿 → 校验 → 发布；1.2 生效、1.1 保留为历史已发布、1.0 仍为草稿', async () => {
    // 当前编辑器在草稿 1.0（干净、可写）
    expectEq(await statusText(), '草稿', '创建 1.2 前应处于干净草稿');
    await ols.locator('[data-ols="new-version"]').click(); await waitDialogOpen('创建新版本');
    await dialogField('新版本号').fill('1.2');
    await submitVersionDialogAndWait();
    await waitUntil(async () => (await text(ols.locator('.ols-hero-meta'))).includes('版本 v1.2'), { label: '工作区切到 v1.2 未保存草稿' });
    let items = await listModels(S.ontologyId); expect(!latestByVersion(items).has('1.2'), '1.2 保存前不应出现在内核目录');
    // 新增对象 研发缺陷
    await openOlTab('objects'); const panel = objectsPanel();
    await waitUntil(async () => (await panel.locator('.ols-nav-list li button').count()) === 2, { label: '1.2 复制了 2 个对象类型' });
    await panel.locator('[data-ols="add-object"]').click(); await waitDialogOpen('添加对象类型');
    await dialogField('对象类型名称').fill('研发缺陷'); await dialogField('英文 key（可选）').fill('E2EDefect'); await dialogField('说明').fill('研发过程中发现的缺陷项（1.2 新增）。');
    await dialog.locator('[data-ols="create-object-submit"]').click(); await waitDialogClosed();
    await waitUntil(async () => (await panel.locator('.ols-nav-list li button').count()) === 3, { label: '1.2 新增对象 研发缺陷' });
    S.obj3Id = await selectObject('研发缺陷'); expect(S.obj3Id.startsWith('obj-') && ![S.obj1Id, S.obj2Id].includes(S.obj3Id), `研发缺陷应自动生成新的 obj- id: ${S.obj3Id}`);
    const cmdSave = await clickSaveAndWait();
    let d12;
    await waitUntil(async () => { items = await listModels(S.ontologyId); d12 = latestByVersion(items).get('1.2'); return d12 && d12.status === 'draft' && (cmdSave.response?.receipt?.revision === undefined || d12.revision === cmdSave.response.receipt.revision); }, { timeout: 10000, label: '内核目录出现 1.2 草稿', describe: () => items.map(i => ({ version: i.version, revision: i.revision, status: i.status })) });
    expectEq([d12.status, d12.active], ['draft', false], '1.2 保存后为草稿未生效');
    const recDraft = await readRecord(S.ontologyId, d12.version, d12.revision);
    const shapeDraft = assertWorkbenchDefinition(recDraft.definition, '保存#4(1.2草稿)', { objectCount: 3, objectIds: [S.obj1Id, S.obj2Id, S.obj3Id], obj2Priority: true, extraObject: true });
    await openOlTab('overview');
    await validateDraft();
    const pub = await publishDraft();
    const mapNow = latestByVersion(await listModels(S.ontologyId));
    const d10 = mapNow.get('1.0'); const d11 = mapNow.get('1.1'); const d12Now = mapNow.get('1.2');
    expectEq([d12Now.status, d12Now.active, d12Now.activeInModel], ['published', true, true], '1.2 发布后应为 published 且生效');
    expectEq([d11.status, d11.active, d11.activeInModel], ['published', false, false], '1.1 应保留为历史已发布（不生效）');
    expectEq([d10.status, d10.active], ['draft', false], '1.0 仍为草稿');
    expectEq(d12Now.revision, d12.revision + 1, '1.2 发布修订 +1');
    const recPub = await readRecord(S.ontologyId, d12Now.version, d12Now.revision);
    const shapePub = assertWorkbenchDefinition(recPub.definition, '发布@1.2', { objectCount: 3, objectIds: [S.obj1Id, S.obj2Id, S.obj3Id], obj2Priority: true, extraObject: true });
    expectEq(recPub.status, 'published', '1.2 内核状态 published');
    // 历史已发布 1.1 仍为发布时内容（2 对象、无需求优先级、digest 未变）
    const rec11 = await readRecord(S.ontologyId, d11.version, d11.revision);
    expectEq([rec11.status, rec11.digest], ['published', S.d11digest], '已发布 1.1 的摘要不得变化');
    expectEq(workingOf(rec11.definition).objects.length, 2, '1.1 仍为发布时的 2 个对象');
    S.d12rev = d12Now.revision; S.d12digest = recPub.digest; S.d11pub = { version: d11.version, revision: d11.revision };
    report.evidence.S19 = { save: { httpStatus: cmdSave.httpStatus, state: cmdSave.response?.state, receipt: cmdSave.response?.receipt }, publish: { httpStatus: pub.httpStatus, state: pub.response?.state, receipt: pub.response?.receipt }, directory: [...mapNow.values()].map(i => ({ version: i.version, revision: i.revision, status: i.status, active: i.active, activeInModel: i.activeInModel })), shapeDraft, shapePub };
    await shot('11-v1.2-published');
  });

  await step('S20', '版本历史与历史只读：1.2 发布后版本表含 3 个版本；查看 1.1（历史已发布）与 1.0（历史草稿）均只读；返回目录重开仍可编辑草稿 1.0', async () => {
    await openOlTab('versions'); await waitVersionsLoaded();
    const rows = await ols.locator('[data-ols-panel="versions"] tbody tr').allInnerTexts();
    expectEq(rows.length, 3, `版本表应有 3 行: ${JSON.stringify(rows)}`);
    expect(rows.some(t => /v1\.0/.test(t) && /草稿/.test(t)), '版本表含 v1.0 草稿'); expect(rows.some(t => /v1\.1/.test(t) && /已发布/.test(t) && /—/.test(t)), '版本表含 v1.1 已发布（非生效）'); expect(rows.some(t => /v1\.2/.test(t) && /已发布/.test(t) && /当前打开/.test(t)), '版本表含 v1.2 已发布（当前打开）');
    await shot('12-versions-three');
    // 查看历史已发布 1.1（钉住修订的只读快照）
    await (await versionRow('v1.1')).getByRole('button', { name: '查看此版本', exact: true }).click();
    await waitUntil(async () => (await text(ols.locator('.ols-hero-meta'))).includes('版本 v1.1'), { timeout: 15000, label: '切到 v1.1 历史快照' });
    await waitUntil(async () => (await ols.locator('.ols-loading').count()) === 0, { label: 'v1.1 历史快照加载完成' });
    await openOlTab('objects'); await selectObject('研发项目');
    const publishedView = { heroMeta: await text(ols.locator('.ols-hero-meta')), statusBadge: await statusText(), nameDisabled: await objDetail().getByLabel('对象类型名称', { exact: true }).isDisabled(), addObjectDisabled: await objectsPanel().locator('[data-ols="add-object"]').isDisabled(), saveDisabled: await ols.locator('[data-ols="save"]').isDisabled(), validateDisabled: await ols.locator('[data-ols="validate"]').isDisabled() };
    expectIncludes(publishedView.heroMeta, '修订 2', '查看的 1.1 应为最新发布的修订 2');
    expectEq([publishedView.statusBadge, publishedView.nameDisabled, publishedView.addObjectDisabled, publishedView.saveDisabled, publishedView.validateDisabled], ['已发布', true, true, true, true], `历史已发布版本应为只读快照: ${JSON.stringify(publishedView)}`);
    expectEq(await objectsPanel().locator('.ols-nav-list li button').count(), 2, '历史 1.1 只有 2 个对象类型（不含 1.2 新增的研发缺陷）');
    await shot('13-historical-published-readonly');
    // 查看历史草稿 1.0（钉住修订的只读快照）
    await openOlTab('versions'); await waitVersionsLoaded();
    await (await versionRow('v1.0')).getByRole('button', { name: '查看此版本', exact: true }).click();
    await waitUntil(async () => (await text(ols.locator('.ols-hero-meta'))).includes('版本 v1.0'), { timeout: 15000, label: '切到 v1.0 历史快照' });
    await waitUntil(async () => (await ols.locator('.ols-loading').count()) === 0, { label: 'v1.0 历史快照加载完成' });
    await openOlTab('objects'); await selectObject('研发项目');
    const draftView = { heroMeta: await text(ols.locator('.ols-hero-meta')), nameDisabled: await objDetail().getByLabel('对象类型名称', { exact: true }).isDisabled(), addPropertyDisabled: await objDetail().locator('[data-ols="add-property"]').isDisabled(), saveDisabled: await ols.locator('[data-ols="save"]').isDisabled() };
    expectIncludes(draftView.heroMeta, `修订 ${S.rev10}`, '查看的 1.0 应为最新修订');
    expectEq([draftView.nameDisabled, draftView.addPropertyDisabled, draftView.saveDisabled], [true, true, true], `历史草稿快照应只读: ${JSON.stringify(draftView)}`);
    await shot('14-historical-draft-readonly');
    // 返回目录，重开 → 草稿 1.0 仍可继续编辑（不是历史钉住快照）
    await ols.locator('[data-ols="back-catalog"]').click();
    await waitUntil(async () => (await ols.locator('[data-ols="catalog"]').isVisible().catch(() => false)), { timeout: 15000, label: '返回领域目录' });
    await openOntologyFromCatalog(S.ontologyId);
    await openOlTab('objects'); await selectObject('研发项目');
    const reopened = { heroMeta: await text(ols.locator('.ols-hero-meta')), statusBadge: await statusText(), nameDisabled: await objDetail().getByLabel('对象类型名称', { exact: true }).isDisabled(), addPropertyDisabled: await objDetail().locator('[data-ols="add-property"]').isDisabled() };
    expectIncludes(reopened.heroMeta, '版本 v1.0', '目录重开最新草稿 1.0');
    expectEq([reopened.statusBadge, reopened.nameDisabled, reopened.addPropertyDisabled], ['草稿', false, false], `目录重开草稿应恢复可编辑（非只读）: ${JSON.stringify(reopened)}`);
    report.evidence.S20 = { rows, publishedView, draftView, reopened };
  });

  await step('S21', 'API 版本回滚/切换：activateModel 把生效指针切回 1.1（只移动指针，不改写任何版本），再切回 1.2；草稿不可激活', async () => {
    const items = await listModels(S.ontologyId); const map = latestByVersion(items);
    const d10 = map.get('1.0'), d11 = map.get('1.1'), d12 = map.get('1.2');
    const before11 = await readRecord(S.ontologyId, d11.version, d11.revision); const before12 = await readRecord(S.ontologyId, d12.version, d12.revision); const before10 = await readRecord(S.ontologyId, d10.version, d10.revision);
    // 先验证草稿不可激活
    const rejectDraft = await sendCommand({ operationId: randomUUID(), expectedRevision: d12.revision, kind: 'activateModel', payload: { modelId: S.ontologyId, version: d10.version } });
    expect(rejectDraft.state !== 'committed' && String(rejectDraft.code).includes('MODEL_NOT_PUBLISHED'), `激活草稿应被拒绝为 MODEL_NOT_PUBLISHED，实际: ${JSON.stringify(rejectDraft.raw).slice(0, 400)}`);
    // 回滚：生效 1.2 → 切到 1.1（expectedRevision = 当前生效记录 1.2 的修订）
    const rollback = await sendCommand({ operationId: randomUUID(), expectedRevision: d12.revision, kind: 'activateModel', payload: { modelId: S.ontologyId, version: d11.version } });
    expectEq([rollback.state, rollback.revision], ['committed', d11.revision], '回滚到 1.1 应 committed，回执修订为目标 1.1 的修订');
    let after = latestByVersion(await listModels(S.ontologyId));
    expectEq([after.get('1.1').active, after.get('1.1').activeInModel, after.get('1.2').active, after.get('1.2').status, after.get('1.0').status], [true, true, false, 'published', 'draft'], '回滚后仅 1.1 生效，1.2 仍为已发布历史');
    // 过期 expectedRevision 再切换 → 冲突（并发保护）。契约（backend/src/ontology-kernel/service.ts:105-112）：
    // activateModel 的 expectedRevision 必须等于「当前生效记录」的修订，而不是目标版本或上一次生效版本的修订。
    // 回滚后当前生效记录是 1.1（本流程中 1.0/1.1/1.2 的修订号恰好都是 2，不能拿 d12.revision 当“过期值”，
    // 它此刻正好等于 current）；这里显式构造一个必然不等于当前生效修订的过期值。
    const currentActiveRevision = d11.revision;
    const staleRevision = currentActiveRevision + 1;
    const stale = await sendCommand({ operationId: randomUUID(), expectedRevision: staleRevision, kind: 'activateModel', payload: { modelId: S.ontologyId, version: d12.version } });
    expect(stale.state !== 'committed' && /REVISION_CONFLICT|CONFLICT/.test(String(stale.code)), `过期 expectedRevision 的激活应冲突，实际: ${JSON.stringify(stale.raw).slice(0, 400)}`);
    expectEq(Number(stale.actualRevision), currentActiveRevision, '冲突结果应报告当前生效记录的实际修订');
    expectEq(latestByVersion(await listModels(S.ontologyId)).get('1.1').active, true, '冲突的激活不得改变生效指针');
    // 切回 1.2
    const redo = await sendCommand({ operationId: randomUUID(), expectedRevision: d11.revision, kind: 'activateModel', payload: { modelId: S.ontologyId, version: d12.version } });
    expectEq([redo.state, redo.revision], ['committed', d12.revision], '切回 1.2 应 committed');
    after = latestByVersion(await listModels(S.ontologyId));
    expectEq([after.get('1.2').active, after.get('1.2').activeInModel, after.get('1.1').active, after.get('1.0').status], [true, true, false, 'draft'], '切回后 1.2 生效');
    // 所有历史版本内容未被回滚改写
    const after11 = await readRecord(S.ontologyId, d11.version, d11.revision); const after12 = await readRecord(S.ontologyId, d12.version, d12.revision); const after10 = await readRecord(S.ontologyId, d10.version, d10.revision);
    expectEq([after11.digest, after11.status, after12.digest, after12.status, after10.digest, after10.status], [before11.digest, 'published', before12.digest, 'published', before10.digest, 'draft'], '版本切换只移动指针，不改写任何版本记录');
    expectEq(latestByVersion(await listModels(S.ontologyId)).get('1.2').revision, d12.revision, '版本切换不产生新修订');
    report.evidence.S21 = { contract: 'activateModel.expectedRevision 必须等于当前生效记录的修订（service.ts:105-112）', rejectDraft: { state: rejectDraft.state, code: rejectDraft.code }, rollback: { state: rollback.state, revision: rollback.revision, receipt: rollback.receipt }, stale: { sentExpectedRevision: staleRevision, currentActiveRevision, state: stale.state, code: stale.code, actualRevision: stale.actualRevision }, redo: { state: redo.state, revision: redo.revision } };
  });

  await step('S21B', 'UI 版本回滚：版本表只对已发布非生效版本显示“设为生效版本”；确认后 1.2→1.1，再经 UI 切回 1.2，版本摘要不变且刷新后指针保持', async () => {
    await openOntologyFromCatalog(S.ontologyId);
    await openOlTab('versions'); await waitVersionsLoaded();
    const before = latestByVersion(await listModels(S.ontologyId));
    const beforeRecords = Object.fromEntries(['1.0', '1.1', '1.2'].map(version => { const row = before.get(version); return [version, { revision: row.revision, digest: row.digest, status: row.status }]; }));
    expectEq(await (await versionRow('v1.1')).locator('[data-ols="activate-version"]').count(), 1, '已发布非生效的 v1.1 应有设为生效版本按钮');
    expectEq(await (await versionRow('v1.2')).locator('[data-ols="activate-version"]').count(), 0, '当前生效的 v1.2 不应显示设为生效版本按钮');
    expectEq(await (await versionRow('v1.0')).locator('[data-ols="activate-version"]').count(), 0, '草稿 v1.0 不应显示设为生效版本按钮');
    await (await versionRow('v1.1')).locator('[data-ols="activate-version"]').click();
    await waitUntil(async () => await ols.locator('[data-ols="confirm-activate"]').isVisible().catch(() => false), { timeout: 10000, label: '确认切换生效版本弹窗出现' });
    const confirmDialogText = await text(ols.locator('.ols-modal, [role="dialog"]').first());
    expectIncludes(confirmDialogText, '只移动生效指针', '确认弹窗应说明只移动生效指针');
    await shot('15a-activate-confirm');
    expectEq(latestByVersion(await listModels(S.ontologyId)).get('1.2').active, true, '仅打开确认弹窗不得改变生效指针');
    await ols.locator('[data-ols="confirm-activate"]').click();
    await waitUntil(async () => (await ols.locator('[data-ols="confirm-activate"]').count()) === 0, { timeout: 20000, label: '确认后弹窗关闭' });
    await waitUntil(async () => (await (await versionRow('v1.2')).locator('[data-ols="activate-version"]').count()) === 1, { timeout: 20000, label: '版本表刷新为 1.1 生效、1.2 可切回' });
    let afterRollback = latestByVersion(await listModels(S.ontologyId));
    expectEq([afterRollback.get('1.1').active, afterRollback.get('1.1').activeInModel, afterRollback.get('1.2').active, afterRollback.get('1.2').activeInModel, afterRollback.get('1.0').active], [true, true, false, false, false], 'UI 回滚后仅 1.1 生效');
    expectEq(await (await versionRow('v1.1')).locator('[data-ols="activate-version"]').count(), 0, '回滚后生效中的 v1.1 不再显示切换按钮');
    const rollbackRowText = await (await versionRow('v1.1')).innerText();
    expectIncludes(rollbackRowText, '生效中', '回滚后版本表 v1.1 行应标记生效中');
    await shot('15b-ui-rollback-1.1');
    // 经 UI 再切回 1.2，证明不是一次性操作且确认后工作区同步到新的生效版本。
    await (await versionRow('v1.2')).locator('[data-ols="activate-version"]').click();
    await waitUntil(async () => await ols.locator('[data-ols="confirm-activate"]').isVisible().catch(() => false), { timeout: 10000, label: '切回 1.2 的确认弹窗出现' });
    await ols.locator('[data-ols="confirm-activate"]').click();
    await waitUntil(async () => (await ols.locator('[data-ols="confirm-activate"]').count()) === 0, { timeout: 20000, label: '切回 1.2 后弹窗关闭' });
    await waitUntil(async () => (await (await versionRow('v1.1')).locator('[data-ols="activate-version"]').count()) === 1, { timeout: 20000, label: '版本表刷新为 1.2 生效、1.1 可再次切换' });
    const afterRedo = latestByVersion(await listModels(S.ontologyId));
    expectEq([afterRedo.get('1.2').active, afterRedo.get('1.2').activeInModel, afterRedo.get('1.1').active, afterRedo.get('1.0').active], [true, true, false, false], 'UI 切回后仅 1.2 生效');
    const afterRecords = Object.fromEntries(['1.0', '1.1', '1.2'].map(version => { const row = afterRedo.get(version); return [version, { revision: row.revision, digest: row.digest, status: row.status }]; }));
    expectEq(afterRecords, beforeRecords, '两次 UI 指针切换均不得改写任何版本记录');
    await shot('15c-ui-redo-1.2');
    await reloadWorkbench('S21B');
    await openOntologyFromCatalog(S.ontologyId);
    await openOlTab('versions'); await waitVersionsLoaded();
    const persisted = await latestByVersion(await listModels(S.ontologyId));
    expectEq([persisted.get('1.2').active, persisted.get('1.1').active, persisted.get('1.0').status], [true, false, 'draft'], '刷新后生效指针仍为 UI 切回的 1.2');
    report.evidence.S21B = { confirmDialogText, rollbackRowText, beforeRecords, afterRecords, finalDirectory: ['1.0', '1.1', '1.2'].map(v => ({ version: v, active: persisted.get(v).active, status: persisted.get(v).status })) };
  });

  await step('S22', 'API 负向与边界：未认证/缺少账号绑定被拒绝；过期修订保存冲突且不落库；不支持 deleteModel；最终状态与目录一致', async () => {
    // (a) 未登录上下文
    const anon = await browser.newContext();
    let anonRes; try { anonRes = await anon.request.get(`${baseUrl}${KERNEL_API}/models?modelId=${encodeURIComponent(S.ontologyId)}`, { headers: { Origin: baseUrl, Accept: 'application/json' } }); } finally { /* closed below */ }
    const anonText = (await anonRes.text()).slice(0, 300); await anon.close();
    expect(anonRes.status() >= 400 && anonRes.status() < 500, `未认证请求不应读到模型目录，实际 HTTP ${anonRes.status()}: ${anonText}`);
    expect(!anonText.includes('E2E 全生命周期回归本体'), '未认证响应不应泄露本体名称');
    // (b) 有会话 cookie 但无账号绑定头（context.request 不带页面 fetch 的账号绑定头）
    const noBind = await context.request.get(`${baseUrl}${KERNEL_API}/models?modelId=${encodeURIComponent(S.ontologyId)}`, { headers: { Origin: baseUrl, Accept: 'application/json' } });
    const noBindText = (await noBind.text()).slice(0, 300);
    expect(noBind.status() >= 400, `缺少账号绑定信息的内核 API 请求应被拒绝，实际 HTTP ${noBind.status()}: ${noBindText}`);
    // (c) 过期修订保存 → REVISION_CONFLICT，不产生修订
    const items = await listModels(S.ontologyId); const map = latestByVersion(items); const d10 = map.get('1.0');
    const rec10 = await readRecord(S.ontologyId, d10.version, d10.revision);
    const staleSave = await sendCommand({ operationId: randomUUID(), expectedRevision: 0, kind: 'saveModel', payload: rec10.definition });
    expect(staleSave.state !== 'committed' && /REVISION_CONFLICT|CONFLICT/.test(String(staleSave.code)), `过期 expectedRevision=0 的保存应冲突（REVISION_CONFLICT），实际: ${JSON.stringify(staleSave.raw).slice(0, 400)}`);
    expectEq(Number(staleSave.actualRevision ?? d10.revision), d10.revision, '冲突结果应报告实际修订');
    expectEq((await listModels(S.ontologyId)).map(i => ({ version: i.version, revision: i.revision, status: i.status })).sort((a, b) => a.version.localeCompare(b.version)), items.map(i => ({ version: i.version, revision: i.revision, status: i.status })).sort((a, b) => a.version.localeCompare(b.version)), '冲突保存不得改变目录');
    const reread = await readRecord(S.ontologyId, d10.version, d10.revision);
    expectEq([reread.digest, reread.revision], [rec10.digest, rec10.revision], '冲突保存不得改变记录摘要/修订');
    // (d) 不支持的 deleteModel 命令被拒绝（内核未提供删除版本命令）
    const del = await sendCommand({ operationId: randomUUID(), expectedRevision: d10.revision, kind: 'deleteModel', payload: { modelId: S.ontologyId, version: d10.version } });
    // The HTTP adapter rejects an unknown command kind either as 4xx (field invalid / INVALID_COMMAND) or as a
    // non-committed command result. What matters for the lifecycle: it must never delete or mutate anything.
    expectEq(del.state === 'committed', false, `deleteModel 不应被内核接受，实际: ${JSON.stringify(del.raw).slice(0, 400)}`);
    expect(del.httpStatus >= 400 || /INVALID_COMMAND|INVALID|UNSUPPORTED/.test(String(del.code)), `deleteModel 应被内核拒绝（4xx 或 INVALID_COMMAND），实际: http=${del.httpStatus} ${JSON.stringify(del.raw).slice(0, 400)}`);
    expectEq((await listModels(S.ontologyId)).map(i => `${i.version}#${i.revision}:${i.status}`).sort(), items.map(i => `${i.version}#${i.revision}:${i.status}`).sort(), '被拒绝的 deleteModel 不得删除或修改任何版本');
    const finalItems = await listModels(S.ontologyId); const finalMap = latestByVersion(finalItems);
    expectEq([...finalMap.keys()].sort(), ['1.0', '1.1', '1.2'], '最终目录版本集合');
    expectEq([finalMap.get('1.0').status, finalMap.get('1.1').status, finalMap.get('1.2').status, finalMap.get('1.2').active], ['draft', 'published', 'published', true], '最终版本状态与生效版本');
    report.evidence.S22 = { unauthenticated: { status: anonRes.status(), body: anonText }, missingAccountBinding: { status: noBind.status(), body: noBindText }, staleSave: { state: staleSave.state, code: staleSave.code, actualRevision: staleSave.actualRevision }, deleteModel: { httpStatus: del.httpStatus, state: del.state, code: del.code }, finalDirectory: finalItems.map(i => ({ version: i.version, revision: i.revision, status: i.status, active: i.active, activeInModel: i.activeInModel })) };
  });

  await step('S23', '最终刷新读回：页面刷新后目录仍可检索到隔离本体并展示草稿摘要；无未捕获前端异常', async () => {
    await reloadWorkbench('S23');
    await page.locator('[data-testid="metaontoos-center-ONTO"]').click();
    const sr = await searchCatalogFor(S.ontologyId);
    const card = sr.locator(`[data-ols="ontology-card"][data-model-id="${S.ontologyId}"]`);
    await card.waitFor({ state: 'visible', timeout: 10000 });
    const summaryRetries = await waitCatalogCardReady(card, 'S23');
    const cardText = await text(card);
    expectIncludes(cardText, S.name, '最终目录卡片显示本体名称');
    expectEq([/草稿/.test(cardText), /v1\.0/.test(cardText), /2 对象类型/.test(cardText), /2 关系/.test(cardText), /1 接口/.test(cardText)], [true, true, true, true, true], `最终目录卡片（展示可编辑草稿 1.0）摘要: ${cardText}`);
    await shot('15-final-catalog');
    expectEq(report.pageErrors, [], '运行期间不应出现未捕获前端异常');
    report.evidence.S23 = { cardText, summaryRetries };
  });
} catch (e) {
  checks.push({ id: 'SETUP', title: '浏览器/登录/本体中心启动', status: 'fail', error: String(e?.message || e), durationMs: 0 });
  log(`[FAIL] SETUP 浏览器/登录/本体中心启动\n       -> ${String(e?.message || e)}`);
} finally {
  // ── 清理：Neo4j 子图回滚 + UI 复核目录不再出现测试本体 ──
  const keep = process.env.METAONTOOS_E2E_KEEP === 'true';
  const cleanup = { attempted: false, ok: false, kept: keep };
  try {
    if (keep) { cleanup.note = 'METAONTOOS_E2E_KEEP=true — 未回滚；请用 --restore-backup=' + backupFile + ' 手动回滚'; log('[cleanup] KEEP=true, skipped restore (test data retained)'); }
    else {
      cleanup.attempted = true;
      cleanup.restore = await restoreOntologyGraph(neo4j, scope, baseline, (m) => log('[cleanup] ' + m));
      cleanup.ok = true;
      if (page && !page.isClosed()) {
        try {
          await reloadWorkbench('cleanup');
          await page.locator('[data-testid="metaontoos-center-ONTO"]').click();
          const sr = await searchCatalogFor(S.ontologyId);
          await waitUntil(async () => { const t = await text(sr); return t.includes('找到 0 个匹配') && t.includes('没有匹配的本体'); }, { timeout: 15000, label: '回滚后目录搜索不到测试本体' });
          cleanup.uiAfterRestore = { searchResults: await text(sr.locator('header p')) };
          const finalItems = await listModels(S.ontologyId).catch(() => null);
          cleanup.apiAfterRestore = finalItems === null ? 'unavailable' : finalItems.length;
          if (Array.isArray(finalItems) && finalItems.length !== 0) throw new Error(`回滚后内核仍能查询到 ${finalItems.length} 条测试本体版本记录`);
        } catch (uiErr) { cleanup.ok = false; cleanup.uiError = String(uiErr?.message || uiErr); log('[cleanup] UI 复核失败: ' + cleanup.uiError); }
      }
    }
  } catch (e) { cleanup.ok = false; cleanup.error = String(e?.message || e); log('[cleanup] 回滚失败: ' + cleanup.error); }
  report.cleanup = cleanup;
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  report.finishedAt = new Date().toISOString();
  {
    const t = requestStats.timeline; let j = 0, max60 = 0;
    for (let i = 0; i < t.length; i++) { while (t[i] - t[j] >= 60000) j++; if (i - j + 1 > max60) max60 = i - j + 1; }
    report.requestStats = {
      note: '浏览器发出的全部内核 API 请求（studio 自身 + 脚本 page.evaluate 直连）。后端限流：/api/ontology/kernel/* 与 /api/data/semantic/* 共用每会话 60s 内 120 次（429 RATE_LIMITED + Retry-After）。',
      total: requestStats.total, byMethod: requestStats.byMethod, bySurface: requestStats.bySurface, statuses: requestStats.statuses,
      rateLimited429: requestStats.rateLimited429, events429: requestStats.events429.slice(0, 30),
      maxRequestsInAny60sWindow: max60, spanSeconds: t.length ? +((t.at(-1) - t[0]) / 1000).toFixed(1) : 0,
      scriptDirectCalls: apiPacing.directCalls, scriptRetries429: apiPacing.retries429, scriptRetryWaits: apiPacing.retryWaits,
      pacing: { minGapMs: apiPacing.minGapMs, budgetPerMinute: apiPacing.budgetPerMinute },
    };
  }
  report.checks = checks;
  report.passed = checks.filter(c => c.status === 'pass').length; report.failed = checks.filter(c => c.status === 'fail').length;
  const allGreen = report.failed === 0 && checks.length > 0 && (keep || cleanup.ok === true);
  report.ok = allGreen;
  report.exitCode = allGreen ? 0 : 1;
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  log('────────────────────────────────────────');
  log(`[summary] checks: ${report.passed} passed, ${report.failed} failed; cleanup.ok=${cleanup.ok}${keep ? ' (kept)' : ''}; exit=${report.exitCode}`);
  log(`[summary] artifacts: ${outDir} (report.json, run.log, ${'baseline-graph.json'}, screenshots)`);
  process.exitCode = report.exitCode;
}
