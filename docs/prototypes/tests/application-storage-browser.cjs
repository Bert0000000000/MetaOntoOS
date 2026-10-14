const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {chromium} = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..'), output = path.resolve(root, process.env.APPLICATION_STORAGE_OUTPUT || 'verification/application-storage');
const key = 'metaontoos-application-center-v1';
const report = {label: '应用保存失败与恢复回归', generatedAt: new Date().toISOString(), checks: [], pageErrors: [], consoleErrors: [], limitations: ['隔离浏览器 context；仅通过页面操作与明确注入的 localStorage 写入失败核验。', '页面由当前文件直接 route fulfill，无共享服务或真实业务后端调用。']};
let browser;
const sourceFiles = ['application-center.html', 'assets/application-center.js', 'assets/application-state.js', 'assets/application-api.js', 'assets/application-api-views.js', 'assets/dsh-embed.js'];
const hashes = async () => Object.fromEntries(await Promise.all(sourceFiles.map(async file => [file, createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex')])));
const field = (page, name) => page.locator(`#app-form [name="${name}"]`);
const act = (page, name, scope = '#main-content') => page.locator(`${scope} [data-do="${name}"]`).first();
const submit = page => page.locator('#app-form button[type="submit"]').click();
const state = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
async function blockStorage(page) {await page.evaluate(key => {window.restoreApplicationStorage = Storage.prototype.setItem; Storage.prototype.setItem = function (name, value) {if (this === localStorage && name === key) throw new DOMException('injected quota', 'QuotaExceededError'); return window.restoreApplicationStorage.call(this, name, value);};}, key);}
async function allowStorage(page) {await page.evaluate(() => {Storage.prototype.setItem = window.restoreApplicationStorage;});}
async function check(name, run) {
  const context = await browser.newContext({viewport: {width: 1536, height: 1080}, locale: 'zh-CN'}), page = await context.newPage(); page.setDefaultTimeout(4500);
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/favicon.ico') return route.fulfill({status: 204});
    const file = path.resolve(root, '.' + url.pathname);
    if (!file.startsWith(root + path.sep)) return route.fulfill({status: 403});
    try {return route.fulfill({body: await fs.readFile(file), contentType: ({'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'})[path.extname(file)] || 'text/plain'});} catch (_) {return route.fulfill({status: 404});}
  });
  page.on('pageerror', error => report.pageErrors.push({name, error: error.message})); page.on('console', event => {if (event.type() === 'error') report.consoleErrors.push({name, error: event.text()});}); page.on('dialog', dialog => dialog.accept());
  try {
    await page.goto('http://application.test/application-center.html?embed=dsh&center=APP&page=APP-01', {waitUntil: 'networkidle'});
    await page.evaluate(key => localStorage.setItem(key, JSON.stringify(window.ApplicationState.createDemo())), key); await page.reload({waitUntil: 'networkidle'});
    await run(page); report.checks.push({name, status: 'passed'}); console.log('PASS ' + name);
  } catch (error) {report.checks.push({name, status: 'failed', error: error.stack}); await page.screenshot({path: path.join(output, 'failure-' + report.checks.length + '.png'), fullPage: true}); console.log('FAIL ' + name + ': ' + error.message);}
  finally {await context.close();}
}
(async () => {
  await fs.mkdir(output, {recursive: true}); report.sourceBefore = await hashes(); browser = await chromium.launch({headless: true});
  try {
    await check('failed editing preserves the form and refresh buffer before a successful retry', async page => {
      const before = await state(page); await act(page, 'edit-app').click(); await field(page, 'name').fill('保存失败仍保留的应用名称'); await blockStorage(page); await submit(page);
      assert.equal(await page.locator('#app-dialog').evaluate(dialog => dialog.open), true);
      assert.equal(await page.evaluate(() => window.MetaOntoOSEmbed.hasUnsavedChanges()), true);
      assert.ok(await page.evaluate(() => window.DshEmbed.readBuffer('APP'))); assert.deepEqual(await state(page), before);
      await page.reload({waitUntil: 'networkidle'}); assert.equal(await field(page, 'name').inputValue(), '保存失败仍保留的应用名称'); assert.deepEqual(await state(page), before);
      await submit(page); await page.locator('#app-form').waitFor({state: 'hidden'}); assert.equal((await state(page)).apps[0].draft.name, '保存失败仍保留的应用名称');
    });
    await check('failed application creation restores its catalog buffer and retry creates exactly one application', async page => {
      const before = await state(page); await page.locator('#module-nav [data-route="catalog"]').click(); await act(page, 'create-app').click(); await field(page, 'name').fill('保留的新应用'); await field(page, 'key').fill('recoverable'); await field(page, 'purpose').fill('存储失败后恢复');
      await blockStorage(page); await submit(page); assert.equal(await page.locator('#app-dialog').evaluate(dialog => dialog.open), true); assert.deepEqual(await state(page), before);
      await page.reload({waitUntil: 'networkidle'}); assert.equal(await field(page, 'key').inputValue(), 'recoverable'); await submit(page); await page.locator('#app-form').waitFor({state: 'hidden'});
      const saved = await state(page); assert.equal(saved.apps.length, before.apps.length + 1); assert.equal(saved.apps.filter(app => app.key === 'recoverable').length, 1);
    });
    await check('a failed migration receipt does not create a false concurrent-edit conflict on its retry', async page => {
      await page.locator('#module-nav [data-route="tasks"]').click(); await act(page, 'task-detail').click(); await act(page, 'migration', '#app-dialog').click();
      await field(page, 'targetVersion').selectOption('2.0'); await field(page, 'position').selectOption({label: '人工核对'}); await field(page, 'confirmed').check(); await field(page, 'scenario').selectOption('failure'); await submit(page);
      assert.match(await page.locator('#form-error').innerText(), /迁移失败/); await field(page, 'scenario').selectOption('success'); await submit(page); await page.locator('#app-form').waitFor({state: 'hidden'});
      const task = (await state(page)).tasks[0]; assert.equal(task.flowVersion, '2.0'); assert.ok(task.history.some(item => item.event === '迁移失败'));
    });
    await check('an API task is never reported as accepted if saving its task fails', async page => {
      await page.locator('#module-nav [data-route="api"]').click(); await act(page, 'api-config').click(); await field(page, 'enabled').check(); await submit(page); await page.locator('#app-form').waitFor({state: 'hidden'});
      await page.locator('#module-nav [data-route="releases"]').click(); await act(page, 'release-form').click(); await field(page, 'confirmed').check(); await submit(page); await page.locator('#app-form').waitFor({state: 'hidden'});
      await page.locator('#module-nav [data-route="api"]').click(); await page.locator('[data-do="api-select"][data-id="run.start"]').click(); const before = await state(page);
      await blockStorage(page); await page.locator('#api-call-form button[type="submit"]').click(); const failed = JSON.parse(await page.locator('#api-response').textContent()); assert.equal(failed.error.code, 'LOCAL_SAVE_FAILED'); assert.deepEqual(await state(page), before);
      await allowStorage(page); await page.locator('#api-call-form button[type="submit"]').click(); const accepted = JSON.parse(await page.locator('#api-response').textContent()); assert.ok(accepted.data.runId); assert.equal((await state(page)).tasks.length, before.tasks.length + 1);
    });
  } finally {
    await browser.close(); report.sourceAfter = await hashes(); report.sourceChanged = JSON.stringify(report.sourceBefore) !== JSON.stringify(report.sourceAfter); report.passed = report.checks.filter(check => check.status === 'passed').length; report.failed = report.checks.filter(check => check.status === 'failed').length; report.ok = report.passed === 4 && !report.failed && !report.sourceChanged && !report.pageErrors.length && !report.consoleErrors.length;
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({passed: report.passed, failed: report.failed, ok: report.ok, sourceChanged: report.sourceChanged})); if (!report.ok) process.exitCode = 1;
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
