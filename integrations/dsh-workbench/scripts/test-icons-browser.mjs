import assert from 'node:assert/strict';
import {openCenter} from './browser-support.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = JSON.parse(await readFile(resolve(root, '.local/platform/runtime.json'), 'utf8'));
const output = resolve(root, 'verification/icons', process.argv.includes('--baseline') ? 'baseline' : 'current');
await mkdir(output, { recursive: true });
const client = await readFile(resolve(root, '.local/platform/plugin/client.js'));
const report = { generatedAt: new Date().toISOString(), origin: runtime.origin, prototypeDigest: runtime.prototypeDigest, clientSha256: createHash('sha256').update(client).digest('hex'), servedClientMatches: false, checks: [], pageErrors: [], settingsWrites: [], limitations: ['隔离浏览器上下文；不发送模型消息或保存业务修改。', '明暗主题使用只读 settings.describe 协议 fixture 将浏览器偏好设为 system，不改宿主保存的外观配置。'] };
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', colorScheme: 'light' });
// The running host intentionally saves "light". Keep that preference untouched;
// the read-only protocol fixture lets the real theme runtime follow test media.
await context.route('**/api/settings/describe', async route => {
  const response = await route.fetch();
  const body = await response.json();
  const theme = body.result.value.namespaces.find(section => section.ns === 'ui-theme');
  assert.ok(theme, 'The native settings response must contain the theme namespace');
  report.themePreferenceReadFixture = { namespace: theme.ns, hostPreference: theme.value.preference, browserPreference: 'system' };
  theme.value = { ...theme.value, preference: 'system' };
  if (theme.user) theme.user = { ...theme.user, preference: 'system' };
  await route.fulfill({ response, json: body });
});
const page = await context.newPage();
page.setDefaultTimeout(12000);
page.on('pageerror', error => report.pageErrors.push(error.message));
page.on('response', async response => {
  if (response.url().includes('@metaontoos/platform-frontend/client.js')) report.servedClientMatches = (await response.text()).includes(client.toString('utf8'));
});
page.on('request', request => {
  const path = new URL(request.url()).pathname;
  if (/^\/api\/settings\/(update|replace|mutate)$/.test(path)) report.settingsWrites.push(path);
});
async function check(name, action) {
  try { await action(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) { report.checks.push({ name, status: 'failed', error: error.message }); await page.screenshot({ path: resolve(output, 'failure.png') }); throw error; }
}
async function drawn(svg) {
  assert.equal(await svg.count(), 1, 'Expected one SVG icon at this entry');
  const geometry = await svg.evaluate(node => {
    const box = node.getBoundingClientRect(), drawing = node.getBBox(), style = getComputedStyle(node);
    return { width: box.width, height: box.height, inkWidth: drawing.width, inkHeight: drawing.height, display: style.display, color: style.color };
  });
  assert.ok(geometry.width >= 12 && geometry.width <= 32 && geometry.height >= 12 && geometry.height <= 32, JSON.stringify(geometry));
  assert.ok(geometry.inkWidth > 0 && geometry.inkHeight > 0 && geometry.display !== 'none', JSON.stringify(geometry));
}
async function home() { await page.getByTestId('metaontoos-home').click(); await page.getByTestId('platform-home').waitFor(); }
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
  await check('首页和五中心侧栏使用实际绘制的 SVG 图标', async () => {
    for (const id of ['metaontoos-home', ...['ONTO', 'DATA', 'AI', 'APP', 'SHARED'].map(id => `metaontoos-center-${id}`)]) {
      await drawn(page.getByTestId(id).locator('svg[data-metaontoos-icon]'));
    }
    await page.screenshot({ path: resolve(output, 'home-light.png') });
  });
  await check('首页指标和五中心卡片沿用同一套图标，数量卡仍可跳转', async () => {
    assert.equal(await page.locator('.moo-home__center-symbol svg[data-metaontoos-icon]').count(), 5);
    for (const icon of await page.locator('.moo-home__center-symbol svg[data-metaontoos-icon], .moo-home__metric-top svg[data-metaontoos-icon]').all()) await drawn(icon);
    await page.locator('[data-dashboard-metric="objects"]').click();
    await page.locator('[data-metaontoos-main="ONTO"]').waitFor();
  });
  await check('本体目录与模块导航显示矢量图标，重新渲染后保留', async () => {
    const frame = page.frameLocator('iframe[title="本体中心 · HuntianOS"]');
    await frame.locator('.object-item-icon svg[data-metaontoos-icon]').first().waitFor();
    for (const icon of await frame.locator('.object-item-icon svg[data-metaontoos-icon]').all()) await drawn(icon);
    assert.equal(await frame.locator('#module-nav .module-number svg[data-metaontoos-icon]').count(), 6);
    await frame.locator('.object-item').nth(1).click();
    await frame.locator('.object-item.active svg[data-metaontoos-icon]').waitFor();
    await frame.locator('button[data-page="graph"]').click();
    await frame.locator('button[data-page="objects"]').click();
    await frame.locator('.object-item-icon svg[data-metaontoos-icon]').first().waitFor();
    const toggle = frame.locator('.object-tree-toggle').first();
    const rows = await frame.locator('.object-tree-row').count();
    await toggle.click();
    await frame.locator('.object-tree-row[aria-expanded="false"] .object-tree-toggle svg[data-metaontoos-icon="chevron-right"]').waitFor();
    assert.ok(await frame.locator('.object-tree-row').count() < rows);
    await toggle.click();
    await frame.locator('.object-tree-row[aria-expanded="true"] .object-tree-toggle svg[data-metaontoos-icon="chevron-down"]').waitFor();
    assert.equal(await frame.locator('.object-tree-row').count(), rows);
    await page.screenshot({ path: resolve(output, 'ontology-light.png') });
    await home();
  });
  await check('明暗主题中图标继承当前颜色并保持可见', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => document.body.hasAttribute('data-ds-dark-theme'));
    const darkColor = await page.getByTestId('metaontoos-home').locator('svg').evaluate(node => getComputedStyle(node).color);
    await openCenter(page,'ONTO');
    await drawn(page.getByTestId('metaontoos-center-ONTO').locator('svg[data-metaontoos-icon]'));
    await page.screenshot({ path: resolve(output, 'home-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => !document.body.hasAttribute('data-ds-dark-theme'));
    const restoredColor = await page.getByTestId('metaontoos-home').locator('svg').evaluate(node => getComputedStyle(node).color);
    assert.notEqual(darkColor, restoredColor);
  });
  await check('侧栏收起后的图标仍清晰可点，五中心导航保持可用', async () => {
    await page.getByRole('button', { name: '收起侧边栏', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-sidebar-collapsed="true"]'));
    for (const id of ['ONTO', 'DATA', 'AI', 'APP', 'SHARED']) {
      await openCenter(page,id);
      await drawn(page.getByTestId(`metaontoos-center-${id}`).locator('svg[data-metaontoos-icon]'));
      await page.locator(`[data-metaontoos-main="${id}"]`).waitFor();
    }
    await home();
    await page.screenshot({ path: resolve(output, 'sidebar-collapsed.png') });
  });
  await check('390px 首页不溢出，中心图标与标题完整显示', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    const dimensions = await page.locator('.moo-home').evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth }));
    assert.ok(dimensions.scroll <= dimensions.width + 1, JSON.stringify(dimensions));
    await page.locator('[data-dashboard-metric="objects"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(output, 'home-mobile.png') });
    await page.getByRole('heading', { name: '平台中心', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(output, 'centers-mobile.png') });
  });
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.settingsWrites, []);
  assert.equal(report.servedClientMatches, true, 'The running host must serve the current platform client');
} finally {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
