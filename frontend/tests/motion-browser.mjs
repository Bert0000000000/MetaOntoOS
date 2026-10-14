import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, 'verification');
const origin = process.env.METAONTOOS_WEBSITE_ORIGIN || 'http://127.0.0.1:3101';
await mkdir(output, { recursive: true });
const report = { generatedAt: new Date().toISOString(), origin, label: '官网动效实际帧与交互验收', checks: [], pageErrors: [], externalRequests: [] };
const browser = await chromium.launch({ headless: true });
let page;
async function check(name, work) {
  try { await work(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) {
    report.checks.push({ name, status: 'failed', error: error.message });
    await page?.screenshot({ path: resolve(output, 'failure-motion.png'), fullPage: true }).catch(() => {});
    throw error;
  }
}
async function imageDigest() {
  return page.locator('.hero canvas').evaluate(canvas => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 2166136261;
    for (let index = 0; index < pixels.length; index += 64) hash = Math.imul(hash ^ pixels[index], 16777619);
    return hash >>> 0;
  });
}
async function moveToSection(id) {
  await page.evaluate(id => {
    const section = document.getElementById(id);
    scrollTo({ top: section.getBoundingClientRect().top + scrollY + 50, behavior: 'instant' });
  }, id);
  await page.locator(`#${id}.motion-in-view`).waitFor();
  await page.waitForTimeout(1100);
}
async function overflow() {
  const dimensions = await page.evaluate(() => ({ viewport: innerWidth, scroll: document.documentElement.scrollWidth }));
  assert.ok(dimensions.scroll <= dimensions.viewport + 1, JSON.stringify(dimensions));
}
function observe(target) {
  target.on('pageerror', error => report.pageErrors.push(error.message));
  target.on('request', request => { if (new URL(request.url()).origin !== origin && !request.url().startsWith('data:')) report.externalRequests.push(new URL(request.url()).origin); });
}
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  page = await context.newPage(); page.setDefaultTimeout(15000); observe(page);
  await page.goto(`${origin}/website/`); await page.waitForLoadState('networkidle');
  await check('粒子、轨道和扫描实际连续绘制，桌面布局正常', async () => {
    await page.locator('.hero canvas[data-render-state="running"]').waitFor();
    const first = await imageDigest(); await page.waitForTimeout(450);
    assert.notEqual(await imageDigest(), first);
    await overflow(); await page.screenshot({ path: resolve(output, 'motion-desktop.png') });
  });
  await check('关系光流向前传递，离屏球体停止绘制，阅读进度随滚动更新', async () => {
    await moveToSection('platform');
    await page.locator('.hero canvas[data-render-state="suspended"]').waitFor();
    assert.equal(await page.locator('.hero .live-dot').evaluate(node => getComputedStyle(node).animationPlayState), 'paused');
    const image = await imageDigest();
    const flow = page.locator('.semantic-flow').first();
    const offset = await flow.evaluate(node => getComputedStyle(node).strokeDashoffset);
    await page.waitForTimeout(450);
    assert.equal(await imageDigest(), image);
    assert.notEqual(await flow.evaluate(node => getComputedStyle(node).strokeDashoffset), offset);
    assert.ok(await page.locator('.site').evaluate(node => Number(node.style.getPropertyValue('--scroll-progress'))) > .1);
    await page.screenshot({ path: resolve(output, 'motion-platform.png') });
  });
  await check('架构悬停有空间反馈，选择中心切换传递路径，离屏关系图冻结', async () => {
    await moveToSection('architecture');
    const flow = page.locator('.semantic-flow').first();
    const offset = await flow.evaluate(node => getComputedStyle(node).strokeDashoffset);
    await page.waitForTimeout(300);
    assert.equal(await flow.evaluate(node => getComputedStyle(node).strokeDashoffset), offset);
    assert.equal(await page.locator('.semantic-center').evaluate(node => getComputedStyle(node, '::after').animationPlayState), 'paused');
    const center = page.getByRole('button', { name: /AI 中心.*INTELLIGENCE/ });
    const box = await center.boundingBox();
    await page.mouse.move(box.x + box.width * .8, box.y + box.height * .3);
    await page.waitForTimeout(450);
    assert.equal(await center.getAttribute('data-pointer-active'), 'true');
    assert.notEqual(await center.evaluate(node => getComputedStyle(node).transform), 'none');
    assert.ok(await center.evaluate(node => Number(getComputedStyle(node, '::before').opacity)) > .9);
    await center.click();
    assert.equal(await page.locator('.architecture-explainer strong').innerText(), 'AI 中心');
    const selected = page.locator('.architecture-traces .active');
    assert.equal(await selected.evaluate(node => [...node.parentElement.children].indexOf(node)), 2);
    const trace = await selected.evaluate(node => getComputedStyle(node, '::after').transform);
    await page.waitForTimeout(350);
    assert.notEqual(await selected.evaluate(node => getComputedStyle(node, '::after').transform), trace);
    await page.mouse.move(10, 300); await page.waitForTimeout(450);
    assert.equal(await center.getAttribute('data-pointer-active'), null);
    await page.screenshot({ path: resolve(output, 'motion-architecture.png') });
  });
  await check('暂停停止 Canvas、SVG 和装饰动画，重新开启恢复实际帧', async () => {
    await page.getByRole('button', { name: '暂停动效', exact: true }).click();
    await page.locator('.hero canvas[data-motion="static"]').waitFor();
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(400);
    const image = await imageDigest(); await page.waitForTimeout(450);
    assert.equal(await imageDigest(), image);
    assert.equal(await page.locator('.site').evaluate(node => node.getAnimations({ subtree: true }).filter(animation => animation instanceof CSSAnimation && animation.playState === 'running').length), 0);
    for (const id of ['platform', 'problems', 'architecture', 'contact']) assert.equal(await page.locator(`#${id}`).evaluate(node => getComputedStyle(node).opacity), '1');
    await page.getByRole('button', { name: '开启动效', exact: true }).click();
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await page.locator('.hero canvas[data-render-state="running"]').waitFor();
    const restarted = await imageDigest(); await page.waitForTimeout(400);
    assert.notEqual(await imageDigest(), restarted);
  });
  await check('系统减少动态效果自动关闭动画，全部内容和入口仍可见', async () => {
    await page.getByRole('button', { name: '跟随系统', exact: true }).click();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('.hero canvas[data-motion="static"]').waitFor();
    const control = page.getByRole('button', { name: '播放特效', exact: true });
    assert.equal(await control.isEnabled(), true);
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    const image = await imageDigest(); await page.waitForTimeout(400);
    assert.equal(await imageDigest(), image);
    assert.equal(await page.getByRole('link', { name: '进入工作台', exact: true }).first().isVisible(), true);
    assert.equal(await page.locator('.site').evaluate(node => node.getAnimations({ subtree: true }).filter(animation => animation instanceof CSSAnimation && animation.playState === 'running').length), 0);
  });
  await context.close();
  await check('触屏保留光流与粒子，390/768布局正常且不触发鼠标倾斜', async () => {
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN' });
    page = await mobile.newPage(); observe(page);
    await page.goto(`${origin}/website/`); await page.waitForLoadState('networkidle');
    const image = await imageDigest(); await page.waitForTimeout(450);
    assert.notEqual(await imageDigest(), image);
    assert.ok(await page.locator('.hero canvas').evaluate(node => node.width) <= 540);
    await overflow(); await page.screenshot({ path: resolve(output, 'motion-mobile.png') });
    for (const width of [390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      for (const id of ['platform', 'problems', 'architecture', 'contact']) { await moveToSection(id); await overflow(); }
      await page.getByRole('button', { name: /数据中心.*DATA/ }).tap();
      assert.equal(await page.locator('.architecture-explainer strong').innerText(), '数据中心');
      assert.equal(await page.locator('[data-pointer-active="true"]').count(), 0);
    }
    await mobile.close();
  });
  assert.deepEqual(report.pageErrors, []); assert.deepEqual(report.externalRequests, []);
} catch (error) { report.error = error.message; process.exitCode = 1; console.error(error.message); }
finally { await browser.close(); await writeFile(resolve(output, 'motion-report.json'), JSON.stringify(report, null, 2)); }
