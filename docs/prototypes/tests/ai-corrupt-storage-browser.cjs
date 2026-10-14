const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const AI = require('../assets/ai-state.js');
const { chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..'), key = 'metaontoos-ai-center-v1';
const out = path.resolve(process.env.AI_CORRUPT_OUTPUT_DIR || path.join(root, 'verification/ai-corrupt-storage'));
const sources = ['ai-center.html', 'assets/ai-runtime.js', 'assets/ai-state.js', 'assets/ai-center.js', 'assets/ai-views.js', 'assets/ai-resource-views.js', 'assets/ai-runtime-views.js', 'assets/ai-center.css', 'tests/ai-corrupt-storage-browser.cjs'];
const fingerprints = async () => Object.fromEntries(await Promise.all(sources.map(async file => [file, crypto.createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex')])));
const report = { at: new Date().toISOString(), scope: 'Isolated browser and temporary local server; no user browser or shared services', checks: [], pageErrors: [], externalRequests: [] };
let browser, origin;
const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const file = path.resolve(root, '.' + pathname);
  if (!file.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
  try {
    const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : 'text/javascript';
    response.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(await fs.readFile(file));
  } catch { response.writeHead(404).end(); }
});
async function check(name, savedValue, action, options = {}) {
  const context = await browser.newContext({ viewport: options.viewport || { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.on('request', request => { if (!request.url().startsWith(origin) && !request.url().startsWith('data:')) report.externalRequests.push(request.url()); });
  if (savedValue !== null) await context.addInitScript(({ key, savedValue }) => localStorage.setItem(key, savedValue), { key, savedValue });
  try {
    await page.goto(origin + '/ai-center.html' + (options.query || ''), { waitUntil: 'networkidle' });
    await action(page);
    report.checks.push({ name, ok: true }); console.log('PASS ' + name);
  } catch (error) {
    report.checks.push({ name, ok: false, error: error.message }); console.error('FAIL ' + name + ': ' + error.message);
  } finally { await context.close(); }
}
(async () => {
  await fs.mkdir(out, { recursive: true });
  report.sourceBefore = await fingerprints();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  try {
    browser = await chromium.launch({ headless: true });
    await check('absent storage uses the initial sample without writing it', null, async page => {
      assert.ok(await page.evaluate(() => AICenter.getState().resources.length > 0));
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
      assert.doesNotMatch(await page.locator('#ai-content').innerText(), /本地示例读取失败/);
    });
    for (const value of ['', '{broken']) await check('corrupt storage remains visible and read only: ' + JSON.stringify(value), value, async page => {
      assert.match(await page.locator('#ai-content').innerText(), /本地示例读取失败/);
      assert.equal(await page.locator('#ai-actions [data-act="resource-new"]').isDisabled(), true);
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), value);
    });
    const empty = AI.createDemo();
    for (const collection of ['resources', 'teams', 'records', 'loads', 'tasks', 'evaluationSets', 'evaluations']) empty[collection] = [];
    await check('a valid empty model remains empty', JSON.stringify(empty), async page => {
      assert.equal(await page.evaluate(() => AICenter.getState().resources.length), 0);
      assert.doesNotMatch(await page.locator('#ai-content').innerText(), /本地示例读取失败/);
    });
    for (const width of [1440, 390]) await check(`embedded AI work topics remain directly available at ${width}px`, null, async page => {
      const topics = [['resources', '智能资源'], ['employees', '数字员工与团队'], ['tasks', '智能任务'], ['evaluations', '评测']];
      for (const [id, title] of topics) {
        const button = page.locator(`#ai-nav [data-page="${id}"]`);
        assert.equal(await button.isVisible(), true, `Missing embedded topic: ${title}`);
        await button.click();
        assert.equal(await page.locator('#ai-title').innerText(), title);
        assert.equal(new URL(page.url()).searchParams.get('center'), 'AI');
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await page.locator('#embed-notice').isVisible(), true);
    }, { viewport: { width, height: width === 390 ? 844 : 1000 }, query: '?embed=dsh&center=AI&page=AI-05' });
    assert.deepEqual(report.pageErrors, []); assert.deepEqual(report.externalRequests, []);
  } finally {
    report.sourceAfter = await fingerprints(); report.sourceStable = JSON.stringify(report.sourceBefore) === JSON.stringify(report.sourceAfter);
    report.passed = report.checks.filter(check => check.ok).length; report.failed = report.checks.filter(check => !check.ok).length;
    await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    await browser?.close(); await new Promise(resolve => server.close(resolve));
    if (report.failed || report.pageErrors.length || report.externalRequests.length || !report.sourceStable) process.exitCode = 1;
    console.log(JSON.stringify({ passed: report.passed, failed: report.failed, pageErrors: report.pageErrors, sourceStable: report.sourceStable }));
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; server.close(); });
