/* Run with: node docs/prototypes/tests/ontology-workbench-browser.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { chromium } = require('./browser-runtime.cjs');
const sourceRoot = path.resolve(__dirname, '..');
if(process.env.PROTOTYPE_ROOT&&!path.isAbsolute(process.env.PROTOTYPE_ROOT))throw new Error('PROTOTYPE_ROOT must be an absolute path');
const root = process.env.PROTOTYPE_ROOT ? path.resolve(process.env.PROTOTYPE_ROOT) : sourceRoot;
const output = process.env.WORKBENCH_OUTPUT_DIR ? path.resolve(sourceRoot, process.env.WORKBENCH_OUTPUT_DIR) : path.join(sourceRoot, 'verification', 'workbench');
const key = 'metaontoos-ontology-workbench-v2';
const desktop = { width: 1536, height: 1080 }, mobile = { width: 390, height: 844 };
const filter = process.env.WORKBENCH_TEST_FILTER ? new RegExp(process.env.WORKBENCH_TEST_FILTER) : null;
const report = {
  label: 'MetaOntoOS 一体本体工作台浏览器验收', generatedAt: new Date().toISOString(), checks: [], consoleErrors: [], pageErrors: [], externalRequests: [], resourceErrors: [],
  limitations: ['全部定义、数据、查询、授权与发布为本地模拟；没有验证真实企业记录读写或外部能力执行。', '组合交互路径通过不等于 45 个架构功能已获用户确认。', '测试不触发外部系统请求、应用业务写或真实模型部署。']
};
let server, browser, origin;
const sourceFiles = ['index.html', 'assets/module-catalog.js', 'assets/semantic-state.js', 'assets/ontology-state.js', 'assets/ontology-forms.js', 'assets/ontology-inspection.js', 'assets/ontology-workbench.js', 'assets/prototype.css', 'assets/ontology-workbench.css', 'assets/application-state.js', 'assets/application-flow-reference.js', 'assets/dsh-embed.js', 'assets/dsh-embed.css', 'assets/ontology-object-drafts.js', 'assets/ontology-object-creation.js', 'assets/ontology-object-creation.css', 'assets/ontology-entity-list.js', 'assets/ontology-entity-list.css', 'tests/ontology-workbench-browser.cjs'];
async function fingerprints() { return Object.fromEntries(await Promise.all(sourceFiles.map(async file => [file, createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex')]))); }

async function start() {
  await fs.mkdir(output, { recursive: true });
  server = http.createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try {
      const content = await fs.readFile(file);
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8' };
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(content);
    } catch (_) { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true });
}

async function check(name, work, viewport = desktop) {
  if (filter && !filter.test(name)) return;
  const started = Date.now(), context = await browser.newContext({ viewport, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ check: name, message: message.text(), location: message.location().url }); });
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
    await page.screenshot({ path: path.join(output, 'failure-' + report.checks.length + '.png'), fullPage: true }).catch(() => {});
    process.stdout.write('FAIL ' + name + ': ' + error.message + '\n');
  } finally { await context.close(); }
}

const stored = page => page.evaluate(storageKey => JSON.parse(localStorage.getItem(storageKey) || 'null') || window.OntologyState.createDemo(), key);
const field = (page, name) => page.locator(`:is(#definition-form,#object-creation-form) [name="${name}"]`);
const act = (page, name, scope = '#drawer') => page.locator(`${scope} [data-action="${name}"]`);
const body = page => page.locator('#drawer-body');
const content = locator => locator.textContent();
const object = (state, id = 'partner') => state.working.objects.find(o => o.id === id);
const collectionTabs = { objects: 'overview', properties: 'properties', semantics: 'semantics', relations: 'relations', actions: 'actions', flows: 'actions', bindings: 'bindings', rules: 'rules', identityRules: 'rules', valueRules: 'rules' };

async function go(page, name) { await page.locator(`#module-nav [data-page="${name}"]`).click(); }
async function tab(page, name) { await page.locator(`.object-tabs [data-tab="${name}"]`).click(); if(name==='data')await page.locator('#main-content [data-action="entity-view"][data-view="detail"]').click(); }
async function select(page, id = 'partner') { await go(page, 'objects'); await page.locator(`#object-list .object-item[data-id="${id}"]`).click(); }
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
async function save(page, semantic = false) {
  if (await page.locator('#object-creation-backdrop').isVisible()) {
    for (let n = Number(await page.locator('.creation-step[aria-current=step]').getAttribute('data-step')); n < 4; n++) {
      await page.locator(`.creation-footer [data-create-action=step][data-step="${n + 1}"]`).click();
      assert.equal(await page.locator('.creation-step[aria-current=step]').getAttribute('data-step'), String(n + 1), await content(page.locator('#creation-errors')));
    }
    await page.locator('[data-create-action=complete]').click(); await page.locator('#object-creation-backdrop').waitFor({ state: 'hidden' }); return;
  }
  await page.locator('#save-definition').click();
  if (await page.locator('#definition-form').count()) throw new Error('Definition was not saved: ' + await content(page.locator('#definition-errors')));
  if (semantic) await body(page).waitFor(); else await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
}
async function close(page) { await page.locator('#drawer-close').click(); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' }); }
async function confirm(page, choice = 'yes') { await page.locator(`#confirm-dialog [data-choice="${choice}"]`).click(); }
async function remove(page, collection, id) {
  await tab(page, collectionTabs[collection]);
  await page.locator(`#main-content [data-action="delete"][data-collection="${collection}"][data-id="${id}"]`).first().click();
  await confirm(page);
}
async function panel(page) { const details = page.locator('#review-panel'); if (await details.getAttribute('open') === null) await details.locator('summary').click(); }
async function role(page, value) { await panel(page); await page.locator('#demo-role').selectOption(value); }
async function noOverflow(page) {
  const metrics = await page.evaluate(() => ({ width: innerWidth, documentWidth: document.documentElement.scrollWidth, absoluteOutside: [...document.querySelectorAll('body *')].filter(n => getComputedStyle(n).position === 'absolute' && n.getBoundingClientRect().right > innerWidth + 1).map(n => ({ tag: n.tagName, class: n.className, right: Math.round(n.getBoundingClientRect().right), text: n.textContent.slice(0, 40) })) }));
  assert.ok(metrics.documentWidth <= metrics.width + 1, 'Page overflow: ' + JSON.stringify(metrics));
}
async function common(page, name, code) { await field(page, 'name').fill(name); if (await field(page, 'key').count()) await field(page, 'key').fill(code); }

async function main() {
  report.execution={runnerPath:__filename,runnerSha256:createHash('sha256').update(await fs.readFile(__filename)).digest('hex'),prototypeRoot:root};
  await start();
  report.sourceBefore = await fingerprints();
  await check('five centers, six ontology pages and same-object tabs stay connected', async page => {
    assert.equal(await page.locator('#center-nav [data-center]').count(), 5);
    assert.equal(await page.locator('#module-nav [data-page]').count(), 6);
    assert.equal(await page.locator('.object-tabs [data-tab]').count(), 9);
    for (const name of ['overview', 'properties', 'semantics', 'relations', 'actions', 'bindings', 'rules', 'data', 'versions']) {
      await tab(page, name); assert.match(await content(page.locator('.object-heading')), /业务伙伴/); assert.equal(await page.locator('.object-tab[aria-selected="true"]').getAttribute('data-tab'), name);
    }
    await page.locator('#object-search').fill('不存在的对象'); assert.match(await content(page.locator('#object-list')), /没有找到对象/); await page.locator('#object-search').fill('');
    await page.locator('#center-nav [data-center="AI"]').click();
    assert.match(new URL(page.url()).pathname, /ai-center\.html$/); await page.locator('#ai-content').waitFor();
    await page.locator('.brand').click(); await page.locator('#object-search').waitFor();
    await page.locator('#center-nav [data-center="SHARED"]').click();
    assert.match(new URL(page.url()).pathname, /shared-center\.html$/);
    assert.equal(await content(page.locator('#shared-title')), '成员与身份');
    await page.locator('#shared-content [data-act="select"][data-id="user-lin"]').waitFor();
    assert.match(await content(page.locator('.shared-page-footer')), /均为模拟/);
    await page.locator('.brand').click(); await page.locator('#object-search').waitFor();
    await page.locator('#center-nav [data-center="DATA"]').click();assert.match(new URL(page.url()).pathname,/data-center\.html$/);assert.equal(await content(page.locator('#page-title')),'数据资产');await page.locator('#workbench-content .asset-item').first().waitFor();assert.ok(await page.locator('#workbench-content .asset-item').count()>0);await page.locator('.brand').click();await page.locator('#object-search').waitFor();
    await page.locator('#center-nav [data-center="APP"]').click();assert.match(new URL(page.url()).pathname,/application-center\.html$/);assert.equal(await content(page.locator('.app-page-header h1')),'业务应用目录');await page.locator('[data-app-card]').first().waitFor();assert.ok(await page.locator('[data-app-card]').count()>0);await page.locator('.brand').click();await page.locator('#object-search').waitFor();
  });

  await check('object and property CRUD preserves model history and synchronizes graph nodes', async page => {
    const before = await stored(page);
    await create(page, 'objects'); await common(page, '浏览器验收对象', 'browser_object'); await field(page, 'description').fill('完整工作台 CRUD 示例。'); await save(page);
    let saved = await stored(page); const added = saved.working.objects.find(o => o.key === 'browser_object'); assert.ok(added);
    await create(page, 'properties'); await common(page, '验收属性', 'browser_attribute'); await field(page, 'type').selectOption('string'); await field(page, 'origin').selectOption('platform'); await field(page, 'semanticId').selectOption('partner'); await save(page);
    saved = await stored(page); const property = object(saved, added.id).properties.find(p => p.key === 'browser_attribute'); assert.ok(property); assert.equal(property.semanticId, 'partner');
    await edit(page, 'properties', property.id); await field(page, 'description').fill('属性修改与对象共同维护。'); await save(page);
    assert.equal(object(await stored(page), added.id).properties[0].description, '属性修改与对象共同维护。');
    await go(page, 'graph'); assert.equal(await page.locator(`.graph-node[data-id="${added.id}"]`).count(), 1); assert.match(await content(page.locator(`.graph-node[data-id="${added.id}"]`)), /1 个属性/);
    await page.locator(`.graph-node[data-id="${added.id}"]`).click(); await act(page, 'open-object', '#main-content').click();
    await remove(page, 'properties', property.id); assert.equal(object(await stored(page), added.id).properties.length, 0);
    await edit(page, 'objects', added.id); await field(page, 'description').fill('对象修改验收。'); await save(page);
    await remove(page, 'objects', added.id); assert.equal((await stored(page)).working.objects.some(o => o.id === added.id), false);
    assert.deepEqual((await stored(page)).releases, before.releases); assert.deepEqual((await stored(page)).sources, before.sources);
  });

  await check('existing property edits preserve seeded type and linked semantic versions', async page => {
    const before = object(await stored(page)).properties.find(p => p.id === 'partner-name');
    await edit(page, 'properties', 'partner-name'); await field(page, 'description').fill('仅修改属性业务说明。'); await save(page);
    const after = object(await stored(page)).properties.find(p => p.id === 'partner-name');
    assert.equal(after.type, before.type); assert.equal(after.origin, before.origin); assert.equal(after.required, before.required);
  });

  await check('untouched definition editors close without a false unsaved warning', async page => {
    const before = await stored(page);
    for (const [collection, id] of [['objects', 'partner'], ['properties', 'partner-name'], ['relations', 'partner-work'], ['actions', 'maintain-partner'], ['flows', 'partner-maintenance'], ['bindings', 'binding-partner-source-a'], ['rules', 'rule-partner-quantity'], ['identityRules', 'identity-partner'], ['valueRules', 'value-partner-quantity'], ['semantics', 'partner']]) {
      await edit(page, collection, id); await page.keyboard.press('Escape');
      assert.equal(await page.locator('#confirm-dialog').isVisible(), false, `${collection} was opened without any input changes.`);
      await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    }
    assert.deepEqual((await stored(page)).working, before.working); assert.deepEqual((await stored(page)).releases, before.releases);
  });

  await check('relations CRUD synchronizes graph edges and supports keyboard selection', async page => {
    await create(page, 'relations'); await common(page, '验收伙伴资源关系', 'browser_relation'); await field(page, 'to').selectOption('resource'); await field(page, 'cardinality').selectOption('n:n'); await save(page);
    let state = await stored(page); const relation = state.working.relations.find(r => r.key === 'browser_relation'); assert.ok(relation);
    await go(page, 'graph'); assert.equal(await page.locator(`.graph-edge[data-id="${relation.id}"]`).count(), 1);
    await page.locator(`.graph-edge[data-id="${relation.id}"]`).focus(); await page.keyboard.press('Enter'); await field(page, 'name').fill('验收关系已修改'); await save(page);
    assert.match(await content(page.locator(`.graph-edge[data-id="${relation.id}"]`)), /验收关系已修改/);
    await page.locator('.graph-node[data-id="partner"]').focus(); await page.keyboard.press('Enter'); await act(page, 'open-object', '#main-content').click();
    await remove(page, 'relations', relation.id); await go(page, 'graph'); assert.equal(await page.locator(`.graph-edge[data-id="${relation.id}"]`).count(), 0);
  });

  await check('graph search and selected property labels follow edits from object details', async page => {
    await go(page, 'graph'); await page.locator('#graph-search').fill('业务伙伴'); assert.equal(await page.locator('.ontology-graph .graph-node').count(), 1);
    await page.locator('#graph-search').fill('业务数量'); assert.equal(await page.locator('.ontology-graph .graph-node').count(), 3);
    await page.locator('#graph-search').fill('没有任何匹配的图谱名称'); assert.equal(await page.locator('.ontology-graph .graph-node').count(), 0);
    await page.locator('#graph-search').fill(''); await page.locator('.graph-node[data-id="partner"]').click(); assert.match(await content(page.locator('.graph-selection')), /业务数量/);
    await act(page, 'open-object', '#main-content').click(); await edit(page, 'properties', 'partner-quantity'); await field(page, 'name').fill('验收图谱数量属性'); await save(page);
    await go(page, 'graph'); await page.locator('#graph-search').fill('验收图谱数量属性'); assert.equal(await page.locator('.ontology-graph .graph-node').count(), 1); assert.match(await content(page.locator('.graph-selection')), /验收图谱数量属性/);
  });

  await check('action parameters and flow steps support create edit reorder delete with shared references', async page => {
    await create(page, 'actions'); await common(page, '验收维护动作', 'browser_action');
    await page.locator('#drawer [data-action="row-add"][data-array="parameters"]').click(); await field(page, 'parameters.0.name').fill('new_name'); await field(page, 'parameters.0.type').selectOption('string');
    await page.locator('#drawer [data-action="row-add"][data-array="parameters"]').click(); await field(page, 'parameters.1.name').fill('reason'); await field(page, 'parameters.1.type').selectOption('string');
    await page.locator('#drawer [data-action="row-up"][data-array="parameters"][data-index="1"]').click(); assert.equal(await field(page, 'parameters.0.name').inputValue(), 'reason');
    await save(page); let state = await stored(page); const action = state.working.actions.find(a => a.key === 'browser_action'); assert.equal(action.parameters.length, 2); assert.equal(action.parameters[0].name, 'reason');
    await edit(page, 'actions', action.id); await field(page, 'parameters.0.name').fill('revised_name'); await page.locator('#drawer [data-action="row-remove"][data-array="parameters"][data-index="1"]').click(); await save(page);
    await create(page, 'flows'); await common(page, '验收动作编排', 'browser_flow'); await page.locator('#drawer [data-action="row-add"][data-array="steps"]').click();
    await field(page, 'steps.1.name').fill('调用验收维护动作'); await field(page, 'steps.1.actionId').selectOption(action.id);
    await page.locator('#drawer [data-action="row-add"][data-array="steps"]').click(); await field(page, 'steps.2.name').fill('结束'); await field(page, 'steps.2.kind').selectOption('end'); await field(page, 'steps.2.actionId').selectOption('');
    await page.locator('#drawer [data-action="row-up"][data-index="2"]').click(); assert.equal(await field(page, 'steps.1.name').inputValue(), '结束');
    await page.locator('#drawer [data-action="row-down"][data-index="1"]').click(); assert.equal(await field(page, 'steps.2.name').inputValue(), '结束');
    await field(page, 'steps.0.nextIds').last().check(); await save(page);
    state = await stored(page); const flow = state.working.flows.find(f => f.key === 'browser_flow'); assert.equal(flow.steps.length, 3); assert.equal(flow.steps[1].actionId, action.id);
    await edit(page, 'flows', flow.id); await field(page, 'steps.1.condition').fill('验收条件满足'); await page.locator('#drawer [data-action="row-remove"][data-array="steps"][data-index="2"]').click(); await save(page);
    state = await stored(page); assert.equal(state.working.flows.find(f => f.id === flow.id).steps.length, 2); assert.equal(state.working.actions.find(a => a.id === action.id).parameters[0].name, 'revised_name');
    await page.locator(`#main-content [data-action="delete"][data-collection="actions"][data-id="${action.id}"]`).click();
    assert.match(await content(body(page)), /流程步骤引用/); await close(page);
    await remove(page, 'flows', flow.id); await remove(page, 'actions', action.id); state = await stored(page); assert.equal(state.working.actions.some(a => a.id === action.id), false);
  });

  await check('action parameter constraints and seven result meanings are explanatory only', async page => {
    const initial = await stored(page); await edit(page, 'actions', 'maintain-partner');
    await field(page, 'objectId').selectOption('resource'); assert.equal(await field(page, 'parameters.0.propertyId').inputValue(), ''); assert.equal(await field(page, 'parameters.0.propertyId').locator('option[value="partner-name"]').count(), 0);
    await field(page, 'objectId').selectOption('partner'); await field(page, 'parameters.0.propertyId').selectOption('partner-name'); await field(page, 'parameters.0.constraint').fill('规范名称不能为空，长度不超过 100 个字符'); await field(page, 'parameters.0.description').fill('只解释名称维护参数，不执行企业记录写入');
    await field(page, 'expectedResult').fill('验收成功：结果已读回且符合预期'); await field(page, 'failureMeaning').fill('验收失败：原系统未接受变更'); await field(page, 'unknownMeaning').fill('验收未知：先按引用查询核对'); await field(page, 'compensationMeaning').fill('验收补偿：必须先明确领域能力支持'); await save(page);
    const beforePreview = await stored(page), action = beforePreview.working.actions.find(a => a.id === 'maintain-partner'); assert.equal(action.parameters[0].propertyId, 'partner-name'); assert.equal(action.parameters[0].constraint, '规范名称不能为空，长度不超过 100 个字符');
    await page.locator('#main-content [data-action="action-preview"][data-id="maintain-partner"]').click(); assert.match(await content(body(page)), /长度不超过 100/); assert.match(await content(body(page)), /对应属性：名称/); assert.equal(await page.locator('#action-result-scenario option').count(), 7);
    for (const [scenario, explanation] of [['success', /验收成功/], ['condition', /前置条件未满足/], ['parameters', /参数不符合/], ['failure', /验收失败/], ['unknown', /验收未知/], ['partial', /不能把部分完成认定为整体完成/], ['compensation', /验收补偿/]]) {
      await page.locator('#action-result-scenario').selectOption(scenario); assert.match(await content(page.locator('#action-result-explanation')), explanation);
    }
    await page.locator('#action-result-scenario').selectOption('success'); await page.screenshot({ path: path.join(output, 'action-contract.png'), fullPage: true, animations: 'disabled' });
    assert.deepEqual(await stored(page), beforePreview); assert.deepEqual(beforePreview.sources, initial.sources); assert.deepEqual(beforePreview.releases, initial.releases);
  });

  await check('flow graph connections follow next-step references and nodes open editing', async page => {
    await tab(page, 'actions'); assert.equal(await page.locator('[data-testid="flow-edge-check-maintain"]').count(), 1);
    await page.locator('.flow-node[data-id="partner-maintenance"]').first().click(); await page.locator('#definition-form [name="steps.0.nextIds"][value="maintain"]').uncheck(); await save(page);
    assert.equal(await page.locator('.flow-canvas [data-testid^="flow-edge-"]').count(), 0, 'Adjacent layout must not manufacture an unconfigured flow edge.');
    await page.locator('.flow-node[data-id="partner-maintenance"]').first().focus(); await page.keyboard.press('Enter'); await page.locator('#definition-form [name="steps.0.nextIds"][value="maintain"]').check(); await save(page);
    assert.equal(await page.locator('[data-testid="flow-edge-check-maintain"]').count(), 1);
  });

  await check('source binding mapping CRUD keeps actual source records unchanged', async page => {
    const before = await stored(page); await create(page, 'bindings'); await common(page, '验收来源绑定', 'browser_binding'); await field(page, 'sourceEntity').selectOption('partner');
    await page.locator('#drawer [data-action="row-add"][data-array="mappings"]').click(); await field(page, 'mappings.0.propertyId').selectOption('partner-name'); await field(page, 'mappings.0.sourceField').fill('name'); await save(page);
    let state = await stored(page); const binding = state.working.bindings.find(b => b.name === '验收来源绑定'); assert.ok(binding); assert.equal(binding.mappings[0].propertyId, 'partner-name');
    await edit(page, 'bindings', binding.id); await field(page, 'description').fill('验收绑定说明'); await page.locator('#drawer [data-action="row-add"][data-array="mappings"]').click(); await field(page, 'mappings.1.propertyId').selectOption('partner-status'); await field(page, 'mappings.1.sourceField').fill('status');
    await page.locator('#drawer [data-action="row-remove"][data-array="mappings"][data-index="1"]').click(); await save(page);
    await remove(page, 'bindings', binding.id); state = await stored(page); assert.equal(state.working.bindings.some(b => b.id === binding.id), false); assert.deepEqual(state.sources, before.sources); assert.deepEqual(state.releases, before.releases);
  });

  await check('binding owner and source selectors update property and entity choices', async page => {
    await create(page, 'bindings'); await common(page, '跨对象验收绑定', 'browser_cross_binding'); await field(page, 'objectId').selectOption('resource');
    await page.locator('#drawer [data-action="row-add"][data-array="mappings"]').click();
    assert.equal(await field(page, 'mappings.0.propertyId').locator('option[value="partner-name"]').count(), 0, 'Only the selected owner properties may appear.');
    assert.equal(await field(page, 'mappings.0.propertyId').inputValue(), 'resource-name');
    await field(page, 'sourceId').selectOption('source-b'); assert.equal(await field(page, 'sourceEntity').inputValue(), 'resource');
    await field(page, 'mappings.0.sourceField').fill('name'); await save(page);
    const saved = (await stored(page)).working.bindings.find(b => b.name === '跨对象验收绑定'); assert.equal(saved.objectId, 'resource'); assert.equal(saved.sourceEntity, 'resource'); assert.equal(saved.mappings[0].propertyId, 'resource-name');
  });

  await check('value source ordering persists after reopening its editor', async page => {
    await edit(page, 'valueRules', 'value-partner-quantity'); await page.locator('#drawer [data-action="row-up"][data-array="prioritySources"][data-index="1"]').click(); await save(page);
    assert.deepEqual((await stored(page)).working.valueRules.find(r => r.id === 'value-partner-quantity').prioritySources, ['source-b', 'source-a', 'platform']);
    await edit(page, 'valueRules', 'value-partner-quantity'); assert.match(await content(body(page)), /优先 1/); await page.locator('#drawer [data-action="row-down"][data-array="prioritySources"][data-index="0"]').click(); await save(page);
    assert.deepEqual((await stored(page)).working.valueRules.find(r => r.id === 'value-partner-quantity').prioritySources, ['source-a', 'source-b', 'platform']);
  });

  await check('rule identity and value definitions support CRUD within the current object', async page => {
    for (const [collection, name] of [['rules', '验收业务规则'], ['identityRules', '验收识别规则'], ['valueRules', '验收取值规则']]) {
      await create(page, collection); await common(page, name, 'browser_' + collection); if (collection === 'identityRules') await field(page, 'matchPolicy').selectOption('manual');
      if (collection === 'valueRules') await field(page, 'propertyId').selectOption('partner-name'); await save(page);
      const state = await stored(page), added = state.working[collection].find(r => r.name === name); assert.ok(added); assert.equal(added.objectId, 'partner');
      await edit(page, collection, added.id); if (collection === 'valueRules') await field(page, 'condition').fill('验收采用条件'); else await field(page, 'description').fill('验收专业定义修改'); await save(page);
      await remove(page, collection, added.id); assert.equal((await stored(page)).working[collection].some(r => r.id === added.id), false);
    }
  });

  await check('rule conflicts and dependency cycles block release then clear after user correction', async page => {
    await create(page, 'rules'); await common(page, '验收规则冲突候选', 'browser_conflict_rule'); await field(page, 'expression').fill('quantity < 0'); await field(page, 'scope').fill('示例业务对象有效期间'); await field(page, 'priority').fill('1');
    await page.locator('#definition-form [name="propertyIds"][value="partner-quantity"]').check(); await page.locator('#definition-form [name="dependsOnRuleIds"][value="rule-partner-quantity"]').check(); await save(page);
    const added = (await stored(page)).working.rules.find(r => r.key === 'browser_conflict_rule');
    await edit(page, 'rules', 'rule-partner-quantity'); await page.locator(`#definition-form [name="dependsOnRuleIds"][value="${added.id}"]`).check(); await save(page);
    await act(page, 'rule-check', '#main-content').click(); assert.match(await content(body(page)), /候选冲突/); assert.match(await content(body(page)), /规则依赖循环|依赖循环/); assert.match(await content(body(page)), /消费者/); await close(page);
    await act(page, 'release', '#main-content').click(); await act(page, 'check-model').click(); assert.equal(await act(page, 'publish-model').isDisabled(), true); assert.match(await content(body(page)), /规则依赖循环/); await close(page);
    await edit(page, 'rules', 'rule-partner-quantity'); await page.locator(`#definition-form [name="dependsOnRuleIds"][value="${added.id}"]`).uncheck(); await save(page);
    await edit(page, 'rules', added.id); await field(page, 'priority').fill('2'); await save(page);
    await act(page, 'rule-check', '#main-content').click(); assert.match(await content(body(page)), /未发现显式依赖缺失、循环或同级同范围候选冲突/); await close(page);
    await act(page, 'release', '#main-content').click(); await act(page, 'check-model').click(); assert.equal(await act(page, 'publish-model').isEnabled(), true); assert.equal((await stored(page)).releases.length, 1);
  });

  await check('object semantic independent publication and explicit reference update remain separate', async page => {
    const before = await stored(page); await edit(page, 'semantics', 'partner'); await field(page, 'definition').fill('浏览器验收：统一业务伙伴定义。'); await field(page, 'changeNote').fill('独立发布示例修改'); await save(page, true);
    assert.match(await content(body(page)), /与企业存在明确业务往来/); await act(page, 'semantic-version').filter({ hasText: '修改草稿' }).click(); assert.match(await content(body(page)), /浏览器验收：统一业务伙伴定义/);
    await act(page, 'semantic-release').click(); assert.equal(await act(page, 'semantic-publish').isDisabled(), true); await act(page, 'semantic-check').click(); assert.equal(await act(page, 'semantic-publish').isEnabled(), true);
    await act(page, 'semantic-publish').click(); await confirm(page); await close(page);
    let state = await stored(page); assert.equal(state.semantics.items.find(s => s.id === 'partner').versions.length, 2); assert.deepEqual(state.working, before.working); assert.deepEqual(state.releases, before.releases);
    assert.equal(object(state).semanticRefs[0].version, '1.0');
    await page.locator('#main-content [data-action="semantic"][data-id="partner"]').first().click(); assert.match(await content(body(page)), /与企业存在明确业务往来/); assert.doesNotMatch(await content(body(page)), /浏览器验收：统一业务伙伴定义/); await close(page);
    await page.locator('#main-content [data-action="update-semantic-ref"][data-id="partner"]').click(); state = await stored(page); assert.equal(object(state).semanticRefs[0].version, '1.1'); assert.deepEqual(state.releases, before.releases);
    await page.locator('#main-content [data-action="unlink-semantic"][data-id="partner"]').click(); assert.equal(object(await stored(page)).semanticRefs.length, 0);
    await act(page, 'link-semantics', '#main-content').click(); await page.locator('#drawer input[name="semantic-ref"][value="partner"]').check(); await act(page, 'save-semantic-links').click(); assert.equal(object(await stored(page)).semanticRefs[0].version, '1.1');
  });

  await check('new semantic CRUD and specialized meaning editors remain linked to object workbench', async page => {
    await create(page, 'semantics'); await common(page, '验收语义', 'browser_semantic'); await field(page, 'definition').fill('验收定义'); await field(page, 'kind').selectOption('unit'); await field(page, 'settings.symbol').fill('个'); await field(page, 'settings.meaning').fill('独立业务单元'); await act(page, 'semantic-preview').click(); assert.match(await content(page.locator('#form-preview')), /3 个/); await save(page, true);
    let state = await stored(page); const added = state.semantics.items.find(s => s.draft?.key === 'browser_semantic'); assert.ok(added); assert.equal(added.versions.length, 0); await close(page);
    await go(page, 'semantics'); await page.locator(`#main-content [data-action="edit"][data-collection="semantics"][data-id="${added.id}"]`).click(); await field(page, 'description').fill('语义修改验收'); await save(page, true); await close(page);
    await page.locator(`#main-content [data-action="delete"][data-collection="semantics"][data-id="${added.id}"]`).click(); await confirm(page); state = await stored(page); assert.equal(state.semantics.items.some(s => s.id === added.id), false);
    for (const [id, expected] of [['status', /active/], ['natural-month', /2026-10-31/], ['active-count', /固定示例/], ['entity-key', /跨来源引用同一真实业务对象/]]) {
      await page.locator(`#main-content [data-action="semantic"][data-id="${id}"]`).click(); assert.match(await content(body(page)), expected); await close(page);
    }
  });

  await check('six semantic editors preserve independent history and validate specialized settings', async page => {
    const before = await stored(page); await go(page, 'semantics');
    for (const [id, kind] of [['partner', 'concept'], ['entity-key', 'term'], ['quantity-unit', 'unit'], ['status', 'enum'], ['natural-month', 'time'], ['active-count', 'metric']]) {
      await page.locator(`#main-content [data-action="edit"][data-collection="semantics"][data-id="${id}"]`).click();
      await field(page, 'description').fill('工作台编辑验收：' + kind); await field(page, 'changeNote').fill('维护示例含义与口径');
      if (kind === 'unit') { await field(page, 'settings.symbol').fill('个'); await field(page, 'settings.meaning').fill('一个独立业务单元'); }
      if (kind === 'enum') { await page.locator('#drawer [data-action="row-add"][data-array="settings.values"]').click(); await field(page, 'settings.values.2.value').fill('pending'); await field(page, 'settings.values.2.label').fill('待核对'); await page.locator('#drawer [data-action="row-up"][data-array="settings.values"][data-index="2"]').click(); assert.equal(await field(page, 'settings.values.1.value').inputValue(), 'pending'); }
      if (kind === 'time') { await field(page, 'settings.end').fill('2026-09-30'); await act(page, 'semantic-preview').click(); assert.match(await content(page.locator('#definition-errors')), /结束日期不能早于/); await field(page, 'settings.end').fill('2026-11-30'); }
      if (kind === 'metric') { await field(page, 'settings.include').fill(''); await act(page, 'semantic-preview').click(); assert.match(await content(page.locator('#definition-errors')), /纳入条件/); await field(page, 'settings.include').fill('验收有效业务对象'); }
      if (['unit', 'enum', 'time', 'metric'].includes(kind)) { await act(page, 'semantic-preview').click(); assert.ok((await content(page.locator('#form-preview'))).length > 0); }
      await save(page, true); await close(page);
      const state = await stored(page), entry = state.semantics.items.find(s => s.id === id); assert.equal(entry.draft.description, '工作台编辑验收：' + kind); assert.deepEqual(entry.versions, before.semantics.items.find(s => s.id === id).versions);
    }
    assert.deepEqual((await stored(page)).working, before.working);
  });

  await check('semantic source and all three mapping types support editing and release blocking', async page => {
    await edit(page, 'semantics', 'partner');
    assert.equal(await field(page, 'mappings.0.sourceType').inputValue(), 'system'); assert.equal(await field(page, 'mappings.1.sourceType').inputValue(), 'ontology'); assert.equal(await field(page, 'mappings.2.sourceType').inputValue(), 'knowledge');
    await field(page, 'source.title').fill('工作台验收示例资料'); await field(page, 'source.version').fill('v2'); await field(page, 'source.excerpt').fill('示例引用片段，保持资料与定义分别呈现。');
    for (let index = 0; index < 3; index++) await field(page, `mappings.${index}.note`).fill('工作台验收对应说明 ' + index);
    await page.locator('#drawer [data-action="row-add"][data-array="mappings"]').click(); await field(page, 'mappings.3.sourceTerm').fill('临时新增示例词汇'); await page.locator('#drawer [data-action="row-remove"][data-array="mappings"][data-index="3"]').click();
    await field(page, 'mappings.2.status').selectOption('pending'); await save(page, true); await act(page, 'semantic-release').click(); await act(page, 'semantic-check').click(); assert.equal(await act(page, 'semantic-publish').isDisabled(), true); assert.match(await content(body(page)), /仍待核对/);
    let state = await stored(page), draft = state.semantics.items.find(s => s.id === 'partner').draft; assert.equal(draft.source.title, '工作台验收示例资料'); assert.equal(draft.mappings.length, 3); await close(page);
    await edit(page, 'semantics', 'partner'); await field(page, 'mappings.2.status').selectOption('confirmed'); await field(page, 'source.available').selectOption('false'); await save(page, true); await act(page, 'semantic-release').click(); assert.match(await content(body(page)), /依据来源不可用/); assert.equal(await act(page, 'semantic-publish').isDisabled(), true);
  });

  await check('data preview retains raw sources and published query meaning despite draft edits', async page => {
    await tab(page, 'data'); const beforeText = await content(page.locator('.object-panel')); assert.match(beforeText, /模型定义：1.0/); assert.match(beforeText, /采用值：8/); assert.match(beforeText, /原值：11/);
    const before = await stored(page); await tab(page, 'rules'); await edit(page, 'valueRules', 'value-partner-quantity'); await field(page, 'authoritativeSourceId').selectOption('source-b'); await save(page); await tab(page, 'data');
    assert.match(await content(page.locator('.object-panel')), /采用值：8/); assert.deepEqual((await stored(page)).sources, before.sources);
    await page.locator('#main-content [data-action="exception"]').click(); await page.locator('#exception-note').fill('示例差异已核对，保留各源事实。'); await act(page, 'save-exception').click();
    const state = await stored(page); assert.equal(state.exceptions[0].resolution.note, '示例差异已核对，保留各源事实。'); assert.deepEqual(state.sources, before.sources);
  });

  await check('exception revisions retain value evidence history and restore unavailable source scenario', async page => {
    const initial = await stored(page); await tab(page, 'data'); await act(page, 'exception', '#main-content').click(); await page.locator('#exception-note').fill('第一轮：来源差异已核对'); await page.locator('#exception-scope').fill('第一轮示例范围'); await act(page, 'save-exception').click();
    let state = await stored(page), first = state.exceptions[0].resolution; assert.equal(first.before.adoptedValue, 8); assert.equal(first.after.adoptedValue, 8); assert.match(first.explanation, /结论不覆盖来源事实/);
    await panel(page); await page.locator('#demo-source').selectOption('unavailable'); await act(page, 'exception', '#main-content').click(); assert.equal(await page.locator('#exception-note').inputValue(), '第一轮：来源差异已核对'); assert.equal(await page.locator('#exception-scope').inputValue(), '第一轮示例范围');
    await page.locator('#exception-note').fill('第二轮：权威来源不可用，保留原值待核对'); await page.locator('#exception-scope').fill('第二轮来源不可用范围'); await act(page, 'save-exception').click();
    state = await stored(page); assert.equal(state.exceptions[0].resolutionHistory.length, 1); assert.deepEqual(state.exceptions[0].resolutionHistory[0], first); assert.equal(state.exceptions[0].resolution.before.adoptedValue, null); assert.equal(state.exceptions[0].resolution.after.adoptedValue, null); assert.match(state.exceptions[0].resolution.after.reason, /权威来源不可用/); assert.equal(state.exceptions[0].resolution.after.definitionVersion, '1.0');
    assert.match(await content(page.locator('.object-panel')), /核对前采用值：无法形成有效值/); assert.match(await content(page.locator('.object-panel')), /上次.*本次|跨次查询/);
    assert.deepEqual(state.working, initial.working); assert.deepEqual(state.releases, initial.releases); assert.deepEqual(state.sources.map(s => s.entities), initial.sources.map(s => s.entities));
    await page.reload({ waitUntil: 'networkidle' }); await tab(page, 'data'); await panel(page); assert.equal(await page.locator('#demo-source').inputValue(), 'unavailable'); assert.match(await content(page.locator('.query-result').filter({ hasText: '业务数量' })), /采用值：无法形成有效值/);
    const history = page.locator('.rule-card').filter({ hasText: '业务伙伴数量来源差异' }).locator('details'); await history.locator('summary').click(); assert.match(await content(history), /第一轮：来源差异已核对/); assert.match(await content(history), /采用值|依据/);
  });

  await check('unavailable authority keeps raw values and three consumer contracts stay identical', async page => {
    await tab(page, 'data'); assert.match(await content(page.locator('.object-panel')), /采用值：8/); const before = await stored(page);
    await panel(page); await page.locator('#demo-source').selectOption('unavailable');
    const quantity = page.locator('.query-result').filter({ hasText: '业务数量' }); assert.match(await content(quantity), /采用值：无法形成有效值/); assert.match(await content(quantity), /原值：11/); assert.match(await content(quantity), /权威来源不可用.*不自动替代/);
    await panel(page); await page.locator('#demo-source').selectOption('normal'); assert.match(await content(page.locator('.object-panel')), /采用值：8/);
    const contract = await page.locator('#contract-reference').inputValue();
    for (const consumer of ['application', 'analysis', 'agent']) { await page.locator(`#main-content [data-action="consumer"][data-value="${consumer}"]`).click(); assert.equal(await page.locator('#contract-reference').inputValue(), contract); assert.equal(await page.locator(`#main-content .primary[data-action="consumer"][data-value="${consumer}"]`).count(), 1); }
    assert.match(contract, /模型版本：1.0/); assert.match(contract, /语义版本/); assert.match(contract, /规则版本/); assert.match(contract, /应用中心统一组织/);
    await act(page, 'copy-contract', '#main-content').click(); await page.waitForFunction(() => /复制|已选中/.test(document.getElementById('toast').textContent));
    assert.deepEqual((await stored(page)).sources.map(s => s.entities), before.sources.map(s => s.entities));
  });

  await check('record lookup distinguishes query absence from independent instance samples and identity grouping', async page => {
    const before = await stored(page); await tab(page, 'data'); await page.locator('#query-record').fill('partner-001'); await act(page, 'query', '#main-content').click();
    assert.match(await content(page.locator('.object-panel')), /已发布关系定义/); assert.match(await content(page.locator('.object-panel')), /独立关系演示样本/);
    await page.locator('#query-record').fill('missing-record-999'); await act(page, 'query', '#main-content').click(); assert.equal(await page.locator('.query-result').count(), 0); assert.match(await content(page.locator('.object-panel')), /没有找到该统一对象记录/); assert.match(await content(page.locator('.object-panel')), /固定样本并非来自企业系统/);
    await tab(page, 'rules'); await act(page, 'identity-check', '#main-content').click(); assert.match(await content(body(page)), /候选统一引用/); assert.match(await content(body(page)), /源记录标识/); assert.match(await content(body(page)), /维护位置/);
    await page.locator('#drawer [data-action="identity-mode"][data-mode="split"]').click(); assert.match(await content(body(page)), /候选分组/); assert.match(await content(body(page)), /解除绑定前核对/);
    await act(page, 'record-impact').click(); const state = await stored(page); assert.deepEqual(state.working, before.working); assert.deepEqual(state.sources, before.sources); assert.deepEqual(state.releases, before.releases); assert.equal(state.logs.at(-1).action, 'professional-impact-review');
  });

  await check('model check publish comparison and restore preserve prior snapshots and source facts', async page => {
    const before = await stored(page); await edit(page, 'objects', 'partner'); await field(page, 'description').fill('待发布的对象模型描述。'); await save(page);
    await act(page, 'release', '#main-content').click(); await page.locator('#release-scope').fill('浏览器验收 / 新使用者'); await page.locator('#release-note').fill('模型发布验收'); assert.equal(await act(page, 'publish-model').isDisabled(), true);
    await act(page, 'check-model').click(); assert.equal(await act(page, 'publish-model').isEnabled(), true); await act(page, 'publish-model').click(); await confirm(page);
    let state = await stored(page); assert.equal(state.releases.length, 2); assert.equal(state.releases[1].version, '1.1'); assert.deepEqual(state.releases[0], before.releases[0]); assert.deepEqual(state.sources, before.sources);
    await page.locator('#main-content [data-action="compare"][data-version="1.0"]').click(); assert.match(await content(body(page)), /待发布的对象模型描述/); await close(page);
    await page.locator('#main-content [data-action="restore"][data-version="1.0"]').click(); await confirm(page); state = await stored(page); assert.deepEqual(state.working, before.working); assert.equal(state.releases.length, 2); assert.deepEqual(state.sources, before.sources); assert.equal(state.review, null);
  });

  await check('release arrangement is checked before publication and retirement records only impacts', async page => {
    const before = await stored(page); await edit(page, 'objects', 'partner'); await field(page, 'description').fill('生效安排与停用核对验收'); await save(page);
    await act(page, 'release', '#main-content').click(); await page.locator('#release-arrangement').fill('2026-10-20 09:00，模拟只适用于新任务'); await act(page, 'check-model').click();
    await page.locator('#release-arrangement').fill('2026-10-21 09:00，模拟只适用于新任务'); await act(page, 'publish-model').click(); await confirm(page); assert.equal((await stored(page)).releases.length, 1); assert.match(await content(body(page)), /请先核对当前草稿/);
    await page.locator('#release-arrangement').fill('2026-10-21 09:00，模拟只适用于新任务'); await act(page, 'check-model').click(); await act(page, 'publish-model').click(); await confirm(page);
    let state = await stored(page); assert.match(state.releases[1].note, /生效安排：2026-10-21 09:00/);
    await page.locator('#main-content [data-action="retire-impact"][data-version="1.0"]').click(); assert.match(await content(body(page)), /消费者引用与需核对项/); assert.match(await content(body(page)), /运行任务保持启动时的流程版本/); const snapshotsBefore = state.releases;
    await act(page, 'record-impact').click(); state = await stored(page); assert.deepEqual(state.releases, snapshotsBefore); assert.deepEqual(state.sources, before.sources); assert.equal(state.logs.at(-1).action, 'professional-impact-review');
    await page.locator('#main-content [data-action="restore"][data-version="1.0"]').click(); await confirm(page); assert.deepEqual((await stored(page)).working, before.working); assert.deepEqual((await stored(page)).releases, snapshotsBefore);
  });

  await check('release basis changes invalidate review before the changed basis is published', async page => {
    const before = await stored(page); await act(page, 'release', '#main-content').click(); await page.locator('#release-basis').fill('示例资料依据 v1：人员说明与当前来源对应'); await act(page, 'check-model').click();
    await page.locator('#release-basis').fill('示例资料依据 v2：补充范围说明'); await act(page, 'publish-model').click(); await confirm(page); assert.equal((await stored(page)).releases.length, 1); assert.match(await content(body(page)), /请先核对当前草稿/);
    await page.locator('#release-basis').fill('示例资料依据 v2：补充范围说明'); await act(page, 'check-model').click(); await act(page, 'publish-model').click(); await confirm(page);
    const state = await stored(page); assert.equal(state.releases.length, 2); assert.match(state.releases[1].note, /变更依据：示例资料依据 v2：补充范围说明/); assert.deepEqual(state.releases[0], before.releases[0]); assert.deepEqual(state.sources, before.sources);
  });

  await check('blank release note basis or arrangement blocks checking until each field is restored', async page => {
    const initial = await stored(page); await act(page, 'release', '#main-content').click();
    const originals = {};
    for (const selector of ['#release-note', '#release-basis', '#release-arrangement']) originals[selector] = await page.locator(selector).inputValue();
    for (const [selector, explanation] of [['#release-note', /变更说明/], ['#release-basis', /来源依据/], ['#release-arrangement', /生效安排/]]) {
      await page.locator(selector).fill(''); await act(page, 'check-model').click(); assert.equal(await page.locator(selector).inputValue(), '', 'Empty user input must remain visible after validation.'); assert.equal(await act(page, 'publish-model').isDisabled(), true); assert.match(await content(body(page)), explanation); assert.equal((await stored(page)).review, null);
      await page.locator(selector).fill(originals[selector]); await act(page, 'check-model').click(); assert.equal(await act(page, 'publish-model').isEnabled(), true);
    }
    await act(page, 'publish-model').click(); await confirm(page); const state = await stored(page); assert.equal(state.releases.length, 2); assert.deepEqual(state.releases[0], initial.releases[0]); assert.deepEqual(state.sources, initial.sources);
  });

  await check('retirement impact links actual sample records analyses and tasks to their proper historical versions', async page => {
    const initial = await stored(page); await edit(page, 'objects', 'partner'); await field(page, 'description').fill('迁移核对对象说明已修改'); await save(page); await edit(page, 'properties', 'partner-quantity'); await field(page, 'type').selectOption('string'); await field(page, 'description').fill('迁移核对：数量字段含义已改变'); await save(page); await go(page, 'versions');
    const impactTable = heading => body(page).locator('h4').filter({ hasText: heading }).locator('xpath=following-sibling::div[1]');
    await page.locator('#main-content [data-action="retire-impact"][data-version="1.0"]').click();
    const records = impactTable('固定示例已有记录').locator('tbody tr').filter({ hasText: '业务伙伴' }); assert.equal(await records.count(), 3); assert.match(await content(records.first()), /partner-001/); assert.match(await content(records.first()), /业务类型/); assert.match(await content(records.first()), /原始事实未改变/);
    const analysis = impactTable('固定分析引用').locator('tbody tr').filter({ hasText: '业务伙伴' }); assert.match(await content(analysis), /模型 1.0/); assert.match(await content(analysis), /决定是否重算/);
    const tasks = impactTable('固定运行任务样本').locator('tbody tr').filter({ hasText: '业务伙伴' }); assert.match(await content(tasks), /固定启动模型参考：1.0/); assert.match(await content(tasks), /保持启动版本与已完成动作/); assert.match(await content(tasks), /未真实启动/); await close(page);
    await act(page, 'release', '#main-content').first().click(); await act(page, 'check-model').click(); await act(page, 'publish-model').click(); await confirm(page); await page.locator('#main-content [data-action="retire-impact"][data-version="1.1"]').click();
    const now = impactTable('逐对象定义变化').locator('tbody tr').filter({ hasText: '业务伙伴' }); assert.match(await content(now), /所选历史定义与当前草稿一致/);
    const startup = impactTable('固定运行任务样本').locator('tbody tr').filter({ hasText: '业务伙伴' }); assert.match(await content(startup), /固定启动模型参考：1.0/); assert.doesNotMatch(await content(startup), /固定启动模型参考：1.1/); assert.match(await content(startup), /业务类型/);
    await impactTable('固定运行任务样本').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(output, 'migration.png'), animations: 'disabled' });
    const state = await stored(page); assert.deepEqual(state.sources, initial.sources); assert.deepEqual(state.releases[0], initial.releases[0]);
  });

  await check('changed release notes invalidate the previous model check', async page => {
    await act(page, 'release', '#main-content').click(); await act(page, 'check-model').click(); assert.equal(await act(page, 'publish-model').isEnabled(), true);
    await page.locator('#release-note').fill('核对后修改了发布说明'); await act(page, 'publish-model').click(); await confirm(page);
    assert.equal((await stored(page)).releases.length, 1); assert.match(await content(body(page)), /请先核对当前草稿/);
  });

  await check('model comparison displays deep property changes with concrete before and after values', async page => {
    await edit(page, 'properties', 'partner-quantity'); await field(page, 'description').fill('深字段差异验收：统计单位已核对。'); await field(page, 'type').selectOption('string'); await save(page);
    await go(page, 'versions'); await page.locator('#main-content [data-action="compare"][data-version="1.0"]').click();
    const diff = await content(body(page)); assert.match(diff, /深字段差异验收：统计单位已核对/); assert.match(diff, /number|数值/); assert.match(diff, /string|文本/); assert.match(diff, /本体属性|业务数量/);
  });

  await check('model comparison detects action parameter order without field edits', async page => {
    await edit(page, 'actions', 'maintain-partner'); await page.locator('#drawer [data-action="row-add"][data-array="parameters"]').click(); await field(page, 'parameters.1.name').fill('reason'); await field(page, 'parameters.1.type').selectOption('string'); await save(page);
    await act(page, 'release', '#main-content').click(); await act(page, 'check-model').click(); await act(page, 'publish-model').click(); await confirm(page);
    await select(page); await edit(page, 'actions', 'maintain-partner'); await page.locator('#drawer [data-action="row-up"][data-array="parameters"][data-index="1"]').click(); await save(page);
    await go(page, 'versions'); await page.locator('#main-content [data-action="compare"][data-version="1.1"]').click();
    const diff = await content(body(page)); assert.doesNotMatch(diff, /选择的定义内容一致/); assert.match(diff, /参数|顺序/); assert.match(diff, /reason/);
  });

  await check('definition deletion reports object action and source binding dependencies', async page => {
    const before = await stored(page); await page.locator('#main-content [data-action="delete"][data-collection="objects"][data-id="partner"]').click(); assert.match(await content(body(page)), /定义仍|先调整引用/); assert.match(await content(body(page)), /业务伙伴信息核对流程|引用该业务对象/); await close(page);
    await tab(page, 'actions'); await page.locator('#main-content [data-action="delete"][data-collection="actions"][data-id="maintain-partner"]').click(); assert.match(await content(body(page)), /流程步骤引用该业务动作/); await close(page);
    await tab(page, 'bindings'); await page.locator('#main-content [data-action="delete"][data-collection="bindings"][data-id="binding-partner-source-a"]').click(); assert.match(await content(body(page)), /取值规则依赖/); await close(page);
    assert.deepEqual((await stored(page)).working, before.working); assert.deepEqual((await stored(page)).sources, before.sources);
    await tab(page, 'semantics'); await page.locator('#main-content [data-action="unlink-semantic"][data-id="partner"]').click(); assert.equal(object(await stored(page)).semanticRefs.length, 0);
    await go(page, 'semantics'); await page.locator('#main-content [data-action="delete"][data-collection="semantics"][data-id="partner"]').click();
    assert.equal(await page.locator('#confirm-dialog').isVisible(), false, 'Published historical references block deletion before a destructive confirmation.'); assert.match(await content(page.locator('#drawer .dependency-list')), /已发布 v1.0/); assert.match(await content(page.locator('#drawer .dependency-list')), /业务伙伴/); await close(page);
    const protectedState = await stored(page); assert.ok(protectedState.semantics.items.some(s => s.id === 'partner')); assert.deepEqual(protectedState.releases, before.releases); await select(page); await tab(page, 'data'); assert.match(await page.locator('#contract-reference').inputValue(), /partner \/ 1.0/); assert.doesNotMatch(await content(page.locator('.object-panel')), /引用版本不可用/);
  });

  await check('referenced property deletion retains property and gives dependency evidence', async page => {
    const before = await stored(page); await tab(page, 'properties'); await page.locator('#main-content [data-action="delete"][data-collection="properties"][data-id="partner-name"]').click();
    if (await page.locator('#confirm-dialog').isVisible()) await confirm(page);
    const evidence = (await content(body(page))) + (await content(page.locator('#toast')));
    assert.match(evidence, /来源映射引用该属性|对象识别引用该属性|动作参数引用该属性/); assert.deepEqual(object(await stored(page)).properties, object(before).properties);
  });

  await check('all four natural language candidate kinds require explicit apply or reject before draft change', async page => {
    const before = await stored(page); await act(page, 'natural', '#main-content').click(); await page.locator('#natural-input').fill('业务伙伴需要协作对象，数量必须核对。'); await act(page, 'propose').click();
    let state = await stored(page); assert.equal(state.candidates.length, 4); assert.deepEqual(new Set(state.candidates.map(c => c.kind)), new Set(['object', 'relation', 'rule', 'flow'])); assert.deepEqual(state.working, before.working); assert.match(await content(page.locator('#natural-candidates')), /待澄清/);
    for (const kind of ['object', 'relation', 'rule', 'flow']) { const candidate = state.candidates.find(c => c.kind === kind); await page.locator(`#drawer [data-action="apply-candidate"][data-id="${candidate.id}"]`).click(); }
    state = await stored(page); for (const collection of ['objects', 'relations', 'rules', 'flows']) assert.equal(state.working[collection].length, before.working[collection].length + 1); assert.ok(state.candidates.every(c => c.status === 'applied'));
    await act(page, 'propose').click(); state = await stored(page); const rejectId = state.candidates.at(-1).id, workingBeforeReject = state.working;
    await page.locator(`#drawer [data-action="reject-candidate"][data-id="${rejectId}"]`).click(); state = await stored(page); assert.equal(state.candidates.at(-1).status, 'rejected'); assert.deepEqual(state.working, workingBeforeReject); assert.deepEqual(state.releases, before.releases);
    await close(page); await go(page, 'graph'); assert.equal(await page.locator('.graph-node').count(), 4); assert.equal(await page.locator('.graph-edge').count(), 3);
  });

  await check('candidate failure resource context and editable clarification remain separate from model application', async page => {
    await select(page, 'resource'); const initial = await stored(page); await act(page, 'natural', '#main-content').click(); await page.locator('#natural-input').fill('业务资源需要校验数量并明确异常处理。'); await page.locator('#natural-basis').fill('虚构资源说明 v2 / 数量口径段'); await page.locator('#candidate-scenario').selectOption('failure'); await act(page, 'propose').click(); assert.match(await content(page.locator('#toast')), /模拟候选生成失败/); assert.deepEqual(await stored(page), initial); assert.equal(await page.locator('#natural-basis').inputValue(), '虚构资源说明 v2 / 数量口径段');
    await page.locator('#candidate-scenario').selectOption('normal'); await act(page, 'propose').click(); let state = await stored(page); const rule = state.candidates.find(c => c.kind === 'rule'); assert.equal(rule.data.objectId, 'resource'); assert.match(rule.basis, /虚构资源说明 v2/); assert.equal(state.candidates.find(c => c.kind === 'relation').data.from, 'resource'); assert.equal(state.candidates.find(c => c.kind === 'flow').data.objectId, 'resource'); assert.deepEqual(state.working, initial.working); assert.deepEqual(state.releases, initial.releases);
    await page.locator(`#drawer [data-action="edit-candidate"][data-id="${rule.id}"]`).click(); await field(page, 'name').fill('资源数量候选修订'); await field(page, 'expression').fill('quantity >= 1'); await field(page, 'priority').fill('2'); await field(page, 'candidateClarification').fill('仅适用于示例资源，例外必须保留依据'); await page.locator('#save-definition').click(); await page.locator('#natural-input').waitFor();
    state = await stored(page); const revised = state.candidates.find(c => c.id === rule.id); assert.equal(revised.status, 'pending'); assert.equal(revised.revised, true); assert.equal(revised.data.expression, 'quantity >= 1'); assert.equal(revised.question, '仅适用于示例资源，例外必须保留依据'); assert.equal(revised.basis, rule.basis); assert.deepEqual(state.working, initial.working); assert.deepEqual(state.releases, initial.releases);
    await page.locator(`#drawer [data-action="apply-candidate"][data-id="${rule.id}"]`).click(); state = await stored(page); const applied = state.working.rules.find(r => r.name === '资源数量候选修订'); assert.ok(applied); assert.equal(applied.objectId, 'resource'); assert.equal(applied.expression, 'quantity >= 1'); assert.equal(state.working.rules.length, initial.working.rules.length + 1); assert.deepEqual(state.releases, initial.releases); assert.deepEqual(state.sources, initial.sources);
  });

  await check('viewer and no-publish roles prevent edits or publication while retaining browsing', async page => {
    await role(page, 'viewer'); assert.equal(await page.locator('#main-content [data-action="edit"][data-collection="objects"]').first().isDisabled(), true); await go(page, 'graph'); assert.equal(await page.locator('.graph-node').count(), 3);
    await select(page); await role(page, 'no-publish'); await edit(page, 'objects', 'partner'); await field(page, 'description').fill('无发布权限的模拟维护'); await save(page);
    await act(page, 'release', '#main-content').click(); await act(page, 'check-model').click(); assert.equal(await act(page, 'publish-model').isDisabled(), true); assert.equal((await stored(page)).releases.length, 1);
  });

  await check('empty loading failure and simulated save failure remain recoverable', async page => {
    await panel(page); await page.locator('#demo-scenario').selectOption('empty'); assert.match(await content(page.locator('#main-content')), /暂无本体定义/); await act(page, 'retry', '#main-content').click();
    await panel(page); await page.locator('#demo-scenario').selectOption('error'); assert.match(await content(page.locator('#main-content')), /模拟加载失败/); await act(page, 'retry', '#main-content').click();
    await panel(page); await page.locator('#save-failure').check(); const before = await stored(page); await edit(page, 'objects', 'partner'); await field(page, 'description').fill('不应写入的修改'); await page.locator('#save-definition').click(); assert.match(await content(page.locator('#definition-errors')), /模拟保存失败/); assert.deepEqual((await stored(page)).working, before.working);
  });

  await check('unsaved editor exit supports continue discard save and subsequent navigation', async page => {
    await edit(page, 'objects', 'partner'); await field(page, 'description').fill('本次即将放弃的修改'); await page.locator('#drawer-close').click(); await confirm(page, 'cancel'); assert.ok(await page.locator('#definition-form').isVisible());
    await page.locator('#drawer-close').click(); await confirm(page, 'discard'); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' }); await go(page, 'graph'); assert.equal(await page.locator('#confirm-dialog').isVisible(), false);
    await select(page); await edit(page, 'objects', 'partner'); await field(page, 'description').fill('保存并离开的模型修改'); await page.locator('#drawer-close').click(); await confirm(page, 'save'); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' }); assert.equal(object(await stored(page)).description, '保存并离开的模型修改');
  });

  await check('local refresh retains edits and storage failure warns without overwriting old prototype state', async page => {
    await page.evaluate(() => localStorage.setItem('metaontoos-prototype-onto01-v1', '{"label":"untouched prior prototype sample"}'));
    await edit(page, 'objects', 'partner'); await field(page, 'description').fill('刷新后保留的工作台示例'); await save(page); await page.reload({ waitUntil: 'networkidle' }); assert.equal(object(await stored(page)).description, '刷新后保留的工作台示例');
    assert.equal(await page.evaluate(() => localStorage.getItem('metaontoos-prototype-onto01-v1')), '{"label":"untouched prior prototype sample"}');
    await page.evaluate(() => { Storage.prototype.setItem = function () { throw new DOMException('Simulated storage failure', 'QuotaExceededError'); }; });
    await edit(page, 'objects', 'partner'); await field(page, 'description').fill('无法持久化的修改'); await save(page); assert.match(await content(page.locator('#toast')), /本地保存不可用/);
  });

  await check('desktop object workbench graph screenshots and keyboard modal focus', async page => {
    await noOverflow(page); await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    await edit(page, 'objects', 'partner'); await page.locator('#save-definition').focus(); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.id), 'drawer-close'); await page.keyboard.press('Escape'); await page.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
    await go(page, 'graph'); await noOverflow(page); await page.screenshot({ path: path.join(output, 'graph.png'), fullPage: true, animations: 'disabled' });
    await act(page, 'zoom-in', '#main-content').click(); assert.match(await content(page.locator('.graph-toolbar')), /110%/); await act(page, 'zoom-reset', '#main-content').click(); assert.match(await content(page.locator('.graph-toolbar')), /100%/);
  });

  await check('mobile pages object tabs and nested definition forms have no page overflow', async page => {
    await noOverflow(page); await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    for (const name of ['properties', 'semantics', 'relations', 'actions', 'bindings', 'rules', 'data', 'versions']) { await tab(page, name); await noOverflow(page); }
    await edit(page, 'flows', 'partner-maintenance'); await noOverflow(page); await close(page);
    for (const name of ['graph', 'semantics', 'actions', 'bindings', 'versions']) { await go(page, name); await noOverflow(page); }
    await go(page, 'actions'); await page.locator('#main-content [data-action="action-preview"][data-id="maintain-partner"]').click(); await noOverflow(page); await close(page);
    await go(page, 'versions'); await page.locator('#main-content [data-action="retire-impact"][data-version="1.0"]').click(); await noOverflow(page); await close(page);
  }, mobile);
  report.sourceAfter = await fingerprints(); report.sourceChanged = JSON.stringify(report.sourceBefore) !== JSON.stringify(report.sourceAfter);
  report.passed = report.checks.filter(c => c.status === 'passed').length; report.failed = report.checks.filter(c => c.status === 'failed').length;
  report.ok = report.failed === 0 && report.consoleErrors.length === 0 && report.pageErrors.length === 0 && report.externalRequests.length === 0 && report.resourceErrors.length === 0 && !report.sourceChanged;
}

main().catch(error => { report.ok = false; report.fatalError = error.message; process.stdout.write('FATAL ' + error.message + '\n'); }).finally(async () => {
  if (browser) await browser.close(); if (server) await new Promise(resolve => server.close(resolve)); await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ ok: report.ok, passed: report.passed, failed: report.failed, consoleErrors: report.consoleErrors.length, pageErrors: report.pageErrors.length, externalRequests: report.externalRequests.length }) + '\n'); process.exitCode = report.ok ? 0 : 1;
});
