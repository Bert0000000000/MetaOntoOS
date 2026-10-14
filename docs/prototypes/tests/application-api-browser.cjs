const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const {createHash} = require('node:crypto');
const {chromium} = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'verification', 'application-api');
const storageKey = 'metaontoos-application-center-v1';
const report = {label: '应用详情对外 API 设计与本地模拟', generatedAt: new Date().toISOString(), checks: [], consoleErrors: [], pageErrors: [], resourceErrors: [], requestFailures: [], externalRequests: [], limitations: ['每项在独立浏览器 context 操作；主路径通过实际配置、发布及调用界面完成。', '第二应用以隔离 fixture 创建；最终应用切换及拒绝路径通过实际界面完成。', '无 HTTP API 后端、真实令牌、企业权限、业务提供者、持久化服务或部署验收。']};
let server, browser, origin, sourceFiles;
async function hashes() {return Object.fromEntries(await Promise.all(sourceFiles.map(async file => [file, createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex')])));}
async function start() {
  await fs.mkdir(output, {recursive: true});
  const html = await fs.readFile(path.join(root, 'application-center.html'), 'utf8');
  sourceFiles = ['application-center.html', ...Array.from(html.matchAll(/(?:src|href)="(assets\/[^"?#]+)"/g), match => match[1])];
  report.sourceFiles = sourceFiles; report.sourceBefore = await hashes();
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/favicon.ico') {res.writeHead(204); res.end(); return;}
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/application-center.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(root + path.sep)) {res.writeHead(403); res.end(); return;}
    try {const data = await fs.readFile(file); res.writeHead(200, {'content-type': ({'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8'})[path.extname(file)] || 'text/plain; charset=utf-8', 'cache-control': 'no-store'}); res.end(data);} catch (_) {res.writeHead(404); res.end('Not found');}
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({headless: true});
}
async function check(name, run, viewport = {width: 1536, height: 1080}) {
  const context = await browser.newContext({viewport, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', permissions: ['clipboard-read', 'clipboard-write']});
  const page = await context.newPage(), evidence = {}, began = Date.now(); page.setDefaultTimeout(6000);
  page.on('console', event => {if (event.type() === 'error') report.consoleErrors.push({name, text: event.text()});});
  page.on('pageerror', error => report.pageErrors.push({name, message: error.message}));
  page.on('requestfailed', request => report.requestFailures.push({name, url: request.url(), message: request.failure()?.errorText}));
  page.on('response', response => {if (response.status() >= 400) report.resourceErrors.push({name, url: response.url(), status: response.status()});});
  await context.route('**/*', route => {const url = route.request().url(); if (/^https?:/.test(url) && new URL(url).origin !== origin) {report.externalRequests.push({name, url}); return route.abort();} return route.continue();});
  page.on('dialog', dialog => dialog.accept());
  try {await page.goto(origin + '/application-center.html', {waitUntil: 'networkidle'}); await page.evaluate(key => localStorage.setItem(key, JSON.stringify(window.ApplicationState.createDemo())), storageKey); await page.reload({waitUntil: 'networkidle'}); await run(page, context, evidence); report.checks.push({name, status: 'passed', durationMs: Date.now() - began, evidence}); process.stdout.write('PASS ' + name + '\n');}
  catch (error) {report.checks.push({name, status: 'failed', durationMs: Date.now() - began, error: error.stack, url: page.url(), evidence}); await page.screenshot({path: path.join(output, 'failure-' + report.checks.length + '.png'), fullPage: true}).catch(() => {}); process.stdout.write('FAIL ' + name + ': ' + error.message + '\n');}
  finally {await context.close();}
}
const action = (page, name, scope = '#main-content') => page.locator(`${scope} [data-do="${name}"]`);
const config = (page, name) => page.locator(`#app-form [name="${name}"]`);
const input = (page, name) => page.locator(`#api-call-form [name="${name}"]`);
const state = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null') || window.ApplicationState.createDemo(), storageKey);
const response = async page => {await page.locator('#api-response').waitFor(); return JSON.parse(await page.locator('#api-response').textContent());};
async function open(page) {await page.locator('[data-do="open-app"][data-id="operations"]').first().click(); await action(page, 'goto').filter({hasText: '对外 API'}).click(); await page.getByRole('heading', {name: '对外 API', exact: true}).waitFor();}
async function choose(page, id) {await page.locator(`[data-do="api-select"][data-id="${id}"]`).click();}
async function call(page) {await page.locator('#api-call-form button[type="submit"]').click(); return response(page);}
async function enable(page) {
  await action(page, 'api-config').click(); await config(page, 'enabled').check();
  await page.locator('#app-form button[type="submit"]').click(); await page.locator('#app-form').waitFor({state: 'hidden'});
}
async function publish(page) {
  await page.locator('#module-nav [data-route="releases"]').click(); await action(page, 'release-form').click();
  await config(page, 'confirmed').check(); await page.locator('#app-form button[type="submit"]').click(); await page.locator('#app-form').waitFor({state: 'hidden'});
  await page.locator('#module-nav [data-route="api"]').click();
}
async function ready(page) {await open(page); await enable(page); await publish(page);}

async function cases() {
  await check('application detail opens its API page and configuration is effective only after publication', async (page, context, evidence) => {
    assert.equal(await page.locator('#module-nav [data-route="api"]').count(), 0);
    await open(page); const initial = await state(page), release = initial.apps[0].releases[0];
    assert.equal((await call(page)).error.code, 'API_UNAVAILABLE');
    await enable(page); let saved = await state(page); assert.equal(saved.apps[0].draft.externalApi.enabled, true); assert.deepEqual(saved.apps[0].releases[0], release);
    assert.equal((await call(page)).error.code, 'API_UNAVAILABLE');
    await publish(page); let data = await call(page); assert.equal(data.data.applicationId, 'operations'); assert.equal(data.applicationVersion, '2.0');
    await choose(page, 'form.read'); data = await call(page); assert.equal(data.data.formId, 'FORM-000001'); assert.equal(data.data.version, '1.0');
    await choose(page, 'flow.read'); data = await call(page); assert.equal(data.data.flowId, 'FLOW-000001'); assert.equal(data.data.version, '1.0');
    await action(page, 'api-copy-curl').click(); const copied = await page.evaluate(() => navigator.clipboard.readText()); assert.ok(copied.includes('/applications/operations/flows/FLOW-000001')); assert.ok(copied.includes('<APPLICATION_ACCESS_TOKEN>'));
    const downloaded = page.waitForEvent('download'); await action(page, 'api-export').click(); const file = await downloaded; const document = JSON.parse(await fs.readFile(await file.path(), 'utf8'));
    assert.equal(file.suggestedFilename(), 'operations-openapi-design.json'); assert.equal(Object.keys(document.paths).length, 5); assert.equal(document['x-prototype-simulation'], true);
    evidence = Object.assign(evidence, {applicationVersion: data.applicationVersion, flowId: data.data.flowId, flowVersion: data.data.version, exportedPaths: Object.keys(document.paths)});
    await page.screenshot({path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled'});
  });
  await check('starting reading and repeating a flow request keeps one task and does not execute business writes', async (page, context, evidence) => {
    await ready(page); const before = await state(page); await choose(page, 'run.start');
    await input(page, 'name').fill('外部启动的业务核对'); await input(page, 'idempotencyKey').fill('browser-request-1');
    const first = await call(page); assert.equal(first.data.flowId, 'FLOW-000001'); assert.equal(first.data.flowVersion, '1.0'); assert.equal(first.data.status, '进行中');
    let saved = await state(page); assert.equal(saved.tasks.length, before.tasks.length + 1); assert.deepEqual(saved.records, before.records); assert.deepEqual(saved.actions, before.actions);
    const repeat = await call(page); assert.equal(repeat.data.runId, first.data.runId); assert.match(await page.locator('.app-api-response-heading').innerText(), /HTTP 200/); saved = await state(page); assert.equal(saved.tasks.length, before.tasks.length + 1);
    await input(page, 'name').fill('同请求标识的不同参数'); const conflict = await call(page); assert.equal(conflict.error.code, 'IDEMPOTENCY_CONFLICT');
    await choose(page, 'run.read'); await input(page, 'runId').selectOption(first.data.runId); const read = await call(page); assert.equal(read.data.runId, first.data.runId);
    evidence.first = first; evidence.read = read; await action(page, 'api-task').click(); assert.match(await page.locator('#app-dialog-body').innerText(), /外部启动的业务核对/); assert.match(await page.locator('#app-dialog-body').innerText(), /FLOW-000001/);
    await action(page, 'close', '#app-dialog').first().click(); await page.locator('#module-nav [data-route="api"]').click(); await choose(page, 'run.start');
    await input(page, 'idempotencyKey').fill('browser-request-2'); const next = await call(page); assert.notEqual(next.data.runId, first.data.runId); assert.equal((await state(page)).tasks.length, before.tasks.length + 2);
  });
  await check('application scope and simulated read permission reject external task starts', async (page, context, evidence) => {
    await ready(page); const before = await state(page); await choose(page, 'run.start');
    for (const [mode, code] of [['missing', 'UNAUTHENTICATED'], ['foreign', 'APPLICATION_SCOPE_MISMATCH'], ['readonly', 'SCOPE_REQUIRED']]) {
      await input(page, 'credentialMode').selectOption(mode); const result = await call(page); assert.equal(result.error.code, code);
    }
    assert.deepEqual((await state(page)).tasks, before.tasks);
    await page.locator('#review summary').click(); await page.locator('#demo-role').selectOption('viewer'); assert.equal(await action(page, 'api-config').isDisabled(), true); assert.equal(await page.locator('#api-call-form button[type="submit"]').isDisabled(), true);
    await choose(page, 'app.read'); const read = await call(page); assert.equal(read.data.applicationId, 'operations'); evidence.rejectedTasks = before.tasks.length;
  });
  await check('switching applications changes API ownership and never carries another application response or configuration', async (page, context, evidence) => {
    await ready(page); await call(page); await page.evaluate(key => {const state = JSON.parse(localStorage.getItem(key)); window.ApplicationState.createApp(state, {name: '第二业务应用', key: 'second', audience: '第二团队', purpose: '核对应用隔离'}); localStorage.setItem(key, JSON.stringify(state));}, storageKey);
    await page.reload({waitUntil: 'networkidle'}); await page.locator('#module-nav [data-route="catalog"]').click(); await page.locator('[data-do="open-app"][data-id="second"]').click(); await page.locator('#module-nav [data-route="api"]').click();
    assert.match(await page.locator('#api-base-address').innerText(), /applications\/second$/); assert.equal(await page.locator('#api-response').count(), 0);
    const refused = await call(page); assert.equal(refused.error.code, 'API_UNAVAILABLE');
    await choose(page, 'flow.read'); assert.equal(await input(page, 'flowId').locator('option').count(), 1); assert.equal(await input(page, 'flowId').inputValue(), '');
    await enable(page); const saved = await state(page); assert.equal(saved.apps.find(app => app.id === 'second').draft.externalApi.enabled, true); assert.equal(saved.apps.find(app => app.id === 'operations').activeVersion, '2.0');
    await page.locator('#module-nav [data-route="catalog"]').click(); await page.locator('[data-do="open-app"][data-id="operations"]').first().click(); await page.locator('#module-nav [data-route="api"]').click(); const own = await call(page); assert.equal(own.data.applicationId, 'operations'); evidence.secondRefusal = refused.error.code;
  });
  await check('embedded API configuration restores its unsaved input and stays inside the owning application after refresh', async (page, context, evidence) => {
    await page.goto(origin + '/application-center.html?embed=dsh&center=APP&page=APP-01', {waitUntil: 'networkidle'}); await page.locator('#module-nav [data-route="api"]').click();
    const before = await state(page); await action(page, 'api-config').click(); await config(page, 'enabled').check(); await page.locator('#app-form [name="operation"][value="run.start"]').uncheck();
    assert.equal(await page.evaluate(() => window.MetaOntoOSEmbed.hasUnsavedChanges()), true);
    await page.reload({waitUntil: 'networkidle'}); await page.locator('#app-form').waitFor(); assert.equal(await config(page, 'enabled').isChecked(), true); assert.equal(await page.locator('#app-form [name="operation"][value="run.start"]').isChecked(), false); assert.deepEqual(await state(page), before);
    await page.locator('#app-form button[type="submit"]').click(); await page.locator('#app-form').waitFor({state: 'hidden'}); await page.reload({waitUntil: 'networkidle'}); await page.getByRole('heading', {name: '对外 API', exact: true}).waitFor();
    assert.match(await page.locator('#api-base-address').innerText(), /applications\/operations$/); assert.equal(await page.evaluate(() => window.MetaOntoOSEmbed.hasUnsavedChanges()), false); evidence.url = page.url();
  });
  await check('API documentation and simulated calls work on a 390 pixel viewport without page overflow', async (page, context, evidence) => {
    await ready(page); await choose(page, 'flow.read'); const data = await call(page); assert.equal(data.data.flowId, 'FLOW-000001');
    const width = await page.evaluate(() => ({viewport: innerWidth, scroll: document.documentElement.scrollWidth})); assert.ok(width.scroll <= width.viewport, JSON.stringify(width)); evidence.width = width;
    await action(page, 'api-config').click(); await config(page, 'enabled').focus(); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.name), 'operation');
    await action(page, 'close', '#app-dialog').first().click(); await page.screenshot({path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled'});
  }, {width: 390, height: 844});
}
(async () => {
  try {await start(); await cases();}
  catch (error) {report.fatal = error.stack; process.stdout.write(error.stack + '\n');}
  finally {
    await browser?.close(); if (server) await new Promise(resolve => server.close(resolve));
    report.sourceAfter = await hashes(); report.sourceChanged = JSON.stringify(report.sourceBefore) !== JSON.stringify(report.sourceAfter);
    report.passed = report.checks.filter(check => check.status === 'passed').length; report.failed = report.checks.filter(check => check.status === 'failed').length;
    report.ok = !report.fatal && report.failed === 0 && report.passed === 6 && !report.sourceChanged && ['consoleErrors', 'pageErrors', 'resourceErrors', 'requestFailures', 'externalRequests'].every(key => report[key].length === 0);
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); process.stdout.write(JSON.stringify({passed: report.passed, failed: report.failed, ok: report.ok, sourceChanged: report.sourceChanged, errors: ['consoleErrors', 'pageErrors', 'resourceErrors', 'requestFailures', 'externalRequests'].map(key => [key, report[key].length])}) + '\n'); if (!report.ok) process.exitCode = 1;
  }
})();
