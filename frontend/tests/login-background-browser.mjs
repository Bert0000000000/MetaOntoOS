import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const origin = process.env.METAONTOOS_WEBSITE_ORIGIN || 'http://127.0.0.1:3101';
const output = resolve(dirname(fileURLToPath(import.meta.url)), '../verification');
await mkdir(output, { recursive: true });
const report = { generatedAt: new Date().toISOString(), origin, checks: [], pageErrors: [], geometry: [] };
const browser = await chromium.launch({ headless: true });
let page;
async function check(name, work) {
  try { await work(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) { report.checks.push({ name, status: 'failed', error: error.message }); throw error; }
}
function digest() {
  return page.locator('.login-orb').evaluate(canvas => {
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 2166136261;
    for (let index = 0; index < data.length; index += 64) hash = Math.imul(hash ^ data[index], 16777619);
    return hash >>> 0;
  });
}
async function layout() {
  // The static canvas mounts while the authentication descriptor is still loading.
  await page.getByRole('button', { name: '登录并进入工作台', exact: true }).waitFor({ state: 'visible' });
  const dimensions = await page.evaluate(() => {
    const page = document.querySelector('.login-screen').getBoundingClientRect();
    const canvas = document.querySelector('.login-orb').getBoundingClientRect();
    const button = document.querySelector('.login-submit');
    const box = button.getBoundingClientRect();
    const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return { viewport: innerWidth, scrollWidth: document.documentElement.scrollWidth, page: page.toJSON(), canvas: canvas.toJSON(), buttonReceivesInput: target === button || button.contains(target) };
  });
  assert.ok(dimensions.scrollWidth <= dimensions.viewport + 1, 'Background must not cause horizontal scrolling.');
  assert.ok(dimensions.canvas.width >= dimensions.page.width - 1, 'Background must cover the page width.');
  assert.ok(dimensions.canvas.height >= dimensions.page.height - 1, 'Background must reach the page bottom.');
  assert.ok(Math.abs(dimensions.canvas.top - dimensions.page.top) <= 1, 'Background must start at the page top.');
  assert.equal(dimensions.buttonReceivesInput, true, 'Background must not intercept the login button.');
  report.geometry.push(dimensions);
}
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'no-preference', locale: 'zh-CN' });
  page = await context.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', error => report.pageErrors.push(error.message));
  await page.goto(`${origin}/website/login`);
  await check('登录动效从页顶覆盖到页底，实际连续绘制且不遮挡登录按钮', async () => {
    await page.locator('.login-orb[data-render-state="running"]').waitFor(); await layout();
    const first = await digest(); await page.waitForTimeout(450); assert.notEqual(await digest(), first);
    assert.equal(await page.getByRole('heading', { name: '登录平台', exact: true }).isVisible(), true);
    await page.screenshot({ path: resolve(output, 'login-background-desktop.png') });
  });
  await check('1280px与用户2017x1870窗口保持完整背景与左右分层', async () => {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 2017, height: 1870 }]) {
      await page.setViewportSize(viewport); await page.waitForTimeout(250); await layout();
      const card = await page.locator('.login-card').boundingBox();
      assert.ok(card.x > viewport.width * .5 && card.x + card.width <= viewport.width);
    }
    await page.screenshot({ path: resolve(output, 'login-background-tall.png') });
  });
  await check('390px和768px保留背景，卡片与导航可以正常操作', async () => {
    for (const width of [390, 768]) {
      await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(250); await layout();
      assert.equal(await page.getByRole('link', { name: '返回官网', exact: true }).isVisible(), true);
      if (width === 390) await page.screenshot({ path: resolve(output, 'login-background-mobile.png'), fullPage: true });
    }
  });
  await context.close();
  await check('减少动态效果时保留大背景与登录入口，画面保持静止', async () => {
    const quiet = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } });
    let releaseConfiguration;
    const configurationGate = new Promise(resolve => { releaseConfiguration = resolve; });
    await quiet.route('**/metaontoos-platform/auth/config', async route => { await configurationGate; await route.continue(); });
    page = await quiet.newPage(); page.on('pageerror', error => report.pageErrors.push(error.message));
    await page.goto(`${origin}/website/login`); await page.locator('.login-orb[data-motion="static"]').waitFor();
    assert.equal(await page.locator('.login-submit').count(), 0);
    const measuring = layout().then(() => ({ ok: true }), error => ({ error }));
    try { await page.getByText('正在准备登录…', { exact: true }).waitFor(); }
    finally { releaseConfiguration(); }
    const measured = await measuring; if (measured.error) throw measured.error;
    report.delayedConfigurationReadiness = true;
    const first = await digest(); await page.waitForTimeout(400); assert.equal(await digest(), first);
    assert.equal(await page.getByRole('button', { name: '登录并进入工作台', exact: true }).isEnabled(), true);
    await quiet.close();
  });
  assert.deepEqual(report.pageErrors, []);
} catch (error) { report.error = error.message; console.error(error.message); process.exitCode = 1; }
finally { await browser.close(); await writeFile(resolve(output, 'login-background-report.json'), JSON.stringify(report, null, 2)); }
