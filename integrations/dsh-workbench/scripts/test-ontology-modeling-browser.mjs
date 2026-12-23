#!/usr/bin/env node
// MetaOntoOS · 正式本体建模能力真实浏览器回归（Demo 能力补齐后的当前交互契约）。
// 仅操作本地固定实例；自建 ontology-e2e-<tag> 隔离本体，Neo4j 子图快照精确回滚并核对工作区节点数。
// 运行：METAONTOOS_E2E_OUTPUT=verification/demo-parity-20261222/browser-acceptance node integrations/dsh-workbench/scripts/test-ontology-modeling-browser.mjs
// 说明：2026-12-22 起内联属性表单改为“添加/编辑属性”对话框，删除动作/参数走确认与撤销；旧的“内联新增属性、删除立即生效”脚本契约已由本文件替换。
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCenter } from './browser-support.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const KERNEL_API = '/metaontoos-platform/ontology-kernel-api';
const configPath = process.env.METAONTOOS_E2E_BACKEND_CONFIG || process.env.METAONTOOS_API_CONFIG || 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const baseUrl = (process.env.METAONTOOS_E2E_BASE_URL || config.webOrigin || 'http://127.0.0.1:3103').replace(/\/+$/, '');
const outDir = resolve(process.env.METAONTOOS_E2E_OUTPUT || join(repoRoot, 'verification/ontology-modeling-browser/latest'));
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(baseUrl).hostname)) throw new Error(`Refusing to run against non-loopback URL ${baseUrl}`);
mkdirSync(outDir, { recursive: true });
const logFile = join(outDir, 'run.log');
writeFileSync(logFile, '');
const log = (message) => { const line = String(message); console.log(line); appendFileSync(logFile, line + '\n'); };
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// ── Neo4j scoped snapshot / restore ────────────────────────────────────────────────────────────
function kernelScope() { const k = config.ontologyKernel; return { k, ns: k.namespace, ws: config.workspaceId }; }
function makeNeo4j(k) {
  const authorization = `Basic ${Buffer.from(`${k.username}:${k.password}`).toString('base64')}`;
  return async function neo4j(statement, parameters = {}) {
    const r = await fetch(`${k.origin}/db/neo4j/tx/commit`, { method: 'POST', headers: { authorization, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ statements: [{ statement, parameters }] }) });
    const p = await r.json();
    if (!r.ok || p.errors?.length) throw new Error('neo4j: ' + JSON.stringify(p.errors || p).slice(0, 800));
    return p.results[0].data.map(d => d.row);
  };
}
const stable = (value) => {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  return JSON.stringify(value);
};
const propsDigest = (props) => stable(props);
async function ownNodes(neo4j, { ns, ws }, id) {
  const rows = await neo4j(`MATCH (n) WHERE n.namespace=$ns AND n.workspaceId=$ws AND (n.modelId=$id OR (n.key IS NOT NULL AND n.key CONTAINS $needle)) RETURN n.key AS key, labels(n) AS labels, properties(n) AS props`, { ns, ws, id, needle: id });
  const out = [];
  for (const [key, labels, props] of rows) {
    let belongs = props.modelId === id;
    if (!belongs && typeof key === 'string') {
      try { const arr = JSON.parse(key); belongs = Array.isArray(arr) && arr[0] === ns && arr[1] === ws && arr[3] === id && arr[2] !== 'operation'; } catch { belongs = false; }
    }
    if (belongs) out.push({ key, labels: [...labels].sort(), props });
  }
  return out;
}
async function snapshotOntologyGraph(neo4j, scope, id) {
  const { ns, ws } = scope;
  const nodes = await ownNodes(neo4j, scope, id);
  const keys = nodes.map(n => n.key);
  const rels = keys.length ? await neo4j(`MATCH (a)-[r]->(b) WHERE a.key IN $keys AND b.key IN $keys RETURN a.key AS from, type(r) AS type, b.key AS to, properties(r) AS props`, { keys }) : [];
  const operations = await neo4j(`MATCH (o:OntoKernelOperation {namespace:$ns, workspaceId:$ws}) RETURN o.key AS key`, { ns, ws });
  const workspaceCounts = await neo4j(`MATCH (n) WHERE n.namespace=$ns AND n.workspaceId=$ws RETURN count(n) AS total`, { ns, ws });
  return {
    ontologyId: id, namespace: ns, workspaceId: ws, capturedAt: new Date().toISOString(),
    nodes: nodes.sort((a, b) => String(a.key).localeCompare(String(b.key))),
    relationships: rels.map(([from, type, to, props]) => ({ from, type, to, props })).sort((a, b) => (a.from + a.type + a.to).localeCompare(b.from + b.type + b.to)),
    operationKeys: operations.map(r => r[0]).sort(), workspaceNodeCount: Number(workspaceCounts[0]?.[0] ?? 0),
  };
}
async function restoreOntologyGraph(neo4j, scope, backup) {
  const { ns, ws } = scope; const id = backup.ontologyId;
  const current = await snapshotOntologyGraph(neo4j, scope, id);
  const backupKeys = new Set(backup.nodes.map(n => n.key));
  const extraKeys = current.nodes.filter(n => !backupKeys.has(n.key)).map(n => n.key);
  for (let i = 0; i < extraKeys.length; i += 50) await neo4j(`UNWIND $keys AS k MATCH (n {key:k}) DETACH DELETE n`, { keys: extraKeys.slice(i, i + 50) });
  const backupOps = new Set(backup.operationKeys);
  const extraOps = current.operationKeys.filter(k => !backupOps.has(k));
  for (let i = 0; i < extraOps.length; i += 200) await neo4j(`UNWIND $keys AS k MATCH (o:OntoKernelOperation {key:k}) DETACH DELETE o`, { keys: extraOps.slice(i, i + 200) });
  const final = await snapshotOntologyGraph(neo4j, scope, id);
  const problems = [];
  if (final.nodes.length !== backup.nodes.length) problems.push(`scoped node count ${final.nodes.length} != ${backup.nodes.length}`);
  if (final.operationKeys.filter(k => !backupOps.has(k)).length) problems.push('extra operation markers remain');
  if (final.workspaceNodeCount !== backup.workspaceNodeCount) problems.push(`workspace node count ${final.workspaceNodeCount} != ${backup.workspaceNodeCount}`);
  if (problems.length) throw new Error(`graph restore verification failed: ${problems.join('; ')}`);
  return { ok: true, removedNodes: extraKeys.length, removedOperations: extraOps.length, scopedNodes: final.nodes.length, baselineWorkspaceNodeCount: backup.workspaceNodeCount, finalWorkspaceNodeCount: final.workspaceNodeCount };
}

// ── browser harness ──────────────────────────────────────────────────────────────────────────
const requirePlaywright = createRequire(resolve(repoRoot, '.github/ci/package.json'));
const { chromium } = requirePlaywright('playwright');
const runTag = Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
const S = { ontologyId: `ontology-e2e-${runTag}`, name: '建模能力浏览器验收本体', initialObject: '工单', secondObject: '客户' };
const report = { startedAt: new Date().toISOString(), baseUrl, ontologyId: S.ontologyId, checks: [], pageErrors: [], consoleErrors: [], commands: [], screenshots: [] };
const check = (name, condition, detail = '') => { report.checks.push({ name, status: condition ? 'pass' : 'fail', detail }); log(`[${condition ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + detail : ''}`); if (!condition) throw new Error(`${name}${detail ? ': ' + detail : ''}`); };
const { k: neo4jCfg, ns: namespace, ws: workspaceId } = kernelScope();
const scope = { ns: namespace, ws: workspaceId };
const neo4j = makeNeo4j(neo4jCfg);
const baseline = await snapshotOntologyGraph(neo4j, scope, S.ontologyId);
if (baseline.nodes.length) throw new Error(`test ontology id already exists: ${S.ontologyId}`);
writeFileSync(join(outDir, 'baseline-graph.json'), JSON.stringify(baseline, null, 2));
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: 'zh-CN' });
const page = await context.newPage(); page.setDefaultTimeout(20000);
page.on('pageerror', error => report.pageErrors.push(error.message));
page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
page.on('response', async response => {
  try {
    const req = response.request();
    if (req.method() !== 'POST' || !response.url().includes(KERNEL_API + '/commands')) return;
    const entry = { at: new Date().toISOString(), status: response.status(), request: req.postDataJSON() };
    try { entry.response = await response.json(); } catch { /* optional */ }
    report.commands.push(entry);
  } catch { /* ignore */ }
});
const ols = page.locator('.ols').first();
const dialog = () => page.locator('.ols [role="dialog"]').last();
const field = (scopeLocator, label) => scopeLocator.locator('label').filter({ hasText: label }).locator('input,textarea,select').first();
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
let shotNo = 0;
const shot = async (name) => { const file = `${String(++shotNo).padStart(2, '0')}-${name}.png`; await page.waitForTimeout(450); await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })); await page.waitForTimeout(250); await page.screenshot({ path: join(outDir, file), fullPage: true }); report.screenshots.push(file); };
async function waitUntil(predicate, label, timeout = 20000) {
  const deadline = Date.now() + timeout; let lastError;
  while (Date.now() < deadline) { try { if (await predicate()) return; } catch (error) { lastError = error; } await sleep(100); }
  throw new Error(`等待超时(${timeout}ms): ${label}${lastError ? ' · ' + lastError.message : ''}`);
}
async function openTab(id) { await ols.locator(`[data-ols-tab="${id}"]`).click(); await ols.locator(`[data-ols-panel="${id}"]`).waitFor({ state: 'visible', timeout: 10000 }); }
async function dialogOpen() { await waitUntil(async () => await dialog().isVisible(), '对话框打开'); return dialog(); }
async function dialogClosed() { await waitUntil(async () => !(await dialog().isVisible().catch(() => false)), '对话框关闭'); }
async function saveDraft() {
  const responsePromise = page.waitForResponse(res => res.url().includes(KERNEL_API + '/commands') && res.request().method() === 'POST', { timeout: 30000 });
  await ols.locator('[data-ols="save"]').click();
  const response = await responsePromise; const body = await response.json();
  report.saveResponse = { status: response.status(), state: body.state, code: body.code, receipt: body.receipt };
  await waitUntil(async () => /提交已确认/.test(await ols.locator('[data-ols="notice"]').innerText().catch(() => '')), '保存后 UI 收到提交确认并读回', 40000);
  return report.saveResponse;
}
async function readModel() {
  return await page.evaluate(async ({ path }) => {
    const res = await fetch(path, { credentials: 'include', headers: { Accept: 'application/json' } });
    const textBody = await res.text(); let body = null; try { body = JSON.parse(textBody); } catch { body = textBody; }
    return { status: res.status, body };
  }, { path: KERNEL_API + `/models?page=1&pageSize=50&modelId=${encodeURIComponent(S.ontologyId)}` });
}
try {
  await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).pathname !== '/workbench') {
    await page.getByLabel('工作邮箱', { exact: true }).fill(config.auth.devLogin.email);
    await page.getByLabel('密码', { exact: true }).fill(config.auth.devLogin.password);
    await page.getByRole('button', { name: '登录并进入工作台', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/workbench', { waitUntil: 'domcontentloaded', timeout: 60000 });
  }
  await openCenter(page,'ONTO');
  await ols.locator('[data-ols="domain-card"]').first().waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(500);
  const shell = await page.evaluate(() => { const o = document.querySelector('.ols')?.getBoundingClientRect(); return { width: innerWidth, height: innerHeight, x: o?.x, y: o?.y, w: o?.width, h: o?.height, composerVisible: !!document.querySelector('.composer')?.getBoundingClientRect().height }; });
  check('工作台铺满视口且宿主编辑区可操作', shell.x === 0 && shell.y === 0 && shell.w === shell.width && shell.h === shell.height, JSON.stringify(shell));
  await ols.locator('[data-ols="domain-card"]').first().getByRole('button', { name: /查看领域/ }).click();
  await ols.locator('[data-ols="new-ontology"]').first().click();
  let d = await dialogOpen();
  const createBase = d.locator('[data-ols="create-ontology-submit"]');
  await field(d, '本体名称').fill(S.name);
  await field(d, '本体标识').fill(S.ontologyId);
  await field(d, '所属业务领域').fill('平台与示例');
  await field(d, '本体说明').fill('真实浏览器验收：属性约束、动作契约、参数绑定、确认撤销、保存读回与持久化。');
  await field(d, '初始对象类型').fill(S.initialObject);
  await shot('new-ontology');
  await createBase.click(); await dialogClosed();
  await ols.locator(`[data-ols="workspace"][data-model-id="${S.ontologyId}"]`).waitFor({ state: 'visible', timeout: 20000 });
  await waitUntil(async () => (await ols.locator('.ols-hero h1').count()) > 0 && !(await ols.locator('.ols-loading').count()), '新本体编辑器渲染');
  check('新建隔离本体容器进入真实编辑器', (await ols.locator('[data-ols="workspace"]').getAttribute('data-model-id')) === S.ontologyId, await text(ols.locator('.ols-hero h1')));

  // 对象类型：新增第二对象，形成可选择的引用目标。
  await openTab('objects');
  let panel = ols.locator('[data-ols-panel="objects"]');
  await panel.locator('[data-ols="add-object"]').click(); d = await dialogOpen();
  await field(d, '对象类型名称').fill(S.secondObject);
  await field(d, '英文 key（可选）').fill('Customer');
  await d.locator('[data-ols="create-object-submit"]').click(); await dialogClosed();
  await waitUntil(async () => (await panel.locator('.ols-nav-list li button').count()) === 2, '对象列表含工单与客户');
  await panel.locator('.ols-nav-list li button').filter({ hasText: S.initialObject }).first().click();
  await waitUntil(async () => (await text(panel.locator('.ols-detail-head h2'))).trim() === S.initialObject, '选中工单对象');

  async function addProperty({ name, key, type, required = false, primary = false, values = '', target = '' }) {
    const p = ols.locator('[data-ols-panel="objects"]');
    await p.locator('[data-ols="add-property"]').click(); const fd = await dialogOpen();
    await field(fd, '属性名称').fill(name); await field(fd, '字段 key').fill(key); await field(fd, '属性类型').selectOption(type);
    if (required || primary) await fd.getByRole('checkbox', { name: '必填', exact: true }).check();
    if (primary) await fd.getByRole('checkbox', { name: '主键（业务唯一标识）', exact: true }).check();
    if (values) await field(fd, '枚举取值').fill(values);
    if (target) {
      const select = field(fd, '引用目标对象类型');
      const options = await select.locator('option').evaluateAll(els => els.map(o => ({ value: o.value, text: o.textContent || '' })));
      const match = options.find(o => o.text.startsWith(target)); if (!match) throw new Error(`引用目标选项缺失: ${target}`);
      await select.selectOption(match.value);
    }
    await fd.locator('[data-ols="submit-property"]').click(); await dialogClosed();
  }
  await addProperty({ name: '工单编号', key: 'ticketNo', type: 'string', required: true, primary: true });
  await addProperty({ name: '优先级', key: 'priority', type: 'enum', required: true, values: '高, 中, 低' });
  await addProperty({ name: '归属客户', key: 'customerId', type: 'reference', target: S.secondObject });
  const rows = panel.locator('[data-ols="property-row"]');
  await waitUntil(async () => (await rows.count()) === 3, '三个契约属性行显示');
  let tableText = await text(rows.first());
  check('属性主键可编辑并显示主键/必填/类型', tableText.includes('工单编号') && tableText.includes('ticketNo') && tableText.includes('主键') && tableText.includes('是') && tableText.toLowerCase().includes('string'), tableText);
  tableText = await text(rows.nth(1));
  check('枚举属性保存取值集合', tableText.includes('优先级') && tableText.includes('高 / 中 / 低'), tableText);
  tableText = await text(rows.nth(2));
  check('引用属性目标为当前本体对象', tableText.includes('归属客户') && tableText.includes(S.secondObject) && !tableText.includes('未指定引用目标'), tableText);
  const activeNav = await panel.locator('.ols-nav-list button.is-active').evaluate(button => { const span = button.querySelector('span'); const strong = button.querySelector('strong'); const code = button.querySelector('code'); return { buttonWidth: button.getBoundingClientRect().width, labelWidth: span.getBoundingClientRect().width, labelHeight: strong.getBoundingClientRect().height, codeWidth: code.getBoundingClientRect().width, codeRight: code.getBoundingClientRect().right, buttonRight: button.getBoundingClientRect().right }; });
  check('自动生成的长 key 不挤压对象名称（导航单行显示）', activeNav.labelWidth > 70 && activeNav.labelHeight < 30 && activeNav.codeRight <= activeNav.buttonRight + 1, JSON.stringify(activeNav));
  await shot('object-property-contracts');

  // 动作类型：实施能力声明 + 六项业务契约 + 参数绑定；删除需确认且可撤销。
  await openTab('actions'); panel = ols.locator('[data-ols-panel="actions"]');
  await panel.locator('[data-ols="add-action"]').click(); d = await dialogOpen();
  await d.locator('input[placeholder^="例如：报修"]').fill('更新优先级');
  await d.locator('[data-ols="create-action-submit"]').click(); await dialogClosed();
  const card = panel.locator('[data-ols="action-card"]').first(); await card.waitFor({ state: 'visible' });
  const contract = { '动作目标': '把工单优先级推进到下一业务等级', '动作前置条件': '当前工单开放且操作员有处置权限', '动作期望结果': '工单优先级与变更审计一致', '动作失败含义': '优先级没有改变，保留原因供人工核对', '动作确认要求': '降低优先级必须人工确认', '动作补偿说明': '部分成功后由应用中心按原幂等键登记补偿' };
  await card.getByLabel('动作提供方', { exact: true }).fill('platform-property-update@1');
  for (const [label, value] of Object.entries(contract)) await card.getByLabel(label, { exact: true }).fill(value);
  check('动作六个业务契约字段在真实浏览器可编辑', Object.keys(contract).every(label => label.length > 0) && (await card.getByLabel('动作补偿说明', { exact: true }).inputValue()) === contract['动作补偿说明']);
  await card.locator('[data-ols="add-action-parameter"]').click(); d = await dialogOpen();
  await d.getByLabel('参数名称', { exact: true }).fill('新优先级'); await d.getByLabel('参数 key', { exact: true }).fill('nextPriority');
  await d.getByLabel('参数类型', { exact: true }).selectOption('enum'); await d.getByLabel('参数必填', { exact: true }).check();
  const bind = d.getByLabel('绑定属性', { exact: true });
  const bindOptions = await bind.locator('option').evaluateAll(els => els.map(o => ({ value: o.value, text: o.textContent || '' })));
  const priority = bindOptions.find(o => o.text.startsWith('优先级')); if (!priority) throw new Error('绑定属性选项缺失: 优先级');
  await bind.selectOption(priority.value); await d.getByLabel('参数说明', { exact: true }).fill('下一业务优先级');
  await d.locator('[data-ols="submit-parameter"]').click(); await dialogClosed();
  let paramRows = card.locator('[data-ols="action-parameter-row"]'); await waitUntil(async () => (await paramRows.count()) === 1, '动作参数新增');
  const paramText = await text(paramRows.first());
  check('动作参数绑定当前对象枚举属性', paramText.includes('新优先级') && paramText.includes('nextPriority') && paramText.includes('绑定：优先级（priority）'), paramText);
  await card.locator('[data-ols="delete-parameter"]').click();
  let confirm = ols.locator('[data-ols="confirm-dialog"]'); await confirm.waitFor({ state: 'visible' });
  await ols.locator('[data-ols="confirm-cancel"]').click();
  check('取消删除参数后参数保持', await paramRows.count() === 1);
  await card.locator('[data-ols="delete-parameter"]').click(); await ols.locator('[data-ols="confirm-accept"]').click();
  await waitUntil(async () => (await card.locator('[data-ols="action-parameter-row"]').count()) === 0, '确认删除参数');
  await ols.locator('[data-ols="undo"]').click();
  await waitUntil(async () => (await card.locator('[data-ols="action-parameter-row"]').count()) === 1, '撤销恢复参数');
  check('删除确认对话框、取消保留、确认删除与撤销恢复均生效', true);
  await shot('action-contract-and-parameter');

  const saved = await saveDraft();
  check('真实 UI 保存命令 committed 并提示已读回', saved.status === 200 && saved.state === 'committed' && typeof saved.receipt?.revision === 'number', JSON.stringify(saved));
  const command = report.commands.filter(c => c.request?.kind === 'saveModel').at(-1);
  const working = command?.request?.definition?.sections?.source?.working ?? command?.request?.payload?.definition?.sections?.source?.working ?? command?.request?.payload?.sections?.source?.working ?? command?.request?.sections?.source?.working;
  check('保存载荷携带双表示 working 数据', !!working, Object.keys(command?.request ?? {}).join(','));
  const savedAction = working.actions.find(a => a.name === '更新优先级');
  check('保存载荷保留动作提供方且不写成数据源引用', savedAction?.provider === 'platform-property-update@1' && savedAction?.providerId === undefined, JSON.stringify({ provider: savedAction?.provider, providerId: savedAction?.providerId }));
  check('保存载荷保留动作六项契约', savedAction && Object.entries(contract).every(([label, value]) => savedAction[{ '动作目标': 'goal', '动作前置条件': 'precondition', '动作期望结果': 'expectedResult', '动作失败含义': 'failureMeaning', '动作确认要求': 'confirmation', '动作补偿说明': 'compensation' }[label]] === value), JSON.stringify(Object.fromEntries(Object.keys(contract).map((label, index) => [index, savedAction?.[Object.values({ '动作目标': 'goal', '动作前置条件': 'precondition', '动作期望结果': 'expectedResult', '动作失败含义': 'failureMeaning', '动作确认要求': 'confirmation', '动作补偿说明': 'compensation' })[index]]]))));
  check('保存载荷保留动作参数及属性绑定', savedAction?.parameters?.length === 1 && savedAction.parameters[0].name === '新优先级' && savedAction.parameters[0].key === 'nextPriority' && savedAction.parameters[0].type === 'enum' && savedAction.parameters[0].required === true && savedAction.parameters[0].propertyId === priority.value, JSON.stringify(savedAction?.parameters));
  const savedTicket = working.objects.find(o => o.name === S.initialObject);
  const sp = savedTicket?.properties ?? [];
  const primary = sp.find(p => p.name === '工单编号'); const enumProp = sp.find(p => p.name === '优先级'); const refProp = sp.find(p => p.name === '归属客户'); const customer = working.objects.find(o => o.name === S.secondObject);
  check('保存载荷保留属性约束', primary?.primaryKey === true && primary?.required === true && JSON.stringify(enumProp?.enumValues) === JSON.stringify(['高', '中', '低']) && refProp?.targetObjectId === customer?.id && savedAction?.parameters?.[0]?.propertyId === enumProp?.id, JSON.stringify({ primaryKey: primary?.primaryKey, enumValues: enumProp?.enumValues, targetObjectId: refProp?.targetObjectId, customerId: customer?.id }));
  await shot('saved-draft');

  const listed = await readModel();
  check('保存后认证 API 目录可读回隔离本体', listed.status === 200 && Array.isArray(listed.body?.items) && listed.body.items.length === 1, JSON.stringify({ status: listed.status, items: listed.body?.items?.length }));
  const item = listed.body.items[0];
  const rec = await page.evaluate(async ({ path }) => { const res = await fetch(path, { credentials: 'include', headers: { Accept: 'application/json' } }); return { status: res.status, body: await res.json() }; }, { path: KERNEL_API + `/models/${encodeURIComponent(S.ontologyId)}/versions/${encodeURIComponent(item.version)}?revision=${encodeURIComponent(item.revision)}` });
  const rb = rec.body?.definition ?? rec.body?.item?.definition;
  const savedWorking = rb?.sections?.source?.working;
  check('API 读回定义包含主键、枚举、引用目标与动作契约', rec.status === 200 && !!rb && (() => { const t = savedWorking?.objects?.find(o => o.name === S.initialObject); const p = t?.properties ?? []; const a = savedWorking?.actions?.find(x => x.name === '更新优先级'); return p.find(x => x.name === '工单编号')?.primaryKey === true && JSON.stringify(p.find(x => x.name === '优先级')?.enumValues) === JSON.stringify(['高', '中', '低']) && p.find(x => x.name === '归属客户')?.targetObjectId === savedWorking?.objects?.find(o => o.name === S.secondObject)?.id && a?.expectedResult === contract['动作期望结果'] && a?.provider === 'platform-property-update@1' && a?.parameters?.length === 1 && a.parameters[0].required === true; })(), JSON.stringify({ recordStatus: rec.status, revision: item.revision }));
  // 总览是真实工作台入口，不是静态占位：统计卡、成员行与定义导出均由当前已保存模型驱动。
  await openTab('overview');
  const overviewPanel = ols.locator('[data-ols-panel="overview"]');
  const stats = (await overviewPanel.locator('[data-ols="overview-stats"]').innerText()).replace(/\n+/g, ' ');
  check('总览展示当前模型的真实统计而非静态演示数', /对象类型\s*2/.test(stats) && /动作类型\s*1/.test(stats), stats);
  await overviewPanel.locator('[data-ols-stat="objects"]').click();
  await ols.locator('[data-ols-panel="objects"]').waitFor({ state: 'visible' });
  check('总览对象统计卡可真正进入对象类型页签', (await ols.locator('[data-ols-tab="objects"]').getAttribute('aria-selected')) === 'true');
  await openTab('overview');
  await overviewPanel.locator('[data-ols="overview-member"]').filter({ hasText: S.initialObject }).click();
  await waitUntil(async () => (await text(ols.locator('[data-ols-panel="objects"] .ols-detail-head h2'))).trim() === S.initialObject, '总览成员行进入对应对象');
  check('总览对象成员行直接打开对应对象视图', (await ols.locator('[data-ols-tab="objects"]').getAttribute('aria-selected')) === 'true');
  await openTab('overview');
  // 导出按钮属于工作台 hero，不是 overview 面板的后代；必须在整个工作室范围内定位。
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), ols.locator('[data-ols="export-definition"]').click()]);
  const exportFile = join(outDir, download.suggestedFilename());
  await download.saveAs(exportFile);
  const exportedText = readFileSync(exportFile, 'utf8');
  const exported = JSON.parse(exportedText);
  const exportedKeys = new Set();
  const walkKeys = value => { if (Array.isArray(value)) value.forEach(walkKeys); else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { exportedKeys.add(key); walkKeys(child); } };
  walkKeys(exported);
  const leakedKeys = [...exportedKeys].filter(key => /^(instances?|records?|rows?|working|sessions?|credentials?|secrets?|password|token|authorization|cookie|connectionstring|apikey)$/i.test(key));
  const exportedTicket = exported.definition?.objects?.find(object => object.name === S.initialObject);
  const exportedAction = exported.definition?.actions?.find(action => action.name === '更新优先级');
  const loginLeak = Object.values(config.auth?.devLogin ?? {}).some(value => typeof value === 'string' && value.length >= 4 && exportedText.includes(value));
  check('真实浏览器导出定义文件内容、状态与文件名正确且仅含脱敏定义', download.suggestedFilename().endsWith('-working-draft.json') && exported.format === 'metaontoos.ontology-definition' && exported.formatVersion === 1 && exported.model?.modelId === S.ontologyId && exported.exportState === 'working-draft' && /已保存草稿/.test(exported.exportStateLabel) && exported.definition?.objects?.length === 2 && exportedTicket?.properties?.find(property => property.name === '工单编号')?.primaryKey === true && JSON.stringify(exportedTicket?.properties?.find(property => property.name === '优先级')?.enumValues) === JSON.stringify(['高', '中', '低']) && exportedAction?.goal === contract['动作目标'] && exportedAction?.parameters?.[0]?.key === 'nextPriority' && leakedKeys.length === 0 && !loginLeak, JSON.stringify({ file: download.suggestedFilename(), exportState: exported.exportState, label: exported.exportStateLabel, objects: exported.definition?.objects?.length, actions: exported.definition?.actions?.length, leakedKeys, loginLeak }));
  report.exportFile = exportFile;
  await shot('overview-and-export');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="metaontoos-center-ONTO"]').waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1200);
  check('保存后刷新工作台无未捕获前端异常', report.pageErrors.length === 0, JSON.stringify(report.pageErrors));
} catch (error) {
  report.error = String(error?.stack || error);
  log('[ERROR] ' + error.message);
  try { await shot('failure'); } catch { /* ignore */ }
} finally {
  let cleanup = { attempted: false, ok: false };
  try {
    cleanup.attempted = true;
    cleanup.restore = await restoreOntologyGraph(neo4j, scope, baseline);
    cleanup.ok = true; log(`[cleanup] ${JSON.stringify(cleanup.restore)}`);
  } catch (error) { cleanup.error = String(error?.message || error); log('[cleanup-failed] ' + cleanup.error); }
  report.cleanup = cleanup;
  report.finishedAt = new Date().toISOString();
  report.passed = report.checks.filter(c => c.status === 'pass').length;
  report.failed = report.checks.filter(c => c.status === 'fail').length;
  report.ok = report.failed === 0 && !report.error && report.pageErrors.length === 0 && cleanup.ok;
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  log(`[summary] passed=${report.passed} failed=${report.failed} pageErrors=${report.pageErrors.length} cleanup.ok=${cleanup.ok} ok=${report.ok}`);
  await browser.close();
  process.exit(report.ok ? 0 : 1);
}
