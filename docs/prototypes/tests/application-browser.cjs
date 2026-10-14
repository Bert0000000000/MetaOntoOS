/* Run with: node docs/prototypes/tests/application-browser.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const output = path.resolve(root, process.env.APPLICATION_TEST_OUTPUT || 'verification/application-ownership/regression');
const storageKey = 'metaontoos-application-center-v1';
const desktop = { width: 1536, height: 1080 }, mobile = { width: 390, height: 844 };
const workRoutes = ['overview', 'flows', 'forms', 'ontology', 'designer', 'records', 'analysis', 'tasks', 'actions', 'api', 'releases', 'collaboration'];
const filter = process.env.APPLICATION_TEST_FILTER ? new RegExp(process.env.APPLICATION_TEST_FILTER) : null;
const report = { label: '应用资源归属纠正后的应用中心浏览器回归', generatedAt: new Date().toISOString(), selection: filter ? { mode: 'filtered', expression: filter.source } : { mode: 'full' }, totalChecks: 0, filteredOut: 0, checks: [], consoleErrors: [], pageErrors: [], resourceErrors: [], requestFailures: [], externalRequests: [], limitations: ['每项使用独立浏览器 context 和初始本地示例，不依赖其他用例的状态。', '所有数据、身份、权限、AI、发布与执行均为模拟；浏览器验收不代表真实服务接入、用户确认或 40/40 功能覆盖。', '保留原 37 项路径意义；目录改为先选应用，工作主题扩展至 12 个（含应用详情 API），APP-02 嵌入入口改为表单管理，APP-05 改为应用内流程设计，APP-07 保留任务迁移。', '已发布快照排除草稿的场景使用隔离 localStorage 本体 fixture，仅增加未发布 working 标记，通过实际引用选择界面验证，不修改发布快照。', '生效流程 v2 与第二应用场景使用隔离 localStorage fixture，构造真实的应用内流程/表单 ID、已发布版本与应用发布快照；最终任务启动及应用隔离均由实际 UI 核验。', 'filtered 模式只证明选中的检查，filteredOut 不是通过或已验证。', 'checks.functions 是路径关联编号，不代表对应功能全部要求均已核验。'] };
const sourceFiles = ['application-center.html', 'assets/application-center.js', 'assets/application-center.css', 'assets/application-state.js', 'assets/application-resource-views.js', 'assets/application-flow-reference.js', 'assets/dsh-embed.js', 'assets/dsh-embed.css', 'assets/module-catalog.js', 'assets/ontology-state.js', 'assets/semantic-state.js', 'assets/prototype.css', 'index.html', 'assets/ontology-workbench.js', 'assets/ontology-forms.js', 'assets/ontology-inspection.js', 'assets/ontology-workbench.css'];
sourceFiles.push('assets/application-api.js', 'assets/application-api-views.js', 'assets/application-api.css');
let server, browser, origin;
async function fingerprints() { return Object.fromEntries(await Promise.all(sourceFiles.map(async file => [file, createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex')]))); }
async function start() {
  await fs.mkdir(output, { recursive: true });
  server = http.createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/application-center.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try {
      const contents = await fs.readFile(file), types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(contents);
    } catch (_) { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true });
}
async function check(name, functions, work, viewport = desktop) {
  report.totalChecks++;
  if (filter && !filter.test(name)) { report.filteredOut++; return; }
  const started = Date.now(), context = await browser.newContext({ viewport, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  page.on('console', event => { if (event.type() === 'error') report.consoleErrors.push({ check: name, message: event.text(), location: event.location().url }); });
  page.on('pageerror', error => report.pageErrors.push({ check: name, message: error.message }));
  page.on('requestfailed', request => report.requestFailures.push({ check: name, path: request.url(), error: request.failure()?.errorText }));
  page.on('response', response => { if (response.status() >= 400) report.resourceErrors.push({ check: name, status: response.status(), path: new URL(response.url()).pathname }); });
  await page.route('**/*', route => {
    const url = route.request().url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin) { report.externalRequests.push({ check: name, url }); return route.abort(); }
    return route.continue();
  });
  try {
    await page.goto(origin + '/application-center.html', { waitUntil: 'networkidle' });
    await page.locator('#application-search').waitFor();
    await work(page);
    report.checks.push({ name, functions, status: 'passed', durationMs: Date.now() - started }); process.stdout.write('PASS ' + name + '\n');
  } catch (error) {
    report.checks.push({ name, functions, status: 'failed', durationMs: Date.now() - started, error: error.message, stack: error.stack, url: page.url() });
    await page.screenshot({ path: path.join(output, 'failure-' + report.checks.length + '.png'), fullPage: true, animations: 'disabled' }).catch(() => {});
    process.stdout.write('FAIL ' + name + ': ' + error.message + '\n');
  } finally { await context.close(); }
}
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null') || window.ApplicationState.createDemo(), storageKey);
const text = locator => locator.textContent();
const action = (page, name, scope = '#main-content') => page.locator(`${scope} [data-do="${name}"]`);
const field = (page, name) => page.locator(`#app-form [name="${name}"]`);
const dialogAction = (page, name) => action(page, name, '#app-dialog');
async function go(page, route) { await page.locator(`#module-nav [data-route="${route}"]`).click(); }
async function open(page) { await action(page, 'open-app').first().click(); }
async function close(page) { await dialogAction(page, 'close').first().click(); await page.locator('#app-dialog').waitFor({ state: 'hidden' }); }
async function noOverflow(page) {
  const widths = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
  assert.ok(widths.document <= widths.viewport + 1, 'Horizontal page overflow: ' + JSON.stringify(widths));
}
async function submit(page) {
  await page.locator('#app-form button[type="submit"]').click();
  await page.locator('#app-form').waitFor({ state: 'hidden' });
}
async function reviewPanel(page) {
  const panel = page.locator('#review');
  if (await panel.getAttribute('open') === null) await panel.locator('summary').click();
}
async function newApplication(page, key = 'browser-demo') {
  await action(page, 'create-app').first().click();
  await field(page, 'name').fill('浏览器验收应用'); await field(page, 'key').fill(key);
  await field(page, 'purpose').fill('用于独立浏览器场景核验'); await submit(page);
  return key;
}
async function propose(page, { policy = 'manual', kind = 'update', origin = '人员', amount = 12345, name = '浏览器维护名称', taskId } = {}) {
  if (origin === '流程') await dialogAction(page, 'task-action').click();
  else if (origin === 'AI') await action(page, 'analysis-action').click();
  else { await go(page, 'records'); await action(page, kind === 'create' ? 'record-new' : 'new-action').first().click(); }
  await field(page, 'kind').selectOption(kind); await field(page, 'policy').selectOption(policy);
  await field(page, 'name').fill(name); await field(page, 'amount').fill(String(amount));
  await submit(page); assert.match(await text(page.locator('#app-dialog-title')), /业务动作协调/);
  const item = (await stored(page)).actions.at(-1); assert.equal(item.origin, origin);
  if (taskId) assert.equal(item.taskId, taskId); return item.id;
}
async function execute(page, scenario = 'success') {
  await dialogAction(page, 'action-review').click();
  if (await dialogAction(page, 'action-approve').count()) await dialogAction(page, 'action-approve').click();
  await page.locator('#app-dialog [name="result-scenario"]').selectOption(scenario);
  await dialogAction(page, 'action-execute').click();
}
async function task(page, id = 'task-1') {
  await go(page, 'tasks'); await page.locator(`#main-content [data-do="task-detail"][data-id="${id}"]`).first().click();
}
async function analyze(page, method = 'explain') {
  await go(page, 'analysis'); await action(page, 'analyze').click();
  await field(page, 'question').fill('核对来源差异并提出可解释的候选行动'); await field(page, 'method').selectOption(method); await submit(page);
}
async function publish(page, scope = '浏览器核验范围') {
  await go(page, 'releases'); await action(page, 'release-form').click();
  await field(page, 'scope').fill(scope); await field(page, 'confirmed').check(); await submit(page);
}
async function migrationForm(page) { await task(page); await dialogAction(page, 'migration').click(); await field(page, 'confirmed').check(); }
async function migrationTarget(page) {
  const state=await stored(page),taskId=await page.locator('#app-form').getAttribute('data-id'),item=state.tasks.find(task=>task.id===taskId),flow=state.flows.find(flow=>flow.id===item.flowId&&flow.appId===item.appId);
  const targetVersion=await field(page,'targetVersion').inputValue(),target=flow.versions.find(version=>version.version===targetVersion);
  assert.ok(target,'Migration must use an actual published version of this task flow');assert.notEqual(targetVersion,item.flowVersion);
  const versions=await field(page,'targetVersion').locator('option').evaluateAll(nodes=>nodes.map(node=>node.value));assert.deepEqual(versions,flow.versions.filter(version=>version.version!==item.flowVersion).map(version=>version.version));
  const options=await field(page,'position').locator('option').evaluateAll(nodes=>nodes.map(node=>({value:node.value,label:node.textContent})));
  assert.equal(options[0].value,'');assert.deepEqual(options.slice(1).map(option=>option.label),target.snapshot.steps.map(step=>step.name));
  target.snapshot.steps.forEach((step,index)=>assert.ok([step.id,step.name].includes(options[index+1].value),'Migration option must retain a real target step ID or name'));
  return {targetVersion,target,options};
}
async function selectMigrationPosition(page, stepId) {
  const {targetVersion,target,options}=await migrationTarget(page),step=target.snapshot.steps.find(step=>step.id===stepId);
  assert.ok(step,'Target step must exist in the selected published version');const option=options.find(option=>[step.id,step.name].includes(option.value)&&option.label===step.name);assert.ok(option);
  await field(page,'position').selectOption(option.value);return {targetVersion,step,position:option.value};
}
async function appFixture(page, kind) {
  await page.evaluate(({key,kind})=>{
    const state=window.ApplicationState.createDemo(),app=state.apps[0];
    if(kind==='flow-v2'){
      const flow=state.flows.find(flow=>flow.id==='FLOW-000001');
      if(!flow.versions.some(version=>version.version==='2.0'))throw new Error('Fixture requires an actual published flow v2');
      const release=window.ApplicationState.clone(app.releases[0]);release.version='2.0';release.snapshot.flowRefs=[{flowId:flow.id,version:'2.0'}];release.snapshot.refs=release.snapshot.refs.map(ref=>ref.kind==='flow'?{...ref,id:flow.id,flowId:flow.id,appId:app.id,version:'2.0'}:ref);release.snapshot.ai='已发布 v2 智能助手';app.releases.push(release);app.activeVersion='2.0';app.draft.ai='未发布草稿智能助手';
    }
    if(kind==='two-apps'){
      const clone=window.ApplicationState.clone,other=clone(app),flow=clone(state.flows[0]),form=clone(state.forms[0]);other.id='browser-b';other.key='browser-b';other.name='应用 B 隔离工作台';flow.id='FLOW-000002';form.id='FORM-000002';flow.appId=form.appId=other.id;
      for(const definition of [flow.draft,...flow.versions.map(version=>version.snapshot)]){definition.formId=form.id;for(const step of definition.steps)if(step.formId)step.formId=form.id;}
      for(const snapshot of [other.draft,...other.releases.map(release=>release.snapshot)]){snapshot.name=other.name;snapshot.flowRefs=[{flowId:flow.id,version:'1.0'}];snapshot.formRefs=[{formId:form.id,version:'1.0'}];snapshot.refs=snapshot.refs.map(ref=>ref.kind==='flow'?{...ref,id:flow.id,flowId:flow.id,appId:other.id}:ref);}
      state.apps.push(other);state.flows.push(flow);state.forms.push(form);
    }
    localStorage.setItem(key,JSON.stringify(state));
  },{key:storageKey,kind});
  await page.reload({waitUntil:'networkidle'});
}
async function verifyCases() {
  await check('initial rendered directory and explicit simulation scope', [], async page => {
    assert.equal(await text(page.locator('h1')), '业务应用目录');
    assert.match(await text(page.locator('.mode-badge')), /原型 · 示例数据/);
    assert.deepEqual(await page.locator('#module-nav [data-route]').evaluateAll(nodes => nodes.map(node => node.dataset.route)), ['catalog']);
    await noOverflow(page);
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    const dom = await page.evaluate(() => ({ title: document.title, text: document.body.innerText, controls: [...document.querySelectorAll('[data-do],[data-route],input,select,textarea')].map(element => ({ tag: element.tagName, id: element.id, action: element.dataset.do, route: element.dataset.route, name: element.getAttribute('name'), text: element.textContent, disabled: element.disabled })), demo: window.ApplicationState.createDemo() }));
    await fs.writeFile(path.join(output, 'load-dom.json'), JSON.stringify(dom, null, 2) + '\n');
  });
  await check('route reconnaissance preserves current application context', [], async page => {
    await open(page);
    assert.equal(await text(page.locator('h1')), '应用概览');
    assert.deepEqual(await page.locator('#module-nav [data-route]').evaluateAll(nodes => nodes.map(node => node.dataset.route)), ['catalog', ...workRoutes]);
    const routes = {};
    for (const route of workRoutes) {
      await go(page, route); await noOverflow(page);
      routes[route] = await page.evaluate(() => ({ title: document.querySelector('h1').textContent, text: document.querySelector('#main-content').innerText, controls: [...document.querySelectorAll('#main-content [data-do],#main-content input,#main-content select')].map(element => ({ tag: element.tagName, action: element.dataset.do, id: element.dataset.id, name: element.dataset.name, index: element.dataset.index, type: element.getAttribute('type'), text: element.textContent, disabled: element.disabled })) }));
      if (['designer', 'actions'].includes(route)) await page.screenshot({ path: path.join(output, route + '.png'), fullPage: true, animations: 'disabled' });
    }
    await fs.writeFile(path.join(output, 'route-dom.json'), JSON.stringify(routes, null, 2) + '\n');
  });
  await check('create application validates unique identity and draft edit persists without publication', ['APP-01.01','APP-08.01'], async page => {
    await action(page, 'create-app').first().click(); await field(page, 'name').fill('重复编码验收'); await field(page, 'key').fill('operations'); await field(page, 'purpose').fill('重复编码必须阻止');
    await page.locator('#app-form button[type="submit"]').click(); assert.match(await text(page.locator('#form-error')), /唯一/);
    await field(page, 'key').fill('browser-demo'); await submit(page);
    assert.equal((await stored(page)).apps.length, 2); assert.equal((await stored(page)).apps.at(-1).releases.length, 0);
    await action(page, 'edit-app').click(); await field(page, 'name').fill('浏览器草稿修订'); await field(page, 'purpose').fill('修订后的业务目的'); await submit(page);
    await page.reload({waitUntil:'networkidle'}); assert.match(await text(page.locator('#main-content')), /浏览器草稿修订/);
    assert.equal((await stored(page)).apps.at(-1).draft.purpose, '修订后的业务目的'); assert.equal((await stored(page)).apps.at(-1).status, 'draft');
  });
  await check('published ontology snapshot references exclude unreleased working definitions', ['APP-01.02','APP-01.04'], async page => {
    await page.evaluate(() => { const state = window.OntologyState.createDemo(); state.working.objects.push({id:'unreleased-browser-marker',name:'未发布浏览器对象',key:'unreleased_browser',properties:[],semanticRefs:[]}); localStorage.setItem('metaontoos-ontology-workbench-v2', JSON.stringify(state)); });
    await open(page); await action(page, 'references').click();
    assert.equal(await page.locator('#app-form [name="ref"][value="object:unreleased-browser-marker"]').count(), 0);
    const refs = page.locator('#app-form [name="ref"]'); assert.ok(await refs.count() > 3);
    await refs.first().check(); await refs.last().check(); await submit(page);
    const selected = (await stored(page)).apps[0].draft.refs; assert.ok(selected.length >= 2); assert.ok(selected.every(ref=>ref.status==='published'&&ref.version==='1.0'));
    assert.ok(!selected.some(ref=>ref.id==='unreleased-browser-marker')); assert.match(await text(page.locator('#main-content')), /已发布定义/);
  });
  await check('page creation editing component ordering removal and runtime preview use one draft', ['APP-02.01','APP-02.03','APP-08.01'], async page => {
    await open(page); await go(page,'designer'); const released = (await stored(page)).apps[0].releases[0].snapshot;
    await action(page,'page-new').click(); await field(page,'name').fill('浏览器表单'); await field(page,'type').selectOption('form'); await submit(page);
    let selected = (await stored(page)).apps[0].draft.pages.at(-1); assert.deepEqual(selected.components,['表单','业务动作']);
    await action(page,'page-edit').click(); await field(page,'name').fill('已修订浏览器表单'); await submit(page);
    await page.locator('[data-do="component-add"][data-name="关联对象"]').click();
    await page.locator('[data-do="component-up"][data-index="2"]').click();
    assert.deepEqual((await stored(page)).apps[0].draft.pages.at(-1).components,['表单','关联对象','业务动作']);
    await page.locator('[data-do="component-remove"][data-index="1"]').click();
    assert.deepEqual((await stored(page)).apps[0].draft.pages.at(-1).components,['表单','业务动作']);
    assert.deepEqual((await stored(page)).apps[0].releases[0].snapshot,released);
    await action(page,'preview').click(); assert.match(await text(page.locator('#app-dialog-body')), /已修订浏览器表单/); await close(page);
    await page.screenshot({path:path.join(output,'designer.png'),fullPage:true,animations:'disabled'});
  });
  await check('incomplete application publication is blocked with actionable configuration errors', ['APP-08.02','APP-08.03'], async page => {
    await newApplication(page); await go(page,'releases'); await action(page,'release-form').click(); await field(page,'confirmed').check();
    await page.locator('#app-form button[type="submit"]').click(); assert.match(await text(page.locator('#form-error')), /业务引用|应用页面|业务动作入口/);
    assert.equal((await stored(page)).apps.at(-1).status,'draft'); assert.equal((await stored(page)).apps.at(-1).releases.length,0);
  });
  await check('publish compare disable and rollback preserve existing tasks and business records', ['APP-08.02','APP-08.03','APP-08.04','APP-07.01'], async page => {
    await open(page); const before = await stored(page); await action(page,'edit-app').click(); await field(page,'name').fill('应用发布 v2 示例'); await submit(page); await publish(page);
    assert.equal((await stored(page)).apps[0].activeVersion,'2.0'); assert.equal((await stored(page)).apps[0].releases.at(-1).scope,'浏览器核验范围');
    await action(page,'release-compare').first().click(); assert.match(await text(page.locator('#app-dialog-body')), /应用发布 v2 示例/); await close(page);
    page.on('dialog',dialog=>dialog.accept()); await action(page,'disable-app').click(); assert.equal((await stored(page)).apps[0].status,'disabled');
    await action(page,'enable-app').click(); await page.locator('[data-do="rollback"][data-version="1.0"]').click();
    assert.equal((await stored(page)).apps[0].activeVersion,'1.0'); assert.equal((await stored(page)).apps[0].status,'published');
    assert.deepEqual((await stored(page)).tasks,before.tasks); assert.deepEqual((await stored(page)).records,before.records);
  });
  await check('object source differences and exception opinion preserve source facts and adopted value', ['APP-03.01','APP-03.02','APP-03.04'], async page => {
    await open(page); await go(page,'records'); const before = (await stored(page)).records[0];
    await action(page,'record-detail').first().click(); assert.match(await text(page.locator('#app-dialog-body')), /采用值依据|更新时间|写入位置/);
    assert.equal(await page.locator('#app-dialog tbody tr').count(),before.sources.length);
    await dialogAction(page,'exception-note').click(); await field(page,'note').fill('来源差异保留，需专业核对'); await submit(page);
    const after = (await stored(page)).records[0]; assert.equal(after.exceptionNote,'来源差异保留，需专业核对'); assert.deepEqual(after.sources,before.sources); assert.equal(after.amount,before.amount); assert.equal(after.adoptedSource,before.adoptedSource); assert.equal((await stored(page)).actions.length,0);
  });
  await check('manual record update waits for confirmation then applies successful business result', ['APP-03.03','APP-06.01','APP-06.02','APP-06.03','APP-06.04'], async page => {
    await open(page); const before=(await stored(page)).records[0]; const id=await propose(page);
    assert.deepEqual((await stored(page)).records[0],before); await dialogAction(page,'action-review').click(); assert.equal((await stored(page)).actions.at(-1).status,'待确认'); assert.deepEqual((await stored(page)).records[0],before);
    await dialogAction(page,'action-approve').click(); assert.equal((await stored(page)).actions.at(-1).confirmed,true); assert.deepEqual((await stored(page)).records[0],before);
    await dialogAction(page,'action-execute').click(); const after=await stored(page); assert.equal(after.actions.find(a=>a.id===id).status,'成功'); assert.equal(after.records[0].amount,12345); assert.equal(after.records[0].name,'浏览器维护名称');
    await noOverflow(page); await page.screenshot({path:path.join(output,'actions.png'),fullPage:true,animations:'disabled'});
    await dialogAction(page,'action-record').click(); assert.match(await text(page.locator('#app-dialog-body')), /浏览器维护名称/);
  });
  await check('preauthorized record creation uses same coordinator and applies exactly one record', ['APP-03.03','APP-06.01','APP-06.03','APP-06.04'], async page => {
    await open(page); const count=(await stored(page)).records.length; await propose(page,{policy:'preauthorized',kind:'create',name:'浏览器新平台记录',amount:11});
    await dialogAction(page,'action-review').click(); assert.equal(await dialogAction(page,'action-approve').count(),0); assert.equal((await stored(page)).actions.at(-1).status,'可执行');
    await dialogAction(page,'action-execute').click(); const after=await stored(page); assert.equal(after.records.length,count+1); assert.equal(after.records.at(-1).name,'浏览器新平台记录'); assert.equal(after.actions.at(-1).confirmed,false); assert.equal(after.actions.at(-1).status,'成功');
  });
  await check('failed business action records receipt without changing source or platform facts', ['APP-06.04','APP-06.05','APP-03.04'], async page => {
    await open(page); const before=(await stored(page)).records; await propose(page); await execute(page,'failure'); const after=await stored(page);
    assert.equal(after.actions.at(-1).status,'失败'); assert.equal(after.actions.at(-1).results[0].outcome,'failure'); assert.deepEqual(after.records,before); assert.equal(await dialogAction(page,'action-execute').count(),0);
  });
  await check('partial action preserves uncertainty and offers no unsupported successful readback', ['APP-06.04','APP-06.05'], async page => {
    await open(page); const before=(await stored(page)).records; await propose(page); await execute(page,'partial'); const after=await stored(page);
    assert.equal(after.actions.at(-1).status,'部分成功'); assert.deepEqual(after.records,before); assert.match(await text(page.locator('#app-dialog-body')), /部分成功|补偿|支持|契约/);
    assert.equal(await dialogAction(page,'action-execute').count(),0); assert.equal(await dialogAction(page,'action-reconcile').count(),0);
  });
  await check('unknown action readback confirms success without a second execution', ['APP-06.05','APP-03.04'], async page => {
    await open(page); const before=(await stored(page)).records; await propose(page); await execute(page,'unknown'); assert.deepEqual((await stored(page)).records,before); assert.equal(await dialogAction(page,'action-execute').count(),0);
    await page.locator('#app-dialog [data-do="action-reconcile"][data-outcome="success"]').click(); const after=await stored(page); assert.equal(after.actions.at(-1).status,'成功'); assert.equal(after.records[0].amount,12345); assert.deepEqual(after.actions.at(-1).results.map(r=>r.kind),['execution','query']); assert.equal(await dialogAction(page,'action-reconcile').count(),0);
  });
  await check('unknown action readback confirms no implementation and leaves facts unchanged', ['APP-06.05'], async page => {
    await open(page); const before=(await stored(page)).records; await propose(page); await execute(page,'unknown'); await page.locator('#app-dialog [data-do="action-reconcile"][data-outcome="failure"]').click();
    const after=await stored(page); assert.equal(after.actions.at(-1).status,'失败'); assert.deepEqual(after.records,before); assert.deepEqual(after.actions.at(-1).results.map(r=>r.kind),['execution','query']);
  });
  await check('AI analysis and simulation preserve facts and candidate action uses unified coordinator', ['APP-04.02','APP-04.03','APP-04.04','APP-04.05','APP-06.01'], async page => {
    await open(page); const before=(await stored(page)).records; await analyze(page,'simulate'); assert.deepEqual((await stored(page)).records,before); assert.match(await text(page.locator('#main-content')), /候选|模拟/);
    await action(page,'analysis-evidence').click(); assert.match(await text(page.locator('#app-dialog-body')), /数据依据/); assert.match(await text(page.locator('#app-dialog-body')), /语义依据/); assert.match(await text(page.locator('#app-dialog-body')), /规则依据/); assert.match(await text(page.locator('#app-dialog-body')), /资料依据/); await close(page);
    await propose(page,{origin:'AI'}); assert.deepEqual((await stored(page)).records,before); await execute(page); assert.equal((await stored(page)).actions.at(-1).status,'成功');
  });
  await check('AI candidate creates linked business task with locked starting flow and no business completion', ['APP-04.05','APP-05.01','APP-05.03'], async page => {
    await open(page); const count=(await stored(page)).tasks.length; await analyze(page); await action(page,'analysis-task').click(); const after=await stored(page);
    assert.equal(after.tasks.length,count+1); assert.equal(after.tasks.at(-1).status,'进行中'); assert.equal(after.tasks.at(-1).flowVersion,'1.0'); assert.equal(after.actions.length,0); assert.match(await text(page.locator('#app-dialog-title')), /业务任务/);
  });
  await check('intelligent task completion and acceptance do not automatically complete business task', ['APP-05.02','APP-05.03','APP-05.05'], async page => {
    await open(page); await task(page); await dialogAction(page,'task-ai').click(); await dialogAction(page,'task-accept').click();
    let after=await stored(page); assert.ok(after.tasks[0].aiResult); assert.equal(after.tasks[0].aiAccepted,true); assert.equal(after.tasks[0].status,'进行中');
    await dialogAction(page,'task-advance').click(); assert.match(await text(page.locator('#toast')), /业务动作.*成功|业务动作核对成功/); assert.equal((await stored(page)).tasks[0].status,'进行中');
  });
  await check('flow action success supplies actual result evidence for business task progression', ['APP-05.02','APP-05.05','APP-06.01','APP-06.04'], async page => {
    await open(page); await task(page); const id=await propose(page,{origin:'流程',taskId:'task-1'}); await execute(page); await close(page); await task(page); await dialogAction(page,'task-advance').click();
    const after=await stored(page); assert.equal(after.tasks[0].status,'已完成'); assert.equal(after.tasks[0].actionId,id); assert.equal(after.tasks[0].step,'业务完成'); assert.equal(after.actions.find(a=>a.id===id).status,'成功'); assert.equal(await dialogAction(page,'task-action').isDisabled(),true);
  });
  await check('new task records starting flow and input while application publication keeps its flow locked', ['APP-05.01','APP-07.01'], async page => {
    await open(page); await go(page,'tasks'); await action(page,'task-new').click(); await field(page,'name').fill('浏览器新任务'); await field(page,'input').fill('浏览器任务输入依据'); await submit(page);
    const created=(await stored(page)).tasks.at(-1); assert.equal(created.flowId,'FLOW-000001'); assert.equal(created.flowVersion,'1.0'); assert.equal(created.recordId,(await stored(page)).records[0].id); assert.equal(created.input,'浏览器任务输入依据');
    await close(page); await publish(page); assert.equal((await stored(page)).tasks.at(-1).flowVersion,'1.0'); assert.equal((await stored(page)).apps[0].activeVersion,'2.0');
  });
  await check('business task timeout and cancellation preserve history and cannot advance as completed', ['APP-05.04'], async page => {
    await open(page); await task(page); await dialogAction(page,'task-timeout').click(); assert.equal((await stored(page)).tasks[0].status,'已超时'); await close(page);
    await action(page,'task-new').click(); await field(page,'name').fill('取消验收任务'); await submit(page); const id=(await stored(page)).tasks.at(-1).id;
    await dialogAction(page,'task-cancel').click(); const after=await stored(page); assert.equal(after.tasks.find(t=>t.id===id).status,'已取消'); assert.ok(after.tasks.find(t=>t.id===id).history.length); assert.equal(await dialogAction(page,'task-advance').isDisabled(),true); assert.equal((await stored(page)).tasks.find(t=>t.id===id).status,'已取消');
  });
  await check('migration requires explicit position and valid published target before changing starting version', ['APP-07.02','APP-07.03','APP-07.05'], async page => {
    await open(page); await migrationForm(page); await page.locator('#app-form button[type="submit"]').click(); assert.match(await text(page.locator('#form-error')), /位置/); assert.equal((await stored(page)).tasks[0].flowVersion,'1.0');
    const {targetVersion,target}=await migrationTarget(page);assert.equal(targetVersion,'2.0');assert.ok(target.snapshot.steps.some(step=>step.id==='source-check'&&step.name==='来源差异核对'));
  });
  await check('failed migration retains original flow step facts and action history', ['APP-07.04','APP-07.05'], async page => {
    await open(page); const before=await stored(page); await migrationForm(page); await selectMigrationPosition(page,'confirm'); await field(page,'scenario').selectOption('failure'); await page.locator('#app-form button[type="submit"]').click();
    assert.match(await text(page.locator('#form-error')), /迁移失败/); const after=await stored(page); assert.equal(after.tasks[0].flowVersion,before.tasks[0].flowVersion); assert.equal(after.tasks[0].step,before.tasks[0].step); assert.deepEqual(after.records,before.records); assert.deepEqual(after.actions,before.actions);
  });
  await check('explicit successful migration preserves prior actions and records new step transition', ['APP-07.02','APP-07.03','APP-07.04'], async page => {
    await open(page); await task(page); await propose(page,{origin:'流程',taskId:'task-1'}); await execute(page); const before=await stored(page); await close(page); await migrationForm(page); const selected=await selectMigrationPosition(page,'source-check'); await submit(page);
    const after=await stored(page); assert.equal(after.tasks[0].flowVersion,selected.targetVersion); assert.equal(after.tasks[0].step,selected.position);assert.equal(selected.step.name,'来源差异核对'); assert.equal(after.tasks[0].actionId,before.tasks[0].actionId); assert.deepEqual(after.records,before.records); assert.deepEqual(after.actions,before.actions); assert.ok(after.tasks[0].history.length>before.tasks[0].history.length);
  });
  await check('collaboration records task context and routes local feedback to professional centers', ['APP-09.01','APP-09.02','APP-09.04'], async page => {
    await open(page); await go(page,'collaboration');
    for (const center of ['ONTO','DATA','AI']) { await action(page,'feedback-new').click(); await field(page,'body').fill(center+' 质量反馈依据'); await field(page,'taskId').selectOption('task-1'); await field(page,'center').selectOption(center); await submit(page); }
    const after=await stored(page); assert.equal(after.feedback.length,3); assert.deepEqual(after.feedback.map(f=>f.center),['ONTO','DATA','AI']); assert.ok(after.feedback.every(f=>f.taskId==='task-1'&&f.localOnly===true));
    await page.reload({waitUntil:'networkidle'}); assert.match(await text(page.locator('#main-content')), /ONTO 质量反馈依据|DATA 质量反馈依据|AI 质量反馈依据/);
    await page.locator('[data-do="goto"][data-route="tasks"]').click(); assert.match(await text(page.locator('h1')), /流程任务/);
  });
  await check('read only identity disables authoring runtime writes and preserves allowed viewing', ['APP-02.04','APP-06.02'], async page => {
    await open(page); await reviewPanel(page); await page.locator('#demo-role').selectOption('viewer'); assert.equal(await action(page,'edit-app').isDisabled(),true);
    await go(page,'designer'); assert.equal(await action(page,'page-new').isDisabled(),true); await action(page,'preview').click(); assert.equal(await dialogAction(page,'new-action').count(),0); assert.match(await text(page.locator('#app-dialog-body')), /只读/); await close(page);
    await go(page,'records'); assert.equal(await action(page,'record-new').isDisabled(),true); assert.equal(await action(page,'new-action').first().isDisabled(),true); await action(page,'record-detail').first().click(); assert.equal(await dialogAction(page,'exception-note').isDisabled(),true); assert.equal((await stored(page)).actions.length,0);
  });
  await check('unavailable source capability blocks analysis and execution while preserving stored facts', ['APP-04.02','APP-06.02'], async page => {
    await open(page); await reviewPanel(page); await page.locator('#demo-provider').selectOption('unavailable'); await go(page,'analysis'); assert.equal(await action(page,'analyze').isDisabled(),true); assert.match(await text(page.locator('#main-content')), /数据缺口|来源暂不可用/);
    const before=(await stored(page)).records; await propose(page); await dialogAction(page,'action-review').click(); assert.match(await text(page.locator('#toast')), /不可用/); assert.equal((await stored(page)).actions.at(-1).status,'待核对'); assert.deepEqual((await stored(page)).records,before); assert.equal(await dialogAction(page,'action-execute').count(),0);
  });
  await check('cross center viewing returns to application and refresh retains isolated local draft', ['APP-01.02','APP-08.01'], async page => {
    await open(page); await action(page,'edit-app').click(); await field(page,'purpose').fill('跨中心和刷新保留的应用草稿'); await submit(page); const before=await stored(page);
    await page.locator('#center-nav a[href="index.html#ONTO"]').click(); await page.waitForLoadState('networkidle'); assert.ok(await page.locator('#object-search').count());
    await page.locator('#center-nav [data-center="APP"]').click(); await page.waitForURL('**/application-center.html*'); await page.waitForLoadState('networkidle'); await open(page);
    assert.equal((await stored(page)).apps[0].draft.purpose,'跨中心和刷新保留的应用草稿'); assert.deepEqual((await stored(page)).records,before.records); assert.equal(await page.evaluate(()=>localStorage.getItem('metaontoos-ontology-workbench-v2')),null);
    await page.reload({waitUntil:'networkidle'}); assert.match(await text(page.locator('#main-content')), /跨中心和刷新保留的应用草稿/);
  });
  await check('dialog keyboard traps focus and dirty escape respects discard choice', ['APP-02.02'], async page => {
    await open(page); await action(page,'edit-app').click(); await field(page,'name').fill('未保存键盘修订');
    const trace=[];
    for(let i=0;i<12;i++){await page.keyboard.press('Tab');const focused=await page.evaluate(()=>({tag:document.activeElement.tagName,name:document.activeElement.getAttribute('name'),id:document.activeElement.id,inside:Boolean(document.activeElement.closest('#app-dialog')),documentFocused:document.hasFocus(),dialogOpen:document.querySelector('#app-dialog').open}));trace.push(focused);report.keyboardTrace=trace;assert.equal(focused.inside,true,'Tab '+(i+1)+' focus outside dialog: '+JSON.stringify(focused));}
    page.once('dialog',dialog=>dialog.dismiss()); await page.keyboard.press('Escape'); assert.equal(await page.locator('#app-dialog').isVisible(),true);
    page.once('dialog',dialog=>dialog.accept()); await page.keyboard.press('Escape'); await page.locator('#app-dialog').waitFor({state:'hidden'}); assert.notEqual((await stored(page)).apps[0].draft.name,'未保存键盘修订');
  });
  await check('mobile work themes and action dialog stay inside viewport with keyboard accessible controls', [], async page => {
    await noOverflow(page); await page.screenshot({path:path.join(output,'mobile.png'),fullPage:true,animations:'disabled'}); await open(page);
    for(const route of workRoutes){await go(page,route);await noOverflow(page);}
    await propose(page); await noOverflow(page); await dialogAction(page,'action-review').click(); await noOverflow(page); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(()=>Boolean(document.activeElement.closest('#app-dialog'))),true);
  },mobile);
  await check('empty and load failure contexts show recovery without deleting saved application records', [], async page => {
    await open(page); const before=(await stored(page)).records; await reviewPanel(page); await page.locator('#demo-scenario').selectOption('empty'); await go(page,'records'); assert.equal(await page.locator('[data-record-row]').count(),0); assert.match(await text(page.locator('#main-content')), /没有|暂无|无业务/);
    await page.locator('#demo-scenario').selectOption('error'); assert.match(await text(page.locator('h1')), /示例加载失败/); await action(page,'retry').click(); assert.equal(await page.locator('[data-record-row]').count(),before.length); assert.deepEqual((await stored(page)).records,before);
  });
  await check('dsh embed maps all nine application module routes to continuous work themes', [], async page => {
    const mapping={'APP-01':'overview','APP-02':'forms','APP-03':'records','APP-04':'analysis','APP-05':'flows','APP-06':'actions','APP-07':'tasks','APP-08':'releases','APP-09':'collaboration'};
    for(const [module,route] of Object.entries(mapping)){
      await page.goto(origin+'/application-center.html?embed=dsh&center=APP&page='+module,{waitUntil:'networkidle'});
      assert.equal(await page.locator('html').getAttribute('class'),'dsh-embed'); assert.equal(await page.locator('.app-header').isVisible(),false);
      assert.equal(await page.locator(`#module-nav [data-route="${route}"]`).getAttribute('aria-current'),'page'); assert.match(await text(page.locator('#embed-notice')),/原型 · 示例数据/);
      assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),false); assert.equal(new URL(page.url()).searchParams.get('page'),module); await noOverflow(page);
    }
    await go(page,'tasks'); await go(page,'actions'); await go(page,'releases'); await go(page,'collaboration'); assert.match(await text(page.locator('.app-context')),/业务协作工作台/);
    await page.screenshot({path:path.join(output,'embed.png'),fullPage:true,animations:'disabled'});
  });
  await check('dsh duplicate invalid queries show route errors and dirty guard protects unsaved edit', [], async page => {
    for(const query of ['embed=dsh&center=APP&page=APP-01&page=APP-02','embed=unsupported&center=APP&page=APP-01','embed=dsh&center=APP&page=UNKNOWN','embed=dsh&center=AI&page=AI-01','embed=dsh&center=APP&page=APP-01&objectId=partner','embed=dsh&center=UNKNOWN&page=APP-01']){
      await page.goto(origin+'/application-center.html?'+query,{waitUntil:'networkidle'}); assert.match(await text(page.locator('h1')),/无法打开请求的应用页面/); assert.equal(await page.locator('.embed-route-error[role="alert"]').count(),1);
    }
    await page.goto(origin+'/application-center.html?embed=dsh&center=APP&page=APP-01',{waitUntil:'networkidle'}); await action(page,'edit-app').click();
    assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),false); await field(page,'name').fill('嵌入模式未保存变更'); assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);
    const buffer = await page.evaluate(()=>window.DshEmbed.readBuffer('APP')); assert.equal(buffer.fields.find(field=>field.name==='name').value,'嵌入模式未保存变更');
    const acceptReload = dialog=>dialog.accept(); page.on('dialog',acceptReload); try { await page.reload({waitUntil:'networkidle'}); } finally { page.off('dialog',acceptReload); }
    await page.locator('#app-form').waitFor(); assert.equal(await field(page,'name').inputValue(),'嵌入模式未保存变更'); assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);
    page.once('dialog',dialog=>dialog.dismiss()); await dialogAction(page,'close').first().click(); assert.equal(await page.locator('#app-dialog').isVisible(),true); assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);
    page.once('dialog',dialog=>dialog.accept()); await dialogAction(page,'close').first().click(); assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),false); assert.notEqual((await stored(page)).apps[0].draft.name,'嵌入模式未保存变更'); assert.equal(await page.evaluate(()=>window.DshEmbed.readBuffer('APP')),null);
    await go(page,'forms'); assert.equal(new URL(page.url()).searchParams.get('page'),'APP-02');
  });
  await check('published field types render input controls and valid platform create passes through coordinator', ['APP-02.02','APP-03.03','APP-06.03'], async page => {
    await open(page); await go(page,'designer'); await action(page,'fields').click(); assert.ok(await page.locator('#app-dialog tbody tr').count()>0); assert.match(await text(page.locator('#app-dialog-body')),/string|integer|number|decimal/); await close(page);
    await go(page,'records'); await action(page,'record-new').click(); assert.equal(await field(page,'amount').getAttribute('type'),'number'); assert.equal(await field(page,'amount').getAttribute('min'),'0'); assert.equal(await field(page,'name').getAttribute('required'),'');
    await field(page,'name').fill('字段控件创建验收'); await field(page,'amount').fill('-1'); await page.locator('#app-form button[type="submit"]').click(); assert.equal(await field(page,'amount').evaluate(control=>control.checkValidity()),false); assert.equal((await stored(page)).actions.length,0);
    await field(page,'amount').fill('21'); await field(page,'policy').selectOption('preauthorized'); await submit(page); await execute(page);
    const created=(await stored(page)).records.at(-1); assert.equal(created.name,'字段控件创建验收'); assert.equal(created.amount,21); assert.equal(created.target,'平台内记录');
  });
  await check('AI candidate business task uses active published flow snapshot instead of obsolete draft flow', ['APP-04.05','APP-05.01','APP-07.01'], async page => {
    await appFixture(page,'flow-v2'); await open(page); const before=await stored(page);assert.deepEqual(before.apps[0].draft.flowRefs,[{flowId:'FLOW-000001',version:'1.0'}]);assert.deepEqual(before.apps[0].releases.find(release=>release.version===before.apps[0].activeVersion).snapshot.flowRefs,[{flowId:'FLOW-000001',version:'2.0'}]);assert.ok(before.flows.find(flow=>flow.id==='FLOW-000001').versions.some(version=>version.version==='2.0'));
    await analyze(page); await action(page,'analysis-task').click(); const after=await stored(page); assert.equal(after.tasks.at(-1).flowId,'FLOW-000001');assert.equal(after.tasks.at(-1).flowVersion,'2.0'); assert.equal(after.tasks[0].flowVersion,'1.0'); assert.equal(after.tasks.at(-1).appId,'operations');assert.match(await text(page.locator('#app-dialog-body')),/FLOW-000001/);
  });
  await check('analysis candidates and preview action task counts stay scoped to selected application', ['APP-01.03','APP-04.05','APP-08.01'], async page => {
    await appFixture(page,'two-apps'); await open(page); await analyze(page); await propose(page,{origin:'AI'}); await close(page); await go(page,'catalog'); await page.locator('[data-do="open-app"][data-id="browser-b"]').click();
    await go(page,'analysis'); assert.equal(await action(page,'analysis-action').count(),0); assert.equal(await action(page,'analysis-task').count(),0);
    await go(page,'tasks'); await action(page,'task-new').click(); await field(page,'name').fill('应用 B 专属任务'); assert.deepEqual(await field(page,'flowId').locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),['FLOW-000002']);await submit(page); const created=(await stored(page)).tasks.at(-1);assert.equal(created.appId,'browser-b');assert.equal(created.flowId,'FLOW-000002');await close(page); await go(page,'overview'); await action(page,'preview').click();
    const stats=await page.locator('#app-dialog .app-preview .app-stat').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.querySelector('span').textContent,node.querySelector('strong').textContent]))); assert.equal(stats['待核对'],'0'); assert.equal(stats['任务'],'1'); await close(page);
    await go(page,'catalog'); await page.locator('[data-do="open-app"][data-id="operations"]').first().click(); await go(page,'analysis'); assert.equal(await action(page,'analysis-action').count(),1); await go(page,'overview'); await action(page,'preview').click();
    const ownStats=await page.locator('#app-dialog .app-preview .app-stat').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.querySelector('span').textContent,node.querySelector('strong').textContent]))); assert.equal(ownStats['待核对'],'1'); assert.equal(ownStats['任务'],'1');
  });
  await check('analysis evidence freezes published references and AI across draft edits and refresh', ['APP-04.04','APP-08.01'], async page => {
    await open(page); await analyze(page); const original=(await stored(page)).analysis.evidence,objectName=original.refs.find(ref=>ref.kind==='object').name;
    await go(page,'overview'); await action(page,'edit-app').click(); await field(page,'ai').fill('不应进入既有分析的草稿助手'); await submit(page); await action(page,'references').click(); const choices=page.locator('#app-form [name="ref"]'); for(let i=0;i<await choices.count();i++)await choices.nth(i).uncheck(); await choices.last().check(); await submit(page);
    assert.ok(!(await stored(page)).apps[0].draft.refs.some(ref=>ref.kind==='object')); await go(page,'analysis'); await action(page,'analysis-evidence').click(); const evidenceText=await text(page.locator('#app-dialog-body')); assert.ok(evidenceText.includes(objectName)); assert.ok(evidenceText.includes(original.ai)); assert.ok(!evidenceText.includes('不应进入既有分析的草稿助手')); assert.deepEqual((await stored(page)).analysis.evidence,original); await close(page);
    await page.reload({waitUntil:'networkidle'}); await action(page,'analysis-evidence').click(); assert.ok((await text(page.locator('#app-dialog-body'))).includes(objectName)); assert.deepEqual((await stored(page)).analysis.evidence,original);
  });
  await check('ended task disables workflow action and submission rejects stale ended task association', ['APP-05.04','APP-06.01'], async page => {
    await open(page); await task(page); await dialogAction(page,'task-cancel').click(); assert.equal(await dialogAction(page,'task-action').isDisabled(),true); await close(page); await go(page,'records'); await action(page,'new-action').first().click();
    // A stale task association is deliberately injected into the actual UI form; normal controls stay disabled.
    await page.locator('#app-form').evaluate(form=>{form.dataset.task='task-1';form.dataset.origin='流程';}); await page.locator('#app-form button[type="submit"]').click(); assert.match(await text(page.locator('#form-error')),/已经结束|不属于当前应用/); assert.equal((await stored(page)).actions.length,0); assert.equal((await stored(page)).tasks[0].status,'已取消');
  });
}
async function main() {
  await start(); report.sourceBefore = await fingerprints(); await verifyCases(); report.sourceAfter = await fingerprints(); report.sourceChanged = JSON.stringify(report.sourceBefore) !== JSON.stringify(report.sourceAfter);
  report.passed = report.checks.filter(item => item.status === 'passed').length; report.failed = report.checks.filter(item => item.status === 'failed').length;
  report.ok = report.checks.length > 0 && report.failed === 0 && report.consoleErrors.length === 0 && report.pageErrors.length === 0 && report.resourceErrors.length === 0 && report.requestFailures.length === 0 && report.externalRequests.length === 0 && !report.sourceChanged;
}
main().catch(error => { report.ok = false; report.fatalError = error.message; process.stdout.write('FATAL ' + error.message + '\n'); }).finally(async () => {
  if (browser) await browser.close(); if (server) await new Promise(resolve => server.close(resolve)); await fs.mkdir(output, { recursive: true }); await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ ok: report.ok, passed: report.passed, failed: report.failed, consoleErrors: report.consoleErrors.length, pageErrors: report.pageErrors.length, resourceErrors: report.resourceErrors.length, requestFailures: report.requestFailures.length, externalRequests: report.externalRequests.length, sourceChanged: report.sourceChanged }) + '\n'); process.exitCode = report.ok ? 0 : 1;
});
