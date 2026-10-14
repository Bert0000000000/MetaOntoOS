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
const report = { generatedAt: new Date().toISOString(), origin, checks: [], pageErrors: [] };
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.on('pageerror', error => report.pageErrors.push(error.message));
function digest() {
  return page.locator('.hero canvas').evaluate(canvas => {
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 2166136261;
    for (let index = 0; index < data.length; index += 64) hash = Math.imul(hash ^ data[index], 16777619);
    return hash >>> 0;
  });
}
async function check(name, work) {
  try { await work(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) { report.checks.push({ name, status: 'failed', error: error.message }); throw error; }
}
async function framesChange() {
  await page.locator('.hero canvas[data-render-state="running"]').waitFor();
  const first = await digest(); await page.waitForTimeout(400); assert.notEqual(await digest(), first);
}
try {
  await page.goto(`${origin}/website/`);
  await check('减少动态效果下默认静止，但首屏允许显式播放', async () => {
    assert.equal(await page.locator('.hero canvas').getAttribute('data-motion'), 'static');
    const play = page.getByRole('button', { name: '播放特效', exact: true });
    assert.equal(await play.count(), 1, 'Reduced-motion users need a visible, enabled play control.');
    assert.equal(await play.isEnabled(), true);
    await play.click(); await framesChange();
    assert.equal(await page.locator('.hero h1 > span').evaluate(node => getComputedStyle(node).animationPlayState), 'running');
    assert.notEqual(await page.locator('.hero h1 > span').evaluate(node => getComputedStyle(node).animationName), 'none');
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.hero h1')).opacity) > .99);
    await page.screenshot({ path: resolve(output, 'motion-explicit-play.png') });
  });
  await check('显式播放同时恢复 SVG 光流，刷新后保留选择', async () => {
    await page.getByRole('link', { name: '了解平台', exact: true }).click();
    await page.waitForTimeout(800);
    const flow = page.locator('.semantic-flow').first();
    const offset = await flow.evaluate(node => getComputedStyle(node).strokeDashoffset);
    await page.waitForTimeout(400); assert.notEqual(await flow.evaluate(node => getComputedStyle(node).strokeDashoffset), offset);
    await page.reload();
    assert.equal(await page.locator('.site').getAttribute('data-motion-preference'), 'on');
    await page.getByRole('link', { name: 'MetaOntoOS 官网', exact: true }).first().click();
    await framesChange();
  });
  await check('可暂停，也可恢复跟随系统；登录页遵循同一选择', async () => {
    await page.getByRole('button', { name: '暂停特效', exact: true }).click();
    await page.locator('.hero canvas[data-motion="static"]').waitFor();
    const first = await digest(); await page.waitForTimeout(400); assert.equal(await digest(), first);
    await page.getByRole('button', { name: '跟随系统', exact: true }).click();
    assert.equal(await page.locator('.site').getAttribute('data-motion-preference'), 'auto');
    assert.equal(await page.locator('.hero canvas').getAttribute('data-motion'), 'static');
    await page.getByRole('button', { name: '播放特效', exact: true }).click();
    await page.getByRole('link', { name: '登录平台', exact: true }).click();
    assert.equal(await page.locator('.login-orb').getAttribute('data-motion'), 'animated');
  });
  await check('390px首屏播放按钮可见且不会造成溢出', async () => {
    await page.goto(`${origin}/website/`); await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.getByRole('button', { name: '暂停特效', exact: true }).isVisible(), true);
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.hero h1')).opacity) > .99);
    const widths = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
    if (widths.content > widths.viewport + 1) {
      report.mobileOverflow = await page.evaluate(() => [...document.querySelectorAll('body *')].map(node => ({ node, box: node.getBoundingClientRect() })).filter(({ box }) => box.right > innerWidth + 1).slice(0, 20).map(({ node, box }) => ({ tag: node.tagName, className: typeof node.className === 'string' ? node.className : node.className.baseVal, right: box.right, width: box.width })));
      console.error(JSON.stringify({ widths, elements: report.mobileOverflow }));
      await page.screenshot({ path: resolve(output, 'motion-preference-mobile-failure.png') });
    }
    assert.ok(widths.content <= widths.viewport + 1, JSON.stringify(widths));
    await page.screenshot({ path: resolve(output, 'motion-control-mobile.png') });
  });
  assert.deepEqual(report.pageErrors, []);
} catch (error) { report.error = error.message; console.error(error.message); process.exitCode = 1; }
finally { await browser.close(); await writeFile(resolve(output, 'motion-preference-report.json'), JSON.stringify(report, null, 2)); }
