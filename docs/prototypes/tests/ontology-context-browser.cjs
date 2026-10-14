/* Run with: node docs/prototypes/tests/ontology-context-browser.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(root, process.env.CONTEXT_OUTPUT_DIR || 'verification/context-hierarchy');
const storageKey = 'metaontoos-ontology-workbench-v2';
const desktop = { width: 1536, height: 1080 }, mobile = { width: 390, height: 844 };
const filter = process.env.CONTEXT_TEST_FILTER ? new RegExp(process.env.CONTEXT_TEST_FILTER) : null;
const sourceFiles = ['index.html', 'assets/module-catalog.js', 'assets/semantic-state.js', 'assets/application-state.js', 'assets/application-flow-reference.js', 'assets/ontology-state.js', 'assets/ontology-forms.js', 'assets/ontology-inspection.js', 'assets/ontology-workbench.js', 'assets/prototype.css', 'assets/ontology-workbench.css', 'assets/dsh-embed.js', 'assets/dsh-embed.css', 'assets/ontology-object-drafts.js', 'assets/ontology-object-creation.js', 'assets/ontology-object-creation.css', 'assets/ontology-entity-list.js', 'assets/ontology-entity-list.css', 'tests/ontology-context-browser.cjs'];
const historicalFiles = ['report.json', 'desktop.png', 'graph.png', 'mobile.png', 'action-contract.png', 'migration.png', 'round-34/report.json', 'round-34/desktop.png', 'round-34/graph.png', 'round-34/mobile.png'].map(file => 'verification/workbench/' + file);
const report = { label: '本体父子组织、关系上下游与实体数据计数验收', generatedAt: new Date().toISOString(), checks: [], consoleErrors: [], pageErrors: [], resourceErrors: [], externalRequests: [], limitations: ['父子层级表达对象组织，本轮不包含属性或动作继承。', '实体数据计数使用已发布模型绑定的固定模拟来源，并依据统一记录标识去重；没有访问真实企业系统。', '零记录、缺失统一标识、无发布模型、无绑定及发布绑定范围采用隔离的固定模拟存储场景，之后通过实际页面读取、核对及发布验证。', '模拟来源可用性持久化检查为保存定义后刷新，没有要求纯切换来源情境立即持久化。'] };
let server, browser, origin;
async function fingerprints() { return Object.fromEntries(await Promise.all(sourceFiles.map(async file => [file, createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex')]))); }
async function historicalFingerprints() { return Object.fromEntries(await Promise.all(historicalFiles.map(async file => [file, createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex')]))); }

async function start() {
  await fs.mkdir(output, { recursive: true });
  server = http.createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try {
      const contents = await fs.readFile(file), types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(contents);
    } catch (_) { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port; browser = await chromium.launch({ headless: true });
}
async function check(name, work, viewport = desktop) {
  if (filter && !filter.test(name)) return;
  const started = Date.now(), context = await browser.newContext({ viewport, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  page.on('console', event => { if (event.type() === 'error') report.consoleErrors.push({ check: name, message: event.text(), location: event.location().url }); });
  page.on('pageerror', error => report.pageErrors.push({ check: name, message: error.message }));
  page.on('response', response => { if (response.status() >= 400) report.resourceErrors.push({ check: name, status: response.status(), path: new URL(response.url()).pathname }); });
  await page.route('**/*', route => {
    const url = route.request().url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin) { report.externalRequests.push({ check: name, url }); return route.abort(); }
    return route.continue();
  });
  try {
    await page.goto(origin + '/index.html', { waitUntil: 'networkidle' }); await page.locator('#object-search').waitFor();
    await work(page); report.checks.push({ name, status: 'passed', durationMs: Date.now() - started }); process.stdout.write('PASS ' + name + '\n');
  } catch (error) {
    report.checks.push({ name, status: 'failed', durationMs: Date.now() - started, error: error.message });
    await page.screenshot({ path: path.join(output, 'failure-' + report.checks.length + '.png'), fullPage: true, animations: 'disabled' }).catch(() => {});
    process.stdout.write('FAIL ' + name + ': ' + error.message + '\n');
  } finally { await context.close(); }
}
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null') || window.OntologyState.createDemo(), storageKey);
const field = (page, name) => page.locator(`:is(#definition-form,#object-creation-form) [name="${name}"]`);
const content = locator => locator.textContent();
const action = (page, name, scope = '#main-content') => page.locator(`${scope} [data-action="${name}"]`);
const obj = (state, id = 'partner') => state.working.objects.find(item => item.id === id);
const collectionTabs = { objects: 'overview', properties: 'properties', relations: 'relations', actions: 'actions', flows: 'actions', bindings: 'bindings', rules: 'rules', identityRules: 'rules', valueRules: 'rules', semantics: 'semantics' };
async function tab(page, name) { await page.locator(`.object-tabs [data-tab="${name}"]`).click(); if(name==='data')await page.locator('#main-content [data-action="entity-view"][data-view="detail"]').click(); }
async function select(page, id) { await page.locator(`#object-list .object-item[data-id="${id}"]`).click(); }
async function edit(page, collection, id) {
  await tab(page, collectionTabs[collection]);
  await page.locator(`#main-content [data-action="edit"][data-collection="${collection}"][data-id="${id}"]`).first().click();
  await page.locator('#definition-form').waitFor();
}
async function create(page, collection) {
  await tab(page, collectionTabs[collection]);
  await page.locator(`#main-content [data-action="edit"][data-collection="${collection}"]:not([data-id])`).first().click();
  await page.locator(collection === 'objects' ? '#object-creation-form' : '#definition-form').waitFor();
}
async function named(page, name, key) { await field(page, 'name').fill(name); await field(page, 'key').fill(key); }
async function child(page, parentId, name, key) {
  await select(page, parentId); await action(page, 'create-child').click();
  await named(page, name, key); await page.locator('.creation-footer [data-step="2"]').click();
  assert.equal(await field(page, 'parentId').inputValue(), parentId);
  await save(page);
  const added = (await stored(page)).working.objects.find(item => item.key === key); assert.ok(added); return added;
}
async function count(page, value, status) {
  assert.equal((await content(page.locator('[data-testid="entity-count"]'))).trim(), String(value));
  assert.equal(await page.locator('.entity-count-strip').getAttribute('data-status'), status);
}
// These isolated fixtures exercise result states; the prototype has no enterprise connector.
async function fixture(page, kind) {
  await page.evaluate(({ key, kind }) => {
    const demo = window.OntologyState.createDemo();
    if (kind === 'zero') for (const source of demo.sources) source.entities.find(entity => entity.id === 'partner').records = [];
    if (kind === 'missing-id') for (const source of demo.sources) source.entities.find(entity => entity.id === 'partner').records = [{ name: '缺少统一标识的非空来源记录', quantity: 7 }];
    if (kind === 'partial-id') demo.sources.find(source => source.id === 'source-a').entities.find(entity => entity.id === 'partner').records = [{ name: '部分来源记录缺少统一标识', quantity: 7 }];
    if (kind === 'not-published') demo.releases = [];
    if (kind === 'no-bindings') demo.releases.at(-1).snapshot.bindings = demo.releases.at(-1).snapshot.bindings.filter(binding => binding.objectId !== 'partner');
    if (kind === 'published-scope') {
      const source = demo.sources.find(source => source.id === 'source-b');
      source.entities.find(entity => entity.id === 'partner').records.push({ id: 'partner-002', name: '新增固定来源示例', status: 'active', quantity: 2 });
      demo.releases.at(-1).snapshot.bindings = demo.releases.at(-1).snapshot.bindings.filter(binding => binding.objectId !== 'partner' || binding.sourceId === 'source-a');
    }
    localStorage.setItem(key, JSON.stringify(demo));
  }, { key: storageKey, kind });
  await page.reload({ waitUntil: 'networkidle' });
}
async function save(page) {
  if (await page.locator('#object-creation-backdrop').isVisible()) {
    for (let n = Number(await page.locator('.creation-step[aria-current=step]').getAttribute('data-step')); n < 4; n++) {
      await page.locator(`.creation-footer [data-create-action=step][data-step="${n + 1}"]`).click();
      assert.equal(await page.locator('.creation-step[aria-current=step]').getAttribute('data-step'), String(n + 1), await content(page.locator('#creation-errors')));
    }
    await page.locator('[data-create-action=complete]').click(); await page.locator('#object-creation-backdrop').waitFor({ state: 'hidden' }); return;
  }
  await page.locator('#save-definition').click();
  if (await page.locator('#definition-form').count()) throw new Error('Definition was not saved: ' + await content(page.locator('#definition-errors')));
  await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
}
async function close(page) { await page.locator('#drawer-close').click(); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' }); }
async function openEntityDrawer(page) {
  await action(page, 'entity-data').click(); await page.locator('#drawer-backdrop').waitFor({ state: 'visible' });
  await page.locator('#drawer').evaluate(async node => { await Promise.all(node.getAnimations().map(animation => animation.finished.catch(() => {}))); });
}
async function confirm(page, choice = 'yes') { await page.locator(`#confirm-dialog [data-choice="${choice}"]`).click(); }
async function panel(page) { const details = page.locator('#review-panel'); if (await details.getAttribute('open') === null) await details.locator('summary').click(); }
async function noOverflow(page) {
  const widths = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, outside: [...document.querySelectorAll('body *')].filter(element => {const style = getComputedStyle(element); return style.position === 'absolute' && element.getBoundingClientRect().right > innerWidth + 1;}).slice(0, 10).map(element => ({ tag: element.tagName, class: String(element.className), right: element.getBoundingClientRect().right })) }));
  assert.ok(widths.document <= widths.viewport + 1, 'Horizontal page overflow: ' + JSON.stringify(widths));
}

async function verifyCases() {
  await check('default organization tree and selected object path expose parent child structure', async page => {
    assert.equal(await page.locator('#object-list').getAttribute('role'), 'tree');
    assert.equal(await page.locator('[data-testid="tree-work-item"]').getAttribute('aria-level'), '1');
    assert.equal(await page.locator('[data-testid="tree-resource"]').getAttribute('aria-level'), '2');
    await select(page, 'resource'); assert.match(await content(page.locator('.object-hierarchy-path')), /业务事项 › 业务资源/);
    assert.equal(await page.locator('[data-testid="tree-resource"]').getAttribute('aria-selected'), 'true');
    assert.equal(obj(await stored(page), 'resource').parentId, 'work-item'); await count(page, 1, 'ready'); await noOverflow(page);
  });
  await check('create child organizes without copying parent properties actions or semantic links', async page => {
    const before = await stored(page), added = await child(page, 'partner', '伙伴子对象示例', 'context_child');
    assert.equal(added.parentId, 'partner'); assert.deepEqual(added.properties, []); assert.deepEqual(added.semanticRefs, []);
    assert.equal((await stored(page)).working.actions.some(item => item.objectId === added.id), false);
    assert.equal(await page.locator(`[data-testid="tree-${added.id}"]`).getAttribute('aria-level'), '2');
    assert.match(await content(page.locator('.object-hierarchy-path')), /业务伙伴 › 伙伴子对象示例/);
    await count(page, '—', 'not-found'); assert.match(await content(page.locator('.context-panel')), /暂无上下游业务关系/);
    assert.equal(await page.locator('.context-panel .lineage-node').count(), 1);
    assert.deepEqual(obj(await stored(page), 'partner'), obj(before, 'partner'));
    assert.deepEqual((await stored(page)).releases, before.releases); assert.deepEqual((await stored(page)).sources, before.sources);
  });
  await check('parent changes rebuild tree and root path while excluding self and descendants', async page => {
    const before = await stored(page); await select(page, 'work-item'); await edit(page, 'objects', 'work-item');
    const choices = await field(page, 'parentId').locator('option').evaluateAll(options => options.map(option => option.value));
    assert.ok(!choices.includes('work-item')); assert.ok(!choices.includes('resource')); assert.ok(choices.includes(''));
    await close(page); await select(page, 'resource'); await edit(page, 'objects', 'resource');
    await field(page, 'parentId').selectOption('partner'); await save(page);
    assert.match(await content(page.locator('.object-hierarchy-path')), /业务伙伴 › 业务资源/);
    assert.equal(obj(await stored(page), 'resource').parentId, 'partner');
    await edit(page, 'objects', 'resource'); await field(page, 'parentId').selectOption(''); await save(page);
    assert.equal(await page.locator('[data-testid="tree-resource"]').getAttribute('aria-level'), '1');
    assert.equal((await content(page.locator('.object-hierarchy-path'))).trim(), '组织路径：业务资源');
    assert.deepEqual(obj(await stored(page), 'resource').properties, obj(before, 'resource').properties);
    assert.deepEqual((await stored(page)).releases, before.releases);
  });
  await check('defensive cyclic parent validation refuses a manipulated parent selection without writing model', async page => {
    const before = await stored(page); await select(page, 'work-item'); await edit(page, 'objects', 'work-item');
    await field(page, 'parentId').evaluate(select => {const option = document.createElement('option'); option.value = 'resource'; option.textContent = '验收：注入后代选择'; select.append(option);});
    await field(page, 'parentId').selectOption('resource'); await page.locator('#save-definition').click();
    assert.match(await content(page.locator('#definition-errors')), /祖先循环/); assert.deepEqual((await stored(page)).working, before.working);
    assert.deepEqual((await stored(page)).releases, before.releases);
  });
  await check('parent deletion blocks child dependency and permits explicit child then parent deletion', async page => {
    await create(page, 'objects'); await named(page, '独立组织父对象', 'context_parent'); await save(page);
    const parent = (await stored(page)).working.objects.find(item => item.key === 'context_parent');
    const added = await child(page, parent.id, '独立组织子对象', 'context_delete_child'); await select(page, parent.id);
    await page.locator(`[data-action="delete"][data-collection="objects"][data-id="${parent.id}"]`).click();
    assert.equal(await page.locator('#confirm-dialog').isVisible(), false); assert.match(await content(page.locator('#drawer-body')), /子对象引用该父对象/);
    assert.match(await content(page.locator('#drawer-body')), /独立组织子对象/); await close(page);
    assert.ok(obj(await stored(page), parent.id)); assert.ok(obj(await stored(page), added.id));
    await select(page, added.id); await page.locator(`[data-action="delete"][data-collection="objects"][data-id="${added.id}"]`).click(); await confirm(page);
    await select(page, parent.id); await page.locator(`[data-action="delete"][data-collection="objects"][data-id="${parent.id}"]`).click(); await confirm(page);
    assert.equal(obj(await stored(page), parent.id), undefined); assert.equal(obj(await stored(page), added.id), undefined);
  });
  await check('collapse search ancestor reveal and lineage selection expand the same object branch', async page => {
    await page.locator('[data-action="toggle-object-branch"][data-id="work-item"]').click();
    assert.equal(await page.locator('[data-testid="tree-resource"]').count(), 0); assert.equal(await page.locator('[data-testid="tree-work-item"]').getAttribute('aria-expanded'), 'false');
    await page.locator('#object-search').fill('业务资源'); assert.equal(await page.locator('[data-testid="tree-work-item"]').count(), 1); assert.equal(await page.locator('[data-testid="tree-resource"]').count(), 1);
    assert.equal(await page.locator('[data-action="toggle-object-branch"][data-id="work-item"]').isDisabled(), true);
    assert.equal(await page.locator('[data-testid="tree-partner"]').count(), 0);
    await page.locator('#object-search').fill(''); assert.equal(await page.locator('[data-testid="tree-resource"]').count(), 0);
    await page.locator('.context-panel [data-action="lineage-select"][data-id="resource"]').click();
    assert.equal(await page.locator('[data-testid="tree-resource"]').getAttribute('aria-selected'), 'true'); assert.equal(await page.locator('[data-testid="tree-work-item"]').getAttribute('aria-expanded'), 'true');
  });
  await check('transitive upstream downstream nodes mouse keyboard and expanded graph update one object context', async page => {
    assert.equal(await page.locator('.context-panel .lineage-node').count(), 3); assert.equal(await page.locator('.context-panel .lineage-edge').count(), 2);
    assert.match(await content(page.locator('.context-panel .lineage-legend')), /上游 0.*下游 2/s);
    assert.equal(await page.locator('.context-panel [data-testid="lineage-edge-work-resource"]').getAttribute('data-from'), 'work-item');
    await page.locator('.context-panel [data-id="resource"][data-action="lineage-select"]').click();
    assert.match(await content(page.locator('.object-heading')), /业务资源/); assert.match(await content(page.locator('.context-panel .lineage-legend')), /上游 2.*下游 0/s);
    await page.locator('.context-panel [data-id="work-item"][data-action="lineage-select"]').focus(); await page.keyboard.press('Enter');
    assert.match(await content(page.locator('.object-heading')), /业务事项/);
    await page.locator('.context-panel [data-id="partner"][data-action="lineage-select"]').focus(); await page.keyboard.press('Space');
    assert.match(await content(page.locator('.object-heading')), /业务伙伴/);
    await action(page, 'lineage-open').click(); assert.equal(await page.locator('#drawer .lineage-edge').count(), 2);
    assert.equal(await page.locator('#drawer .lineage-full svg').getAttribute('role'), 'group'); await noOverflow(page);
    await page.screenshot({ path: path.join(output, 'lineage.png'), fullPage: true, animations: 'disabled' });
    await page.locator('#drawer [data-action="lineage-select"][data-id="resource"]').focus(); await page.keyboard.press('Enter');
    await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' }); assert.match(await content(page.locator('.object-heading')), /业务资源/);
    assert.match(await content(page.locator('.object-hierarchy-path')), /业务事项 › 业务资源/); await count(page, 1, 'ready');
  });
  await check('relation direction endpoint and deletion synchronize lineage independently from organizational parent', async page => {
    const before = await stored(page); await select(page, 'work-item'); await edit(page, 'relations', 'work-resource');
    await field(page, 'direction').selectOption('bidirectional'); await save(page); await select(page, 'resource');
    assert.ok(await page.locator('.context-panel [data-testid="lineage-edge-work-resource"]').getAttribute('marker-start'));
    assert.match(await page.locator('.context-panel [data-testid="lineage-node-work-item"]').getAttribute('class'), /both/);
    await edit(page, 'relations', 'work-resource'); await field(page, 'to').selectOption('partner'); await field(page, 'direction').selectOption('forward'); await save(page);
    assert.equal(await page.locator('.context-panel .lineage-edge').count(), 0); assert.match(await content(page.locator('.context-panel')), /暂无上下游业务关系/);
    assert.match(await content(page.locator('.object-hierarchy-path')), /业务事项 › 业务资源/);
    await select(page, 'work-item'); assert.equal(await page.locator('.context-panel [data-testid="lineage-edge-work-resource"]').getAttribute('data-to'), 'partner');
    const nodeIds = await page.locator('.context-panel .lineage-node').evaluateAll(nodes => nodes.map(node => node.dataset.id));
    assert.equal(nodeIds.length, 2); assert.equal(new Set(nodeIds).size, nodeIds.length); assert.equal(await page.locator('.context-panel .lineage-node.current').count(), 1);
    await tab(page, 'relations'); await page.locator('[data-action="delete"][data-collection="relations"][data-id="work-resource"]').click(); await confirm(page);
    assert.equal(await page.locator('.context-panel [data-testid="lineage-edge-work-resource"]').count(), 0); assert.equal(await page.locator('.context-panel .lineage-edge').count(), 1);
    assert.deepEqual((await stored(page)).releases, before.releases); assert.deepEqual((await stored(page)).sources, before.sources); await count(page, 1, 'ready');
  });
  await check('three source records deduplicate to one entity and parent excludes child totals', async page => {
    await count(page, 1, 'ready'); assert.match(await content(page.locator('.entity-count-strip')), /来源 3\/3 可用/);
    const demo = await stored(page), ids = demo.sources.map(source => source.entities.find(entity => entity.id === 'partner').records[0].id);
    assert.equal(ids.length, 3); assert.equal(new Set(ids).size, 1);
    await select(page, 'work-item'); await count(page, 1, 'ready'); await select(page, 'resource'); await count(page, 1, 'ready');
    await select(page, 'work-item'); await noOverflow(page); await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
  });
  await check('known zero missing published definition and missing binding have different result states', async page => {
    await fixture(page, 'zero'); await count(page, 0, 'ready'); assert.match(await content(page.locator('.entity-count-strip')), /来源 3\/3 可用/);
    await fixture(page, 'not-published'); await count(page, '—', 'not-published'); assert.match(await content(page.locator('#main-content')), /模型尚未发布|尚未发布模型/);
    await tab(page, 'data'); assert.match(await content(page.locator('.object-panel')), /没有已发布|未发布|尚未发布/);
    await action(page, 'release').click(); assert.equal(await page.locator('#release-note').isVisible(), true); await close(page);
    await fixture(page, 'no-bindings'); await count(page, '—', 'no-bindings'); assert.match(await content(page.locator('.entity-count-strip')), /数量未知|尚无已发布来源绑定/);
  });
  await check('latest published bindings control entity scope and new release does not accumulate historical totals', async page => {
    await fixture(page, 'published-scope'); await count(page, 1, 'ready'); assert.match(await content(page.locator('.entity-count-strip')), /来源 1\/1 可用/);
    const before = await stored(page); assert.equal(before.working.bindings.filter(binding => binding.objectId === 'partner').length, 3);
    await action(page, 'release').click(); await action(page, 'check-model', '#drawer').click();
    assert.equal(await action(page, 'publish-model', '#drawer').isDisabled(), false); await action(page, 'publish-model', '#drawer').click(); await confirm(page);
    await page.locator('#module-nav [data-page="objects"]').click(); await select(page, 'partner'); await count(page, 2, 'ready');
    assert.match(await content(page.locator('.entity-count-strip')), /模型 v1.1.*来源 3\/3 可用/s);
    assert.deepEqual((await stored(page)).releases[0], before.releases[0]); assert.deepEqual((await stored(page)).sources, before.sources);
  });
  await check('nonempty source rows without identity remain unknown while a partial identity gap marks known totals incomplete', async page => {
    await fixture(page, 'missing-id'); await count(page, '—', 'unavailable'); assert.match(await content(page.locator('.entity-count-strip')), /无法形成有效统一标识.*不能.*零实体/s);
    const missing = await stored(page); assert.equal(missing.sources.length, 3); assert.ok(missing.sources.every(source => source.status === 'available' && source.entities.find(entity => entity.id === 'partner').records.length > 0));
    await fixture(page, 'partial-id'); await count(page, 1, 'partial'); assert.match(await content(page.locator('.entity-count-strip')), /统计范围不完整/);
    await fixture(page, 'zero'); await count(page, 0, 'ready');
  });
  await check('partial and all unavailable sources distinguish incomplete known count from unknown and persist after refresh', async page => {
    await panel(page); await page.locator('#demo-source').selectOption('unavailable'); await count(page, 1, 'partial');
    assert.match(await content(page.locator('.entity-count-strip')), /来源 2\/3 可用/); assert.match(await content(page.locator('.entity-count-strip')), /统计范围不完整/);
    await panel(page); await page.locator('#demo-source').selectOption('all-unavailable'); await count(page, '—', 'unavailable'); assert.match(await content(page.locator('.entity-count-strip')), /来源 0\/3 可用/);
    await edit(page, 'objects', 'partner'); await field(page, 'description').fill('保存定义以复现模拟来源状态。'); await save(page); await page.reload({ waitUntil: 'networkidle' });
    await panel(page); assert.equal(await page.locator('#demo-source').inputValue(), 'all-unavailable'); await count(page, '—', 'unavailable');
    await panel(page); await page.locator('#demo-source').selectOption('normal'); await count(page, 1, 'ready');
  });
  await check('property CRUD on child updates only child while parent and published snapshot remain unchanged', async page => {
    const before = await stored(page), added = await child(page, 'work-item', '属性维护子对象', 'context_property_child');
    await create(page, 'properties'); await named(page, '独立子属性', 'context_property'); await field(page, 'type').selectOption('string'); await field(page, 'origin').selectOption('platform'); await save(page);
    const property = obj(await stored(page), added.id).properties[0]; assert.ok(property); await edit(page, 'properties', property.id);
    await field(page, 'description').fill('仅属于子对象，父子组织不推导继承。'); await save(page); assert.equal(obj(await stored(page), added.id).properties[0].description, '仅属于子对象，父子组织不推导继承。');
    await page.locator(`[data-action="delete"][data-collection="properties"][data-id="${property.id}"]`).click(); await confirm(page);
    assert.deepEqual(obj(await stored(page), added.id).properties, []); assert.deepEqual(obj(await stored(page), 'work-item'), obj(before, 'work-item'));
    assert.deepEqual((await stored(page)).releases, before.releases); await page.reload({ waitUntil: 'networkidle' }); await select(page, added.id);
    assert.match(await content(page.locator('.object-hierarchy-path')), /业务事项 › 属性维护子对象/); await count(page, '—', 'not-found');
  });
  await check('untouched root parent and child editors close cleanly while changed parent requires explicit discard', async page => {
    const before = await stored(page);
    for (const id of ['partner', 'work-item', 'resource']) {
      await select(page, id); await edit(page, 'objects', id); await page.keyboard.press('Escape');
      assert.equal(await page.locator('#confirm-dialog').isVisible(), false); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    }
    await select(page, 'resource'); await edit(page, 'objects', 'resource'); await field(page, 'parentId').selectOption('partner'); await page.keyboard.press('Escape');
    assert.equal(await page.locator('#confirm-dialog').isVisible(), true); assert.match(await content(page.locator('#confirm-title')), /未保存/); assert.match(await content(page.locator('#confirm-text')), /保存草稿或放弃/);
    await confirm(page, 'discard'); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' }); assert.deepEqual((await stored(page)).working, before.working);
    await page.locator('#module-nav [data-page="graph"]').click(); assert.equal(await page.locator('#confirm-dialog').isVisible(), false);
  });
  await check('five center navigation object tabs and read only child action remain coherent', async page => {
    await select(page, 'resource');
    for (const name of ['overview', 'properties', 'semantics', 'relations', 'actions', 'bindings', 'rules', 'data', 'versions']) {
      await tab(page, name); assert.match(await content(page.locator('.object-heading')), /业务资源/); await count(page, 1, 'ready');
    }
    await panel(page); await page.locator('#demo-role').selectOption('viewer'); assert.equal(await action(page, 'create-child').isDisabled(), true);
    await action(page, 'lineage-open').click(); assert.equal(await page.locator('#drawer .lineage-node').count(), 3); await close(page);
    await page.locator('#center-nav [data-center="AI"]').click(); await page.locator('#ai-title').waitFor(); assert.match(new URL(page.url()).pathname, /ai-center\.html$/); assert.match(await content(page.locator('.ai-page-footer')), /本地交互原型/); await noOverflow(page);
    await page.getByRole('link',{name:'共享配置',exact:true}).click(); await page.locator('#shared-title').waitFor(); assert.match(await content(page.locator('#shared-title')), /成员与身份/); assert.match(await content(page.locator('#main-content')), /本地交互原型/); await noOverflow(page);
    await page.locator('.brand').click(); await page.locator('#object-search').waitFor({state:'visible'}); assert.equal(await page.locator('#object-search').isVisible(), true); await noOverflow(page);
  });
  await check('entity drawer opens at two thirds width and all close paths retain object tab and focus', async page => {
    await select(page, 'work-item'); await tab(page, 'properties'); const before = await stored(page);
    const open = () => openEntityDrawer(page);
    await open();
    const bounds = await page.locator('#drawer').evaluate(node => { const r = node.getBoundingClientRect(); return { width: r.width, right: r.right, height: r.height, viewport: innerWidth, viewportHeight: innerHeight }; });
    assert.ok(Math.abs(bounds.width - bounds.viewport * 2 / 3) < 1, JSON.stringify(bounds)); assert.equal(bounds.right, bounds.viewport); assert.equal(bounds.height, bounds.viewportHeight);
    assert.match(await content(page.locator('#drawer-title')), /业务事项.*实体数据/); assert.equal(await page.locator('#drawer .entity-table tbody tr[data-record-id]').count(), 1);
    assert.equal(await page.locator('#drawer thead th[data-property-id]').count(), 3); assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
    assert.equal(await page.locator('.object-tabs [data-tab="properties"]').getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Shift+Tab'); assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'close');
    await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.id), 'drawer-close');
    await page.screenshot({ path: path.join(output, 'desktop.png'), animations: 'disabled' });
    const paths = [() => page.locator('#drawer-close').click(), () => page.keyboard.press('Escape'), () => page.locator('#drawer-footer [data-action="close"]').click(), () => page.locator('#drawer-backdrop').click({ position: { x: 12, y: 12 } })];
    for (let i = 0; i < paths.length; i++) {
      if (i) await open(); await paths[i](); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#confirm-dialog').isVisible(), false); assert.equal(await page.locator('.object-tabs [data-tab="properties"]').getAttribute('aria-selected'), 'true');
      assert.equal(await page.locator('[data-testid="tree-work-item"]').getAttribute('aria-selected'), 'true'); assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'entity-data');
      assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    }
    assert.deepEqual((await stored(page)).working, before.working); assert.deepEqual((await stored(page)).sources, before.sources);
    await edit(page, 'objects', 'work-item'); const editorWidth = await page.locator('#drawer').evaluate(node => node.getBoundingClientRect().width); assert.equal(editorWidth, 760); await close(page);
  }, { width: 1776, height: 1180 });
  await check('entity drawer query consumer and copy stay isolated from background data preview', async page => {
    await select(page, 'work-item'); await tab(page, 'data'); await page.locator('#query-record').fill('background-missing-record'); await action(page, 'query').click();
    await action(page, 'consumer').filter({ hasText: 'Agent' }).click(); const background = await content(page.locator('.object-panel')), before = await stored(page);
    await action(page, 'entity-data').click(); await action(page, 'entity-view', '#drawer').filter({ hasText: '单条实体详情' }).click(); assert.equal(await page.locator('#drawer-query-record').inputValue(), 'work-item-001');
    for (const id of ['query-record', 'drawer-query-record', 'contract-reference', 'drawer-contract-reference']) assert.equal(await page.locator('#' + id).count(), 1);
    await page.locator('#drawer-query-record').fill('pending-query'); await action(page, 'consumer', '#drawer').filter({ hasText: '分析' }).click(); assert.equal(await page.locator('#drawer-query-record').inputValue(), 'pending-query');
    assert.match(await content(page.locator('#drawer-body')), /当前视角：分析/); assert.equal(await content(page.locator('.object-panel')), background);
    await page.locator('#drawer-query-record').fill('drawer-missing-record'); await action(page, 'query', '#drawer').click(); assert.equal(await page.locator('#drawer .query-result').count(), 0); assert.match(await content(page.locator('#drawer-body')), /没有找到该统一对象记录/);
    await page.locator('#drawer-query-record').fill('work-item-001'); await page.locator('#drawer-query-record').press('Enter'); assert.equal(await page.locator('#drawer .query-result').count(), 3);
    const reference = await page.locator('#drawer-contract-reference').inputValue(); assert.match(reference, /work-item-001/); assert.match(await page.locator('#contract-reference').inputValue(), /background-missing-record/);
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.copiedDrawerContract = value; } } }));
    await action(page, 'copy-contract', '#drawer').click(); assert.equal(await page.evaluate(() => window.copiedDrawerContract), reference);
    await close(page); assert.equal(await content(page.locator('.object-panel')), background); assert.deepEqual((await stored(page)).working, before.working); assert.deepEqual((await stored(page)).releases, before.releases);
  });
  await check('entity drawer follows selected object after closing and switching context', async page => {
    for (const [id, name] of [['work-item', '业务事项'], ['resource', '业务资源'], ['partner', '业务伙伴']]) {
      await select(page, id); await action(page, 'entity-data').click(); assert.match(await content(page.locator('#drawer-title')), new RegExp(name));
      assert.equal(await page.locator('.entity-data-view').getAttribute('data-object-id'), id); assert.equal(await page.locator('#drawer-query-record').inputValue(), '');
      assert.match(await content(page.locator('#drawer-body')), new RegExp(id + '-001')); await close(page);
    }
  });
  await check('entity drawer distinguishes zero unpublished unbound and unavailable example data', async page => {
    for (const [kind, expected] of [['zero', /示例实体 0 条/], ['not-published', /对象尚无已发布定义|没有已发布业务定义/], ['no-bindings', /已发布对象尚无来源绑定/]]) {
      await fixture(page, kind); const before = await stored(page); await action(page, 'entity-data').click(); assert.match(await content(page.locator('#drawer-body')), expected);
      assert.equal(await page.locator('#drawer .query-result').count(), 0); await close(page); assert.deepEqual((await stored(page)).sources, before.sources);
    }
    await fixture(page, 'normal'); await panel(page); await page.locator('#demo-source').selectOption('all-unavailable'); await action(page, 'entity-data').click();
    assert.match(await content(page.locator('#drawer-body')), /实体数量待核对/); assert.match(await content(page.locator('#drawer-body')), /全部已绑定来源不可用|来源不可用/); await close(page);
  });
  await check('entity drawer mobile is full width viewable in read only and restores background scroll', async page => {
    await select(page, 'work-item'); await panel(page); await page.locator('#demo-role').selectOption('viewer'); await tab(page, 'relations');
    await action(page, 'entity-data').scrollIntoViewIfNeeded(); const scroll = await page.evaluate(() => scrollY); await openEntityDrawer(page);
    const bounds = await page.locator('#drawer').evaluate(node => { const r = node.getBoundingClientRect(); return { width: r.width, left: r.left, height: r.height, viewport: innerWidth, viewportHeight: innerHeight }; });
    assert.equal(bounds.width, bounds.viewport); assert.equal(bounds.left, 0); assert.equal(bounds.height, bounds.viewportHeight); await noOverflow(page);
    await page.screenshot({ path: path.join(output, 'mobile.png'), animations: 'disabled' });
    await action(page, 'entity-view', '#drawer').filter({ hasText: '单条实体详情' }).click();
    await page.locator('#drawer-query-record').fill('mobile-missing-record'); await page.locator('#drawer-query-record').press('Enter'); assert.match(await content(page.locator('#drawer-body')), /没有找到该统一对象记录/); await noOverflow(page);
    await action(page, 'consumer', '#drawer').filter({ hasText: '分析' }).click(); await page.keyboard.press('Escape'); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.object-tabs [data-tab="relations"]').getAttribute('aria-selected'), 'true'); assert.equal(await page.evaluate(() => scrollY), scroll); assert.equal(await page.locator('#confirm-dialog').isVisible(), false);
  }, mobile);
  await check('entity drawer tablet keeps two thirds width and data within its scroll area', async page => {
    await select(page, 'resource'); await openEntityDrawer(page); const bounds = await page.locator('#drawer').evaluate(node => { const r = node.getBoundingClientRect(); return { width: r.width, viewport: innerWidth }; });
    assert.ok(Math.abs(bounds.width - bounds.viewport * 2 / 3) < 1, JSON.stringify(bounds)); await noOverflow(page);
    const widths = await page.locator('#drawer-body').evaluate(node => ({ client: node.clientWidth, content: node.scrollWidth })); assert.ok(widths.content <= widths.client + 1, JSON.stringify(widths)); await close(page);
  }, { width: 1024, height: 900 });
  await check('entity drawer embedded queries are view state while definition edits retain unsaved protection', async page => {
    await page.goto(origin + '/index.html?embed=dsh&center=ONTO&page=objects&objectId=work-item', { waitUntil: 'networkidle' }); await action(page, 'entity-data').click();
    await page.locator('#drawer-query-record').fill('unsubmitted-query'); assert.equal(await page.evaluate(() => window.MetaOntoOSEmbed.hasUnsavedChanges()), false);
    await page.keyboard.press('Escape'); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' }); assert.equal(await page.locator('#confirm-dialog').isVisible(), false);
    await edit(page, 'objects', 'work-item'); await field(page, 'description').fill('尚未保存的定义修改'); assert.equal(await page.evaluate(() => window.MetaOntoOSEmbed.hasUnsavedChanges()), true);
    await page.keyboard.press('Escape'); assert.equal(await page.locator('#confirm-dialog').isVisible(), true); await confirm(page, 'discard'); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
  });
  await check('mobile tree context selection expanded lineage and parent editor remain within viewport', async page => {
    await select(page, 'work-item'); await noOverflow(page); await count(page, 1, 'ready');
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    await action(page, 'lineage-open').click(); await noOverflow(page); await page.locator('#drawer [data-action="lineage-select"][data-id="resource"]').click();
    await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' }); assert.match(await content(page.locator('.object-hierarchy-path')), /业务事项 › 业务资源/); await noOverflow(page);
    const before = await stored(page); await edit(page, 'objects', 'resource'); assert.equal(await field(page, 'parentId').inputValue(), 'work-item');
    await field(page, 'parentId').selectOption('partner'); await noOverflow(page); await page.locator('#drawer-close').click();
    assert.equal(await page.locator('#confirm-dialog').isVisible(), true); await noOverflow(page); await confirm(page, 'discard'); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    assert.deepEqual((await stored(page)).working, before.working); assert.match(await content(page.locator('.object-hierarchy-path')), /业务事项 › 业务资源/);
    for (const name of ['properties', 'relations', 'bindings', 'data']) { await tab(page, name); await noOverflow(page); }
    await panel(page); await page.locator('#demo-source').selectOption('all-unavailable'); await count(page, '—', 'unavailable'); await noOverflow(page);
  }, mobile);
}
async function main() {
  await start(); report.sourceBefore = await fingerprints(); report.historicalEvidenceBefore = await historicalFingerprints(); await verifyCases(); report.sourceAfter = await fingerprints(); report.sourceChanged = JSON.stringify(report.sourceBefore) !== JSON.stringify(report.sourceAfter);
  report.historicalEvidenceAfter = await historicalFingerprints(); report.historicalEvidenceChanged = JSON.stringify(report.historicalEvidenceBefore) !== JSON.stringify(report.historicalEvidenceAfter);
  report.passed = report.checks.filter(item => item.status === 'passed').length; report.failed = report.checks.filter(item => item.status === 'failed').length;
  report.ok = report.checks.length > 0 && report.failed === 0 && report.consoleErrors.length === 0 && report.pageErrors.length === 0 && report.resourceErrors.length === 0 && report.externalRequests.length === 0 && !report.sourceChanged && !report.historicalEvidenceChanged;
}
main().catch(error => { report.ok = false; report.fatalError = error.message; process.stdout.write('FATAL ' + error.message + '\n'); }).finally(async () => {
  if (browser) await browser.close(); if (server) await new Promise(resolve => server.close(resolve)); await fs.mkdir(output, { recursive: true }); await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ ok: report.ok, passed: report.passed, failed: report.failed, consoleErrors: report.consoleErrors.length, pageErrors: report.pageErrors.length, resourceErrors: report.resourceErrors.length, externalRequests: report.externalRequests.length }) + '\n'); process.exitCode = report.ok ? 0 : 1;
});
