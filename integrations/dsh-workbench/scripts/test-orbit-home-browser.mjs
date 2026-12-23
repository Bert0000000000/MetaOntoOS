import assert from 'node:assert/strict';
import { readFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { dismissNativeSetup } from './browser-support.mjs';
import { createOntologySeed } from '../../../frontend/packages/workbench/src/services/ontology-service.ts';

/*
 * Regression contract for the formal workbench home.
 *
 * The home is now the published ontology graph itself. To exercise every view
 * deterministically (including slow, empty, unavailable and updated responses)
 * this browser test serves an explicit, read-only HTTP fixture at the same-origin
 * active-overview contract. The page never reads a localStorage seed: a failed
 * request must show an error, and an empty active library must show zero data.
 * No database mutation or model call is performed by this suite.
 */
const root = fileURLToPath(new URL('../', import.meta.url));
const platformDir = process.env.METAONTOOS_PLATFORM_DIR || '.local/platform';
const runtimeFile = process.env.METAONTOOS_RUNTIME_FILE || resolve(root, platformDir, 'runtime.json');
const runtime = JSON.parse(await readFile(runtimeFile, 'utf8'));
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const out = process.env.METAONTOOS_BROWSER_OUTPUT || resolve(root, 'verification/orbit-home');
await mkdir(out, { recursive: true });
// A screenshot from an earlier failing run must not look like evidence for this run.
await rm(resolve(out, 'failure.png'), { force: true });
const sha = buffer => createHash('sha256').update(buffer).digest('hex');
const client = await readFile(resolve(root, platformDir, 'plugin/client.js'), 'utf8');
const overviewPath = '/metaontoos-platform/ontology-kernel-api/models/active-overview';
const report = {
  at: new Date().toISOString(),
  origin: runtime.origin,
  pid: runtime.pid,
  prototypeDigest: runtime.prototypeDigest,
  clientSha256: sha(client),
  checks: [],
  errors: [],
  resourceErrors: [],
  overviewRequests: 0,
  source: 'isolated browser; explicit read-only same-origin active-overview HTTP fixture for deterministic graph home states; no database mutation or LLM calls',
};
const clean = message => String(message).split(runtime.entryUrl).join('[private entry]').replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi, '$1[redacted]');
const browser = await chromium.launch({ headless: true, executablePath: process.env.METAONTOOS_CHROMIUM_EXECUTABLE || undefined });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const page = await context.newPage();
page.setDefaultTimeout(12000);
page.on('pageerror', error => report.errors.push(clean(error.message)));
page.on('response', response => {
  if (response.status() >= 400) report.resourceErrors.push({ path: new URL(response.url()).pathname, status: response.status() });
});
// The client-only host has no recognition binding service. Keep this unrelated
// session write inside the isolated fixture instead of calling a live backend.
await context.route('**/metaontoos-platform/recognition-session', route => route.fulfill({ contentType: 'application/json', body: '{"bound":true}' }));

let fixture = structuredClone(createOntologySeed());
let overviewMode = 'ok';
let releaseInitial;
const initialGate = new Promise(resolve => { releaseInitial = resolve; });
const overview = () => fixture.working.objects.length === 0 && fixture.working.relations.length === 0
  ? { models: [] }
  : {
      models: [{
        model: { modelId: 'orbit-home-fixture', version: '1.0', digest: '0'.repeat(64) },
        revision: fixture.revision ?? 1,
        definition: {
          modelId: 'orbit-home-fixture', version: '1.0', key: 'orbit-home-fixture',
          objectTypes: fixture.working.objects, relationTypes: fixture.working.relations, sections: {},
        },
      }],
    };
await context.route(`**${overviewPath}`, async route => {
  report.overviewRequests += 1;
  await initialGate;
  if (overviewMode === 'unavailable') {
    return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'OVERVIEW_UNAVAILABLE', message: '模型暂不可用' }) });
  }
  await route.fulfill({ contentType: 'application/json', body: JSON.stringify(overview()) });
});

const workItem = fixture.working.objects.find(object => object.key === 'work_item');
assert.ok(workItem, 'seed fixture must include work_item');
const baseline = structuredClone(fixture);
let populatedSnapshot;

const statsOf = state => ({
  objects: state.working.objects.length,
  relations: state.working.relations.length,
  properties: state.working.objects.reduce((sum, object) => sum + (object.properties?.length ?? 0), 0),
});
function assertDockAvoidsPageControls(layout, label) {
  assert.ok(layout.dock, `${label}: 未找到对话 dock`);
  assert.ok(layout.body, `${label}: 未找到图谱主体`);
  assert.ok(layout.card, `${label}: 未找到输入卡片`);
  assert.ok(layout.root, `${label}: 未找到首页主体`);
  assert.ok(layout.root.bottom >= layout.innerHeight - 2,
    `${label}: 首页主体底部 ${layout.root.bottom.toFixed(1)}px 未铺满视口 ${layout.innerHeight}px`);
  assert.ok(layout.dock.x >= layout.root.x - 1 && layout.dock.right <= layout.root.right + 1,
    `${label}: 输入区超出首页主体横向边界`);
  assert.ok(layout.dock.bottom <= layout.innerHeight + 1,
    `${label}: 输入区底部 ${layout.dock.bottom.toFixed(1)}px 超出视口 ${layout.innerHeight}px`);
  assert.ok(layout.controls.length >= 3, `${label}: 未找到完整的图谱页面控件`);
  for (const control of layout.controls) {
    const overlapsCard = !(control.right <= layout.card.x || control.x >= layout.card.right
      || control.bottom <= layout.card.y || control.y >= layout.card.bottom);
    assert.ok(!overlapsCard,
      `${label}: 输入卡片遮挡页面控件 ${control.name}（控件 ${JSON.stringify(control)}，卡片 ${JSON.stringify(layout.card)}）`);
    const blocked = control.hits.find(hit => !hit.ok && hit.byComposer);
    assert.ok(!blocked,
      `${label}: 页面控件 ${control.name} 在 ${JSON.stringify(blocked?.point)} 被悬浮输入区 ${JSON.stringify(blocked?.target)} 拦截`);
  }
}
function assertNoHorizontalOverflow(layout, label) {
  assert.ok(layout.documentScrollWidth <= layout.innerWidth + 1,
    `${label}: 文档横向溢出 ${layout.documentScrollWidth} > ${layout.innerWidth}`);
  assert.ok(layout.bodyScrollWidth <= layout.innerWidth + 1,
    `${label}: body 横向溢出 ${layout.bodyScrollWidth} > ${layout.innerWidth}`);
}
const measureLayout = () => page.evaluate(() => {
  const rect = element => {
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom };
  };
  const dock = document.querySelector('[data-testid="metaontoos-chat-dock"]');
  const controls = [...document.querySelectorAll('[data-graph-control], [data-testid="home-new-chat"], [data-testid="ontology-graph-open-center"], [data-testid="ontology-graph-detail-close"]')]
    .filter(element => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
    })
    .map(element => {
      const box = element.getBoundingClientRect();
      const points = [
        [box.left + box.width / 2, box.top + box.height / 2],
        [box.left + 3, box.top + box.height / 2],
        [box.right - 3, box.top + box.height / 2],
        [box.left + box.width / 2, box.top + 3],
        [box.left + box.width / 2, box.bottom - 3],
      ];
      return {
        name: element.getAttribute('data-graph-control') || element.getAttribute('data-testid') || element.getAttribute('aria-label') || element.textContent?.trim(),
        ...rect(element),
        hits: points.map(point => {
          const target = document.elementFromPoint(point[0], point[1]);
          return {
            point,
            ok: Boolean(target) && (target === element || element.contains(target)),
            byComposer: Boolean(target?.closest('[data-composer-seat]')),
            target: target ? `${target.tagName.toLowerCase()}${target.getAttribute('data-graph-control') ? `[data-graph-control="${target.getAttribute('data-graph-control')}"]` : target.getAttribute('data-testid') ? `[data-testid="${target.getAttribute('data-testid')}"]` : ''}` : null,
          };
        }),
      };
    });
  return {
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    documentScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    root: rect(document.querySelector('[data-testid="platform-home"]')),
    body: rect(document.querySelector('.moo-ontology-graph__body')),
    dock: rect(dock),
    card: rect(dock?.querySelector('[data-composer-card]')),
    controls,
  };
});
async function waitUntil(predicate, label, timeout = 10000) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try { if (await predicate()) return; } catch (error) { lastError = error; }
    await page.waitForTimeout(50);
  }
  throw new Error(`等待“${label}”超时${lastError ? `：${lastError.message}` : ''}`);
}
async function check(name, action) {
  try {
    await action();
    report.checks.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    report.checks.push({ name, ok: false, error: clean(error.message) });
    await page.screenshot({ path: resolve(out, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  }
}
const liveRefresh = async () => {
  await page.evaluate(() => { document.dispatchEvent(new CustomEvent('metaontoos-ontology-frontend-changed')); });
};
async function openHome() {
  const preview = page.getByRole('button', { name: '进入本地预览', exact: true });
  if (await preview.count()) await preview.click();
  await page.locator('.moo-auth-layer').waitFor({ state: 'hidden' });
  await dismissNativeSetup(page);
  if (await page.getByTestId('metaontoos-home').count()) await page.getByTestId('metaontoos-home').click();
  await page.getByTestId('platform-home').waitFor();
  await page.getByTestId('ontology-graph-home').waitFor();
}
async function waitForStats(state, label = '图谱统计') {
  const expected = statsOf(state);
  await waitUntil(async () => (
    (await page.getByTestId('ontology-graph-object-count').count()) === 1
    && (await page.getByTestId('ontology-graph-object-count').innerText()) === String(expected.objects)
    && (await page.getByTestId('ontology-graph-relation-count').innerText()) === String(expected.relations)
    && (await page.getByTestId('ontology-graph-property-count').innerText()) === String(expected.properties)
  ), `${label}更新为 ${expected.objects}/${expected.relations}/${expected.properties}`);
}
async function assertStats(state) {
  const expected = statsOf(state);
  assert.equal(await page.getByTestId('ontology-graph-object-count').innerText(), String(expected.objects), '对象类型数');
  assert.equal(await page.getByTestId('ontology-graph-relation-count').innerText(), String(expected.relations), '关系数');
  assert.equal(await page.getByTestId('ontology-graph-property-count').innerText(), String(expected.properties), '属性数');
}
const nodes = () => page.locator('[data-testid^="ontology-graph-node-"]');
const edges = () => page.locator('[data-testid="ontology-graph-edge"]');
const viewport = page.getByTestId('ontology-graph-viewport');
const viewState = () => viewport.evaluate(element => ({
  scale: Number(element.getAttribute('data-scale')),
  x: Number(element.getAttribute('data-view-x')),
  y: Number(element.getAttribute('data-view-y')),
  panning: element.getAttribute('data-panning'),
  zoom: (element.closest('.moo-graph__workspace')?.querySelector('[data-testid="ontology-graph-zoom"]')?.textContent ?? '').trim(),
}));

try {
  await page.goto(runtime.entryUrl, { waitUntil: 'domcontentloaded' });
  await dismissNativeSetup(page);
  await openHome();

  await check('加载中显示明确中文状态，随后仅通过 active-overview 实时数据渲染真实对象类型与关系', async () => {
    await page.getByTestId('ontology-graph-loading').waitFor();
    assert.match(await page.getByTestId('ontology-graph-loading').innerText(), /正在加载本体图谱/);
    assert.match(await page.getByTestId('ontology-graph-sync').innerText(), /正在同步/);
    assert.equal(await nodes().count(), 0, '加载阶段不显示假节点');
    assert.equal(await page.getByTestId('ontology-graph-stats').count(), 0, '加载阶段不显示虚构统计');
    assert.ok(report.overviewRequests >= 1, '必须实际请求 active-overview');
    releaseInitial();
    await page.locator(`[data-testid="ontology-graph-node-${workItem.id}"]`).waitFor();
    await waitForStats(fixture, '首次加载');
    await assertStats(fixture);
    assert.equal(await page.getByTestId('ontology-graph-home').getAttribute('data-source'), 'live');
    assert.equal(await page.getByTestId('ontology-graph-home').getAttribute('data-status'), 'ready');
    assert.equal(await nodes().count(), statsOf(fixture).objects);
    assert.equal(await edges().count(), statsOf(fixture).relations);
    for (const object of fixture.working.objects) {
      const text = await page.locator(`[data-testid="ontology-graph-node-${object.id}"]`).innerText();
      assert.ok(text.includes(object.name), `节点应显示真实名称 ${object.name}`);
      assert.ok(text.includes(object.key), `节点应显示真实标识 ${object.key}`);
    }
    assert.equal(await page.getByTestId('platform-home-orbit').count(), 0, '首页不能再渲染 OrbitHome');
    assert.equal(await page.locator('[data-testid="platform-home"] iframe').count(), 0, '图谱首页不使用 iframe');
    assert.equal(await page.locator('[data-testid="platform-home"] canvas').count(), 0, '首页不使用 WebGL/Canvas 球体');
    assert.equal(await page.locator('.moo-home__welcome, .moo-home__metric-grid').count(), 0, '旧欢迎页/指标卡不再出现');
    assert.equal(await page.getByRole('heading', { level: 1, name: '本体图谱', exact: true }).count(), 1);
    assert.match(await page.getByTestId('ontology-graph-sync').innerText(), /已同步 ·/);
    await page.waitForTimeout(200);
    await page.screenshot({ path: resolve(out, 'desktop-graph.png'), fullPage: true });
  });

  await check('鼠标滚轮缩放、拖拽平移与重置视图均作用于图谱画布', async () => {
    await waitUntil(async () => Number.isFinite((await viewState()).scale) && (await viewState()).scale > 0, '图谱完成初始适配');
    const initial = await viewState();
    assert.equal(initial.panning, 'false');
    assert.equal(initial.zoom, `${Math.round(initial.scale * 100)}%`);
    const box = await viewport.boundingBox();
    assert.ok(box && box.width > 100 && box.height > 100, '画布应有可交互尺寸');
    await page.mouse.move(box.x + box.width * 0.58, box.y + box.height * 0.5);
    await page.mouse.wheel(0, -320);
    await waitUntil(async () => (await viewState()).scale > initial.scale + 0.01, '滚轮放大');
    const zoomed = await viewState();
    assert.ok(zoomed.scale > initial.scale && zoomed.scale <= 2.4, `滚轮缩放结果 ${zoomed.scale}`);
    assert.equal(zoomed.zoom, `${Math.round(zoomed.scale * 100)}%`, '缩放百分比应与画布同步');
    const nodeBoxes = await page.locator('.moo-graph-node').evaluateAll(list => list.map(node => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }));
    let start = null;
    for (const [fx, fy] of [[0.86, 0.24], [0.16, 0.32], [0.86, 0.72], [0.16, 0.68]]) {
      const candidate = { x: box.x + box.width * fx, y: box.y + box.height * fy };
      const clear = nodeBoxes.every(rect => candidate.x < rect.left - 12 || candidate.x > rect.right + 12 || candidate.y < rect.top - 12 || candidate.y > rect.bottom + 12);
      if (clear) { start = candidate; break; }
    }
    assert.ok(start, '应能在空白画布区域开始拖拽');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - 72, start.y + 38, { steps: 8 });
    await waitUntil(async () => (await viewState()).panning === 'true', '进入平移状态');
    await page.mouse.up();
    await waitUntil(async () => (await viewState()).panning === 'false', '结束平移');
    const panned = await viewState();
    assert.ok(Math.abs((panned.x - zoomed.x) + 72) <= 2.5, `横向平移量 ${(panned.x - zoomed.x).toFixed(2)} (视口 ${panned.x} ← ${zoomed.x})`);
    assert.ok(Math.abs((panned.y - zoomed.y) - 38) <= 2.5, `纵向平移量 ${(panned.y - zoomed.y).toFixed(2)}`);
    assert.equal(panned.scale, zoomed.scale, '平移不改变缩放比例');
    await page.getByRole('button', { name: '重置视图', exact: true }).click();
    await waitUntil(async () => {
      const state = await viewState();
      return state.scale === initial.scale && state.x === initial.x && state.y === initial.y;
    }, '视图重置为初始位置');
    const reset = await viewState();
    assert.equal(reset.zoom, initial.zoom);
    await page.getByRole('button', { name: '放大图谱', exact: true }).click();
    await waitUntil(async () => (await viewState()).scale > reset.scale + 0.005, '放大按钮');
    await page.getByRole('button', { name: '缩小图谱', exact: true }).click();
    await waitUntil(async () => Math.abs((await viewState()).scale - reset.scale) < 0.0002, '缩小按钮回到原比例');
    await page.getByRole('button', { name: '重置视图', exact: true }).click();
    await waitUntil(async () => (await viewState()).x === reset.x && (await viewState()).y === reset.y, '再次重置');
  });

  await check('点击节点打开侧边详情，展示名称、标识、属性、关系与生命周期并可切换关联对象', async () => {
    const node = page.locator(`[data-testid="ontology-graph-node-${workItem.id}"]`);
    await node.click();
    const detail = page.getByTestId('ontology-graph-detail');
    await detail.waitFor();
    assert.equal(await node.getAttribute('aria-pressed'), 'true');
    assert.equal(await node.getAttribute('data-selected'), 'true');
    assert.equal(await page.getByTestId('ontology-graph-detail-name').innerText(), workItem.name);
    assert.equal(await page.getByTestId('ontology-graph-detail-key').innerText(), workItem.key);
    assert.equal(await detail.locator('section[aria-label="基本信息"]').count(), 1);
    assert.equal(await detail.locator('section[aria-label="属性"]').count(), 1);
    assert.equal(await detail.locator('section[aria-label="关系"]').count(), 1);
    const lifecycleLabels = workItem.lifecycle.map(value => ({ active: '启用', inactive: '停用', draft: '草稿', published: '已发布', archived: '已归档', deprecated: '已废弃' }[value] ?? value));
    assert.equal(lifecycleLabels.join(' / '), '启用 / 停用', '夹具应覆盖启用/停用生命周期');
    assert.equal((await page.getByTestId('ontology-graph-detail-status').innerText()).trim(), lifecycleLabels.join(' / '));
    assert.deepEqual((await detail.locator('.moo-graph__chip').allInnerTexts()).map(text => text.trim()), lifecycleLabels);
    assert.match(await detail.locator('section[aria-label="基本信息"]').innerText(), /生命周期/);
    assert.equal(await page.getByTestId('ontology-graph-detail-property-count').innerText(), String(workItem.properties.length));
    assert.deepEqual(await detail.locator('.moo-graph__property-name').allInnerTexts(), workItem.properties.map(property => property.name));
    assert.deepEqual(await detail.locator('.moo-graph__property-key').allInnerTexts(), workItem.properties.map(property => property.key));
    assert.equal(await detail.locator('.moo-graph__property-type').count(), workItem.properties.length);
    const relations = fixture.working.relations.filter(relation => relation.from === workItem.id || relation.to === workItem.id);
    const incoming = relations.filter(relation => relation.to === workItem.id);
    const outgoing = relations.filter(relation => relation.from === workItem.id);
    assert.equal(incoming.length, 1);
    assert.equal(outgoing.length, 1);
    assert.equal(await page.getByTestId('ontology-graph-detail-relation-count').innerText(), String(relations.length));
    assert.equal(await detail.getByTestId('ontology-graph-relation-link').count(), relations.length);
    const relationText = await detail.getByTestId('ontology-graph-detail-relations').innerText();
    for (const relation of incoming) {
      const source = fixture.working.objects.find(object => object.id === relation.from);
      assert.ok(relationText.includes(relation.name), `详情应包含关系 ${relation.name}`);
      assert.ok(relationText.includes(`来源：${source.name}`), `详情应标注入向来源 ${source.name}`);
    }
    for (const relation of outgoing) {
      const target = fixture.working.objects.find(object => object.id === relation.to);
      assert.ok(relationText.includes(relation.name), `详情应包含关系 ${relation.name}`);
      assert.ok(relationText.includes(`目标：${target.name}`), `详情应标注出向目标 ${target.name}`);
    }
    assert.equal(await page.getByTestId('platform-home-orbit').count(), 0);
    assertDockAvoidsPageControls(await measureLayout(), '1440px 详情展开');
    await page.screenshot({ path: resolve(out, 'desktop-detail.png'), fullPage: true });
    const incomingLink = detail.locator('[data-testid="ontology-graph-relation-link"][data-direction="incoming"]').first();
    const otherId = await incomingLink.getAttribute('data-other-id');
    await incomingLink.click();
    const other = fixture.working.objects.find(object => object.id === otherId);
    await waitUntil(async () => (await page.getByTestId('ontology-graph-detail-name').innerText()) === other.name, '关系跳转到关联对象');
    assert.equal(await page.locator(`[data-testid="ontology-graph-node-${other.id}"]`).getAttribute('aria-pressed'), 'true');
    await page.getByTestId('ontology-graph-detail-close').click();
    await detail.waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-testid^="ontology-graph-node-"][aria-pressed="true"]').count(), 0);
  });

  let updatedSnapshot;
  await check('已发布模型更新与重命名实时进入图谱，刷新页面后从接口重新读取且不保留旧选择', async () => {
    const beforeUpdate = report.overviewRequests;
    const updated = structuredClone(fixture);
    updated.working.objects.push({
      id: 'home-order', key: 'home_order', name: '首页测试订单', parentId: workItem.id, description: '本轮隔离核验',
      identifier: 'id', semanticRefs: [], lifecycle: ['active', 'inactive'],
      properties: [
        { id: 'id', key: 'id', name: '标识', type: 'string', required: true, origin: 'platform', description: '' },
        { id: 'status', key: 'status', name: '订单状态', type: 'string', required: true, origin: 'platform', description: '' },
        { id: 'amount', key: 'amount', name: '订单金额', type: 'number', required: true, origin: 'platform', description: '' },
      ],
    });
    updated.working.relations.push({ id: 'home-rel', name: '参与测试订单', from: 'partner', to: 'home-order', direction: 'forward' });
    fixture = updated;
    await liveRefresh();
    await page.locator('[data-testid="ontology-graph-node-home-order"]').waitFor();
    await waitForStats(fixture, '实时模型更新');
    await assertStats(fixture);
    assert.ok(report.overviewRequests > beforeUpdate, '实时事件必须重新请求 active-overview');
    assert.equal(await nodes().count(), 4);
    assert.equal(await edges().count(), 3);
    assert.equal(await page.locator('[data-testid="ontology-graph-edge"][data-to="home-order"]').count(), 1);
    assert.match(await page.locator('[data-testid="ontology-graph-node-home-order"]').innerText(), /首页测试订单/);
    assert.match(await page.locator('[data-testid="ontology-graph-node-home-order"]').innerText(), /home_order/);
    await page.locator('[data-testid="ontology-graph-node-home-order"]').click();
    await page.getByTestId('ontology-graph-detail').waitFor();
    assert.equal(await page.getByTestId('ontology-graph-detail-name').innerText(), '首页测试订单');
    assert.equal(await page.getByTestId('ontology-graph-detail-parent').innerText(), workItem.name);
    assert.equal(await page.getByTestId('ontology-graph-detail-property-count').innerText(), '3');

    const beforeRename = report.overviewRequests;
    const renamed = structuredClone(fixture);
    renamed.working.objects.find(object => object.id === 'home-order').name = '首页测试订单（已修订）';
    fixture = renamed;
    await liveRefresh();
    await waitUntil(async () => (await page.getByTestId('ontology-graph-detail-name').innerText()) === '首页测试订单（已修订）', '已选节点详情随实时更新刷新');
    assert.match(await page.locator('[data-testid="ontology-graph-node-home-order"]').innerText(), /首页测试订单（已修订）/);
    await waitForStats(fixture, '重命名后的模型统计');
    await assertStats(fixture);
    assert.ok(report.overviewRequests > beforeRename, '重命名事件必须重新请求 active-overview');
    updatedSnapshot = structuredClone(fixture);
    populatedSnapshot = updatedSnapshot;
    await page.screenshot({ path: resolve(out, 'desktop-live.png'), fullPage: true });

    const beforeReload = report.overviewRequests;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissNativeSetup(page);
    await openHome();
    await page.locator('[data-testid="ontology-graph-node-home-order"]').waitFor();
    await waitForStats(fixture, '刷新页面后重新读取');
    await assertStats(fixture);
    assert.ok(report.overviewRequests > beforeReload, '页面刷新后应重新读取 active-overview');
    assert.equal(await page.getByTestId('ontology-graph-detail').count(), 0, '刷新后不保留易失效的节点选择');
    assert.match(await page.locator('[data-testid="ontology-graph-node-home-order"]').innerText(), /首页测试订单（已修订）/);
  });

  await check('空模型显示中文空态与零统计，不显示假数据，重新加载后恢复', async () => {
    const emptyState = structuredClone(fixture);
    emptyState.working.objects = [];
    emptyState.working.relations = [];
    const beforeEmpty = report.overviewRequests;
    fixture = emptyState;
    await liveRefresh();
    await page.getByTestId('ontology-graph-empty').waitFor();
    assert.ok(report.overviewRequests > beforeEmpty);
    assert.match(await page.getByTestId('ontology-graph-empty').innerText(), /图谱暂无内容/);
    assert.match(await page.getByTestId('ontology-graph-empty').innerText(), /尚无已发布对象类型/);
    assert.equal(await nodes().count(), 0);
    assert.equal(await edges().count(), 0);
    assert.equal(await viewport.count(), 0);
    assert.equal(await page.getByTestId('ontology-graph-detail').count(), 0);
    await assertStats(emptyState);
    assert.equal(await page.getByTestId('ontology-graph-open-center').isVisible(), true, '空态仍可进入本体中心');
    assert.equal(await page.getByTestId('ontology-graph-home').getAttribute('data-status'), 'ready');
    await page.screenshot({ path: resolve(out, 'desktop-empty.png'), fullPage: true });

    fixture = structuredClone(populatedSnapshot);
    const beforeRecover = report.overviewRequests;
    await page.getByTestId('ontology-graph-reload').click();
    await page.locator('[data-testid="ontology-graph-node-home-order"]').waitFor();
    await waitForStats(fixture, '空态重新加载');
    await assertStats(fixture);
    assert.ok(report.overviewRequests > beforeRecover);
    assert.equal(await page.getByTestId('ontology-graph-empty').count(), 0);
  });

  await check('接口不可用时显示中文错误态且清空旧数据，点击重新加载后恢复', async () => {
    const beforeFailure = report.overviewRequests;
    overviewMode = 'unavailable';
    fixture = structuredClone(populatedSnapshot);
    await liveRefresh();
    const errorState = page.getByTestId('ontology-graph-error');
    await errorState.waitFor();
    assert.ok(report.overviewRequests > beforeFailure);
    assert.match(await errorState.innerText(), /本体图谱加载失败/);
    assert.match(await errorState.innerText(), /暂不可用/);
    assert.match(await errorState.innerText(), /重新加载/);
    assert.equal(await nodes().count(), 0, '错误态不得保留或伪造节点');
    assert.equal(await edges().count(), 0, '错误态不得保留或伪造关系');
    assert.equal(await viewport.count(), 0);
    assert.equal(await page.getByTestId('ontology-graph-detail').count(), 0);
    assert.equal(await page.getByTestId('ontology-graph-stats').count(), 0);
    assert.equal(await page.getByTestId('ontology-graph-open-center').isVisible(), true);
    assert.equal(await page.getByTestId('ontology-graph-home').getAttribute('data-status'), 'unavailable');
    await page.screenshot({ path: resolve(out, 'desktop-error.png'), fullPage: true });

    overviewMode = 'ok';
    const beforeRetry = report.overviewRequests;
    await page.getByTestId('ontology-graph-reload').click();
    await page.locator('[data-testid="ontology-graph-node-home-order"]').waitFor();
    await waitForStats(fixture, '错误后重试');
    await assertStats(fixture);
    assert.ok(report.overviewRequests > beforeRetry);
    assert.equal(await page.getByTestId('ontology-graph-error').count(), 0);
  });

  await check('包含脚本或事件属性的模型名称只按文本显示，不执行 HTML', async () => {
    const original = structuredClone(fixture);
    const escaped = structuredClone(fixture);
    const payload = '</script><img data-graph-attack src=x onerror="window.__graphXss=1">';
    escaped.working.objects.find(object => object.id === 'home-order').name = payload;
    fixture = escaped;
    await liveRefresh();
    await waitUntil(async () => (await page.locator('[data-testid="ontology-graph-node-home-order"] .moo-graph-node__name').innerText()) === payload, '恶意名称按普通文本显示');
    assert.equal(await page.locator('[data-graph-attack]').count(), 0, '不得插入模型提供的 HTML 元素');
    assert.equal(await page.evaluate(() => window.__graphXss), undefined, '不得执行模型提供的脚本');
    fixture = original;
    await liveRefresh();
    await waitUntil(async () => (await page.locator('[data-testid="ontology-graph-node-home-order"] .moo-graph-node__name').innerText()) === original.working.objects.find(object => object.id === 'home-order').name, '恢复原模型名称');
  });

  await check('既有 header 身份/退出入口、新建对话、本体中心入口与底部 dock 均可用且不重叠', async () => {
    const layout = await measureLayout();
    assertDockAvoidsPageControls(layout, '1440px 桌面首页');
    assertNoHorizontalOverflow(layout, '1440px 桌面首页');
    assert.ok(layout.root.y >= 0 && layout.root.bottom <= layout.innerHeight + 1, '首页应位于视口内');
    const dock = page.getByTestId('metaontoos-chat-dock');
    await dock.waitFor();
    await page.getByTestId('home-new-chat').waitFor({ state: 'visible' });
    await page.getByTestId('ontology-graph-open-center').waitFor({ state: 'visible' });
    assert.ok((await page.locator('.moo-home__account-name').innerText()).trim().length > 0, '应显示当前身份名称');
    await page.locator('.moo-home__account-trigger').click();
    await page.locator('.moo-home__account-panel').waitFor();
    assert.match(await page.locator('.moo-home__signout').innerText(), /^(退出预览|退出登录)$/);
    assert.ok((await page.locator('.moo-home__account-panel').innerText()).length > 0);
    await page.keyboard.press('Escape');
    await page.locator('.moo-home__account-panel').waitFor({ state: 'detached' });

    await page.getByTestId('home-new-chat').click();
    await page.getByTestId('platform-home').waitFor({ state: 'hidden' });
    await page.getByTestId('metaontoos-home').click();
    await page.getByTestId('platform-home').waitFor({ state: 'visible' });
    await page.locator('[data-testid="ontology-graph-node-home-order"]').waitFor();
    await waitForStats(fixture, '新建对话返回首页');

    await page.getByTestId('ontology-graph-open-center').click();
    await page.locator('[data-metaontoos-main="ONTO"]').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('platform-home').count(), 0, '进入本体中心后首页应卸载');
    assert.match(await page.locator('[data-metaontoos-main="ONTO"]').innerText(), /本体/);
    assert.equal(await page.locator('[data-metaontoos-main="ONTO"] iframe').count(), 0);
    await page.getByTestId('metaontoos-home').click();
    await page.locator('[data-testid="ontology-graph-node-home-order"]').waitFor();
    await page.getByTestId('metaontoos-chat-dock').waitFor();

    const input = page.getByTestId('metaontoos-chat-dock').locator('textarea,[contenteditable="true"],.cm-content').first();
    await input.waitFor();
    await input.fill('首页本体图谱核验草稿，未发送');
    assert.match(await input.innerText().catch(() => input.inputValue()), /首页本体图谱核验草稿/);
    const finalLayout = await measureLayout();
    assertDockAvoidsPageControls(finalLayout, '1440px 输入草稿后');
    await page.screenshot({ path: resolve(out, 'desktop-composer.png'), fullPage: true });
  });

  await check('390px 手机视图无横向溢出、图谱与 dock 分离，节点详情可开关', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await waitUntil(async () => (await page.getByTestId('ontology-graph-workspace').getAttribute('data-layout')) === 'compact', '手机紧凑图谱布局');
    await page.waitForTimeout(350);
    const layout = await measureLayout();
    assertNoHorizontalOverflow(layout, '390px 手机首页');
    assert.ok(layout.root.x >= -1 && layout.root.right <= layout.innerWidth + 1, `手机首页超出视口 ${JSON.stringify(layout.root)}`);
    assertDockAvoidsPageControls(layout, '390px 手机首页');
    assert.equal(await page.getByRole('heading', { level: 1, name: '本体图谱', exact: true }).isVisible(), true);
    await page.screenshot({ path: resolve(out, 'mobile.png'), fullPage: true });

    const workItemNode = page.locator(`[data-testid="ontology-graph-node-${workItem.id}"]`);
    await workItemNode.click();
    const detail = page.getByTestId('ontology-graph-detail');
    await detail.waitFor();
    assert.equal(await page.getByTestId('ontology-graph-detail-name').innerText(), workItem.name);
    const detailBox = await detail.boundingBox();
    assert.ok(detailBox && detailBox.x >= -1 && detailBox.x + detailBox.width <= 391, `手机详情超出视口 ${JSON.stringify(detailBox)}`);
    const openLayout = await measureLayout();
    assertNoHorizontalOverflow(openLayout, '390px 展开详情');
    assertDockAvoidsPageControls(openLayout, '390px 展开详情');
    const actions = await page.evaluate(() => ['home-new-chat', 'ontology-graph-open-center'].map(testId => {
      const element = document.querySelector(`[data-testid="${testId}"]`);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { testId, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, visible: rect.width > 0 && rect.height > 0 };
    }));
    for (const action of actions) {
      assert.ok(action?.visible, `手机端 ${action?.testId} 应可见`);
      assert.ok(action.left >= -1 && action.right <= 391, `手机端 ${action.testId} 超出视口`);
    }
    await page.screenshot({ path: resolve(out, 'mobile-detail.png'), fullPage: true });
    const mobileIncoming = detail.locator('[data-testid="ontology-graph-relation-link"][data-direction="incoming"]').first();
    const mobileOtherId = await mobileIncoming.getAttribute('data-other-id');
    const mobileOther = fixture.working.objects.find(object => object.id === mobileOtherId);
    await mobileIncoming.click();
    await waitUntil(async () => (await page.getByTestId('ontology-graph-detail-name').innerText()) === mobileOther.name, '手机端详情关系跳转');
    assert.equal(await page.locator(`[data-testid="ontology-graph-node-${mobileOther.id}"]`).getAttribute('aria-pressed'), 'true');
    await page.getByTestId('ontology-graph-detail-close').click();
    await detail.waitFor({ state: 'detached' });
    assertNoHorizontalOverflow(await measureLayout(), '390px 关闭详情');
  });

  await check('测试未修改运行实例或客户端构建，且无非预期资源失败', async () => {
    const latest = JSON.parse(await readFile(runtimeFile, 'utf8'));
    assert.equal(latest.pid, runtime.pid);
    assert.equal(latest.prototypeDigest, runtime.prototypeDigest);
    assert.equal(sha(await readFile(resolve(root, platformDir, 'plugin/client.js'))), report.clientSha256);
    assert.deepEqual(report.errors, []);
    // The deliberately simulated unavailable kernel directory (including the
    // overview 503) is expected in CI's unconfigured client-only runtime. The
    // local-preview identity probe likewise reports 401 until an account
    // service is bound. Any other HTTP failure still fails this contract.
    const expectedUnavailable = new Set([overviewPath, '/metaontoos-platform/ontology-kernel-api/models', '/metaontoos-platform/ontology-kernel-api/models/active']);
    const expectedPreviewAuth = new Set(['/metaontoos-platform/brand', '/metaontoos-platform/shared-api/state']);
    const unexpected = report.resourceErrors.filter(item => !(
      (item.status === 503 && expectedUnavailable.has(item.path))
      || (item.status === 401 && expectedPreviewAuth.has(item.path))
    ));
    assert.deepEqual(unexpected, [], `存在非预期资源请求失败: ${JSON.stringify(unexpected)}`);
  });
} catch (error) {
  console.error(clean(error.message));
  process.exitCode = 1;
} finally {
  releaseInitial?.();
  report.passed = report.checks.filter(item => item.ok).length;
  report.failed = report.checks.filter(item => !item.ok).length;
  await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, errors: report.errors, resourceErrors: report.resourceErrors, overviewRequests: report.overviewRequests }));
  await browser.close();
}
