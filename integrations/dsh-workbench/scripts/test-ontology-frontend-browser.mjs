import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { dismissNativeSetup } from './browser-support.mjs';
import { createOntologySeed, ONTOLOGY_STORAGE_KEY } from '../../../frontend/packages/workbench/src/services/ontology-service.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = JSON.parse(await readFile(process.env.METAONTOOS_RUNTIME_FILE || resolve(root, '.local/platform/runtime.json'), 'utf8'));
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const output = resolve(root, process.env.METAONTOOS_ONTOLOGY_OUTPUT || 'verification/ontology-frontend');
await mkdir(output, { recursive: true });
const client = await readFile(resolve(root, '.local/platform/plugin/client.js'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const report = { generatedAt: new Date().toISOString(), origin: runtime.origin, clientSha256: sha(client), servedClientMatches: false, checks: [], pageErrors: [], settingsWrites: [], limitations: ['本体定义保存在当前浏览器的独立 Mock 命名空间；未对接业务后端或企业授权。', '核验对象目录与建模首版，不代表本体全部功能已迁移。', '主题检查使用只读 settings.describe fixture；不修改宿主外观设置，不发送模型消息。'] };
const browser = await chromium.launch({ headless: true });
let page;
async function check(name, action) {
  try { await action(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) { report.checks.push({ name, status: 'failed', error: error.message }); await page?.screenshot({ path: resolve(output, `failure-${report.checks.length}.png`) }).catch(() => {}); throw error; }
}
async function open(context) {
  page = await context.newPage(); page.setDefaultTimeout(10000);
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.on('response', async response => {
    const path = decodeURIComponent(new URL(response.url()).pathname);
    if (path === '/plugins/' || path.includes('@metaontoos/platform-frontend/client.js')) {
      // The official loader can append its own module wrapper. Compare the
      // complete compiled plugin payload, then hash that exact byte span.
      const delivered = await response.text(), expected = client.toString('utf8'), offset = delivered.indexOf(expected);
      const matches = offset >= 0 && sha(Buffer.from(delivered.slice(offset, offset + expected.length))) === report.clientSha256;
      report.servedClientMatches ||= matches;
      if (matches) report.clientResponse = { path: new URL(response.url()).pathname, bytes: Buffer.byteLength(delivered), pluginBytes: client.length, payloadFound: true };
    }
  });
  page.on('request', request => { if (new URL(request.url()).pathname.includes('/api/settings/') && request.method() !== 'GET' && !new URL(request.url()).pathname.endsWith('/describe')) report.settingsWrites.push(new URL(request.url()).pathname); });
  await page.goto(runtime.entryUrl); await page.waitForLoadState('networkidle');
  if (await page.getByRole('button', { name: '进入本地预览', exact: true }).isVisible()) await page.getByRole('button', { name: '进入本地预览', exact: true }).click();
  await dismissNativeSetup(page);
  await page.getByTestId('metaontoos-center-ONTO').click();
  return page;
}
const context = await browser.newContext({ viewport: { width: 1440, height: 980 } });
await context.route('**/api/settings/describe', async route => {
  const response = await route.fetch(), body = await response.json();
  const theme = body.result.value.namespaces.find(item => item.ns === 'ui-theme');
  if (theme) { theme.value = { ...theme.value, preference: 'system' }; if (theme.user) theme.user = { ...theme.user, preference: 'system' }; }
  await route.fulfill({ response, json: body });
});
try {
  await open(context);
  await check('本体对象页由宿主直接挂载 React，保留示例标识', async () => {
    await page.getByTestId('ontology-frontend').waitFor();
    assert.equal(await page.getByTestId('ontology-frontend').count(), 1, '正式本体 React 页面尚未接入');
    await page.getByRole('heading', { name: '业务伙伴', exact: true }).waitFor();
    assert.equal(await page.getByTestId('ontology-frontend').locator('iframe').count(), 0);
    await page.getByText('前端开发 · 示例数据', { exact: true }).waitFor();
  });
  await check('搜索保留父路径，清空恢复对象目录', async () => {
    await page.getByPlaceholder('搜索对象名称或编码').fill('业务资源');
    const tree = page.getByRole('navigation', { name: '对象目录' });
    await tree.getByRole('button', { name: '选择业务资源', exact: true }).waitFor();
    await tree.getByRole('button', { name: '选择业务事项', exact: true }).waitFor();
    assert.equal(await tree.getByRole('button', { name: '选择业务伙伴', exact: true }).count(), 0);
    await page.getByPlaceholder('搜索对象名称或编码').fill('不存在的对象');
    await page.getByText('没有匹配的对象', { exact: true }).waitFor();
    await page.getByPlaceholder('搜索对象名称或编码').fill('');
  });
  await check('新建子对象、保存与属性独立，不写旧原型模型', async () => {
    await page.evaluate(() => localStorage.setItem('metaontoos-ontology-workbench-v2', 'legacy-must-stay-untouched'));
    await page.getByRole('button', { name: '选择业务事项', exact: true }).click();
    await page.getByRole('button', { name: '新建子对象', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '新建对象', exact: true });
    await dialog.getByLabel('对象名称', { exact: true }).fill('设备示例');
    await dialog.getByLabel('对象编码', { exact: true }).fill('equipment_demo');
    await dialog.getByLabel('业务标识说明', { exact: true }).fill('设备编号');
    await dialog.getByLabel('业务说明', { exact: true }).fill('跨行业设备定义的本地示例');
    await dialog.getByRole('button', { name: '保存模拟草稿', exact: true }).click();
    await page.getByRole('heading', { name: '设备示例', exact: true }).waitFor();
    await page.getByRole('tab', { name: /属性/ }).click();
    await page.getByText('尚无自身属性', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('metaontoos-ontology-workbench-v2')), 'legacy-must-stay-untouched');
  });
  await check('属性来源、必填、固定语义版本与读回', async () => {
    await page.getByRole('button', { name: '新增属性', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '新增属性', exact: true });
    await dialog.getByLabel('属性名称', { exact: true }).fill('设备状态');
    await dialog.getByLabel('属性编码', { exact: true }).fill('equipment_status');
    await dialog.getByLabel('业务类型', { exact: true }).selectOption('enum');
    await dialog.getByLabel('属性来源', { exact: true }).selectOption('platform');
    await dialog.getByLabel('枚举口径', { exact: true }).selectOption('status@1.0');
    await dialog.getByLabel('必填', { exact: true }).check();
    await dialog.getByRole('button', { name: '保存模拟草稿', exact: true }).click();
    await page.getByRole('row').filter({ hasText: 'equipment_status' }).waitFor();
    await page.reload(); await dismissNativeSetup(page); await page.getByTestId('metaontoos-center-ONTO').click();
    await page.getByRole('button', { name: '选择设备示例', exact: true }).click();
    await page.getByRole('tab', { name: /属性/ }).click();
    const row = page.getByRole('row').filter({ hasText: 'equipment_status' });
    await row.getByText('必填', { exact: true }).waitFor(); await row.getByText('平台维护', { exact: true }).waitFor();
  });
  await check('修改对象与循环层级校验，失败保留输入', async () => {
    await page.getByRole('button', { name: '选择业务事项', exact: true }).click();
    await page.getByRole('button', { name: '编辑对象', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '编辑对象', exact: true });
    await dialog.getByLabel('父对象', { exact: true }).selectOption({ label: '设备示例' });
    await dialog.getByRole('button', { name: '保存模拟草稿', exact: true }).click();
    await dialog.getByRole('alert').waitFor();
    assert.equal(await dialog.getByLabel('父对象', { exact: true }).inputValue(), await page.evaluate(() => JSON.parse(localStorage.getItem('metaontoos-ontology-frontend-v1')).model.working.objects.find(o => o.key === 'equipment_demo').id));
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '选择设备示例', exact: true }).click();
    await page.getByRole('button', { name: '编辑对象', exact: true }).click();
    await page.getByLabel('业务说明', { exact: true }).fill('修改后的设备说明');
    await page.getByRole('button', { name: '保存模拟草稿', exact: true }).click();
    await page.getByText('修改后的设备说明', { exact: true }).waitFor();
  });
  await check('重复编码不能保存，保留用户输入及已保存模型', async () => {
    await page.getByRole('button', { name: '新建对象', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '新建对象', exact: true });
    await dialog.getByLabel('对象名称', { exact: true }).fill('另一个设备');
    await dialog.getByLabel('对象编码', { exact: true }).fill('equipment_demo');
    await dialog.getByLabel('业务标识说明', { exact: true }).fill('独立设备编号');
    await dialog.getByRole('button', { name: '保存模拟草稿', exact: true }).click();
    await dialog.getByRole('alert').waitFor();
    assert.equal(await dialog.getByLabel('对象名称', { exact: true }).inputValue(), '另一个设备');
    assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).model.working.objects.length, ONTOLOGY_STORAGE_KEY), 4);
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
  });
  await check('未保存的编辑缓冲刷新后可继续，取消明确放弃', async () => {
    await page.getByRole('button', { name: '编辑对象', exact: true }).click();
    await page.getByLabel('业务说明', { exact: true }).fill('尚未提交的编辑缓冲');
    await page.reload(); await dismissNativeSetup(page); await page.getByTestId('metaontoos-center-ONTO').click();
    const dialog = page.getByRole('dialog', { name: '编辑对象', exact: true });
    await dialog.waitFor(); assert.equal(await dialog.getByLabel('业务说明', { exact: true }).inputValue(), '尚未提交的编辑缓冲');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '选择设备示例', exact: true }).click();
    await page.getByText('修改后的设备说明', { exact: true }).waitFor();
  });
  await check('删除提示完整依赖，无依赖对象可模拟删除', async () => {
    await page.getByRole('button', { name: '选择业务事项', exact: true }).click();
    await page.getByRole('button', { name: '删除对象', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '删除对象', exact: true });
    await dialog.getByText(/设备示例/).first().waitFor();
    assert.equal(await dialog.getByRole('button', { name: '确认模拟删除', exact: true }).isEnabled(), false);
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '选择设备示例', exact: true }).click();
    await page.getByRole('button', { name: '删除对象', exact: true }).click();
    await page.getByRole('button', { name: '确认模拟删除', exact: true }).click();
    await page.getByRole('heading', { name: '业务伙伴', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '选择设备示例', exact: true }).count(), 0);
  });
  await check('只读场景与390px内容布局', async () => {
    await page.getByLabel('编辑模式', { exact: true }).selectOption('readonly');
    assert.equal(await page.getByRole('button', { name: '新建对象', exact: true }).isEnabled(), false);
    assert.equal(await page.getByRole('button', { name: '编辑对象', exact: true }).isEnabled(), false);
    await page.getByLabel('编辑模式', { exact: true }).selectOption('editor');
    await page.screenshot({ path: resolve(output, 'objects-desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByText('前端开发 · 示例数据', { exact: true }).waitFor({ state: 'visible' });
    const hide = page.getByRole('button', { name: '收起对话', exact: true }); if (await hide.isVisible()) await hide.click();
    const box = await page.getByTestId('ontology-frontend').evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth }));
    assert.ok(box.scroll <= box.width + 1, JSON.stringify(box));
    await page.screenshot({ path: resolve(output, 'objects-mobile.png') });
  });
  await check('深浅主题沿用宿主颜色，统一对象图标实际绘制', async () => {
    await page.setViewportSize({ width: 1440, height: 980 });
    assert.equal(await page.locator('.moo-object-tree svg[data-metaontoos-icon="object"]').count(), 3);
    const light = await page.getByTestId('ontology-frontend').evaluate(node => getComputedStyle(node).backgroundColor);
    await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForFunction(() => document.body.hasAttribute('data-ds-dark-theme'));
    const dark = await page.getByTestId('ontology-frontend').evaluate(node => getComputedStyle(node).backgroundColor); assert.notEqual(dark, light);
    await page.screenshot({ path: resolve(output, 'objects-dark.png') });
    await page.emulateMedia({ colorScheme: 'light' }); await page.waitForFunction(() => !document.body.hasAttribute('data-ds-dark-theme'));
  });
  await check('单一官方输入对齐内容列，编辑弹窗退让后恢复聊天草稿', async () => {
    await page.getByRole('button', { name: '新建会话', exact: true }).first().click();
    const picker = page.getByRole('button', { name: '选择工作区', exact: true });
    await picker.waitFor();
    if (await picker.innerText() !== '默认工作区' || !await page.locator('[data-conversation-content] [contenteditable="true"]').isEditable()) {
      await picker.click(); await page.getByRole('menuitem', { name: '默认工作区', exact: true }).click();
    }
    await page.locator('[data-conversation-content] [contenteditable="true"]').waitFor();
    await page.locator('[data-conversation-content] [contenteditable="true"]').fill('本体建模输入草稿（不发送）');
    await page.getByTestId('metaontoos-center-ONTO').click();
    const collapse = page.getByRole('button', { name: '收起对话', exact: true }); if (await collapse.isVisible()) await collapse.click();
    await page.getByTestId('metaontoos-chat-dock').waitFor({ state: 'visible' });
    assert.equal(await page.locator('[data-conversation-content] [contenteditable="true"]').innerText(), '本体建模输入草稿（不发送）', '切换本体时必须恢复官方会话草稿');
    assert.equal(await page.locator('[data-conversation-content] [contenteditable="true"]').count(), 1);
    const bounds = await page.evaluate(() => { const content = document.querySelector('[data-metaontoos-scroll]').getBoundingClientRect(), dock = document.querySelector('[data-testid="metaontoos-chat-dock"]').getBoundingClientRect(); return { content: { left: content.left, right: content.right }, dock: { left: dock.left, right: dock.right }, clearance: parseFloat(document.querySelector('[data-metaontoos-scroll]').style.getPropertyValue('--metaontoos-composer-clearance')) }; });
    assert.ok(bounds.dock.left >= bounds.content.left - 1 && bounds.dock.right <= bounds.content.right + 1, JSON.stringify(bounds)); assert.ok(bounds.clearance > 0);
    await page.getByRole('button', { name: '编辑对象', exact: true }).click();
    await page.getByTestId('metaontoos-chat-dock').waitFor({ state: 'hidden' });
    const dialog = page.getByRole('dialog', { name: '编辑对象', exact: true });
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByTestId('metaontoos-chat-dock').waitFor({ state: 'visible' });
    assert.equal(await page.locator('[data-conversation-content] [contenteditable="true"]').innerText(), '本体建模输入草稿（不发送）');
  });
  await check('首页与正式建模共用模型，原型参考和其他中心可访问', async () => {
    await page.setViewportSize({ width: 1440, height: 980 });
    await page.getByTestId('metaontoos-home').click();
    await page.frameLocator('[data-testid="platform-home-orbit"]').locator('#stat-objects').waitFor();
    assert.equal((await page.frameLocator('[data-testid="platform-home-orbit"]').locator('#stat-objects').textContent()).trim(), '3');
    await page.getByTestId('metaontoos-center-ONTO').click();
    await page.getByRole('button', { name: '原型参考', exact: true }).click();
    await page.locator('iframe[title="本体中心 · MetaOntoOS"]').waitFor();
    await page.getByRole('button', { name: '返回对象建模', exact: true }).click();
    await page.getByTestId('ontology-frontend').waitFor();
    await page.getByTestId('metaontoos-center-DATA').click(); await page.locator('iframe[title="数据中心 · MetaOntoOS"]').waitFor();
    await page.getByTestId('metaontoos-center-ONTO').click(); await page.getByTestId('ontology-frontend').waitFor();
  });
  await check('损坏保存明确错误，重试读取不覆盖保存内容', async () => {
    await page.evaluate(() => localStorage.setItem('metaontoos-ontology-frontend-v1', '{corrupt'));
    await page.getByRole('button', { name: '刷新目录', exact: true }).click();
    await page.getByRole('alert').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('metaontoos-ontology-frontend-v1')), '{corrupt');
  });
  await context.close();
  const importContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await importContext.addInitScript(model => { if (!localStorage.getItem('metaontoos-ontology-frontend-v1')) localStorage.setItem('metaontoos-ontology-workbench-v2', JSON.stringify(model)); }, (() => { const model = createOntologySeed(); model.working.objects[0].name = '原型保存对象'; return model; })());
  await open(importContext);
  await check('首次显式导入完整原型，保存后禁用再次覆盖', async () => {
    const before = await page.evaluate(() => localStorage.getItem('metaontoos-ontology-workbench-v2'));
    await page.getByRole('button', { name: '导入原型工作副本', exact: true }).click();
    await page.getByRole('heading', { name: '原型保存对象', exact: true }).waitFor();
    const values = await page.evaluate(key => ({ legacy: localStorage.getItem('metaontoos-ontology-workbench-v2'), model: JSON.parse(localStorage.getItem(key)).model }), ONTOLOGY_STORAGE_KEY);
    assert.equal(values.legacy, before); assert.deepEqual(values.model, JSON.parse(before));
    assert.equal(await page.getByRole('button', { name: '导入原型工作副本', exact: true }).isEnabled(), false);
  });
  await importContext.close();
  const emptyContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const empty = createOntologySeed(); for (const key of Object.keys(empty.working)) if (Array.isArray(empty.working[key])) empty.working[key] = []; empty.releases = []; empty.exceptions = []; empty.candidates = [];
  await emptyContext.addInitScript(model => localStorage.setItem('metaontoos-ontology-frontend-v1', JSON.stringify({ schemaVersion: 1, revision: 0, updatedAt: '2026-10-15T00:00:00.000Z', source: 'local', model })), empty);
  await open(emptyContext);
  await check('有效空模型显示创建入口，首页显示零', async () => {
    await page.getByRole('heading', { name: '创建第一个业务对象', exact: true }).waitFor();
    await page.getByTestId('metaontoos-home').click();
    await page.frameLocator('[data-testid="platform-home-orbit"]').locator('#stat-objects').waitFor();
    assert.equal((await page.frameLocator('[data-testid="platform-home-orbit"]').locator('#stat-objects').textContent()).trim(), '0');
  });
  await emptyContext.close();
  const parallelContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const firstPage = await open(parallelContext), secondPage = await open(parallelContext);
  await check('两个真实页面同时保存时仅一个成功，另一页面保留输入并提示修订冲突', async () => {
    for (const [target, description] of [[firstPage, '页面A未丢失'], [secondPage, '页面B未丢失']]) {
      await target.getByRole('button', { name: '编辑对象', exact: true }).click();
      await target.getByLabel('业务说明', { exact: true }).fill(description);
    }
    await Promise.all([firstPage.getByRole('button', { name: '保存模拟草稿', exact: true }).click(), secondPage.getByRole('button', { name: '保存模拟草稿', exact: true }).click()]);
    await Promise.any([firstPage.getByRole('alert').waitFor(), secondPage.getByRole('alert').waitFor()]);
    const alerts = await Promise.all([firstPage.getByRole('alert').count(), secondPage.getByRole('alert').count()]); assert.equal(alerts[0] + alerts[1], 1);
    const loser = alerts[0] ? firstPage : secondPage;
    assert.match(await loser.getByRole('alert').innerText(), /修订冲突/); assert.match(await loser.getByLabel('业务说明', { exact: true }).inputValue(), /页面[AB]未丢失/);
    const snapshot = await firstPage.evaluate(key => JSON.parse(localStorage.getItem(key)), ONTOLOGY_STORAGE_KEY); assert.equal(snapshot.revision, 1);
    const winner = alerts[0] ? secondPage : firstPage;
    await winner.getByRole('tab', { name: /属性/ }).click();
    await winner.getByRole('button', { name: '新增属性', exact: true }).click();
    await winner.getByLabel('属性名称', { exact: true }).fill('并行页面新增属性');
    await winner.getByLabel('属性编码', { exact: true }).fill('parallel_added');
    await winner.getByRole('button', { name: '保存模拟草稿', exact: true }).click();
    await winner.getByRole('row').filter({ hasText: 'parallel_added' }).waitFor();
    await loser.getByRole('button', { name: '核对最新修订', exact: true }).click();
    const review = loser.getByRole('dialog', { name: '核对最新修订', exact: true });
    await review.waitFor(); await review.getByText('双方均有修改', { exact: true }).waitFor();
    await review.getByRole('button', { name: '采用最新修订继续编辑', exact: true }).click();
    await loser.getByRole('button', { name: '保存模拟草稿', exact: true }).click();
    await loser.getByRole('dialog', { name: '编辑对象', exact: true }).waitFor({ state: 'hidden' });
    const recovered = await loser.evaluate(key => JSON.parse(localStorage.getItem(key)), ONTOLOGY_STORAGE_KEY);
    assert.equal(recovered.revision, 3); assert.ok(recovered.model.working.objects[0].properties.some(item => item.key === 'parallel_added'), '冲突恢复不得丢失其他页面新增属性');
  });
  await parallelContext.close();
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.settingsWrites, []);
  assert.equal(report.servedClientMatches, true, '实际送达客户端须匹配本轮构建');
} finally {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
