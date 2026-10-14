/* Run with bundled Node. DATA_WORKBENCH_FILTER selects checks; DATA_WORKBENCH_OUTPUT_DIR selects evidence directory. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.DATA_WORKBENCH_OUTPUT_DIR ? path.resolve(root, process.env.DATA_WORKBENCH_OUTPUT_DIR) : path.join(root, 'verification', 'data');
const key = 'metaontoos-data-workbench-v1';
const desktop = { width: 1536, height: 1080 }, mobile = { width: 390, height: 844 };
const filter = process.env.DATA_WORKBENCH_FILTER ? new RegExp(process.env.DATA_WORKBENCH_FILTER) : null;
const report = { label: 'MetaOntoOS 数据资产工作台浏览器验收', generatedAt: new Date().toISOString(), filter: process.env.DATA_WORKBENCH_FILTER || null, checks: [], consoleErrors: [], pageErrors: [], externalRequests: [], resourceErrors: [], limitations: ['记录、授权、连接、配置生效和实施回执均为静态前端示例。', '本报告只证明实测的原型路径，不证明真实提供者接入、业务操作或用户确认。'] };
const files = ['data-center.html', 'assets/data-state.js', 'assets/data-workbench.js', 'assets/data-workbench.css', 'assets/prototype.css', 'assets/module-catalog.js', 'assets/dsh-embed.js', 'assets/dsh-embed.css', 'tests/data-workbench-browser.cjs'];
let server, browser, origin;
async function fingerprints() {
  return Object.fromEntries(await Promise.all(files.map(async file => {
    try { return [file, createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex')]; }
    catch (error) { if (error.code === 'ENOENT') return [file, null]; throw error; }
  })));
}
async function start() {
  await fs.mkdir(output, { recursive: true });
  server = http.createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { response.writeHead(403); response.end(); return; }
    try {
      const content = await fs.readFile(file);
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
      response.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); response.end(content);
    } catch (_) { response.writeHead(404); response.end('Not found'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true });
}
async function check(id, name, functions, work, viewport = desktop) {
  if (filter && !filter.test(id + ' ' + name)) return;
  const started = Date.now(), context = await browser.newContext({ viewport, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ check: id, message: message.text(), location: message.location().url }); });
  page.on('pageerror', error => report.pageErrors.push({ check: id, message: error.message }));
  page.on('response', response => { if (response.status() >= 400) report.resourceErrors.push({ check: id, status: response.status(), path: new URL(response.url()).pathname }); });
  await page.route('**/*', route => {
    const url = route.request().url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin) { report.externalRequests.push({ check: id, url }); return route.abort(); }
    return route.continue();
  });
  try {
    const response = await page.goto(origin + '/data-center.html', { waitUntil: 'networkidle' });
    assert.equal(response.status(), 200, 'Data center page must exist');
    await page.locator('body[data-center="data"]').waitFor();
    await work(page);
    report.checks.push({ id, name, functions, status: 'passed', durationMs: Date.now() - started }); process.stdout.write('PASS ' + id + ' ' + name + '\n');
  } catch (error) {
    report.checks.push({ id, name, functions, status: 'failed', durationMs: Date.now() - started, error: error.message });
    await page.screenshot({ path: path.join(output, 'failure-' + id + '.png'), fullPage: true }).catch(() => {});
    process.stdout.write('FAIL ' + id + ': ' + error.message + '\n');
  } finally { await context.close(); }
}
const state = page => page.evaluate(() => window.DataWorkbench.getState());
const asset = (s, id = 'crm-partners') => s.assets.find(item => item.id === id);
const source = (s, id) => s.sources.find(item => item.id === id);
const text = locator => locator.textContent();
const action = (page, name, scope = '') => page.locator(`${scope} [data-action="${name}"]`).first();
const field = (page, name) => page.locator(`#workbench-form [name="${name}"]`);
async function nav(page, name) { await page.locator(`[data-nav="${name}"]`).click(); }
async function tab(page, name) { await page.locator(`[data-tab="${name}"]`).click(); }
async function select(page, id) { await nav(page, 'assets'); const target = page.locator(`[data-asset="${id}"]`).first(); if (!await target.isVisible() && await action(page, 'catalog-back').count()) await action(page, 'catalog-back').click(); await target.click(); }
async function fill(page, values) {
  for (const [name, value] of Object.entries(values)) {
    const input = field(page, name);
    assert.equal(await input.count(), 1, 'Form field missing or duplicated: ' + name);
    const tag = await input.evaluate(element => element.tagName);
    const type = await input.getAttribute('type');
    if (type === 'checkbox') { if (value) await input.check(); else await input.uncheck(); }
    else if (tag === 'SELECT') await input.selectOption(String(value));
    else await input.fill(String(value));
  }
}
async function submit(page) { await action(page, 'form-submit', '#workbench-dialog').click(); }
async function feedback(page, pattern) { assert.match(await text(page.locator('#feedback')), pattern); }
async function dialogError(page, pattern) { assert.match(await text(page.locator('#dialog-error')), pattern); }
async function close(page) {
  await action(page, 'dialog-close', '#workbench-dialog').click();
  if (await page.locator('#discard-dialog').isVisible()) await action(page, 'discard-confirm', '#discard-dialog').click();
  await page.locator('#workbench-dialog').waitFor({ state: 'hidden' });
}
async function demo(page, selector, value) {
  const panel = page.locator('.demo-panel');
  if (await panel.getAttribute('open') === null) await panel.locator('summary').click();
  await page.locator(selector).selectOption(value);
}
async function fixture(page, patch) {
  await page.evaluate(({ patch, key }) => {
    const s = window.DataWorkbench.getState();
    for (const [collection, value] of Object.entries(patch)) {
      if (['sources', 'assets', 'capabilities', 'jobs'].includes(collection) && !Array.isArray(value)) {
        for (const [id, fields] of Object.entries(value)) Object.assign(s[collection].find(item => item.id === id), fields);
      } else s[collection] = value;
    }
    localStorage.setItem(key, JSON.stringify({ state: s, ui: window.DataWorkbench.getUI() }));
  }, { patch, key });
  await page.reload({ waitUntil: 'networkidle' });
}
const ids = (module, count) => Array.from({ length: count }, (_, i) => `DATA-${module}.${String(i + 1).padStart(2, '0')}`);
const byId = (page, name, id) => page.locator(`[data-action="${name}"][data-id="${id}"]`).first();
async function requestRecord(page, operation, values, opts = {}) {
  await nav(page, 'operations'); await byId(page, 'record-request', 'platform-records').click();
  const current = asset(await state(page), 'platform-records').records.find(item => item.id === (opts.recordId || 'platform-1'));
  await fill(page, { operation, requestId: opts.requestId || `browser-${operation}-${Date.now()}`, expectedVersion: current?.version || 1, authorized: true, confirmed: true, ...opts });
  if (values) {
    if (await field(page, 'values').count()) await fill(page, { values: JSON.stringify(values) });
    else await fill(page, Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value])));
  }
  await submit(page);
}
async function executeQuery(page, options = {}) {
  await nav(page, 'query');
  for (const [name, value] of Object.entries(options)) {
    const input = page.locator(`#query-form [name="${name}"]`);
    if (await input.evaluate(element => element.tagName) === 'SELECT') await input.selectOption(String(value));
    else await input.fill(String(value));
  }
  await action(page, 'query-execute').click();
  return page.evaluate(() => window.DataWorkbench.getUI().queryResult);
}
async function finishJob(page, id) {
  for (let step = 0; step < 8; step++) {
    const job = (await state(page)).jobs.find(item => item.id === id);
    if (job.status === 'success') return job;
    assert.equal(job.status, 'running'); await byId(page, 'job-step', id).click();
  }
  throw new Error('Sync did not reach a persisted terminal state');
}
async function noOverflow(page) {
  const metrics = await page.evaluate(() => ({ width: innerWidth, documentWidth: document.documentElement.scrollWidth }));
  assert.ok(metrics.documentWidth <= metrics.width + 1, 'Page overflow: ' + JSON.stringify(metrics));
}
async function main() {
  await start(); report.sourceBefore = await fingerprints();
  await check('D00', 'data page and asset-centered navigation exist', [], async page => {
    assert.equal(await page.locator('[data-nav]').count(), 5);
    assert.equal(await page.locator('[data-tab]').count(), 6);
    assert.match(await text(page.locator('body')), /原型.*示例/);
  });
  await check('D01', 'source and asset CRUD connection checks discovery dependencies and source stop', ids('01', 4), async page => {
    await nav(page, 'sources'); await action(page, 'source-new').click();
    await fill(page, { name: '浏览器示例来源', kind: 'database', address: 'demo://browser-test', credentialRef: 'demo-writer', scope: 'all', mode: 'both', version: '2.0', readable: true, writable: true }); await submit(page);
    let s = await state(page), added = s.sources.find(item => item.name === '浏览器示例来源'); assert.ok(added);
    for (const scenario of ['credential', 'permission', 'failure', 'success']) {
      await byId(page, 'connection-check', added.id).click(); await fill(page, { scenario }); await submit(page);
      assert.match(await text(page.locator('#feedback')), scenario === 'credential' ? /凭据/ : scenario === 'permission' ? /权限/ : scenario === 'failure' ? /连接/ : /成功|可用|通过/);
      if (await page.locator('#workbench-dialog').isVisible()) await close(page);
    }
    assert.equal(source(await state(page), added.id).writable, true, 'Checked demo-writer source must expose declared write capability');
    await byId(page, 'discover', added.id).click(); assert.match(await text(page.locator('#dialog-body')), /字段|主键|结构/);
    await action(page, 'discovered-register', '#workbench-dialog').click(); await fill(page, { name: '浏览器发现资产', kind: 'table', objectRef: 'model-partner', modelVersion: '1.0' }); await submit(page);
    s = await state(page); const discovered = s.assets.find(item => item.name === '浏览器发现资产'); assert.equal(discovered.sourceId, added.id); assert.equal(s.publishedModels.length, 1);
    await byId(page, 'asset-edit', discovered.id).click(); await fill(page, { name: '浏览器资产改名' }); await submit(page); assert.equal(asset(await state(page), discovered.id).name, '浏览器资产改名');
    await nav(page, 'sources'); await byId(page, 'source-edit', added.id).click(); await fill(page, { version: '2.1' }); await submit(page); assert.equal(source(await state(page), added.id).version, '2.1');
    await byId(page, 'source-delete', added.id).click(); assert.match(await text(page.locator('#dialog-body')), /asset|浏览器资产改名/); await submit(page); await dialogError(page, /引用|资产|依赖/); assert.ok(source(await state(page), added.id)); await close(page);
    await byId(page, 'source-toggle', 'crm').click(); assert.equal(source(await state(page), 'crm').status, 'disabled');
    await select(page, 'crm-partners'); await tab(page, 'sync'); await action(page, 'sync-start').click(); await submit(page); await dialogError(page, /停用|不可用/); await close(page);
    await nav(page, 'sources'); await byId(page, 'source-toggle', 'crm').click(); assert.equal(source(await state(page), 'crm').status, 'available');
    await select(page, 'crm-partners'); await action(page, 'asset-delete').click(); await submit(page); await dialogError(page, /引用|消费者|依赖/); await close(page);
    await select(page, discovered.id); await action(page, 'asset-delete').click(); await submit(page); assert.equal(asset(await state(page), discovered.id), undefined);
    await nav(page, 'sources'); await byId(page, 'source-delete', added.id).click(); await submit(page); assert.equal(source(await state(page), added.id), undefined);
  });
  await check('D02', 'technical mappings format unit conversion explicit application failure and structure impact', ids('02', 4), async page => {
    await select(page, 'crm-partners'); await tab(page, 'mapping'); const original = asset(await state(page)).records;
    for (const [id, transform, sample, expected, invalid] of [['mapping-2','identity','伙伴原值','伙伴原值',null],['mapping-4','date','2026/10/01','2026-10-01','bad-date'],['mapping-3','unit','12500','125','not-a-number']]) {
      await byId(page, 'mapping-edit', id).click(); await fill(page, { transform, sample, factor: transform === 'unit' ? '0.01' : '1' });
      await action(page, 'mapping-form-preview', '#workbench-dialog').click(); assert.match(await text(page.locator('#mapping-preview-output')), new RegExp(expected));
      if (invalid) { await fill(page, { sample: invalid }); await action(page, 'mapping-form-preview', '#workbench-dialog').click(); assert.match(await text(page.locator('#mapping-preview-output')), /拒绝/); }
      await submit(page);
    }
    let a = asset(await state(page)); assert.deepEqual(a.records, original); assert.equal(a.configVersion, 1); assert.equal(a.effectiveMappings.find(item => item.id === 'mapping-3').transform, 'identity');
    await demo(page, '#demo-scene', 'applyFailure'); await action(page, 'config-apply').click(); await submit(page); await dialogError(page, /应用失败/); assert.equal(asset(await state(page)).configVersion, 1); await close(page);
    await demo(page, '#demo-scene', 'normal'); await action(page, 'config-apply').click(); await submit(page); a = asset(await state(page)); assert.equal(a.configVersion, 2); assert.equal(a.effectiveMappings.find(item => item.id === 'mapping-3').factor, 0.01);
    const result = await executeQuery(page, { assetId: 'crm-partners', scenario: 'success', filter: '' }); assert.equal(result.configVersion, 2); assert.equal(result.rows.find(item => item.id === 'crm-1').converted.amount, 1.2);
    await select(page, 'crm-partners'); await tab(page, 'mapping'); await action(page, 'structure-change').click(); a = asset(await state(page)); assert.equal(a.structureVersion, 2); assert.ok(a.impacts.length); assert.deepEqual(a.records, original);
    await tab(page, 'consumers'); await action(page, 'impact-detail').click(); assert.match(await text(page.locator('#dialog-body')), /removed|type-changed|binding-partner/); await close(page);
    await tab(page, 'mapping'); await action(page, 'config-apply').click(); await submit(page); await dialogError(page, /结构|映射/); await close(page);
    await byId(page, 'mapping-delete', 'mapping-3').click(); await submit(page); assert.equal(asset(await state(page)).effectiveMappings.some(item => item.id === 'mapping-3'), true);
    await action(page, 'config-apply').click(); await submit(page); a = asset(await state(page)); assert.equal(a.configVersion, 3); assert.equal(a.effectiveMappings.some(item => item.id === 'mapping-3'), false); assert.equal(a.configHistory[0].version, 1); assert.equal(a.configHistory[1].version, 2);
  });
  await check('D03', 'sync checkpoints pause failure recovery deduplication and frozen config versions', ids('03', 4), async page => {
    await select(page, 'crm-partners'); await tab(page, 'sync'); await action(page, 'sync-start').click(); await fill(page, { scenario: 'failure', incremental: true }); await submit(page);
    let j = (await state(page)).jobs.at(-1); const snapshot = j.configSnapshot, firstVersion = j.configVersion;
    await byId(page, 'job-step', j.id).click(); assert.equal((await state(page)).jobs.at(-1).checkpoint, 1);
    await byId(page, 'job-step', j.id).click(); assert.equal((await state(page)).jobs.at(-1).status, 'failed'); const failedCheckpoint = (await state(page)).jobs.at(-1).checkpoint;
    await action(page, 'config-edit').click(); await fill(page, { frequency: 'daily', limit: '50', alert: 'on-failure' }); await submit(page); assert.equal(asset(await state(page)).effectiveConfig.frequency, 'manual');
    await action(page, 'config-apply').click(); await submit(page); assert.equal(asset(await state(page)).configVersion, firstVersion + 1); assert.deepEqual((await state(page)).jobs.find(item => item.id === j.id).configSnapshot, snapshot);
    await byId(page, 'job-resume', j.id).click(); assert.equal((await state(page)).jobs.find(item => item.id === j.id).checkpoint, failedCheckpoint);
    await byId(page, 'job-pause', j.id).click(); assert.equal((await state(page)).jobs.find(item => item.id === j.id).status, 'paused'); await byId(page, 'job-resume', j.id).click(); assert.equal((await state(page)).jobs.find(item => item.id === j.id).checkpoint, failedCheckpoint); j = await finishJob(page, j.id);
    const records = asset(await state(page)).records; assert.equal(new Set(records.map(item => item.sourceRecordId)).size, records.length); assert.ok(records.some(item => item.sourceDeleted)); assert.ok(j.counts.inserted > 0 && j.counts.updated > 0 && j.counts.deleted > 0 && j.counts.duplicates > 0);
    await byId(page, 'job-detail', j.id).click(); assert.match(await text(page.locator('#dialog-body')), /sourceRecord|mappings|configSnapshot|batch/); await close(page);
    await action(page, 'sync-start').click(); await fill(page, { incremental: false, scenario: 'success' }); await submit(page); const next = (await state(page)).jobs.at(-1); assert.equal(next.configVersion, firstVersion + 1); assert.equal(next.incremental, false); await finishJob(page, next.id);
  });
  await check('D04', 'authorized query pagination full filtered aggregation published metrics and explicit gaps', ids('04', 4), async page => {
    let r = await executeQuery(page, { assetId: 'erp-orders', filter: '', sort: 'amount', direction: 'desc', pageSize: '2', aggregate: 'sum', scenario: 'success', metric: 'none' });
    assert.equal(r.total, 3); assert.equal(r.rows.length, 2); assert.equal(r.aggregate.value, 600); assert.equal(r.aggregate.count, 3); assert.equal(r.rows[0].values.amount, 300);
    assert.match(await text(page.locator('.query-result')), /实际范围|查询时间|来源/); await action(page, 'query-next').click(); r = await page.evaluate(() => window.DataWorkbench.getUI().queryResult); assert.equal(r.page, 2); assert.equal(r.rows.length, 1); assert.equal(r.aggregate.value, 600);
    r = await executeQuery(page, { filter: '订单 A', aggregate: 'sum' }); assert.equal(r.total, 1); assert.equal(r.aggregate.value, 100);
    r = await executeQuery(page, { filter: '', aggregate: 'count', metric: 'sum' }); assert.equal(r.aggregate.value, 600); assert.equal(r.modelVersion, '1.0');
    await byId(page, 'record-detail', r.rows[0].id).click(); assert.match(await text(page.locator('#dialog-body')), /sourceRecordId|updatedAt|modelVersion|maintenance/); await close(page);
    for (const scenario of ['partial', 'timeout', 'unavailable', 'denied']) {
      r = await executeQuery(page, { scenario, metric: 'none' }); assert.equal(r.complete, false); assert.ok(r.gaps.length); if (scenario === 'partial') assert.equal(r.ok, true); else { assert.equal(r.ok, false); assert.equal(r.aggregate, null); }
      assert.match(await text(page.locator('.query-result')), /不完整|未取得|缺口|权限|失败|超时|失效/);
    }
    r = await executeQuery(page, { scenario: 'success', filter: 'no-record-matches' }); assert.equal(r.total, 0); assert.equal(r.complete, true); assert.match(await text(page.locator('.query-result')), /已成功读取|没有记录/);
    await nav(page, 'sources'); await byId(page, 'source-edit', 'erp').click(); await fill(page, { scope: 'team' }); await submit(page);
    r = await executeQuery(page, { assetId: 'erp-orders', filter: '', scenario: 'success', metric: 'none' }); assert.equal(r.ok, false, 'Source authorization shrink must reject stale broad effective scope'); assert.notEqual(r.total, 0); assert.match(await text(page.locator('.query-result')), /范围|授权|权限|取得/);
  });
  await check('D05', 'application-coordinated platform CRUD links imports exports and version rejection', ids('05', 5), async page => {
    await requestRecord(page, 'create', { name: '浏览器创建伙伴', amount: '42', date: '2026-10-14', status: 'active' });
    let s = await state(page), created = asset(s, 'platform-records').records.find(item => item.values.name === '浏览器创建伙伴'); assert.ok(created); assert.equal(s.receipts.at(-1).target, 'MetaOntoOS'); assert.equal(s.receipts.at(-1).readback.values.name, '浏览器创建伙伴');
    await requestRecord(page, 'update', { name: '浏览器修改伙伴', amount: '43', date: '2026-10-14', status: 'active' }, { recordId: created.id }); assert.equal(asset(await state(page), 'platform-records').records.find(item => item.id === created.id).values.name, '浏览器修改伙伴');
    const before = asset(await state(page), 'platform-records').records;
    await requestRecord(page, 'update', { name: '不得覆盖', amount: '43', date: '2026-10-14', status: 'active' }, { recordId: created.id, 'record-scenario': 'conflict' }); await dialogError(page, /并发|版本/); assert.deepEqual(asset(await state(page), 'platform-records').records, before); await close(page);
    await requestRecord(page, 'update', { name: '不得覆盖', amount: '43', date: '2026-10-14', status: 'active' }, { recordId: created.id, 'record-scenario': 'incompatible' }); await dialogError(page, /模型|未发布|不兼容/); assert.deepEqual(asset(await state(page), 'platform-records').records, before); await close(page);
    await requestRecord(page, 'link', null, { recordId: 'platform-1', targetId: 'platform-2' }); assert.ok(asset(await state(page), 'platform-records').records.find(item => item.id === 'platform-1').links.includes('platform-2'));
    await requestRecord(page, 'delete', null, { recordId: 'platform-2' }); await dialogError(page, /关联/); await close(page);
    await requestRecord(page, 'unlink', null, { recordId: 'platform-1', targetId: 'platform-2' }); assert.deepEqual(asset(await state(page), 'platform-records').records.find(item => item.id === 'platform-1').links, []);
    await requestRecord(page, 'link', null, { recordId: 'platform-1', targetId: created.id }); assert.deepEqual(asset(await state(page), 'platform-records').records.find(item => item.id === 'platform-1').links, [created.id]);
    await requestRecord(page, 'unlink', null, { recordId: 'platform-1', targetId: created.id }); assert.equal((await state(page)).receipts.at(-1).readback.links.length, 0);
    const count = asset(await state(page), 'platform-records').records.length;
    await requestRecord(page, 'import', { name: '浏览器导入', amount: '3', date: '2026-10-14', status: 'active' }); assert.equal(asset(await state(page), 'platform-records').records.length, count + 2);
    await select(page, 'platform-records'); await tab(page, 'preview'); const downloadPromise = page.waitForEvent('download'); await action(page, 'record-export').click(); const download = await downloadPromise; const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8')); assert.equal(exported.assetId, 'platform-records'); assert.equal(exported.records.length, count + 2);
    await requestRecord(page, 'archive', null, { recordId: created.id }); assert.equal(asset(await state(page), 'platform-records').records.find(item => item.id === created.id).archived, true);
    await requestRecord(page, 'delete', null, { recordId: created.id }); assert.equal(asset(await state(page), 'platform-records').records.some(item => item.id === created.id), false); assert.equal((await state(page)).receipts.at(-1).readback.deleted, true);
    await select(page, 'platform-records'); await tab(page, 'sync'); assert.equal(await action(page, 'sync-start').count(), 0); assert.equal(await action(page, 'config-edit').count(), 0); assert.match(await text(page.locator('.asset-body')), /平台|存取|协调/);
  });
  await check('D06', 'simulated document upload rejection duplicate version scope source status and AI input', ids('06', 4), async page => {
    await select(page, 'reference-docs'); await tab(page, 'preview'); const initial = asset(await state(page), 'reference-docs').files;
    for (const options of [{ type: 'exe' }, { size: '999999999' }, { scenario: 'failure' }, { scenario: 'cancel' }]) {
      await action(page, 'file-add').click(); await fill(page, { scope: 'team', name: '浏览器资料.md', ...options }); await submit(page); await dialogError(page, /支持|大小|失败|取消|授权|范围/); assert.deepEqual(asset(await state(page), 'reference-docs').files, initial); await close(page);
    }
    await action(page, 'file-add').click(); assert.deepEqual(await field(page, 'scope').locator('option').evaluateAll(nodes => nodes.map(node => node.value)), ['team']); await fill(page, { name: '浏览器资料.md', scope: 'team', content: '浏览器上传模拟原文', type: 'md' }); await submit(page);
    let file = asset(await state(page), 'reference-docs').files.find(item => item.name === '浏览器资料.md'); assert.ok(file); assert.equal(file.content, '浏览器上传模拟原文'); assert.equal(file.scope, 'team');
    await action(page, 'file-add').click(); await fill(page, { name: file.name, scope: 'team' }); await submit(page); await dialogError(page, /重复/); await close(page);
    await action(page, 'file-add').click(); await fill(page, { name: file.name, scope: 'team', duplicate: 'version', content: '明确新源版本原文' }); await submit(page); file = asset(await state(page), 'reference-docs').files.find(item => item.id === file.id); assert.equal(file.version, 2); assert.equal(file.history[0].content, '浏览器上传模拟原文');
    await byId(page, 'file-version', file.id).click(); await submit(page); assert.equal(asset(await state(page), 'reference-docs').files.find(item => item.id === file.id).version, 3);
    await byId(page, 'file-status', file.id).click(); assert.equal(asset(await state(page), 'reference-docs').files.find(item => item.id === file.id).status, 'unavailable');
    await byId(page, 'file-detail', file.id).click(); assert.match(await text(page.locator('#dialog-body')), /documentId|history|team|updatedAt/); await close(page);
    await tab(page, 'consumers'); await action(page, 'ai-input').click(); assert.match(await text(page.locator('#dialog-body')), /浏览器|handbook|sourceId|scope|不生成/); assert.doesNotMatch(await text(page.locator('#dialog-body')), /入库成功|索引已建立/); await close(page);
    await nav(page, 'sources'); await byId(page, 'source-toggle', 'files').click(); await select(page, 'reference-docs'); await tab(page, 'preview'); const filesBefore = asset(await state(page), 'reference-docs').files;
    await byId(page, 'file-version', file.id).click(); await submit(page); await dialogError(page, /停用|不可用|来源/); assert.deepEqual(asset(await state(page), 'reference-docs').files, filesBefore); await close(page);
  });
  await check('D07', 'four technical quality classes raw evidence explanations and consumer facts', ids('07', 4), async page => {
    await select(page, 'crm-partners'); await tab(page, 'quality'); const original = asset(await state(page)).records; await action(page, 'quality-check').click();
    const issues = asset(await state(page)).quality; for (const type of ['missing', 'duplicate', 'format', 'relation']) assert.ok(issues.some(item => item.type === type), type);
    const i = issues.findIndex(item => item.type === 'format'); await byId(page, 'quality-evidence', String(i)).click(); assert.match(await text(page.locator('#dialog-body')), /invalid-date|sourceRecordId|updatedAt|示例 CRM/); await close(page);
    await byId(page, 'quality-note', String(i)).click(); await fill(page, { note: '已核对，保持原始来源事实' }); await submit(page); assert.deepEqual(asset(await state(page)).records, original); assert.equal(asset(await state(page)).quality[i].notes[0].note, '已核对，保持原始来源事实');
    await tab(page, 'consumers'); assert.match(await text(page.locator('.asset-body')), /质量|来源|本体|应用/); await action(page, 'impact-detail').click(); assert.match(await text(page.locator('#dialog-body')), /binding-partner|mapping|source/); await close(page);
    await nav(page, 'jobs'); await byId(page, 'quality-open', 'crm-partners').click(); assert.equal(await page.locator('[data-tab="quality"][aria-selected="true"]').count(), 1);
    await nav(page, 'sources'); await byId(page, 'source-toggle', 'crm').click(); await select(page, 'crm-partners'); await tab(page, 'quality'); assert.match(await text(page.locator('.asset-body')), /停用/);
    const r = await executeQuery(page, { assetId: 'crm-partners', scenario: 'success' }); assert.equal(r.ok, false); assert.notEqual(r.total, 0);
  });
  await check('D08', 'source capability contracts coordinated inputs partial unknown readback and idempotency', ids('08', 5), async page => {
    await nav(page, 'operations'); await byId(page, 'capability-edit', 'cap-crm-update').click(); await fill(page, { name: '浏览器编辑的 CRM 能力' }); await submit(page);
    assert.deepEqual((await state(page)).capabilities.find(item => item.id === 'cap-crm-update').input, ['targetId', 'status'], 'Editing human-facing capability name must preserve structured input contract');
    await action(page, 'capability-new').click(); await fill(page, { name: '浏览器临时能力', sourceId: 'crm', assetId: 'crm-partners', operation: 'update', input: 'targetId,status', output: 'receipt,readback', limits: '最多2个目标', idempotent: true, readback: true }); await submit(page);
    const added = (await state(page)).capabilities.find(item => item.name === '浏览器临时能力'); assert.ok(added); await byId(page, 'capability-edit', added.id).click(); await fill(page, { limits: '最多1个目标' }); await submit(page); assert.equal((await state(page)).capabilities.find(item => item.id === added.id).limits, '最多1个目标');
    await byId(page, 'capability-delete', added.id).click(); await submit(page); assert.equal((await state(page)).capabilities.some(item => item.id === added.id), false);
    async function request(capabilityId, requestId, scenario, emptyInput = false) {
      await byId(page, 'operation-request', capabilityId).click(); await fill(page, { requestId, scenario, authorized: true, confirmed: true, targetAuthorized: true });
      const fields = await page.locator('#workbench-form [name]').evaluateAll(nodes => nodes.map(node => node.name));
      assert.ok(fields.includes('targetId'), 'Source operation must carry its actual target input');
      await fill(page, { targetId: capabilityId === 'cap-erp-submit' ? 'order-1' : 'crm-1' });
      if (fields.includes('status')) await fill(page, { status: 'active' });
      if (scenario === 'partial') await fill(page, { 'target-extra-crm-2': true });
      await submit(page);
    }
    const original = asset(await state(page)).records;
    await fixture(page, { capabilities: { 'cap-crm-update': { input: ['targetId', 'status', 'required-note'] } } });
    await request('cap-crm-update', 'browser-missing-input', 'success', true); await dialogError(page, /参数|目标|必填|输入/); assert.deepEqual(asset(await state(page)).records, original); await close(page);
    await fixture(page, { capabilities: { 'cap-crm-update': { input: ['targetId', 'status'] } } });
    await request('cap-crm-update', 'browser-partial', 'partial'); let receipt = (await state(page)).receipts.at(-1); assert.equal(receipt.status, 'partial'); assert.equal(receipt.results.length, 2); assert.deepEqual(new Set(receipt.results.map(item => item.status)), new Set(['success','failure']));
    assert.deepEqual(new Set(receipt.results.map(item => item.target)), new Set(['crm-1', 'crm-2']), 'Partial outcomes must use explicitly selected target set'); const originalImplementation = receipt.results;
    await byId(page, 'receipt-detail', receipt.id).click(); assert.match(await text(page.locator('#dialog-body')), /requestId|contractVersion|目标|业务完成/); await close(page);
    await byId(page, 'operation-verify', receipt.id).click(); await fill(page, { scenario: 'success' }); await submit(page); receipt = (await state(page)).receipts.find(item => item.id === receipt.id); assert.equal(receipt.status, 'success'); assert.deepEqual(receipt.results, originalImplementation); assert.ok(receipt.currentResults.every(item => item.status === 'success')); assert.deepEqual(asset(await state(page)).records, original);
    await request('cap-crm-update', 'browser-unknown', 'unknown'); receipt = (await state(page)).receipts.at(-1); assert.equal(receipt.status, 'unknown'); const receiptCount = (await state(page)).receipts.length;
    await byId(page, 'operation-repeat', receipt.id).click(); await fill(page, { authorized: true, confirmed: true, targetAuthorized: true, scenario: 'unknown' }); if(await field(page,'targetId').count()) await fill(page,{targetId:'crm-1'}); if(await field(page,'status').count()) await fill(page,{status:'active'}); await submit(page); await dialogError(page, /结果不明|核对/); await close(page); assert.equal((await state(page)).receipts.length, receiptCount);
    await byId(page, 'operation-verify', receipt.id).click(); await fill(page, { scenario: 'unknown' }); await submit(page); assert.equal((await state(page)).receipts.find(item => item.id === receipt.id).status, 'unknown'); assert.deepEqual(asset(await state(page)).records, original);
    await byId(page, 'operation-verify', receipt.id).click(); await fill(page, { scenario: 'success' }); await submit(page); receipt = (await state(page)).receipts.find(item => item.id === receipt.id); assert.equal(receipt.status, 'success'); assert.equal(receipt.originalStatus, 'unknown'); assert.equal(receipt.verifications.length, 2); assert.deepEqual(asset(await state(page)).records, original);
    await byId(page, 'operation-repeat', receipt.id).click(); await fill(page, { authorized: true, confirmed: true, targetAuthorized: true, scenario: 'unknown' }); if(await field(page,'targetId').count()) await fill(page,{targetId:'crm-1'}); if(await field(page,'status').count()) await fill(page,{status:'active'}); await submit(page); assert.equal((await state(page)).receipts.length, receiptCount);
    await request('cap-erp-submit', 'browser-non-idempotent', 'success'); const non = (await state(page)).receipts.at(-1); assert.equal(await byId(page, 'operation-repeat', non.id).count(), 0);
    await request('cap-erp-submit', 'browser-non-idempotent', 'success'); await dialogError(page, /幂等|重复/); await close(page);
    await byId(page, 'capability-delete', 'cap-crm-update').click(); await submit(page); await dialogError(page, /回执|引用/); await close(page);
    await nav(page, 'sources'); await byId(page, 'source-edit', 'crm').click(); await fill(page, { credentialRef: 'demo-reader' }); await submit(page); await byId(page, 'connection-check', 'crm').click(); await fill(page, { scenario: 'success' }); await submit(page);
    await nav(page, 'operations'); await request('cap-crm-update', 'browser-readonly-credential', 'success'); await dialogError(page, /写|能力|授权|检查/); await close(page);
    await nav(page, 'sources'); await byId(page, 'source-edit', 'crm').click(); await fill(page, { writable: true }); await submit(page);
    await nav(page, 'operations'); await request('cap-crm-update', 'browser-declaration-bypass', 'success'); await dialogError(page, /写|能力|授权|检查/); await close(page);
    await nav(page, 'sources'); await byId(page, 'source-edit', 'crm').click(); await fill(page, { credentialRef: 'demo-writer', readable: true, writable: true }); await submit(page);
    await nav(page, 'operations'); await request('cap-crm-update', 'browser-unchecked-new-credential', 'success'); await dialogError(page, /写|能力|授权|检查/); await close(page);
    await nav(page, 'sources'); await byId(page, 'connection-check', 'crm').click(); await fill(page, { scenario: 'success' }); await submit(page);
    await nav(page, 'operations'); await request('cap-crm-update', 'browser-rechecked-writer', 'success'); assert.equal((await state(page)).receipts.at(-1).requestId, 'browser-rechecked-writer'); assert.equal((await state(page)).receipts.at(-1).status, 'success');
  });
  await check('D09', 'job schedules limits alerts evidence and cross-center event trace', ids('09', 4), async page => {
    await select(page, 'crm-partners'); await tab(page, 'sync'); await action(page, 'sync-start').click(); await submit(page); const j = (await state(page)).jobs.at(-1), snapshot = j.configSnapshot;
    await action(page, 'sync-start').click(); await submit(page); await dialogError(page, /未完成|批次|限制/); assert.equal((await state(page)).jobs.filter(item => item.type === 'sync').length, 1); await close(page);
    await nav(page, 'jobs'); await byId(page, 'job-edit', j.id).click(); await fill(page, { frequency: 'daily', limit: '-1', alert: 'on-failure' }); await submit(page); await dialogError(page, /限制|范围|正|无效/); await close(page);
    await byId(page, 'job-edit', j.id).click(); await fill(page, { frequency: 'daily', limit: '10', alert: 'on-failure' }); await submit(page); const revised = (await state(page)).jobs.find(item => item.id === j.id); assert.equal(revised.schedule.limit, 10); assert.deepEqual(revised.configSnapshot, snapshot);
    await byId(page, 'job-edit', j.id).click(); assert.equal(await field(page, 'frequency').inputValue(), 'daily'); assert.equal(await field(page, 'limit').inputValue(), '10'); assert.equal(await field(page, 'alert').inputValue(), 'on-failure'); await close(page);
    await byId(page, 'job-pause', j.id).click(); await byId(page, 'job-resume', j.id).click(); await finishJob(page, j.id);
    await byId(page, 'job-detail', j.id).click(); assert.match(await text(page.locator('#dialog-body')), /schedule|daily|checkpoint|batchId/); await close(page);
    await action(page, 'events').click(); assert.match(await text(page.locator('#dialog-body')), /jobId|assetId|job-step|公共运维/); await close(page);
    await select(page, 'crm-partners'); await tab(page, 'consumers'); await action(page, 'impact-detail').click(); assert.match(await text(page.locator('#dialog-body')), /configVersion|binding-partner|jobs|source/); await close(page);
    await tab(page, 'sync'); await action(page, 'config-edit').click(); await fill(page, { limit: '2', frequency: 'hourly', alert: 'on-failure' }); await submit(page); await action(page, 'config-apply').click(); await submit(page);
    await action(page, 'sync-start').click(); await fill(page, { scenario: 'success' }); await submit(page); const limited = (await state(page)).jobs.at(-1);
    await byId(page, 'job-step', limited.id).click(); await byId(page, 'job-step', limited.id).click(); await byId(page, 'job-step', limited.id).click(); let stopped = (await state(page)).jobs.find(item => item.id === limited.id); assert.equal(stopped.status, 'partial'); assert.equal(stopped.checkpoint, 2); assert.ok((await state(page)).events.some(item => item.jobId === limited.id && item.type === 'alert' && item.condition === 'limit'));
    await byId(page, 'job-detail', limited.id).click(); assert.match(await text(page.locator('#dialog-body')), /运行限制|runtimePolicy|剩余|limit/); await close(page);
    await byId(page, 'job-edit', limited.id).click(); await fill(page, { frequency: 'hourly', limit: '4', alert: 'on-failure' }); await submit(page); await byId(page, 'job-resume', limited.id).click(); assert.equal((await state(page)).jobs.find(item => item.id === limited.id).checkpoint, 2); await finishJob(page, limited.id);
    const q = await executeQuery(page, { assetId: 'crm-partners', filter: '', scenario: 'success', metric: 'none', aggregate: 'count', pageSize: '5' }); assert.equal(q.complete, false); assert.ok(q.rows.length <= 2); assert.ok(q.gaps.some(item => item.type === 'limit')); assert.ok(q.aggregate.count <= 2); assert.match(await text(page.locator('.query-result')), /限制|未读取|缺口/);
  });
  await check('D10-state', 'refresh read-only save failure unsaved keyboard empty error and reset isolation', [], async page => {
    await nav(page, 'sources'); await byId(page, 'source-edit', 'crm').click(); await fill(page, { name: '刷新保留的来源' }); await submit(page); await page.reload({ waitUntil: 'networkidle' }); assert.equal(source(await state(page), 'crm').name, '刷新保留的来源');
    await demo(page, '#demo-scene', 'saveFailure'); const before = (await state(page)).sources; await byId(page, 'source-edit', 'crm').click(); await fill(page, { name: '保存失败不得落盘' }); await submit(page); await dialogError(page, /保存失败/); assert.deepEqual((await state(page)).sources, before); await close(page); await demo(page, '#demo-scene', 'normal');
    await byId(page, 'source-edit', 'crm').click(); await fill(page, { name: '未保存变化' }); await action(page, 'dialog-close', '#workbench-dialog').click(); assert.equal(await page.locator('#discard-dialog').isVisible(), true); await action(page, 'discard-cancel').click(); assert.equal(await page.locator('#workbench-dialog').isVisible(), true); await action(page, 'dialog-close', '#workbench-dialog').click(); await action(page, 'discard-confirm').click(); assert.equal(source(await state(page), 'crm').name, '刷新保留的来源');
    await byId(page, 'source-edit', 'crm').click(); await field(page, 'name').focus(); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.name), 'kind'); await page.keyboard.press('Escape'); assert.equal(await page.locator('#workbench-dialog').isVisible(), false);
    await demo(page, '#demo-role', 'viewer'); assert.equal(await action(page, 'source-new').isDisabled(), true); assert.equal(await byId(page, 'source-edit', 'crm').isDisabled(), true); await select(page, 'platform-records'); await tab(page, 'preview'); assert.equal(await action(page, 'record-request').isDisabled(), true);
    await demo(page, '#demo-role', 'no-execute'); assert.equal(await action(page, 'asset-edit').isDisabled(), false); assert.equal(await action(page, 'record-request').isDisabled(), true); await demo(page, '#demo-role', 'editor');
    await demo(page, '#demo-scene', 'empty'); assert.equal(await page.locator('[data-asset]').count(), 0); assert.match(await text(page.locator('#workbench-content')), /没有资产|空目录/); await action(page, 'scene-normal').click(); await demo(page, '#demo-scene', 'error'); assert.match(await text(page.locator('#workbench-content')), /加载失败/); await action(page, 'scene-normal').click();
    await page.evaluate(() => { localStorage.setItem('metaontoos-ontology-workbench-v2', 'preserve-ontology'); localStorage.setItem('metaontoos-application-workbench-v1', 'preserve-application'); });
    await action(page, 'reset').click(); await submit(page); assert.equal(source(await state(page), 'crm').name, '示例 CRM'); assert.equal(await page.evaluate(() => localStorage.getItem('metaontoos-ontology-workbench-v2')), 'preserve-ontology'); assert.equal(await page.evaluate(() => localStorage.getItem('metaontoos-application-workbench-v1')), 'preserve-application');
  });
  await check('D10-desktop', 'desktop contexts and asset tabs remain connected without page overflow', [], async page => {
    await select(page, 'crm-partners');
    for (const name of ['overview', 'mapping', 'sync', 'preview', 'quality', 'consumers']) {
      await tab(page, name); await noOverflow(page);
      assert.equal(await page.locator('[data-asset="crm-partners"].active').count(), 1);
    }
    await tab(page, 'overview'); await page.locator('#page-title').click(); await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); }); await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    for (const name of ['sources', 'query', 'jobs', 'operations', 'assets']) { await nav(page, name); await noOverflow(page); }
    assert.equal(await page.locator('[data-asset="crm-partners"].active').count(), 1);
  });
  await check('D10-mobile', '390px navigation tabs forms and evidence stay inside the viewport', [], async page => {
    await noOverflow(page); await select(page, 'crm-partners');
    for (const name of ['overview', 'mapping', 'sync', 'preview', 'quality', 'consumers']) { await tab(page, name); await noOverflow(page); }
    await tab(page, 'overview'); await page.locator('#page-title').click(); await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); }); await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    await action(page, 'asset-edit').click(); await noOverflow(page); await close(page);
    await select(page, 'platform-records'); await tab(page, 'preview'); await action(page, 'record-request').click(); await noOverflow(page); await close(page);
    await select(page, 'reference-docs'); await tab(page, 'preview'); await action(page, 'file-add').click(); await noOverflow(page); await close(page);
    await nav(page, 'query'); await action(page, 'query-help').click(); await noOverflow(page); await close(page);
    for (const name of ['sources', 'query', 'jobs', 'operations', 'assets']) { await nav(page, name); await noOverflow(page); }
  }, mobile);
  report.sourceAfter = await fingerprints(); report.sourceChanged = JSON.stringify(report.sourceBefore) !== JSON.stringify(report.sourceAfter);
  report.passed = report.checks.filter(item => item.status === 'passed').length; report.failed = report.checks.filter(item => item.status === 'failed').length;
  report.coveredFunctions = [...new Set(report.checks.filter(item => item.status === 'passed').flatMap(item => item.functions))].sort();
  report.fullCoverage = !filter && report.coveredFunctions.length === 38;
  report.ok = report.checks.length > 0 && report.failed === 0 && report.consoleErrors.length === 0 && report.pageErrors.length === 0 && report.externalRequests.length === 0 && report.resourceErrors.length === 0 && !report.sourceChanged;
}
main().catch(error => { report.ok = false; report.fatalError = error.message; process.stdout.write('FATAL ' + error.message + '\n'); }).finally(async () => {
  if (browser) await browser.close(); if (server) await new Promise(resolve => server.close(resolve));
  await fs.mkdir(output, { recursive: true }); await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ ok: report.ok, passed: report.passed, failed: report.failed, coveredFunctions: report.coveredFunctions?.length, consoleErrors: report.consoleErrors.length, pageErrors: report.pageErrors.length, externalRequests: report.externalRequests.length, resourceErrors: report.resourceErrors.length }) + '\n'); process.exitCode = report.ok ? 0 : 1;
});
