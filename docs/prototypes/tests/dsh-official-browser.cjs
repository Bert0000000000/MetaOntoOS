/* Start integrations/dsh-workbench first. This test never sends a model prompt. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

const repo = path.resolve(__dirname, '../../..');
const integration = path.join(repo, 'integrations/dsh-workbench');
const output = path.resolve(__dirname, '../verification/dsh-workbench');
const centers = [['ONTO', '本体中心'], ['DATA', '数据中心'], ['AI', 'AI 中心'], ['APP', '应用中心'], ['SHARED', '共享配置']];
const report = { label: '官方 dsh 主工作台实际浏览器接入验收', checks: [], pageErrors: [], consoleErrors: [], expectedDiagnostics: [], resourceErrors: [], externalRequests: [], credentialLeaks: [], limitations: ['使用隔离的本地官方 dsh 访问会话，不是企业账号登录验收。', '模块内容为原型示例，未发送模型消息或执行真实业务操作。', '官方页签关闭守卫通过抛出异常拒绝关闭，官方会记录预期诊断；与未捕获页面异常分别统计。'] };
let browser, context, page, runtime, firstSessionOwner, expectingCloseGuard = false;

async function fingerprints() {
  const files = ['package.json', 'package-lock.json', 'lib/client.js'];
  for (const directory of ['src', 'scripts']) {
    for (const file of (await fs.readdir(path.join(integration, directory), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (file.isFile() && file.name.endsWith('.mjs')) files.push(directory + '/' + file.name);
    }
  }
  const entries = await Promise.all(files.map(async file => [file, createHash('sha256').update(await fs.readFile(path.join(integration, file))).digest('hex')]));
  for (const file of ['index.html', 'application-center.html', 'data-center.html', 'assets/dsh-embed.js', 'assets/dsh-embed.css', 'assets/ontology-workbench.js', 'assets/application-center.js', 'assets/data-workbench.js']) {
    try { entries.push(['prototype/' + file, createHash('sha256').update(await fs.readFile(path.join(runtime.prototypeRoot || path.resolve(__dirname, '..'), file))).digest('hex')]); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return Object.fromEntries(entries);
}
async function check(name, work) {
  const start = Date.now();
  try { await work(); report.checks.push({ name, status: 'passed', durationMs: Date.now() - start }); console.log('PASS ' + name); }
  catch (error) {
    report.checks.push({ name, status: 'failed', durationMs: Date.now() - start, error: error.message });
    await page?.screenshot({ path: path.join(output, `failure-${report.checks.length}.png`), fullPage: true }).catch(() => {});
    console.log('FAIL ' + name + ': ' + error.message);
  }
}
async function dismissOnboarding() {
  for (const name of ['继续', '稍后配置']) {
    const button = page.getByRole('button', { name, exact: true });
    if (await button.isVisible()) await button.click();
  }
}
async function open(center) {
  await page.getByTestId('metaontoos-center-' + center).click();
  const create = page.getByRole('button', { name: '创建工作台会话（不发送消息）', exact: true });
  if (await create.isVisible()) await create.click();
  await dismissOnboarding();
  const name = centers.find(([id]) => id === center)[1];
  const iframe = page.locator(`iframe[title="${name} · MetaOntoOS"]:visible`);
  await iframe.waitFor();
  return page.frameLocator(`iframe[title="${name} · MetaOntoOS"]:visible`);
}
async function rawRequest(rawPath, cookie = '') {
  return new Promise((resolve, reject) => {
    const url = new URL(runtime.origin);
    const request = http.request({ hostname: url.hostname, port: url.port, path: rawPath, headers: cookie ? { cookie } : {} }, response => {
      let body = ''; response.setEncoding('utf8'); response.on('data', chunk => body += chunk);
      response.on('end', () => resolve({ status: response.statusCode, body }));
    });
    request.on('error', reject); request.end();
  });
}
async function noOverflow(frame) {
  const metrics = await frame.locator('body').evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  assert.ok(metrics.scroll <= metrics.width + 1, JSON.stringify(metrics));
}

async function main() {
  await fs.mkdir(output, { recursive: true });
  runtime = JSON.parse(await fs.readFile(path.join(integration, '.local/runtime.json'), 'utf8'));
  report.generatedAt = new Date().toISOString(); report.runtime = { origin: runtime.origin, version: runtime.version, prototypeRoot: runtime.prototypeRoot, prototypeDigest: runtime.prototypeDigest };
  report.sourceStart = await fingerprints();
  assert.equal(runtime.version, '0.2.1-alpha.2');
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({ viewport: { width: 1680, height: 1050 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  page = await context.newPage(); page.setDefaultTimeout(12000);
  const credentialKeys = [...new URL(runtime.entryUrl).searchParams.keys()];
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    if (expectingCloseGuard && message.text().startsWith('Sidebar tab close failed: Error: MetaOntoOS：未保存修改，页签已保留。')) report.expectedDiagnostics.push('官方关闭守卫拒绝移除未保存表单');
    else report.consoleErrors.push(message.text());
  });
  page.on('response', response => { if (response.status() >= 400) report.resourceErrors.push({ path: new URL(response.url()).pathname, status: response.status() }); });
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== runtime.origin && /^https?:/.test(url.protocol)) report.externalRequests.push(url.origin + url.pathname);
    if (url.pathname.startsWith('/metaontoos/')) {
      const referer = request.headers().referer;
      if (credentialKeys.some(key => url.searchParams.has(key)) || (referer && credentialKeys.some(key => new URL(referer).searchParams.has(key)))) report.credentialLeaks.push(url.pathname);
    }
  });

  await check('official cookie admission protects module pages and credentials leave the address', async () => {
    const anonymous = await rawRequest('/metaontoos/index.html'); assert.equal(anonymous.status, 401);
    await page.goto(runtime.entryUrl, { waitUntil: 'networkidle' });
    await page.getByTestId('metaontoos-center-ONTO').waitFor(); await dismissOnboarding();
    assert.equal(await page.title(), 'DeepSeek Harness'); assert.equal(new URL(page.url()).search, '');
    assert.equal((await context.request.get(runtime.origin + '/metaontoos/index.html')).status(), 200);
    assert.equal((await context.request.get(runtime.origin + '/metaontoos/index.html', { headers: { origin: 'https://invalid.example' } })).status(), 403);
  });

  await check('all five official shell entries open usable right-side module tabs', async () => {
    const plugins = await page.getByRole('button', { name: '插件', exact: true }).boundingBox();
    let previousBottom = 0;
    for (const [, name] of centers) {
      const entry = await page.getByRole('button', { name, exact: true }).boundingBox();
      assert.ok(entry && plugins && entry.y >= previousBottom && entry.y + entry.height <= plugins.y, `${name} must appear above 插件 in menu order`);
      previousBottom = entry.y + entry.height;
    }
    for (const [id] of centers) {
      const frame = await open(id); await frame.locator('main').waitFor();
      await frame.locator('main').filter({ hasText: /\S/ }).waitFor();
      assert.match(await frame.locator('body').innerText(), /原型|示例/);
      const header = frame.locator('.app-header');
      if (await header.count()) assert.equal(await header.isVisible(), false);
      await noOverflow(frame);
    }
    assert.equal(await page.locator('[role="tab"]').count(), 5);
    assert.equal(report.credentialLeaks.length, 0);
  });

  await check('saved ontology drafts survive center switching and a full official shell reload', async () => {
    let frame = await open('ONTO');
    await frame.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').click();
    await frame.locator('#definition-form [name="name"]').fill('右侧集成验收伙伴');
    await frame.locator('#save-definition').click(); await frame.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    await open('AI'); frame = await open('ONTO');
    assert.equal(await frame.locator('#main-content').innerText().then(text => text.includes('右侧集成验收伙伴')), true);
    await page.reload({ waitUntil: 'networkidle' }); await dismissOnboarding(); frame = await open('ONTO');
    assert.equal(await frame.locator('#main-content').innerText().then(text => text.includes('右侧集成验收伙伴')), true);
  });

  await check('unsaved fields survive tab switching and explicit close preserves the editor', async () => {
    let frame = await open('ONTO');
    await frame.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').click();
    await frame.locator('#definition-form [name="name"]').fill('尚未保存的工作区编辑');
    assert.equal(await frame.locator('body').evaluate(() => window.MetaOntoOSEmbed.hasUnsavedChanges()), true);
    const owner = await frame.locator('body').evaluate(() => window.name);
    assert.match(owner, /^metaontoos:[^:]+:[^:]+$/);
    assert.ok(!owner.includes(':undefined:') && !owner.includes(':null:'));
    firstSessionOwner = owner;
    await open('AI'); frame = await open('ONTO');
    assert.equal(await frame.locator('body').evaluate(() => window.name), owner);
    assert.equal(await frame.locator('#definition-form [name="name"]').inputValue(), '尚未保存的工作区编辑');
    expectingCloseGuard = true;
    const dialogSeen = page.waitForEvent('dialog');
    const closing = page.locator('[role="tab"]').filter({ hasText: /^本体中心$/ }).getByRole('button', { name: '关闭', exact: true }).click();
    const dialog = await dialogSeen; assert.match(dialog.message(), /未保存/); await dialog.accept(); await closing;
    assert.equal(await frame.locator('#definition-form [name="name"]').inputValue(), '尚未保存的工作区编辑');
    assert.equal(report.expectedDiagnostics.length, 1); expectingCloseGuard = false;
    await frame.locator('#save-definition').click(); await frame.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    await page.locator('[role="tab"]').filter({ hasText: /^本体中心$/ }).getByRole('button', { name: '关闭', exact: true }).click();
    frame = await open('ONTO');
    await frame.locator('#object-list').waitFor();
    assert.match(await frame.locator('#main-content').innerText(), /尚未保存的工作区编辑/);
  });

  await check('official global panel offers an explicit session handoff and opens the selected center', async () => {
    await page.getByRole('button', { name: '插件', exact: true }).click();
    await page.getByTestId('metaontoos-center-ONTO').click();
    const create = page.getByRole('button', { name: '创建工作台会话（不发送消息）', exact: true });
    await create.waitFor(); await create.click(); await dismissOnboarding();
    await page.locator('iframe[title="本体中心 · MetaOntoOS"]:visible').waitFor();
    const frame = page.frameLocator('iframe[title="本体中心 · MetaOntoOS"]:visible');
    await frame.locator('#object-list').waitFor();
    const newOwner = await frame.locator('body').evaluate(() => window.name);
    assert.notEqual(newOwner.split(':')[1], firstSessionOwner.split(':')[1]);
    assert.match(await frame.locator('#main-content').innerText(), /尚未保存的工作区编辑/);
  });

  await check('normal and fullscreen official right panels keep the same module and fit narrow screens', async () => {
    const frame = await open('ONTO');
    await frame.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').click();
    await frame.locator('#definition-form [name="name"]').fill('业务伙伴');
    await frame.locator('#save-definition').click(); await frame.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: '全屏', exact: true }).click();
    await frame.locator('#object-list').waitFor(); await noOverflow(frame);
    await page.screenshot({ path: path.join(output, 'fullscreen.png'), fullPage: true });
    const restore = page.getByRole('button', { name: /退出全屏|还原|恢复/ }).first();
    await restore.waitFor(); await restore.click();
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '全屏', exact: true }).click();
    await frame.locator('#object-list').waitFor(); await noOverflow(frame);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true });
  });

  await check('authenticated raw traversal and a directory junction cannot escape the prototype root', async () => {
    const cookie = (await context.cookies()).map(item => `${item.name}=${item.value}`).join('; ');
    for (const raw of ['/metaontoos/%2e%2e/%2e%2e/.git/config', '/metaontoos/%2e%2e%5c.git%5cconfig']) {
      const response = await rawRequest(raw, cookie); assert.ok([400, 403, 404].includes(response.status)); assert.doesNotMatch(response.body, /repositoryformatversion/);
    }
    const target = path.join(integration, '.local/junction-boundary-check');
    const staticRoot = runtime.prototypeRoot || path.join(repo, 'docs/prototypes');
    const link = path.join(staticRoot, 'verification/dsh-workbench/escape-junction');
    assert.ok(link.startsWith(staticRoot + path.sep));
    await fs.mkdir(target, { recursive: true }); await fs.writeFile(path.join(target, 'sentinel.js'), 'private-test-sentinel');
    await fs.symlink(target, link, 'junction');
    try { const response = await rawRequest('/metaontoos/verification/dsh-workbench/escape-junction/sentinel.js', cookie); assert.ok([403, 404].includes(response.status)); assert.doesNotMatch(response.body, /private-test-sentinel/); }
    finally { await fs.unlink(link); await fs.unlink(path.join(target, 'sentinel.js')); await fs.rmdir(target); }
  });

  report.sourceEnd = await fingerprints(); report.sourceChanged = JSON.stringify(report.sourceStart) !== JSON.stringify(report.sourceEnd);
  report.ok = report.checks.every(item => item.status === 'passed') && !report.sourceChanged && !report.pageErrors.length && !report.consoleErrors.length && !report.resourceErrors.length && !report.credentialLeaks.length && !report.externalRequests.length;
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await context.storageState({ path: path.join(integration, '.local/browser-state.json') });
  console.log(JSON.stringify({ ok: report.ok, passed: report.checks.filter(item => item.status === 'passed').length, failed: report.checks.filter(item => item.status === 'failed').length, sourceChanged: report.sourceChanged, pageErrors: report.pageErrors.length, consoleErrors: report.consoleErrors.length, resourceErrors: report.resourceErrors.length, credentialLeaks: report.credentialLeaks.length }));
  process.exitCode = report.ok ? 0 : 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(async () => { await browser?.close(); });
