/* Isolated local browser acceptance. No real provider or user browser state is used. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const out = process.env.AI_BROWSER_OUTPUT_DIR ? path.resolve(process.env.AI_BROWSER_OUTPUT_DIR) : path.join(root, 'verification', 'ai');
const filter = process.env.AI_BROWSER_FILTER ? new RegExp(process.env.AI_BROWSER_FILTER) : null;
const key = 'metaontoos-ai-center-v1';
const files = ['ai-center.html', 'assets/ai-state.js', 'assets/ai-runtime.js', 'assets/ai-center.js', 'assets/ai-views.js', 'assets/ai-resource-views.js', 'assets/ai-runtime-views.js', 'assets/ai-center.css', 'assets/prototype.css', 'assets/module-catalog.js', 'assets/dsh-embed.js', 'assets/dsh-embed.css', 'assets/ontology-workbench.js', 'assets/data-workbench.js', 'assets/application-center.js', 'assets/shared-center.js', 'index.html', 'data-center.html', 'application-center.html', 'shared-center.html', 'tests/ai-browser.cjs'];
const report = { label: 'AI 中心资源、数字员工及 dsh 读取装载原型', generatedAt: new Date().toISOString(), checks: [], pageErrors: [], consoleErrors: [], resourceErrors: [], externalRequests: [], limitations: ['资源维护、模型、知识检索、团队协作、dsh 读取及 SKILL 装载均为独立前端模拟。', '不证明实际 dsh 配置消费、企业身份授权、协议兼容或正式业务集成。'] };
let origin, server, browser;
const act = (page, action, id) => page.locator(`[data-act="${action}"]${id ? `[data-id="${id}"]` : ''}`).first();
const form = page => page.locator('#ai-form');
const state = page => page.evaluate(() => AICenter.getState());
const nav = (page, value) => page.locator(`[data-page="${value}"]`).first().click();
const save = page => form(page).locator('button[type="submit"]').click();
const close = async page => { if (await page.locator('#ai-dialog').isVisible()) await page.locator('#ai-dialog [data-act="close"]').first().click(); if (await page.locator('#ai-discard').isVisible()) await page.locator('#ai-discard [data-act="discard"]').click(); };
const confirm = page => page.locator('#ai-dialog [data-act="confirm"]').click();
async function demo(page, name, value) {
  const panel = page.locator('details.ai-demo');
  if (!(await panel.evaluate(element => element.open))) await panel.locator('summary').click();
  await page.locator('#demo-' + name).selectOption(value);
}
async function selectResource(page, id) {
  if ((await page.evaluate(() => AICenter.getUI())).page !== 'resources') await nav(page, 'resources');
  const type = (await state(page)).resources.find(resource => resource.id === id)?.type;
  assert.ok(type, 'Missing resource ' + id);
  await page.locator('#ai-type').selectOption(type);
  await act(page, 'resource-select', id).click();
}
async function newTask(page) {
  await nav(page, 'tasks'); await act(page, 'task-new').click();
  await fill(page, { targetId: 'team-analysis', question: '核对客户资料及已发布规范', goal: '整理结论、出处与缺口', objectScope: 'business', outputRequirements: 'summary,citations', constraints: '保留来源版本', businessRef: 'app-demo:task-browser' });
  await save(page);
  const task = (await state(page)).tasks.at(-1);
  assert.ok(task, await page.locator('#ai-dialog-error').textContent());
  return task;
}
async function event(page, taskId, eventName, values = {}, stepId) {
  const button = page.locator(`[data-act="task-event"][data-id="${taskId}"][data-event="${eventName}"]${stepId ? `[data-step="${stepId}"]` : ''}`).first();
  await button.click();
  if (Object.keys(values).length) await fill(page, values);
  await save(page);
}
const fingerprints = async () => Object.fromEntries(await Promise.all(files.map(async file => [file, await fs.readFile(path.join(root, file)).then(value => crypto.createHash('sha256').update(value).digest('hex')).catch(() => null)])));
async function fill(page, values) {
  for (const [name, value] of Object.entries(values)) {
    const field = form(page).locator(`[name="${name}"]`);
    const tag = await field.first().evaluate(element => element.tagName);
    if (tag === 'SELECT') await field.selectOption(String(value));
    else await field.fill(typeof value === 'string' ? value : JSON.stringify(value));
  }
}
async function check(id, title, fn, options = {}) {
  if (filter && !filter.test(id)) return;
  const context = await browser.newContext({ viewport: options.viewport || { width: 1536, height: 1000 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin) { report.externalRequests.push({ id, url }); return route.abort(); }
    return route.continue();
  });
  context.on('page', page => {
    page.setDefaultTimeout(7000);
    page.on('pageerror', error => report.pageErrors.push({ id, message: error.message }));
    page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ id, message: message.text() }); });
    page.on('response', response => { if (response.status() >= 400) report.resourceErrors.push({ id, status: response.status(), url: response.url() }); });
  });
  try {
    if (options.init) await context.addInitScript(options.init);
    const page = await context.newPage();
    await page.goto(origin + (options.route || '/ai-center.html'), { waitUntil: 'networkidle' });
    await page.locator('#ai-content').waitFor();
    await fn(page, context);
    report.checks.push({ id, title, status: 'passed' });
    process.stdout.write('PASS ' + id + ' ' + title + '\n');
  } catch (error) {
    report.checks.push({ id, title, status: 'failed', error: error.message, stack: error.stack });
    for (const page of context.pages().slice(0, 1)) await page.screenshot({ path: path.join(out, 'failure-' + id + '.png'), fullPage: true }).catch(() => {});
    process.stdout.write('FAIL ' + id + ' ' + error.message + '\n');
  } finally { await context.close(); }
}
async function start() {
  await fs.mkdir(out, { recursive: true });
  report.filesBefore = await fingerprints();
  server = http.createServer(async (request, response) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname); } catch { response.writeHead(400).end(); return; }
    if (pathname === '/favicon.ico') { response.writeHead(204).end(); return; }
    const target = path.resolve(root, '.' + (pathname === '/' ? '/ai-center.html' : pathname));
    if (!target.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
    try {
      const value = await fs.readFile(target);
      response.writeHead(200, { 'content-type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }[path.extname(target)] || 'text/plain') + '; charset=utf-8', 'cache-control': 'no-store' });
      response.end(value);
    } catch { response.writeHead(404).end('Not found'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true });
}
async function finish() {
  report.filesAfter = await fingerprints();
  report.sourceStable = JSON.stringify(report.filesBefore) === JSON.stringify(report.filesAfter);
  report.summary = { passed: report.checks.filter(value => value.status === 'passed').length, failed: report.checks.filter(value => value.status === 'failed').length, errors: report.pageErrors.length + report.consoleErrors.length + report.resourceErrors.length, externalRequests: report.externalRequests.length, sourceStable: report.sourceStable };
  await fs.writeFile(path.join(out, 'browser-report.json'), JSON.stringify(report, null, 2) + '\n');
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
  process.stdout.write(JSON.stringify(report.summary) + '\n');
  if (report.summary.failed || report.summary.errors || report.summary.externalRequests || !report.sourceStable) process.exitCode = 1;
}

async function runChecks() {
  await check('P01', '资源目录八类与数字员工记录一致', async page => {
    const data = await state(page);
    assert.equal(new Set(data.resources.map(item => item.type)).size, 8);
    assert.equal(data.resources.filter(item => item.type === 'employee').length, 2);
    await page.locator('#ai-type').selectOption('employee');
    await act(page, 'resource-select', 'employee-analyst').click();
    assert.match(await page.locator('#ai-content').innerText(), /数字员工|职责/);
    await nav(page, 'employees');
    await page.screenshot({ path: path.join(out, 'desktop-employees.png'), fullPage: true });
  });
  await check('P02', '知识资料修订、索引、检索出处与语义差异', async page => {
    await selectResource(page, 'knowledge-handbook');
    await act(page, 'detail-tab', 'documents').click();
    await act(page, 'document-new', 'knowledge-handbook').click();
    await fill(page, { documentTitle: '隔离验收资料', documentContent: '验收核对需要记录明确来源和资料版本。', documentSource: '固定验收样例', sourceVersion: '1', documentScope: 'business', documentStatus: 'active', expires: '2028-12-31', tags: '验收,核对' });
    await save(page);
    assert.ok((await state(page)).resources.find(item => item.id === 'knowledge-handbook').draft.documents.some(document => document.title === '隔离验收资料'));
    await act(page, 'knowledge-index', 'knowledge-handbook').click();
    await act(page, 'knowledge-search', 'knowledge-handbook').click();
    await fill(page, { query: '核对', searchScope: 'business' });
    await save(page);
    const record = (await state(page)).records.at(-1);
    assert.ok(record.results.length >= 2);
    assert.ok(record.results.some(result => result.documentId === 'doc-handbook' && result.sourceVersion === 1));
    assert.ok(record.results.some(result => result.semanticDiffs?.some(difference => difference.candidate && !difference.formalDefinitionCreated)));
    await page.screenshot({ path: path.join(out, 'knowledge-citations.png'), fullPage: true });
  });
  await check('P03', '方法步骤、出处和技能实现关联可维护', async page => {
    await selectResource(page, 'method-compare');
    await act(page, 'resource-edit', 'method-compare').click();
    await fill(page, { goal: '对照资料与规范并核对缺口', steps: '定位原文\n比较规范\n保留差异与限制', criteria: '每项差异均有出处' });
    await save(page);
    const method = (await state(page)).resources.find(item => item.id === 'method-compare');
    assert.equal(method.draft.steps.length, 3);
    assert.equal(method.published.goal === method.draft.goal, false);
    await act(page, 'resource-publish', 'method-compare').click(); await confirm(page);
    assert.equal((await state(page)).resources.find(item => item.id === 'method-compare').version, 2);
    await act(page, 'detail-tab', 'references').click();
    assert.match(await page.locator('#ai-content').innerText(), /出处|实现/);
  });
  await check('P04', 'SKILL 包、输入输出、依赖与装载试用', async page => {
    await selectResource(page, 'skill-evidence');
    await act(page, 'detail-tab', 'package').click();
    assert.match(await page.locator('#ai-content').innerText(), /SKILL.md/);
    await act(page, 'resource-test', 'skill-evidence').click();
    await save(page);
    const record = (await state(page)).records.at(-1);
    assert.equal(record.resourceId, 'skill-evidence');
    assert.equal(record.simulated, true);
    assert.ok(record.snapshot.resources.some(resource => resource.id === 'skill-evidence'));
  });
  await check('P05', '模型配置草稿、超时重试和受约束备用', async page => {
    await selectResource(page, 'model-external');
    await act(page, 'resource-edit', 'model-external').click();
    await fill(page, { timeoutMs: '12000', retries: '2' }); await save(page);
    assert.equal((await state(page)).resources.find(item => item.id === 'model-external').draft.timeoutMs, 12000);
    await demo(page, 'scene', 'modelTimeout');
    await act(page, 'resource-test', 'model-external').click(); await save(page);
    const record = (await state(page)).records.at(-1);
    assert.equal(record.actualModelId, 'model-internal');
    assert.ok(record.attempts.filter(attempt => attempt.status === 'timed-out').length >= 2);
    assert.ok(record.attempts.some(attempt => attempt.modelId === 'model-internal'));
    await page.screenshot({ path: path.join(out, 'model-fallback.png'), fullPage: true });
  });
  await check('P06', 'MCP 工具发现、契约读取及业务写委托分离', async page => {
    await selectResource(page, 'mcp-business');
    await act(page, 'detail-tab', 'tools').click();
    assert.match(await page.locator('#ai-content').innerText(), /业务对象查询|输入/);
    await act(page, 'resource-test', 'mcp-business').click(); await save(page); await close(page);
    assert.equal((await state(page)).records.at(-1).resourceId, 'mcp-business');
    await act(page, 'resource-test', 'mcp-business').click();
    await fill(page, { operation: 'call', toolId: 'business-write', objectId: 'customer-demo', businessRef: 'app-demo:task-browser' });
    await save(page);
    const record = (await state(page)).records.at(-1);
    assert.equal(record.businessAction.businessSuccess, false);
    assert.equal(record.status, 'pending-confirmation');
    assert.equal(record.businessAction.businessRef, 'app-demo:task-browser');
  });
  await check('P07', '外部 Agent 服务委托、消息与取消记录', async page => {
    await selectResource(page, 'service-review');
    await act(page, 'resource-test', 'service-review').click(); await save(page);
    const first = (await state(page)).records.at(-1);
    assert.equal(first.resourceId, 'service-review');
    assert.ok(first.externalTaskId || first.taskRef || first.mapping);
    await form(page).locator('[name="testEvent"]').selectOption('cancel'); await save(page);
    const cancelled = (await state(page)).records.at(-1);
    assert.ok(cancelled.event === 'cancel' || cancelled.status === 'cancelled' || cancelled.cancelled);
  });
  await check('P08', 'dsh 适配版本、约束上下文和宿主关联', async page => {
    await selectResource(page, 'dsh-platform');
    await act(page, 'detail-tab', 'mapping').click();
    assert.match(await page.locator('#ai-content').innerText(), /AI 中心|配置来源/);
    await act(page, 'resource-test', 'dsh-platform').click(); await save(page);
    const record = (await state(page)).records.at(-1);
    assert.equal(record.resourceId, 'dsh-platform');
    assert.ok(record.mapping || record.hostSessionId || record.hostTaskId);
  });
  await check('P09', '数字员工双入口同一配置、发布版本与依赖删除保护', async page => {
    await nav(page, 'employees'); await act(page, 'employee-select', 'employee-analyst').click();
    await act(page, 'resource-edit', 'employee-analyst').click();
    await fill(page, { name: '资料分析员工修订', instructions: '逐项核对原文，标明出处和未确认事项。', job: '资料核对' }); await save(page);
    await selectResource(page, 'employee-analyst');
    assert.match(await page.locator('#ai-content').innerText(), /资料分析员工修订/);
    assert.equal((await state(page)).resources.find(item => item.id === 'employee-analyst').draft.job, '资料核对');
    await act(page, 'resource-publish', 'employee-analyst').click(); await confirm(page);
    assert.equal((await state(page)).resources.find(item => item.id === 'employee-analyst').version, 2);
    await act(page, 'resource-delete', 'employee-analyst').click(); await confirm(page);
    assert.ok((await state(page)).resources.some(item => item.id === 'employee-analyst'));
    assert.match(await page.locator('#ai-dialog-error').innerText(), /引用|依赖/);
  });
  await check('P10', '团队成员与依赖配置、发布和逐成员装载记录', async page => {
    await nav(page, 'employees'); await act(page, 'employees-view', 'teams').click();
    await act(page, 'team-edit', 'team-analysis').click();
    await fill(page, { goal: '分析资料并独立核对出处' }); await save(page);
    await act(page, 'team-publish', 'team-analysis').click(); await confirm(page);
    await act(page, 'runtime-load', 'team-analysis').click();
    const load = (await state(page)).loads.at(-1);
    assert.equal(load.status, 'active'); assert.equal(load.stages.content, 'loaded');
    assert.equal(load.members.find(member => member.employeeId === 'employee-analyst').model.id, 'model-external');
    assert.equal(load.members.find(member => member.employeeId === 'employee-reviewer').model.id, 'model-internal');
    assert.ok(load.members.every(member => member.skills.every(skill => skill.contentStatus === 'loaded' && skill.content)));
    await page.screenshot({ path: path.join(out, 'desktop-team-load.png'), fullPage: true });
  });
  await check('P11', '团队智能任务、依赖领取、产出核对与业务状态分离', async page => {
    const task = await newTask(page);
    await event(page, task.id, 'start');
    await act(page, 'task-tab', 'steps').click();
    await event(page, task.id, 'claim', { employeeId: 'employee-analyst' }, 'step-evidence');
    await event(page, task.id, 'step-complete', { employeeId: 'employee-analyst', eventContent: '资料依据已整理，保留文档与来源版本。' }, 'step-evidence');
    assert.equal((await state(page)).tasks.at(-1).steps[0].status, 'completed');
    await event(page, task.id, 'claim', { employeeId: 'employee-reviewer' }, 'step-review');
    await event(page, task.id, 'step-complete', { employeeId: 'employee-reviewer', eventContent: '已核对资料出处，结论仍待业务采用。' }, 'step-review');
    await event(page, task.id, 'complete', { eventContent: '汇总依据与缺口。' });
    await event(page, task.id, 'review', { eventContent: '智能产出符合本次任务要求。', outcome: 'approved' });
    const done = (await state(page)).tasks.at(-1);
    assert.equal(done.status, 'completed'); assert.equal(done.businessRef.reference, 'app-demo:task-browser');
    assert.equal(done.businessStatus, 'unknown');
    assert.ok(done.outputs.length >= 2);
    await act(page, 'task-tab', 'outputs').click();
    await page.screenshot({ path: path.join(out, 'task-outputs.png'), fullPage: true });
  });
  await check('P12', '评测集维护、待核对样本与实际版本差异比较', async page => {
    await nav(page, 'evaluations'); await act(page, 'evaluation-set-edit', 'eval-evidence').click();
    await fill(page, { setName: '核对评测修订' }); await save(page);
    assert.equal((await state(page)).evaluationSets.find(set => set.id === 'eval-evidence').version, 2);
    await act(page, 'evaluation-run').click();
    await fill(page, { evaluationSetId: 'eval-evidence', evaluationTargetId: 'employee-analyst' }); await save(page);
    const first = (await state(page)).evaluations.at(-1);
    assert.equal(first.summary.pending, 1); assert.equal(first.summary.total, 2);
    assert.ok(await page.locator('[data-score-dimension="semantic"]').count());
    await selectResource(page, 'employee-analyst');
    await act(page, 'resource-edit', 'employee-analyst').click();
    await fill(page, { instructions: '新增要求：逐项标明出处，并区分依据与建议。' }); await save(page);
    await act(page, 'resource-publish', 'employee-analyst').click(); await confirm(page);
    await nav(page, 'evaluations'); await act(page, 'evaluation-run').click();
    await fill(page, { evaluationSetId: 'eval-evidence', evaluationTargetId: 'employee-analyst', baselineId: first.id }); await save(page);
    const latest = (await state(page)).evaluations.at(-1);
    assert.equal(latest.comparison.comparable, true);
    assert.ok(latest.comparison.resourceChanges.includes('employee-analyst'));
    assert.ok(await page.locator('[data-comparison-conditions]').count());
    assert.ok(await page.locator('[data-changed-resource="employee-analyst"]').count());
    await page.screenshot({ path: path.join(out, 'evaluation-comparison.png'), fullPage: true });
  });
  await check('P13', '390px 与短屏编辑、键盘保护和刷新读回', async page => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await selectResource(page, 'employee-analyst');
    assert.ok(await page.locator('.ai-detail').isVisible());
    await act(page, 'resource-edit', 'employee-analyst').click();
    await fill(page, { instructions: '移动端未保存输入应受保护。' });
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#ai-discard').isVisible());
    await page.locator('#ai-discard [data-act="keep-editing"]').click();
    assert.equal(await form(page).locator('[name="instructions"]').inputValue(), '移动端未保存输入应受保护。');
    await save(page);
    const saved = await state(page); await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(await state(page), saved);
    await page.screenshot({ path: path.join(out, 'mobile-employee.png'), fullPage: true });
    await page.setViewportSize({ width: 768, height: 480 });
    await act(page, 'resource-edit', 'employee-analyst').click();
    await form(page).locator('button[type="submit"]').scrollIntoViewIfNeeded();
    const rect = await form(page).locator('button[type="submit"]').boundingBox();
    assert.ok(rect && rect.y >= 0 && rect.y + rect.height <= 481);
    await page.screenshot({ path: path.join(out, 'short-screen-form.png'), fullPage: true });
    await close(page);
    await act(page, 'detail-tab', 'overview').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal((await page.evaluate(() => AICenter.getUI())).detailTab, 'dependencies');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }, { viewport: { width: 390, height: 844 } });
  await check('P14', '配置来源失败刷新恢复及逐成员读取、发现、装载采用', async page => {
    await nav(page, 'employees'); await act(page, 'employees-view', 'teams').click();
    await demo(page, 'scene', 'sourceUnavailable');
    await act(page, 'runtime-load', 'team-analysis').click();
    let load = (await state(page)).loads.at(-1);
    assert.equal(load.status, 'failed'); assert.equal(load.snapshot, null); assert.deepEqual(load.members, []);
    const failed = JSON.stringify(load); await page.reload({ waitUntil: 'networkidle' });
    assert.equal((await page.evaluate(() => AICenter.getUI())).loadError, '');
    assert.equal(JSON.stringify((await state(page)).loads[0]), failed);
    await act(page, 'runtime-load', 'team-analysis').click();
    const active = (await state(page)).loads.at(-1);
    assert.equal(active.status, 'active');
    assert.ok(active.members.every(member => member.hostCreated && member.hostMemberId && member.hostSessionId));
    for (const [scene, status] of [['applyFailure', 'not-loaded'], ['loadFailure', 'failed'], ['partial', 'failed']]) {
      await demo(page, 'scene', scene); await act(page, 'runtime-load', 'team-analysis').click();
      load = (await state(page)).loads.at(-1);
      const member = load.members[scene === 'partial' ? 1 : 0];
      assert.equal(member.status, 'failed'); assert.equal(member.readStatus, 'read');
      assert.equal(member.skills[0].summaryStatus, 'discovered'); assert.equal(member.skills[0].contentStatus, status);
      assert.equal(member.hostCreated, false); assert.equal(member.hostMemberId, null);
      if (scene === 'partial') assert.equal(load.members[0].status, 'active');
    }
    assert.equal(JSON.stringify((await state(page)).loads[1]), JSON.stringify(active));
    assert.equal(await page.evaluate(() => AIResources.validateState(AICenter.getState()).ok), true);
    await page.screenshot({ path: path.join(out, 'partial-team-load.png'), fullPage: true });
  });
  await check('E01', '新资源标识校验、发布前启用阻断及启停删除', async page => {
    await act(page, 'resource-new').click();
    await fill(page, { type: 'knowledge', name: '隔离验收知识库', resourceId: 'knowledge-browser' }); await save(page);
    assert.ok((await state(page)).resources.some(resource => resource.id === 'knowledge-browser'));
    await act(page, 'resource-new').click();
    await fill(page, { type: 'knowledge', name: '重复标识', resourceId: 'knowledge-browser' }); await save(page);
    assert.match(await page.locator('#ai-dialog-error').innerText(), /标识已存在/); await close(page);
    await selectResource(page, 'knowledge-browser');
    await act(page, 'resource-status', 'knowledge-browser').click(); await confirm(page);
    assert.equal((await state(page)).resources.find(resource => resource.id === 'knowledge-browser').status, 'disabled');
    await act(page, 'resource-status', 'knowledge-browser').click(); await confirm(page);
    assert.match(await page.locator('#ai-dialog-error').innerText(), /可引用版本/); await close(page);
    await act(page, 'resource-delete', 'knowledge-browser').click(); await confirm(page);
    assert.equal((await state(page)).resources.some(resource => resource.id === 'knowledge-browser'), false);
    await selectResource(page, 'model-external');
    await act(page, 'resource-status', 'model-external').click(); await confirm(page);
    assert.equal((await state(page)).resources.find(resource => resource.id === 'model-external').status, 'disabled');
    await act(page, 'resource-status', 'model-external').click(); await confirm(page);
    assert.equal((await state(page)).resources.find(resource => resource.id === 'model-external').status, 'active');
  });
  await check('E02', '实际存储写入失败保留输入且不产生成功状态', async page => {
    await selectResource(page, 'model-external');
    const before = await state(page);
    await page.evaluate(storageKey => {
      const set = Storage.prototype.setItem; window.blockAIWrite = true;
      Storage.prototype.setItem = function(k, v) { if (k === storageKey && window.blockAIWrite) throw new DOMException('Acceptance quota failure', 'QuotaExceededError'); return set.call(this, k, v); };
    }, key);
    await act(page, 'resource-edit', 'model-external').click();
    await fill(page, { timeoutMs: '11000' }); await save(page);
    assert.match(await page.locator('#ai-dialog-error').innerText(), /保存失败/);
    assert.equal(await form(page).locator('[name="timeoutMs"]').inputValue(), '11000');
    assert.deepEqual(await state(page), before);
    await page.evaluate(() => { window.blockAIWrite = false; }); await save(page);
    assert.equal((await state(page)).resources.find(resource => resource.id === 'model-external').draft.timeoutMs, 11000);
  });
  await check('E03', '多标签并行修改阻止覆盖并保留输入重新核对', async (page, context) => {
    const originalTimeout = (await state(page)).resources.find(resource => resource.id === 'model-external').draft.timeoutMs;
    await selectResource(page, 'model-external'); await act(page, 'resource-edit', 'model-external').click();
    await fill(page, { timeoutMs: '14000' });
    const other = await context.newPage(); await other.goto(origin + '/ai-center.html', { waitUntil: 'networkidle' });
    await selectResource(other, 'skill-evidence'); await act(other, 'resource-edit', 'skill-evidence').click();
    await fill(other, { instructions: '另一页面先保存的说明。' }); await save(other);
    await page.locator('#ai-dialog-error [data-act="reload-preserve"]').waitFor();
    await save(page); assert.equal(await form(page).locator('[name="timeoutMs"]').inputValue(), '14000');
    assert.equal((await state(page)).resources.find(resource => resource.id === 'model-external').draft.timeoutMs, originalTimeout);
    await page.locator('#ai-dialog-error [data-act="reload-preserve"]').click(); await save(page);
    const latest = await state(page);
    assert.equal(latest.resources.find(resource => resource.id === 'model-external').draft.timeoutMs, 14000);
    assert.equal(latest.resources.find(resource => resource.id === 'skill-evidence').draft.instructions, '另一页面先保存的说明。');
    await other.reload({ waitUntil: 'networkidle' }); assert.deepEqual(await state(other), latest);
  });
  await check('E04', '损坏状态显式恢复只影响 AI 示例', async page => {
    assert.match(await page.locator('#ai-content').innerText(), /读取失败/);
    await page.locator('#ai-content [data-act="reset"]').click(); await confirm(page);
    assert.equal(await page.evaluate(() => AIResources.validateState(AICenter.getState()).ok), true);
    assert.equal(await page.evaluate(() => localStorage.getItem('other-center-sentinel')), 'keep');
    assert.equal((await state(page)).resources.length, 10);
  }, { init: () => { if (location.protocol === 'http:') { localStorage.setItem('metaontoos-ai-center-v1', '{broken'); localStorage.setItem('other-center-sentinel', 'keep'); } } });
  await check('E05', '只读、空目录和加载重试保留既有配置', async page => {
    const before = await state(page);
    await demo(page, 'scene', 'empty'); assert.match(await page.locator('#ai-content').innerText(), /没有|暂无|尚无/);
    await demo(page, 'scene', 'error'); assert.match(await page.locator('#ai-content').innerText(), /暂不可读取/);
    await act(page, 'scene-retry').click(); await demo(page, 'role', 'viewer');
    assert.equal(await act(page, 'resource-new').isDisabled(), true);
    await selectResource(page, 'employee-analyst');
    assert.equal(await act(page, 'resource-edit', 'employee-analyst').isDisabled(), true);
    assert.equal(await act(page, 'resource-test', 'employee-analyst').isDisabled(), true);
    assert.deepEqual(await state(page), before);
  });
  await check('E06', 'MCP 已发布版本试用采用自己的工具契约', async page => {
    await selectResource(page, 'mcp-business'); await act(page, 'resource-edit', 'mcp-business').click();
    await fill(page, { 'tool-0-version': '2', 'tool-0-kind': 'write' }); await save(page);
    await act(page, 'resource-test', 'mcp-business').click();
    await fill(page, { testVersion: '1', operation: 'call', toolId: 'business-read', objectId: 'customer-demo' });
    await save(page);
    const record = (await state(page)).records.at(-1);
    assert.equal(record.status, 'succeeded'); assert.equal(record.resourceVersion, 1);
    assert.equal(record.call.toolVersion, 1); assert.equal(record.businessAction, undefined);
    assert.match(await form(page).locator('[name="toolId"]').innerText(), /v1.*读取/);
  });
  await check('E07', '独立索引序号与过期资料维护', async page => {
    await selectResource(page, 'knowledge-handbook'); await act(page, 'detail-tab', 'documents').click();
    await act(page, 'knowledge-index', 'knowledge-handbook').click();
    const first = (await state(page)).resources.find(resource => resource.id === 'knowledge-handbook').draft.documents[0];
    assert.ok(first.indexVersion > first.version);
    assert.doesNotMatch(await page.locator('#ai-content').innerText(), /待重新索引/);
    await act(page, 'document-edit', first.id).click();
    await fill(page, { documentStatus: 'expired', sourceKind: 'manual' }); await save(page);
    await act(page, 'knowledge-index', 'knowledge-handbook').click();
    const expired = (await state(page)).resources.find(resource => resource.id === 'knowledge-handbook').draft.documents.find(document => document.id === first.id);
    assert.equal(expired.status, 'expired'); assert.equal(expired.sourceKind, 'manual');
    await act(page, 'knowledge-search', 'knowledge-handbook').click();
    await fill(page, { query: '核对', searchScope: 'business' }); await save(page);
    assert.equal((await state(page)).records.at(-1).results.some(result => result.documentId === first.id), false);
  });
  await check('E08', '任务等待、消息、中断恢复、失败与新尝试记录', async page => {
    const task = await newTask(page); await event(page, task.id, 'start');
    await event(page, task.id, 'message', { employeeId: 'employee-analyst', eventContent: '已收到核对委托。' });
    await event(page, task.id, 'wait', { eventContent: '等待补充范围。' });
    assert.equal((await state(page)).tasks.at(-1).status, 'waiting');
    await event(page, task.id, 'supplement', { eventContent: '补充：仅分析已发布客户资料。' });
    await event(page, task.id, 'resume');
    await event(page, task.id, 'interrupt', { eventContent: '暂停核对。' });
    const pinned = (await state(page)).tasks.at(-1).snapshot;
    await demo(page, 'scene', 'denied'); await event(page, task.id, 'resume');
    assert.match(await page.locator('#ai-dialog-error').innerText(), /权限|授权|访问/); await close(page);
    assert.equal((await state(page)).tasks.at(-1).status, 'interrupted');
    await demo(page, 'scene', 'normal'); await event(page, task.id, 'resume');
    assert.deepEqual((await state(page)).tasks.at(-1).snapshot, pinned);
    await event(page, task.id, 'fail', { eventContent: '资料无法进一步核对。' });
    assert.equal((await state(page)).tasks.at(-1).status, 'failed');
    const failed = JSON.stringify((await state(page)).tasks.at(-1)); await event(page, task.id, 'retry');
    assert.equal((await state(page)).tasks.length, 2);
    assert.equal(JSON.stringify((await state(page)).tasks[0]), failed);
    assert.equal((await state(page)).tasks.at(-1).attempt, 2);
    await event(page, (await state(page)).tasks.at(-1).id, 'cancel', { eventContent: '取消此次智能尝试。' });
    assert.equal((await state(page)).tasks.at(-1).status, 'cancelled');
    assert.equal((await state(page)).tasks.at(-1).businessStatus, 'unknown');
  });
  await check('E09', '所有 AI 嵌入入口、旧路由迁移与跨中心拒绝', async page => {
    const routes = { 'AI-01': ['resources', 'model'], 'AI-02': ['resources', 'dsh'], 'AI-03': ['employees', 'employees'], 'AI-04': ['employees', 'teams'], 'AI-05': ['resources', 'knowledge'], 'AI-06': ['resources', 'skill'], 'AI-07': ['resources', 'method'], 'AI-08': ['evaluations'], 'AI-09': ['resources', 'mcp'], 'AI-10': ['resources', 'service'], 'AI-11': ['tasks'] };
    for (const [module, [topic, kind]] of Object.entries(routes)) {
      await page.goto(origin + '/ai-center.html?embed=dsh&center=AI&page=' + module, { waitUntil: 'networkidle' });
      const ui = await page.evaluate(() => AICenter.getUI()); assert.equal(ui.page, topic);
      if (topic === 'resources') assert.equal(ui.type, kind);
      if (topic === 'employees') assert.equal(ui.employeeView, kind);
      assert.equal(await page.locator('.app-header').isVisible(), false);
      assert.match(await page.locator('#embed-notice').innerText(), /原型.*示例/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await page.goto(origin + '/index.html?embed=dsh&center=AI&page=AI-09', { waitUntil: 'networkidle' });
    assert.match(page.url(), /ai-center\.html/); assert.equal((await page.evaluate(() => AICenter.getUI())).type, 'mcp');
    await page.goto(origin + '/index.html#AI', { waitUntil: 'networkidle' }); assert.match(page.url(), /ai-center\.html/);
    await page.goto(origin + '/ai-center.html?embed=dsh&center=ONTO&page=AI-09', { waitUntil: 'networkidle' });
    assert.match(await page.locator('#ai-content').innerText(), /无法打开|不属于/);
  });
  await check('E10', '团队缺失必要数组显示损坏恢复且不崩溃', async page => {
    await page.evaluate(storageKey => { const broken = AICenter.getState(); delete broken.teams[0].draft.members; localStorage.setItem(storageKey, JSON.stringify(broken)); }, key);
    await page.reload({ waitUntil: 'networkidle' });
    assert.match(await page.locator('#ai-content').innerText(), /读取失败/);
    await page.locator('#ai-content [data-act="reset"]').click(); await confirm(page);
    await nav(page, 'employees'); await act(page, 'employees-view', 'teams').click();
    assert.match(await page.locator('#ai-content').innerText(), /团队目标|分析|成员/);
    assert.equal(await page.evaluate(() => AIResources.validateState(AICenter.getState()).ok), true);
  });
  await check('E11', '嵌入刷新保留动态行及未保存引用选择', async page => {
    await act(page, 'evaluation-set-edit', 'eval-evidence').click();
    await act(page, 'sample-add').click();
    await fill(page, { 'sample-2-id': 'sample-added', 'sample-2-title': '嵌入恢复样本', 'sample-2-input': '核对恢复内容', 'sample-2-source': '本地验收样例', 'sample-2-reference': '有依据' });
    await form(page).locator('[data-sample-row="0"] [data-act="row-remove"]').click();
    page.on('dialog', dialog => dialog.accept());
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await form(page).locator('[data-sample-row]').count(), 2);
    assert.equal(await form(page).locator('[name="sample-2-title"]').inputValue(), '嵌入恢复样本');
    assert.equal(await form(page).locator('[name="sample-0-title"]').count(), 0);
    await close(page);
    await page.goto(origin + '/ai-center.html?embed=dsh&center=AI&page=AI-03', { waitUntil: 'networkidle' });
    await act(page, 'employee-select', 'employee-analyst').click(); await act(page, 'resource-edit', 'employee-analyst').click();
    const box = form(page).locator('[name="dependency"][value="skill-evidence"]');
    await box.uncheck(); await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await form(page).locator('[name="dependency"][value="skill-evidence"]').isChecked(), false);
    assert.equal((await state(page)).resources.find(resource => resource.id === 'employee-analyst').draft.dependencies.some(ref => ref.id === 'skill-evidence'), true);
    await close(page);
  }, { route: '/ai-center.html?embed=dsh&center=AI&page=AI-08' });
  await check('E12', '其他四中心入口能进入 AI 资源原型', async page => {
    for (const file of ['index.html', 'data-center.html', 'application-center.html', 'shared-center.html']) {
      await page.goto(origin + '/' + file, { waitUntil: 'networkidle' });
      await page.locator('.center-nav').getByText('AI 中心', { exact: true }).click();
      await page.locator('#ai-content').waitFor();
      assert.match(new URL(page.url()).pathname, /ai-center\.html$/);
      assert.equal((await page.evaluate(() => AICenter.getUI())).page, 'resources');
      assert.match(await page.locator('.mode-badge').innerText(), /原型.*示例/);
    }
    await page.screenshot({ path: path.join(out, 'desktop-resources.png'), fullPage: true });
  });
}
(async () => { try { await start(); await runChecks(); } catch (error) { report.checks.push({ id: 'runner', status: 'failed', error: error.message }); } finally { await finish(); } })();
