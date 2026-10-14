/* Run with: node docs/prototypes/tests/browser-check.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

const prototypeRoot = path.resolve(__dirname, '..');
const outputRoot = path.join(prototypeRoot, 'verification');
const storageKey = 'metaontoos-prototype-onto01-v1';
const report = { label: 'MetaOntoOS ONTO-01 示例前端原型验收', generatedAt: new Date().toISOString(), checks: [], consoleErrors: [], pageErrors: [], externalRequests: [] };
const desktop = { width: 1440, height: 1000 };
const mobile = { width: 390, height: 844 };
const checkFilter = process.env.PROTOTYPE_TEST_FILTER ? new RegExp(process.env.PROTOTYPE_TEST_FILTER) : null;
let browser;
let server;
let origin;

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

async function startServer() {
  server = http.createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
    const file = path.resolve(prototypeRoot, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (file !== prototypeRoot && !file.startsWith(prototypeRoot + path.sep)) { response.writeHead(403); response.end(); return; }
    try {
      const contents = await fs.readFile(file);
      response.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      response.end(contents);
    } catch (_) { response.writeHead(404); response.end('Not found'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
}

async function check(name, work, viewport = desktop) {
  if (checkFilter && !checkFilter.test(name)) return;
  const started = Date.now();
  const context = await browser.newContext({ viewport, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('console', event => { if (event.type() === 'error') report.consoleErrors.push({ check: name, message: event.text() }); });
  page.on('pageerror', error => report.pageErrors.push({ check: name, message: error.message }));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin) {
      report.externalRequests.push({ check: name, url });
      return route.abort();
    }
    return route.continue();
  });
  try {
    await page.goto(origin + '/semantic-library-v0.1.html', { waitUntil: 'networkidle' });
    await page.locator('#semantic-search').waitFor();
    await work(page);
    report.checks.push({ name, status: 'passed', durationMs: Date.now() - started });
    process.stdout.write(`PASS ${name}\n`);
  } catch (error) {
    report.checks.push({ name, status: 'failed', durationMs: Date.now() - started, error: error.message });
    const filename = 'failure-' + report.checks.length + '.png';
    await page.screenshot({ path: path.join(outputRoot, filename), fullPage: true }).catch(() => {});
    process.stdout.write(`FAIL ${name}: ${error.message}\n`);
  } finally { await context.close(); }
}

const form = (page, name) => page.locator(`#semantic-form [name="${name}"]`);
const action = (page, name) => page.locator(`#drawer [data-action="${name}"]`);
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null') || window.SemanticState.createDemo(), storageKey);
const item = (store, id) => store.items.find(entry => entry.id === id);
const text = async locator => (await locator.innerText()).trim();

async function open(page, id) {
  await page.locator(`[data-testid="semantic-row-${id}"] [data-action="detail"]`).first().click();
  await page.locator('#drawer').waitFor({ state: 'visible' });
}
async function edit(page, id) { await open(page, id); await page.locator('#edit-draft').click(); await page.locator('#semantic-form').waitFor(); }
async function tab(page, tabName) { await page.locator(`#drawer [data-action="editor-tab"][data-tab="${tabName}"]`).click(); }
async function detailTab(page, tabName) { await page.locator(`#drawer [data-action="detail-tab"][data-tab="${tabName}"]`).click(); }
async function save(page) { await page.locator('#save-draft').click(); await page.locator('#edit-draft').waitFor(); }
async function close(page) { await page.locator('#drawer-close').click(); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' }); }
async function reviewPanel(page) { const details = page.locator('#review-panel'); if (!await details.getAttribute('open').then(value => value !== null)) await details.locator('summary').click(); }
async function role(page, value) { await reviewPanel(page); await page.locator('#demo-role').selectOption(value); }
async function scenario(page, value) { await reviewPanel(page); await page.locator('#demo-scenario').selectOption(value); }
async function release(page) { await action(page, 'release').click(); await page.locator('#review-definition').waitFor(); }
async function noOverflow(page) {
  const metrics = await page.evaluate(() => ({
    width: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    absoluteOutside: [...document.querySelectorAll('body *')].filter(node => getComputedStyle(node).position === 'absolute' && node.getBoundingClientRect().right > window.innerWidth + 1).map(node => ({ tag: node.tagName, class: node.className, right: Math.round(node.getBoundingClientRect().right), text: node.textContent.slice(0, 40) })),
    outside: [...document.querySelectorAll('body *')].filter(node => {
      const bounds = node.getBoundingClientRect();
      if (bounds.right <= window.innerWidth + 1) return false;
      for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (/auto|scroll|hidden|clip/.test(getComputedStyle(parent).overflowX) && bounds.right > parent.getBoundingClientRect().right + 1) return false;
      }
      return true;
    }).slice(0, 12).map(node => ({
      tag: node.tagName, id: node.id, class: node.className, right: Math.round(node.getBoundingClientRect().right), width: Math.round(node.getBoundingClientRect().width), overflow: getComputedStyle(node).overflowX, text: node.textContent.slice(0, 70)
    }))
  }));
  assert.ok(metrics.documentWidth <= metrics.width + 1, 'The viewport has horizontal page overflow: ' + JSON.stringify(metrics));
}

async function main() {
  await fs.mkdir(outputRoot, { recursive: true });
  await startServer();
  browser = await chromium.launch({ headless: true });

  await check('five centers and all 47 module routes are navigable', async page => {
    assert.equal(await page.locator('#center-nav [data-center]').count(), 5);
    let moduleCount = 0;
    for (const center of ['ONTO', 'DATA', 'AI', 'APP', 'SHARED']) {
      await page.locator(`#center-nav [data-center="${center}"]`).click();
      const modules = await page.locator('#module-nav [data-module]').evaluateAll(nodes => nodes.map(node => node.dataset.module));
      moduleCount += modules.length;
      for (const module of modules) {
        await page.locator(`#module-nav [data-module="${module}"]`).click();
        assert.equal(await page.locator('#module-nav [aria-current="page"]').getAttribute('data-module'), module);
        assert.ok((await text(page.locator('#main-content h1'))).length > 0);
        if (module !== 'ONTO-01') assert.match(await text(page.locator('#main-content')), /原型未开始/);
      }
    }
    assert.equal(moduleCount, 47);
    await page.locator('.brand').click();
    assert.equal(await text(page.locator('#main-content h1')), '语义库');
  });

  await check('synonym search, missing results and category/status filters', async page => {
    await page.locator('#semantic-search').fill('合作方');
    assert.ok(await page.locator('[data-testid="semantic-row-partner"]').isVisible());
    await page.locator('#semantic-search').fill('不存在的示例名称');
    assert.match(await text(page.locator('#page-data')), /没有找到匹配的语义/);
    await page.locator('[data-action="clear"]').click();
    await page.locator('#kind-filter').selectOption('unit');
    assert.equal(await page.locator('.data-table tbody tr').count(), 1);
    assert.ok(await page.locator('[data-testid="semantic-row-quantity-unit"]').isVisible());
    await page.locator('#kind-filter').selectOption('');
    await page.locator('#status-filter').selectOption('pending');
    assert.equal(await page.locator('.data-table tbody tr').count(), 1);
    assert.ok(await page.locator('[data-testid="semantic-row-candidate"]').isVisible());
  });

  await check('draft refresh persistence and independent publication preserve other entries and history', async page => {
    const before = await stored(page);
    await edit(page, 'partner');
    await form(page, 'definition').fill('浏览器验收：跨来源业务伙伴的统一概念。');
    await form(page, 'synonyms').fill('合作方、往来单位、验收同义词');
    await form(page, 'changeNote').fill('模拟独立发布验收。');
    await tab(page, 'source');
    await form(page, 'scope').fill('浏览器验收示例领域');
    await form(page, 'sourceTitle').fill('浏览器验收示例依据');
    await form(page, 'sourceVersion').fill('v2');
    await tab(page, 'definition');
    assert.equal(await form(page, 'definition').inputValue(), '浏览器验收：跨来源业务伙伴的统一概念。');
    await save(page);
    assert.match(await text(page.locator('#drawer-body')), /与企业存在明确业务往来/);
    assert.doesNotMatch(await text(page.locator('#drawer-body')), /浏览器验收：跨来源业务伙伴/);
    await action(page, 'view-version').click();
    assert.match(await text(page.locator('#drawer-body')), /浏览器验收：跨来源业务伙伴/);
    await close(page);
    await page.reload({ waitUntil: 'networkidle' });
    let saved = await stored(page);
    assert.equal(item(saved, 'partner').draft.source.title, '浏览器验收示例依据');
    assert.deepEqual(item(saved, 'partner').versions, item(before, 'partner').versions);
    await open(page, 'partner');
    await release(page);
    assert.equal(await page.locator('#publish-definition').isDisabled(), true);
    await page.locator('#review-definition').click();
    assert.equal(await page.locator('#publish-definition').isEnabled(), true);
    await page.locator('#publish-definition').click();
    await page.locator('#confirm-dialog [data-choice="continue"]').click();
    await page.locator('#compare-before').waitFor();
    saved = await stored(page);
    assert.equal(item(saved, 'partner').draft, null);
    assert.equal(item(saved, 'partner').versions.length, 2);
    assert.equal(item(saved, 'partner').versions[1].version, '1.1');
    assert.deepEqual(item(saved, 'partner').versions[0], item(before, 'partner').versions[0]);
    assert.deepEqual(saved.items.filter(entry => entry.id !== 'partner'), before.items.filter(entry => entry.id !== 'partner'));
    assert.match(await text(page.locator('#version-diff')), /浏览器验收：跨来源业务伙伴/);
    await page.locator('#compare-before').selectOption('1.0');
    await page.locator('#compare-after').selectOption('1.0');
    assert.match(await text(page.locator('#version-diff')), /定义内容一致/);
  });

  await check('all six semantic types support editing and specialized previews', async page => {
    for (const [id, kind] of [['partner', 'concept'], ['entity-key', 'term'], ['quantity-unit', 'unit'], ['status', 'enum'], ['natural-month', 'time'], ['active-count', 'metric']]) {
      await edit(page, id);
      await form(page, 'description').fill(`浏览器验收：${kind} 类别修改。`);
      if (kind === 'unit') { await form(page, 'setting.symbol').fill('个'); await form(page, 'setting.meaning').fill('可独立识别的示例单元。'); }
      if (kind === 'enum') {
        await action(page, 'enum-add').click();
        await form(page, 'enum.2.value').fill('pending'); await form(page, 'enum.2.label').fill('待确认');
        await page.locator('#drawer [data-action="enum-up"][data-index="2"]').click();
        assert.equal(await form(page, 'enum.1.value').inputValue(), 'pending');
        await page.locator('#drawer [data-action="enum-down"][data-index="1"]').click();
        assert.equal(await form(page, 'enum.2.value').inputValue(), 'pending');
      }
      if (kind === 'time') await form(page, 'setting.end').fill('2026-11-30');
      if (kind === 'metric') await form(page, 'setting.include').fill('浏览器验收：纳入有效示例对象');
      if (!['concept', 'term'].includes(kind)) {
        await action(page, 'editor-preview').click();
        assert.equal(await page.locator('#editor-preview .alert.error').count(), 0);
        assert.ok((await text(page.locator('#editor-preview'))).length > 0);
        if (kind === 'metric') assert.match(await text(page.locator('#editor-preview')), /固定示例计算/);
      }
      await save(page); await close(page);
      const saved = item(await stored(page), id);
      assert.equal(saved.draft.description, `浏览器验收：${kind} 类别修改。`);
      assert.equal(saved.draft.kind, kind);
    }
  });

  await check('new semantic draft gathers fields across all editor tabs', async page => {
    await page.locator('#new-semantic').click();
    await form(page, 'name').fill('验收示例概念'); await form(page, 'key').fill('acceptance_concept');
    await form(page, 'definition').fill('仅用于浏览器模拟验收。'); await form(page, 'synonyms').fill('示例概念');
    await form(page, 'changeNote').fill('首次建立示例定义。');
    await tab(page, 'source'); await form(page, 'scope').fill('验收演示范围');
    await form(page, 'sourceTitle').fill('虚构验收资料'); await form(page, 'sourceVersion').fill('v1');
    await form(page, 'sourceExcerpt').fill('虚构资料引用片段。');
    await tab(page, 'mappings'); await action(page, 'mapping-add').click();
    await form(page, 'map.0.sourceName').fill('虚构系统'); await form(page, 'map.0.sourceTerm').fill('示例对象');
    await form(page, 'map.0.status').selectOption('confirmed');
    await save(page);
    const created = (await stored(page)).items.find(entry => entry.draft?.key === 'acceptance_concept');
    assert.ok(created); assert.equal(created.versions.length, 0); assert.equal(created.draft.scope, '验收演示范围');
    assert.equal(created.draft.source.excerpt, '虚构资料引用片段。'); assert.equal(created.draft.mappings[0].sourceTerm, '示例对象');
  });

  await check('missing definition, duplicate key and duplicate synonym show actionable errors', async page => {
    await edit(page, 'partner');
    await form(page, 'definition').fill(''); await page.locator('#save-draft').click();
    assert.match(await text(page.locator('#form-errors')), /概念定义/);
    await form(page, 'definition').fill('验收定义'); await form(page, 'key').fill('business_status');
    await page.locator('#save-draft').click(); assert.match(await text(page.locator('#form-errors')), /已被其他条目使用/);
    await form(page, 'key').fill('business_partner'); await form(page, 'synonyms').fill('重复、重复');
    await page.locator('#save-draft').click(); assert.match(await text(page.locator('#form-errors')), /同义词重复/);
    assert.equal(item(await stored(page), 'partner').draft, null);
  });

  for (const [id, name, mutate, expected] of [
    ['quantity-unit', 'unit symbol', async page => form(page, 'setting.symbol').fill(''), /单位符号/],
    ['status', 'duplicate enum values', async page => form(page, 'enum.1.value').fill('active'), /枚举示例值重复/],
    ['natural-month', 'invalid time boundary', async page => form(page, 'setting.end').fill('2026-09-30'), /结束日期不能早于/],
    ['active-count', 'incomplete metric population', async page => form(page, 'setting.include').fill(''), /纳入条件/]
  ]) {
    await check(`specialized validation blocks ${name}`, async page => {
      await edit(page, id); await mutate(page); await action(page, 'editor-preview').click();
      assert.match(await text(page.locator('#editor-preview')), expected);
      await page.locator('#save-draft').click(); assert.match(await text(page.locator('#form-errors')), expected);
    });
  }

  await check('three mapping source types support maintenance, add/remove and unresolved blocking', async page => {
    await edit(page, 'partner'); await tab(page, 'mappings');
    assert.equal(await form(page, 'map.0.sourceType').inputValue(), 'system');
    assert.equal(await form(page, 'map.1.sourceType').inputValue(), 'ontology');
    assert.equal(await form(page, 'map.2.sourceType').inputValue(), 'knowledge');
    for (let index = 0; index < 3; index++) await form(page, `map.${index}.note`).fill(`验收来源类型 ${index} 的对应说明。`);
    await action(page, 'mapping-add').click(); await form(page, 'map.3.sourceName').fill('待核对示例系统');
    await form(page, 'map.3.sourceTerm').fill('待澄清词汇');
    await page.locator('#drawer [data-action="mapping-remove"][data-index="3"]').click();
    await page.locator('#confirm-dialog [data-choice="continue"]').click();
    assert.equal(await form(page, 'map.3.sourceName').count(), 0);
    await form(page, 'map.2.status').selectOption('pending');
    await save(page); await release(page); await page.locator('#review-definition').click();
    assert.equal(await page.locator('#publish-definition').isDisabled(), true);
    assert.match(await text(page.locator('#drawer-body')), /仍待核对/);
    const saved = item(await stored(page), 'partner');
    assert.equal(saved.draft.mappings.length, 3);
    assert.equal(saved.draft.mappings[0].note, '验收来源类型 0 的对应说明。');
    assert.equal(saved.versions[0].snapshot.mappings[2].status, 'confirmed');
  });

  await check('unavailable mapping source blocks publication', async page => {
    await edit(page, 'partner'); await tab(page, 'mappings');
    await form(page, 'map.0.available').selectOption('false'); await save(page); await release(page);
    await page.locator('#review-definition').click();
    assert.match(await text(page.locator('#drawer-body')), /映射来源.*不可用/);
    assert.equal(await page.locator('#publish-definition').isDisabled(), true);
  });

  await check('source unavailable state is visible and blocks publication', async page => {
    await edit(page, 'partner'); await tab(page, 'source');
    await form(page, 'sourceAvailable').selectOption('false'); await form(page, 'sourceLocation').fill('验收第 3 节');
    await form(page, 'sourceExcerpt').fill('验收引用正文。'); await save(page);
    await action(page, 'view-version').click(); await detailTab(page, 'source');
    assert.match(await text(page.locator('#drawer-body')), /来源不可用/);
    assert.match(await text(page.locator('#drawer-body')), /验收第 3 节/);
    await release(page); await page.locator('#review-definition').click();
    assert.equal(await page.locator('#publish-definition').isDisabled(), true);
    assert.match(await text(page.locator('#drawer-body')), /依据来源不可用/);
  });

  await check('empty, load error with retry, and denied viewing states recover', async page => {
    await scenario(page, 'empty'); assert.match(await text(page.locator('#page-data')), /语义库还没有内容/);
    await page.locator('#page-data [data-action="retry"]').click(); assert.equal(await page.locator('.data-table tbody tr').count(), 7);
    await scenario(page, 'error'); assert.match(await text(page.locator('#page-data')), /模拟加载失败/);
    await page.locator('#page-data [data-action="retry"]').click(); assert.equal(await page.locator('.data-table tbody tr').count(), 7);
    await scenario(page, 'denied'); assert.match(await text(page.locator('#page-data')), /模拟无查看权限/);
    await scenario(page, 'normal'); assert.equal(await page.locator('.data-table tbody tr').count(), 7);
  });

  await check('viewer is read only and no-publish identity can review without publishing', async page => {
    await role(page, 'viewer'); assert.equal(await page.locator('#new-semantic').isDisabled(), true);
    await open(page, 'partner'); assert.equal(await page.locator('#edit-draft').isDisabled(), true); await close(page);
    await role(page, 'no-publish'); await edit(page, 'partner'); await form(page, 'description').fill('无发布权限的模拟编辑。');
    await save(page); await release(page); await page.locator('#review-definition').click();
    assert.equal(await page.locator('#publish-definition').isDisabled(), true);
    assert.match(await text(page.locator('#drawer-body')), /没有发布权限/);
    assert.ok(item(await stored(page), 'partner').review.checked);
    assert.equal(item(await stored(page), 'partner').versions.length, 1);
  });

  await check('simulated save failure does not write draft or change published version', async page => {
    await reviewPanel(page); await page.locator('#save-failure').check();
    const before = await stored(page); await edit(page, 'partner');
    await form(page, 'description').fill('这次模拟保存应该失败。'); await page.locator('#save-draft').click();
    assert.match(await text(page.locator('#form-errors')), /模拟保存失败/);
    assert.deepEqual(await stored(page), before);
  });

  await check('unsaved exit supports continue, discard and save-and-leave', async page => {
    await edit(page, 'partner'); await form(page, 'description').fill('不应保存的修改。');
    await page.locator('#drawer-close').click(); await page.locator('#confirm-dialog [data-choice="cancel"]').click();
    assert.equal(await form(page, 'description').inputValue(), '不应保存的修改。');
    await page.locator('#drawer-close').click(); await page.locator('#confirm-dialog [data-choice="discard"]').click();
    await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    assert.equal(item(await stored(page), 'partner').draft, null);
    await edit(page, 'partner'); await form(page, 'description').fill('保存并离开后的示例修改。');
    await page.locator('#drawer-close').click(); await page.locator('#confirm-dialog [data-choice="save"]').click();
    await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    assert.equal(item(await stored(page), 'partner').draft.description, '保存并离开后的示例修改。');
  });

  await check('discarded editor can navigate centers and reopen entries without stale form', async page => {
    await edit(page, 'partner'); await form(page, 'description').fill('即将放弃的示例修改。');
    await page.locator('#drawer-close').click(); await page.locator('#confirm-dialog [data-choice="discard"]').click();
    await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    await page.locator('#center-nav [data-center="DATA"]').click();
    assert.equal(await page.locator('#center-nav [aria-current="page"]').getAttribute('data-center'), 'DATA');
    assert.equal(await page.locator('#confirm-dialog').isVisible(), false);
    await page.locator('.brand').click(); await open(page, 'partner');
    assert.match(await text(page.locator('#drawer-body')), /规范定义/);
  });

  await check('preview follows selected published draft and historical snapshots', async page => {
    await edit(page, 'natural-month'); await form(page, 'setting.end').fill('2026-11-30'); await save(page);
    await action(page, 'preview').click();
    assert.match(await text(page.locator('#drawer-body')), /2026-10-31/);
    assert.doesNotMatch(await text(page.locator('#drawer-body')), /2026-11-30/);
    await action(page, 'detail').click(); await action(page, 'view-version').click(); await action(page, 'preview').click();
    assert.match(await text(page.locator('#drawer-body')), /2026-11-30/);
    await close(page); await open(page, 'natural-month'); await release(page); await page.locator('#review-definition').click();
    await page.locator('#publish-definition').click(); await page.locator('#confirm-dialog [data-choice="continue"]').click();
    await page.locator('#drawer [data-action="view-version"][data-version="1.0"]').click(); await action(page, 'preview').click();
    assert.match(await text(page.locator('#drawer-body')), /2026-10-31/);
    assert.doesNotMatch(await text(page.locator('#drawer-body')), /2026-11-30/);
  });

  await check('version comparison includes semantic key kind and examples', async page => {
    await edit(page, 'partner'); await form(page, 'key').fill('business_partner_revised');
    await form(page, 'kind').selectOption('term'); await form(page, 'examples').fill('浏览器验收的新正反示例。');
    await save(page); await detailTab(page, 'versions');
    const diff = await text(page.locator('#version-diff'));
    assert.match(diff, /business_partner_revised/); assert.match(diff, /浏览器验收的新正反示例/); assert.match(diff, /term|术语/);
  });

  await check('local storage write failure remains visible after save', async page => {
    await page.evaluate(() => { Storage.prototype.setItem = function () { throw new DOMException('Simulated local storage unavailable', 'QuotaExceededError'); }; });
    await edit(page, 'partner'); await form(page, 'description').fill('本地写入不可用的模拟修改。'); await save(page);
    assert.match(await text(page.locator('#toast')), /本地保存不可用/);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKey), null);
  });

  await check('desktop layout, dialog keyboard focus and screenshot', async page => {
    await noOverflow(page);
    await page.screenshot({ path: path.join(outputRoot, 'desktop.png'), fullPage: true });
    await open(page, 'partner'); await noOverflow(page);
    await page.locator('#drawer-footer button').last().focus(); await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'drawer-close');
    await page.keyboard.press('Escape'); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('[data-testid="semantic-row-partner"] [data-action="detail"]').first().evaluate(node => node === document.activeElement), true);
  });

  await check('mobile layout and drawer have no horizontal page overflow', async page => {
    await noOverflow(page);
    await page.screenshot({ path: path.join(outputRoot, 'mobile.png'), fullPage: true });
    await open(page, 'partner'); await noOverflow(page);
    await page.locator('#edit-draft').click(); await noOverflow(page);
    await tab(page, 'mappings'); await noOverflow(page);
  }, mobile);

  report.passed = report.checks.filter(check => check.status === 'passed').length;
  report.failed = report.checks.filter(check => check.status === 'failed').length;
  report.ok = report.failed === 0 && report.consoleErrors.length === 0 && report.pageErrors.length === 0 && report.externalRequests.length === 0;
}

main().catch(error => { report.fatalError = error.message; report.ok = false; process.stdout.write(`FATAL ${error.message}\n`); }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await fs.mkdir(outputRoot, { recursive: true });
  await fs.writeFile(path.join(outputRoot, 'browser-report.json'), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ ok: report.ok, passed: report.passed, failed: report.failed, consoleErrors: report.consoleErrors.length, pageErrors: report.pageErrors.length, externalRequests: report.externalRequests.length }) + '\n');
  process.exitCode = report.ok ? 0 : 1;
});
