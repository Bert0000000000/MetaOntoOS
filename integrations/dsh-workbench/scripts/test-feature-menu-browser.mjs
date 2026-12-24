import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dismissNativeSetup, openPlatformHome } from './browser-support.mjs';
import { FEATURE_GROUPS, SIDEBAR_FEATURES } from '../src/feature-menu.mjs';

// Same browser-runtime contract as the other workbench browser checks.
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = JSON.parse(await readFile(process.env.METAONTOOS_RUNTIME_FILE || resolve(root, process.env.METAONTOOS_PLATFORM_DIR || '.local/platform', 'runtime.json'), 'utf8'));
const output = process.env.METAONTOOS_BROWSER_OUTPUT || resolve(root, 'verification/feature-menu-browser');
await mkdir(output, { recursive: true });

const report = { generatedAt: new Date().toISOString(), origin: runtime.origin, version: runtime.version, checks: [], observations: {}, pageErrors: [] };
const browser = await chromium.launch({ headless: true, executablePath: process.env.METAONTOOS_CHROMIUM_EXECUTABLE || undefined });
let page;
const featureRows = SIDEBAR_FEATURES.map(feature => ({ id: feature.id, label: feature.label, order: feature.order, group: feature.group }));
const boundaryIds = ['my-tasks', 'projects', 'project-memory', 'release', 'hosting-env', 'delivery', 'usage', 'runtime', 'skills'];
const menuRow = id => page.locator(`nav button[aria-label]:has([data-moo-feature-id="${id}"])`).first();

async function check(name, action) {
  try { await action(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) {
    report.checks.push({ name, status: 'failed', error: error.message });
    await page?.screenshot({ path: resolve(output, `failure-${report.checks.length}.png`) }).catch(() => {});
    throw error;
  }
}
async function rows() {
  return page.evaluate(() => {
    const nav = document.querySelector('nav:has([data-moo-feature-id])');
    if (!nav) return [];
    for (let node = nav; node; node = node.parentElement) node.scrollTop = 0;
    return [...nav.querySelectorAll('button[aria-label]')].filter(button => button.querySelector('.moo-feature-glyph')).map(button => {
      const glyph = button.querySelector('.moo-feature-glyph');
      const bounds = button.getBoundingClientRect();
      const caption = getComputedStyle(glyph, '::before');
      return {
        id: glyph.getAttribute('data-moo-feature-id'),
        label: button.getAttribute('aria-label'),
        groupStart: Boolean(glyph.hasAttribute('data-moo-feature-group-start')),
        captionContent: caption.content,
        captionColor: caption.color,
        captionPointerEvents: caption.pointerEvents,
        badge: button.querySelector('.moo-feature-badge')?.textContent ?? null,
        hasIcon: Boolean(glyph.querySelector('svg')),
        top: Math.round(bounds.top), height: Math.round(bounds.height),
      };
    });
  });
}
async function returnHome() {
  await page.getByTestId('metaontoos-home').click();
  await page.getByTestId('platform-home').waitFor();
  await page.locator('nav button[aria-label]:has([data-moo-feature-id="my-sessions"])').waitFor();
  await page.evaluate(() => {
    const nav = document.querySelector('nav:has([data-moo-feature-id])');
    for (let node = nav; node; node = node.parentElement) node.scrollTop = 0;
  });
}
async function clickRow(id) {
  await menuRow(id).click();
  await page.mouse.move(820, 520);
}
async function activeFeatureStyle(label) {
  await page.waitForTimeout(350);
  const active = page.locator('nav button[aria-current="page"]:has(.moo-feature-glyph)');
  assert.equal(await active.count(), 1, 'exactly one MetaOntoOS sidebar row should be active');
  assert.equal(await active.getAttribute('aria-label'), label);
  return active.evaluate(button => {
    const title = button.querySelector('[class*="panelTitle"]');
    const icon = button.querySelector('.moo-feature-glyph svg');
    const entry = button.closest('[class*="panelEntry"]');
    const badge = button.querySelector('.moo-feature-badge');
    return {
      background: getComputedStyle(entry).backgroundColor,
      buttonColor: getComputedStyle(button).color,
      titleColor: title ? getComputedStyle(title).color : null,
      glyphColor: icon ? getComputedStyle(icon).color : null,
      badge: badge ? { text: badge.textContent, display: getComputedStyle(badge).display, background: getComputedStyle(badge).backgroundColor } : null,
    };
  });
}
async function expectAiArea(area, label) {
  await page.locator('[data-metaontoos-main="AI"][data-testid="ai-frontend"]').waitFor();
  const active = page.locator(`[data-metaontoos-main="AI"] button[data-ai-area="${area}"][aria-current="page"]`);
  await active.waitFor();
  assert.equal((await active.innerText()).trim(), label);
  assert.equal(await page.locator('[data-testid="metaontoos-feature-page"]').count(), 0, 'redirected rows must not leave an empty feature panel');
  assert.equal(await page.locator('nav button[aria-current="page"]:has(.moo-feature-glyph)').count(), 0, 'a platform-center destination owns the active top navigation');
  assert.equal(await page.locator('nav [data-moo-feature-id="my-sessions"]').count(), 1, 'native sidebar remains available inside a platform center');
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => report.pageErrors.push(error.message));
  await page.goto(runtime.entryUrl, { waitUntil: 'domcontentloaded' });
  await dismissNativeSetup(page);
  if (await page.getByTestId('platform-login').isVisible().catch(() => false)) {
    await page.getByRole('button', { name: '进入本地预览', exact: true }).click();
    await page.locator('.moo-auth-layer').waitFor({ state: 'hidden' });
    await dismissNativeSetup(page);
  }
  await openPlatformHome(page);
  await page.locator('nav button[aria-label]:has([data-moo-feature-id="my-sessions"])').waitFor();

  await check('侧栏按截图顺序显示 14 个真实功能行，图标、四组标题和分组间距生效', async () => {
    const actual = await rows();
    report.observations.homeRows = actual;
    assert.deepEqual(actual.map(row => row.id), featureRows.map(row => row.id));
    assert.deepEqual(actual.map(row => row.label), featureRows.map(row => row.label));
    assert.ok(actual.every(row => row.hasIcon), 'every row has an SVG icon');
    assert.ok(actual.every(row => row.height >= 32), 'native host rows keep their clickable height');
    assert.ok(actual.every((row, index) => index === 0 || row.top > actual[index - 1].top), 'rows are laid out top to bottom');
    for (const group of FEATURE_GROUPS) {
      const first = actual.find(row => row.id === featureRows.find(feature => feature.group === group.id)?.id);
      assert.equal(first.captionContent, `"${group.label}"`);
      assert.equal(first.captionPointerEvents, 'none');
      assert.notEqual(first.captionColor, 'rgba(0, 0, 0, 0)');
    }
    assert.ok(actual.filter(row => row.groupStart).length === FEATURE_GROUPS.length);
    assert.ok(actual.filter(row => !row.groupStart).every(row => row.captionContent === 'none' || row.captionContent === 'normal'));
    await page.screenshot({ path: resolve(output, 'sidebar-home-1440.png') });
  });

  await check('点击「我的会话」显示真实会话页，选中行淡紫底/紫字，橙色徽标等于真实会话数', async () => {
    await clickRow('my-sessions');
    await page.locator('[data-testid="metaontoos-feature-page"][data-feature-id="my-sessions"]').waitFor();
    await page.locator('[data-feature-id="my-sessions"] .moo-feature-section-head > span').waitFor();
    const heading = await page.locator('[data-feature-id="my-sessions"] .moo-feature-section-head').innerText();
    const count = Number(heading.match(/(\d+) 条会话/)?.[1]);
    assert.ok(Number.isInteger(count), `session count heading: ${heading}`);
    const style = await activeFeatureStyle('我的会话');
    report.observations.sessions = { count, style };
    assert.equal(style.buttonColor, 'rgb(79, 70, 229)');
    assert.equal(style.titleColor, 'rgb(79, 70, 229)');
    assert.equal(style.glyphColor, 'rgb(79, 70, 229)');
    assert.equal(style.background, 'rgb(238, 240, 255)');
    if (count === 0) assert.equal(style.badge, null);
    else {
      assert.equal(style.badge?.text, count > 99 ? '99+' : String(count));
      assert.equal(style.badge?.background, 'rgb(246, 167, 35)');
      assert.notEqual(style.badge?.display, 'none');
    }
    await page.screenshot({ path: resolve(output, 'sidebar-sessions-1440.png') });
  });

  await check('未接能力的入口显示诚实的边界页，不伪造待办/指标/实例', async () => {
    await returnHome();
    await clickRow('my-tasks');
    await page.locator('[data-testid="metaontoos-feature-page"][data-feature-id="my-tasks"]').waitFor();
    const text = await page.locator('[data-testid="metaontoos-feature-page"]').innerText();
    assert.match(text, /尚未接入/);
    assert.match(text, /不展示模拟待办/);
    const style = await activeFeatureStyle('我的任务');
    assert.equal(style.background, 'rgb(238, 240, 255)');
    assert.equal(style.buttonColor, 'rgb(79, 70, 229)');
    await page.screenshot({ path: resolve(output, 'feature-my-tasks-1440.png') });
  });

  await check('边界页行动按钮进入 AI 中心的任务与测评，而不是空白面板', async () => {
    await page.getByRole('button', { name: '查看 AI 中心的任务与测评' }).click();
    await expectAiArea('tasks', '任务与测评');
    await page.screenshot({ path: resolve(output, 'redirect-my-tasks-to-ai-tasks-1440.png') });
  });

  await check('其余八个边界入口逐个可打开，选中态一致', async () => {
    for (const id of boundaryIds.filter(id => id !== 'my-tasks')) {
      await returnHome();
      await clickRow(id);
      const feature = featureRows.find(row => row.id === id);
      const panel = page.locator(`[data-testid="metaontoos-feature-page"][data-feature-id="${id}"]`);
      await panel.waitFor();
      assert.equal((await panel.locator('h1').innerText()).trim(), feature.label);
      assert.equal(await page.locator(`[data-feature-id="${id}"] .moo-feature-boundary__status`).count(), 1);
      const style = await activeFeatureStyle(feature.label);
      assert.equal(style.background, 'rgb(238, 240, 255)');
      assert.equal(style.buttonColor, 'rgb(79, 70, 229)');
      assert.equal(style.titleColor, 'rgb(79, 70, 229)');
    }
  });

  await check('已接线快捷入口落到各自真实平台区域：任务/知识库/Agent/质量', async () => {
    const destinations = [
      ['tasks', 'ai', 'tasks', '任务与测评'],
      ['knowledge', 'ai', 'knowledge', '知识库'],
      ['agents', 'ai', 'employees', '数字员工'],
      ['quality', 'data', 'issues', '待处理'],
    ];
    for (const [id, center, area, areaLabel] of destinations) {
      await returnHome();
      await clickRow(id);
      if (center === 'ai') await expectAiArea(area, areaLabel);
      else {
        await page.locator('[data-metaontoos-main="DATA"][data-testid="data-center"]').waitFor();
        const active = page.locator('[data-testid="data-center"] .moo-data-work-nav button[aria-current="page"]');
        await active.waitFor();
        assert.equal((await active.innerText()).trim(), areaLabel);
        assert.equal(await page.locator('nav button[aria-current="page"]:has(.moo-feature-glyph)').count(), 0);
        assert.equal(await page.locator('nav [data-moo-feature-id="my-sessions"]').count(), 1);
        await page.screenshot({ path: resolve(output, 'redirect-quality-to-data-issues-1440.png') });
      }
      report.observations[`redirect:${id}`] = { center, area, label: areaLabel };
    }
    assert.equal(await page.locator('[data-metaontoos-primary-nav] [data-platform-nav]').count(), 6, 'top navigation still exposes six platform entries');
    await returnHome();
    await page.screenshot({ path: resolve(output, 'sidebar-home-after-navigation-1440.png') });
    assert.deepEqual(await rows(), report.observations.homeRows, 'sidebar rows and captions remain stable after all navigation');
  });
} catch (error) {
  report.error = error.message;
  process.exitCode = 1;
} finally {
  if (report.pageErrors.length) {
    report.checks.push({ name: '无未捕获页面异常', status: 'failed', error: report.pageErrors.join('; ') });
    if (!process.exitCode) process.exitCode = 1;
  }
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  const failed = report.checks.filter(item => item.status === 'failed').length;
  console.log(`FEATURE MENU BROWSER: ${report.checks.length - failed}/${report.checks.length} passed, pageErrors=${report.pageErrors.length}, report=${resolve(output, 'report.json')}`);
}
