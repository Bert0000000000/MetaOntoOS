import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = JSON.parse(await readFile(resolve(root, '.local/platform/runtime.json'), 'utf8'));
const output = resolve(root, 'verification/home-dashboard');
await mkdir(output, { recursive: true });
const report = { generatedAt: new Date().toISOString(), origin: runtime.origin, prototypeDigest: runtime.prototypeDigest, checks: [], pageErrors: [], limitations: ['本地原型数据；未接入企业统计服务。', '仅使用隔离浏览器上下文，不修改用户现有浏览器数据或发送模型消息。'] };
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.on('pageerror', error => report.pageErrors.push({ message: error.message, stack: error.stack }));
const metric = key => page.locator(`[data-dashboard-metric="${key}"]`);
const value = key => metric(key).locator('.moo-home__metric-value');
async function check(name, action) {
  try { await action(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) { report.checks.push({ name, status: 'failed', error: error.message }); await page.screenshot({ path: resolve(output, `failure-${report.checks.length}.png`) }).catch(() => {}); throw error; }
}
async function home() {
  await page.getByTestId('metaontoos-home').click();
  await page.getByTestId('platform-home').waitFor();
}
async function noOverflow() {
  const layout = await page.locator('.moo-home').evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth }));
  assert.ok(layout.scroll <= layout.width + 1, JSON.stringify(layout));
}
try {
  await page.goto(runtime.entryUrl);
  await page.waitForLoadState('networkidle');
  const preview = page.getByRole('button', { name: '进入本地预览', exact: true });
  if (await preview.isVisible()) await preview.click();
  await page.locator('.moo-auth-layer').waitFor({ state: 'hidden' });
  for (let i = 0; i < 3; i++) {
    const button = page.getByRole('button', { name: /^(继续|稍后配置)$/ }).first();
    try { await button.waitFor({ state: 'visible', timeout: 1200 }); } catch { break; }
    await button.click();
  }
  await page.getByTestId('platform-home').waitFor();

  await check('首页提供四项可进入中心的数量卡及示例数据标识', async () => {
    await page.getByRole('heading', { name: '平台总览', exact: true }).waitFor();
    for (const [key, expected] of [['objects', '3'], ['relations', '2'], ['sources', '4'], ['apps', '1']]) {
      await value(key).filter({ hasText: expected }).waitFor();
      assert.equal(await value(key).innerText(), expected);
    }
    assert.equal(await page.locator('.moo-home__data-label').innerText(), '示例数据');
    await noOverflow();
    await page.screenshot({ path: resolve(output, 'desktop.png') });
  });

  await check('四项统计入口均打开原有中心模块', async () => {
    for (const [key, center] of [['objects', 'ONTO'], ['relations', 'ONTO'], ['sources', 'DATA'], ['apps', 'APP']]) {
      await metric(key).click();
      await page.locator(`[data-metaontoos-main="${center}"]`).waitFor();
      await home();
    }
  });

  await check('已保存的草稿与零值在刷新后显示，发布历史不重复计数', async () => {
    await page.evaluate(() => {
      const onto = window.OntologyState.createDemo();
      onto.working.objects.push({ id: 'test-object', name: '测试对象', properties: [] });
      onto.working.relations = [];
      localStorage.setItem('metaontoos-ontology-workbench-v2', JSON.stringify(onto));
      const data = window.DataState.createDemo();
      data.sources = []; data.assets = [];
      localStorage.setItem('metaontoos-data-workbench-v1', JSON.stringify({ state: data, ui: {} }));
    });
    await page.getByRole('button', { name: '刷新统计', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-dashboard-metric="objects"] .moo-home__metric-value')?.textContent === '4');
    assert.equal(await value('relations').innerText(), '0');
    assert.equal(await value('sources').innerText(), '0');
    await page.reload();
    await page.getByTestId('platform-home').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-dashboard-metric="objects"] .moo-home__metric-value')?.textContent === '4');
  });

  await check('同源另一页面保存后首页自动更新，返回首页继续读回', async () => {
    const emptyApplication = await page.evaluate(() => {
      const state = window.ApplicationState.createDemo();
      state.apps = []; state.flows = []; state.forms = []; state.tasks = [];
      return state;
    });
    const other = await context.newPage();
    await other.goto(`${runtime.origin}/website/`);
    await other.evaluate(state => localStorage.setItem('metaontoos-application-center-v1', JSON.stringify(state)), emptyApplication);
    await page.waitForFunction(() => document.querySelector('[data-dashboard-metric="apps"] .moo-home__metric-value')?.textContent === '0');
    await metric('apps').click();
    await home();
    assert.equal(await value('apps').innerText(), '0');
    await other.close();
  });

  await check('损坏的本地数据显示暂无数据，其他中心继续显示', async () => {
    await page.evaluate(() => localStorage.setItem('metaontoos-ontology-workbench-v2', '{bad'));
    await page.getByRole('button', { name: '刷新统计', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-dashboard-metric="objects"] .moo-home__metric-value')?.textContent === '—');
    assert.match(await metric('objects').innerText(), /暂无数据/);
    assert.equal(await value('apps').innerText(), '0');
    assert.equal(await page.evaluate(() => localStorage.getItem('metaontoos-ontology-workbench-v2')), '{bad');
    await page.screenshot({ path: resolve(output, 'unavailable.png') });
  });

  await check('资源文件加载失败可重试恢复，不显示虚构统计', async () => {
    await page.evaluate(() => { for (const key of ['metaontoos-ontology-workbench-v2', 'metaontoos-data-workbench-v1', 'metaontoos-application-center-v1']) localStorage.removeItem(key); });
    let fail = true;
    await page.route('**/metaontoos/assets/data-state.js', route => fail ? route.abort() : route.continue());
    await page.reload();
    await page.getByTestId('platform-home').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-dashboard-metric="objects"] .moo-home__metric-value')?.textContent === '3');
    assert.equal(await value('sources').innerText(), '—');
    assert.match(await metric('sources').innerText(), /暂无数据/);
    fail = false;
    await page.getByRole('button', { name: '刷新统计', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-dashboard-metric="sources"] .moo-home__metric-value')?.textContent === '4');
    await page.unroute('**/metaontoos/assets/data-state.js');
  });

  await check('390px、768px与桌面布局无横向溢出，保留中心和对话入口', async () => {
    for (const [width, height, name] of [[390, 844, 'mobile'], [768, 1024, 'tablet'], [1440, 1000, 'desktop']]) {
      await page.setViewportSize({ width, height });
      const hide = page.getByRole('button', { name: '收起对话', exact: true });
      if (await hide.isVisible()) await hide.click();
      await noOverflow();
      await metric('objects').scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(output, `${name}.png`) });
    }
    await page.getByRole('button', { name: '进入AI 中心', exact: true }).click();
    await page.locator('[data-metaontoos-main="AI"]').waitFor();
    await home();
    await page.getByRole('button', { name: '开始对话', exact: true }).click();
    await page.getByTestId('platform-home').waitFor({ state: 'hidden' });
    await home();
  });

  await check('展开右侧官方对话后，首页随主区域宽度重新布局', async () => {
    await page.getByRole('button', { name: '展开对话', exact: true }).click();
    await page.getByRole('button', { name: '收起对话', exact: true }).waitFor();
    await noOverflow();
    await metric('objects').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(output, 'with-conversation.png') });
    await page.getByRole('button', { name: '收起对话', exact: true }).click();
  });
  assert.deepEqual(report.pageErrors, []);
} finally {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
