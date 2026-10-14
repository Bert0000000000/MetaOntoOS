/* Actual official dsh acceptance. Isolated browser context; never sends a model prompt. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { chromium } = require('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

const repo = path.resolve(__dirname, '../../..');
const integration = path.join(repo, 'integrations/dsh-workbench');
const output = path.join(repo, 'docs/prototypes/verification/dsh-page-layout');
const centers = [['ONTO', '本体中心'], ['DATA', '数据中心'], ['AI', 'AI 中心'], ['APP', '应用中心'], ['SHARED', '共享配置']];
const report = { label: '官方 dsh 页面主区与可收起对话浏览器验收', checks: [], pageErrors: [], consoleErrors: [], resourceErrors: [], externalRequests: [], credentialLeaks: [], promptRequests: [], limitations: ['独立浏览器上下文，只访问本地官方宿主，不操作用户当前浏览器。', '不发送模型消息，不执行原型中的业务写入。', '草稿仅写入测试浏览器，结束前恢复原内容；不导出访问凭据或浏览器状态。'] };
let runtime, browser, context, page, sessionId, savedDraft, sessionRows;

function clean(message) {
  return String(message).split(runtime?.entryUrl || '\0').join('[private entry URL]').replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi, '$1[redacted]');
}
async function fingerprints() {
  const names = runtime.clientRoot
    ? ['src/client.mjs', 'src/conversation-dock.mjs', 'src/navigation.mjs', 'src/layout-host.mjs', 'src/static.mjs', 'src/snapshot.mjs', 'scripts/build-layout.mjs', 'scripts/start-layout.mjs']
    : ['package.json', 'package-lock.json', 'lib/client.js'];
  if (!runtime.clientRoot) {
    for (const directory of ['src', 'scripts']) {
      for (const item of (await fs.readdir(path.join(integration, directory), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        if (item.isFile() && item.name.endsWith('.mjs')) names.push(directory + '/' + item.name);
      }
    }
  }
  const entries = await Promise.all(names.map(async name => [name, createHash('sha256').update(await fs.readFile(path.join(integration, name))).digest('hex')]));
  if (runtime.clientRoot) {
    const clientBytes = await fs.readFile(path.join(runtime.clientRoot, 'client.js'));
    const clientSha256 = createHash('sha256').update(clientBytes).digest('hex');
    const manifestBytes = typeof runtime.clientManifest === 'object' && runtime.clientManifest !== null
      ? Buffer.from(JSON.stringify(runtime.clientManifest))
      : await fs.readFile(runtime.clientManifest || path.join(runtime.clientRoot, 'manifest.json'));
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    const manifestEntry = Array.isArray(manifest.files)
      ? manifest.files.find(item => item.path === 'client.js')
      : manifest.files?.['client.js'];
    const manifestClientSha256 = typeof manifestEntry === 'string' ? manifestEntry : manifestEntry?.sha256;
    assert.match(runtime.clientDigest || '', /^[a-f0-9]{64}$/, 'runtime must identify the frozen client SHA256');
    assert.equal(clientSha256, runtime.clientDigest, 'frozen client bytes must match runtime.clientDigest');
    assert.equal(manifest.digest, runtime.clientDigest, 'client manifest digest must match runtime.clientDigest');
    assert.equal(manifestClientSha256, clientSha256, 'client manifest must identify the exact client.js bytes');
    const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex');
    entries.push(['frozen-client/client.js', clientSha256], ['frozen-client/manifest.json', manifestSha256]);
    report.clientIntegrity = { clientSha256, manifestSha256, matchesRuntimeAndManifest: true };
  }
  for (const name of ['index.html', 'application-center.html', 'data-center.html', 'assets/dsh-embed.js', 'assets/dsh-embed.css', 'assets/ontology-workbench.js', 'assets/application-center.js', 'assets/data-workbench.js']) {
    entries.push(['prototype/' + name, createHash('sha256').update(await fs.readFile(path.join(runtime.prototypeRoot, name))).digest('hex')]);
  }
  entries.push(['acceptanceScript', createHash('sha256').update(await fs.readFile(__filename)).digest('hex')]);
  return Object.fromEntries(entries);
}
async function check(name, work) {
  const start = Date.now();
  try { await work(); report.checks.push({ name, status: 'passed', durationMs: Date.now() - start }); console.log('PASS ' + name); }
  catch (error) {
    report.checks.push({ name, status: 'failed', durationMs: Date.now() - start, error: clean(error.message) });
    await page?.screenshot({ path: path.join(output, 'failure-' + report.checks.length + '.png'), fullPage: true }).catch(() => {});
    console.log('FAIL ' + name + ': ' + clean(error.message));
  }
}
async function dismissOnboarding() {
  for (const name of ['继续', '稍后配置']) {
    const button = page.getByRole('button', { name, exact: true });
    if (await button.isVisible()) await button.click();
  }
}
async function prepareWorkspaceSession() {
  // Use the shipped UI to prepare a blank Session in a real existing Workspace.
  // A context with no saved selection must never manufacture an unbound Session.
  await page.getByRole('button', { name: '新建会话', exact: true }).first().click();
  const picker = page.getByRole('button', { name: '选择工作区', exact: true });
  await picker.waitFor();
  const alreadyBound = await picker.innerText() === '默认工作区' && await editor().count() === 1 && await editor().isEditable();
  if (!alreadyBound) {
    await picker.click();
    const workspace = page.getByRole('menuitem', { name: '默认工作区', exact: true });
    await workspace.waitFor();
    await workspace.click();
  }
  await editor().waitFor();
  await page.waitForFunction(() => document.querySelector('[data-conversation-content]')?.dataset.contentPhase === 'hero');
  assert.equal(await picker.innerText(), '默认工作区', 'official picker must display the bound default Workspace');
  assert.ok(await currentSession(), 'official Workspace navigation must select its blank Session');
  report.setup = { workspace: '默认工作区', selectedThroughOfficialUI: true, alreadyBound, blankSession: true, promptSent: false };
}
const dock = () => page.getByTestId('metaontoos-chat-dock');
const moduleMain = () => page.getByTestId('metaontoos-module-main');
const editor = () => page.locator('[data-conversation-content] [contenteditable="true"]:visible');
async function waitForSingleComposer() {
  await editor().waitFor();
  assert.equal(await page.locator('[data-conversation-content]').count(), 1, 'one official Conversation content occurrence');
  assert.equal(await page.locator('[data-conversation-content] [contenteditable="true"]').count(), 1, 'one editable root for the current session');
  assert.equal(await editor().count(), 1);
}
async function currentSession() {
  return page.locator('[data-conversation-content]').getAttribute('data-conversation-session');
}
async function listedSessions() {
  return page.locator('[data-row-key^="session:"]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-row-key')).sort());
}
async function openCenter(id) {
  await page.getByTestId('metaontoos-center-' + id).click();
  const create = page.getByRole('button', { name: '创建工作台会话（不发送消息）', exact: true });
  if (await create.isVisible()) await create.click();
  await dismissOnboarding();
  await moduleMain().waitFor();
  const name = centers.find(([key]) => key === id)[1];
  await moduleMain().locator(`iframe[title="${name} · MetaOntoOS"]:visible`).waitFor();
  return page.frameLocator(`iframe[title="${name} · MetaOntoOS"]:visible`);
}
async function presentation(value) {
  const current = await dock().getAttribute('data-presentation');
  if (current !== value) await page.getByRole('button', { name: value === 'compact' ? '收起对话' : '展开对话', exact: true }).click();
  await page.waitForFunction(expected => document.querySelector('[data-testid="metaontoos-chat-dock"]')?.dataset.presentation === expected, value);
  await waitForSingleComposer();
}
async function waitForModuleGeometry(mode) {
  await page.waitForFunction(expected => {
    const main = document.querySelector('[data-testid="metaontoos-module-main"]')?.getBoundingClientRect();
    const chat = document.querySelector('[data-testid="metaontoos-chat-dock"]')?.getBoundingClientRect();
    if (!main || !chat) return false;
    return expected === 'compact'
      ? Math.abs(main.right - innerWidth) <= 2 && chat.top >= main.bottom - 2 && chat.width >= main.width - 2
      : Math.abs(chat.right - innerWidth) <= 2 && chat.left >= main.right - 2;
  }, mode);
}
async function assertSameSessionAndRoster() {
  assert.equal(await currentSession(), sessionId, 'module/panel navigation must retain the original session');
  assert.deepEqual(await listedSessions(), sessionRows, 'navigation must not create another session');
}
async function assertNoOverflow() {
  const dimensions = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  assert.ok(dimensions.scrollWidth <= dimensions.width + 1, JSON.stringify(dimensions));
  for (const iframe of await page.locator('iframe:visible').all()) {
    const frame = await iframe.contentFrame();
    const metrics = await frame.locator('body').evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
    assert.ok(metrics.scrollWidth <= metrics.width + 1, 'module overflow: ' + JSON.stringify(metrics));
  }
}

async function main() {
  await fs.mkdir(output, { recursive: true });
  runtime = JSON.parse(await fs.readFile(path.join(integration, '.local/runtime.json'), 'utf8'));
  report.generatedAt = new Date().toISOString();
  report.runtime = { origin: runtime.origin, version: runtime.version, prototypeDigest: runtime.prototypeDigest, prototypeRoot: runtime.prototypeRoot, ...(runtime.clientRoot ? { clientRoot: runtime.clientRoot, clientDigest: runtime.clientDigest } : {}) };
  report.sourceStart = await fingerprints();
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({ viewport: { width: 1680, height: 1050 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  page = await context.newPage(); page.setDefaultTimeout(7000);
  const credentialKeys = [...new URL(runtime.entryUrl).searchParams.keys()];
  page.on('pageerror', error => report.pageErrors.push(clean(error.message)));
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(clean(message.text())); });
  page.on('response', response => { if (response.status() >= 400) report.resourceErrors.push({ path: new URL(response.url()).pathname, status: response.status() }); });
  page.on('request', request => {
    const url = new URL(request.url());
    if (/^https?:/.test(url.protocol) && url.origin !== runtime.origin) report.externalRequests.push(url.origin + url.pathname);
    if (url.pathname.startsWith('/metaontoos/')) {
      const referer = request.headers().referer;
      if (credentialKeys.some(key => url.searchParams.has(key)) || referer && credentialKeys.some(key => new URL(referer).searchParams.has(key))) report.credentialLeaks.push(url.pathname);
    }
    // Wire-name inspection only; never retain request bodies or model content.
    if (request.method() === 'POST' && /\b(?:prompt|send-message|chat\/completions|responses)\b/.test(url.pathname)) report.promptRequests.push(url.pathname);
  });
  await page.goto(runtime.entryUrl, { waitUntil: 'networkidle' });
  await page.getByTestId('metaontoos-center-ONTO').waitFor(); await dismissOnboarding();
  await prepareWorkspaceSession();

  await check('five center entries open each matching module as the main page', async () => {
    const pluginsBox = await page.getByRole('button', { name: '插件', exact: true }).boundingBox();
    for (const [id, name] of centers) {
      const entryBox = await page.getByRole('button', { name, exact: true }).boundingBox();
      assert.ok(entryBox && pluginsBox && entryBox.y + entryBox.height <= pluginsBox.y, name + ' above 插件');
      const frame = await openCenter(id); await frame.locator('main').waitFor();
      assert.match(await frame.locator('body').innerText(), /原型|示例/);
      assert.equal(await moduleMain().count(), 1);
      assert.equal(await moduleMain().locator('iframe:visible').count(), 1);
    }
  });

  await check('expanded conversation occupies the far-right column beside the main module', async () => {
    await openCenter('ONTO'); await dock().waitFor(); await presentation('expanded');
    await waitForModuleGeometry('expanded');
    const mainBox = await moduleMain().boundingBox(); const dockBox = await dock().boundingBox();
    assert.ok(mainBox && dockBox && mainBox.width >= 400, 'module retains the available main content track');
    assert.ok(dockBox.x >= mainBox.x + mainBox.width - 2, 'conversation must be right of the module');
    assert.ok(Math.abs(dockBox.x + dockBox.width - 1680) <= 2 && dockBox.width >= 300, 'conversation reaches the frame right edge');
    assert.ok(Math.abs(mainBox.y - dockBox.y) <= 60, 'module and chat share top alignment');
    assert.ok(await page.getByRole('button', { name: '收起对话', exact: true }).isVisible());
    sessionId = await currentSession(); assert.ok(sessionId && sessionId !== 'undefined');
    savedDraft = await editor().innerText(); sessionRows = await listedSessions();
    await page.screenshot({ path: path.join(output, 'expanded.png'), fullPage: true });
  });

  await check('compact mode leaves one official quick composer below the module and preserves its draft', async () => {
    await openCenter('ONTO'); await presentation('expanded');
    if (!sessionId) { sessionId = await currentSession(); savedDraft = await editor().innerText(); sessionRows = await listedSessions(); }
    await editor().fill('模块布局验收草稿，保留但不发送');
    await presentation('compact');
    await waitForModuleGeometry('compact');
    assert.equal(await editor().innerText(), '模块布局验收草稿，保留但不发送');
    const mainBox = await moduleMain().boundingBox(); const dockBox = await dock().boundingBox();
    assert.ok(Math.abs(mainBox.x + mainBox.width - 1680) <= 2, 'compact mode returns the full available width to the module');
    assert.ok(dockBox.y >= mainBox.y + mainBox.height - 2, 'quick composer must sit below module');
    assert.ok(dockBox.height < 320 && dockBox.width >= mainBox.width - 2, 'compact composer fits module width');
    assert.ok(await page.getByRole('button', { name: '展开对话', exact: true }).isVisible());
    await presentation('expanded'); assert.equal(await editor().innerText(), '模块布局验收草稿，保留但不发送');
    await presentation('compact'); await waitForModuleGeometry('compact'); await assertSameSessionAndRoster();
    await page.screenshot({ path: path.join(output, 'compact.png'), fullPage: true });
  });

  await check('unsaved module definition survives main-page replacement and can be explicitly discarded', async () => {
    let frame = await openCenter('ONTO');
    const storageKey = 'metaontoos-ontology-workbench-v2';
    const storedBefore = await frame.locator('body').evaluate(key => localStorage.getItem(key), storageKey);
    const owner = await frame.locator('body').evaluate(() => window.name);
    assert.equal(owner, `metaontoos:${encodeURIComponent(sessionId)}:main-ONTO`);
    await frame.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').first().click();
    await frame.locator('#definition-form [name="name"]').fill('尚未保存的主页面切换验收');
    try {
      assert.equal(await frame.locator('body').evaluate(() => window.MetaOntoOSEmbed.hasUnsavedChanges()), true);
      await openCenter('DATA'); frame = await openCenter('ONTO');
      await frame.locator('#definition-form').waitFor();
      assert.equal(await frame.locator('body').evaluate(() => window.name), owner);
      assert.equal(await frame.locator('#definition-form [name="name"]').inputValue(), '尚未保存的主页面切换验收');
      assert.equal(await frame.locator('body').evaluate(key => localStorage.getItem(key), storageKey), storedBefore, 'unsubmitted form must not change the saved business model');
    } finally {
      frame = await openCenter('ONTO');
      if (await frame.locator('#definition-form').isVisible()) {
        await frame.locator('#drawer-close').click();
        await frame.locator('#confirm-dialog [data-choice="discard"]').click();
        await frame.locator('#drawer-backdrop').waitFor({ state: 'hidden' });
      }
    }
    assert.equal(await frame.locator('body').evaluate(() => window.MetaOntoOSEmbed.hasUnsavedChanges()), false);
    assert.equal(await frame.locator('body').evaluate(key => localStorage.getItem(key), storageKey), storedBefore);
  });

  await check('center and official global-panel navigation retain the session and shared draft', async () => {
    assert.ok(sessionId, 'previous check must capture a real session');
    for (const [id] of centers) {
      await openCenter(id); await waitForSingleComposer(); await assertSameSessionAndRoster();
      assert.equal(await editor().innerText(), '模块布局验收草稿，保留但不发送');
    }
    for (const name of ['插件', '自动化任务']) {
      await page.getByRole('button', { name, exact: true }).click();
      await dock().waitFor(); await waitForSingleComposer(); await assertSameSessionAndRoster();
      assert.equal(await moduleMain().count(), 0, 'official panel must show its own main page');
      assert.equal(await editor().innerText(), '模块布局验收草稿，保留但不发送');
      await presentation('expanded'); await presentation('compact');
    }
  });

  await check('selecting the original native conversation restores its main window with the same draft', async () => {
    assert.ok(sessionId);
    const original = page.locator(`[data-row-key="session:${sessionId}"]`);
    if (await original.isVisible()) await original.click();
    else await page.getByRole('button', { name: /返回对话|对话主页|打开对话/, exact: false }).first().click();
    await waitForSingleComposer(); assert.equal(await dock().count(), 0);
    assert.equal(await currentSession(), sessionId);
    assert.equal(await editor().innerText(), '模块布局验收草稿，保留但不发送');
    assert.deepEqual(await listedSessions(), sessionRows);
    await editor().fill(savedDraft || '');
  });

  await check('narrow layouts keep modules and compact input within the viewport', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCenter('ONTO'); await presentation('compact'); await assertNoOverflow();
    const mainBox = await moduleMain().boundingBox(); const dockBox = await dock().boundingBox();
    assert.ok(mainBox.width > 250 && dockBox.x >= 0 && dockBox.x + dockBox.width <= 391);
    assert.ok(dockBox.y >= mainBox.y + mainBox.height - 2);
    await presentation('expanded'); await assertNoOverflow(); await presentation('compact');
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true });
  });

  await check('actual official page has no unexpected runtime/resource errors or credential leaks', async () => {
    assert.deepEqual(report.pageErrors, []); assert.deepEqual(report.consoleErrors, []);
    assert.deepEqual(report.resourceErrors, []); assert.deepEqual(report.externalRequests, []);
    assert.deepEqual(report.credentialLeaks, []); assert.deepEqual(report.promptRequests, []);
    assert.equal(new URL(page.url()).search, '');
  });
  if (savedDraft !== undefined && await editor().count() === 1) await editor().fill(savedDraft || '');
  report.sourceEnd = await fingerprints(); report.sourceChanged = JSON.stringify(report.sourceStart) !== JSON.stringify(report.sourceEnd);
  report.ok = report.checks.every(item => item.status === 'passed') && !report.sourceChanged && !report.pageErrors.length && !report.consoleErrors.length && !report.resourceErrors.length && !report.externalRequests.length && !report.credentialLeaks.length && !report.promptRequests.length;
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, passed: report.checks.filter(item => item.status === 'passed').length, failed: report.checks.filter(item => item.status === 'failed').length, sourceChanged: report.sourceChanged, pageErrors: report.pageErrors.length, consoleErrors: report.consoleErrors.length, resourceErrors: report.resourceErrors.length }));
  process.exitCode = report.ok ? 0 : 1;
}
main().catch(async error => {
  report.fatal = clean(error.message); report.ok = false;
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.error(report.fatal); process.exitCode = 1;
}).finally(async () => { await browser?.close(); });
