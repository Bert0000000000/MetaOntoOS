/* Run with: node docs/prototypes/tests/dsh-embed-browser.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { chromium } = require('./browser-runtime.cjs');
const sourceRoot = path.resolve(__dirname, '..');
if(process.env.PROTOTYPE_ROOT&&!path.isAbsolute(process.env.PROTOTYPE_ROOT))throw new Error('PROTOTYPE_ROOT must be an absolute path');
const root = process.env.PROTOTYPE_ROOT ? path.resolve(process.env.PROTOTYPE_ROOT) : sourceRoot;
const output = process.env.DSH_EMBED_OUTPUT_DIR ? path.resolve(sourceRoot,process.env.DSH_EMBED_OUTPUT_DIR) : path.join(sourceRoot, 'verification', 'dsh-embed', process.env.DSH_EMBED_PHASE || 'current');
const storageKey = 'metaontoos-ontology-workbench-v2';
const filter=process.env.DSH_EMBED_TEST_FILTER?new RegExp(process.env.DSH_EMBED_TEST_FILTER):null;
const report = { generatedAt: new Date().toISOString(), checks: [], pageErrors: [], consoleErrors: [], externalRequests: [], resourceErrors: [], limitations: ['本次验证原型嵌入路由、编辑和本地草稿，不验证企业身份、真实模型调用或业务服务。'] };
let server, browser, origin;
async function fingerprint() {
  const files = ['index.html', 'assets/ontology-workbench.js', 'assets/dsh-embed.css', 'assets/dsh-embed.js', 'application-center.html', 'assets/application-center.js', 'data-center.html', 'assets/data-workbench.js', 'tests/dsh-embed-browser.cjs'];
  return Object.fromEntries(await Promise.all(files.map(async file => [file, await fs.readFile(path.join(root, file)).then(data => createHash('sha256').update(data).digest('hex')).catch(() => 'absent')])));
}
async function start() {
  await fs.mkdir(output, { recursive: true });
  server = http.createServer(async (req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch (_) { res.writeHead(400); res.end(); return; }
    if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (pathname.startsWith('/metaontoos/')) pathname = pathname.slice('/metaontoos'.length);
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try {
      const data = await fs.readFile(file), types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'text/plain; charset=utf-8' }); res.end(data);
    } catch (_) { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true });
}
async function check(name, work, viewport = { width: 1440, height: 1000 }) {
  if(filter&&!filter.test(name))return;
  const context = await browser.newContext({ viewport, locale: 'zh-CN' }), page = await context.newPage(); page.setDefaultTimeout(3500);
  context.on('page', p => {
    p.on('pageerror', error => report.pageErrors.push({ name, message: error.message }));
    p.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ name, message: message.text() }); });
  });
  page.on('pageerror', error => report.pageErrors.push({ name, message: error.message }));
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ name, message: message.text() }); });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin) { report.externalRequests.push({ name, url }); return route.abort(); }
    return route.continue();
  });
  page.on('response', response => { if (response.status() >= 400) report.resourceErrors.push({ name, status: response.status(), url: response.url() }); });
  const started = Date.now();
  try { await work(page, context); report.checks.push({ name, status: 'passed', durationMs: Date.now() - started }); process.stdout.write('PASS ' + name + '\n'); }
  catch (error) { report.checks.push({ name, status: 'failed', error: error.message }); await page.screenshot({ path: path.join(output, 'failure-' + report.checks.length + '.png'), fullPage: true }).catch(() => {}); process.stdout.write('FAIL ' + name + ': ' + error.message + '\n'); }
  finally { await context.close(); }
}
const go = (page, query = 'embed=dsh&center=ONTO&page=objects') => page.goto(origin + '/metaontoos/index.html?' + query, { waitUntil: 'networkidle' });
const text = locator => locator.textContent();
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), storageKey);
const noOverflow = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Embedding must not create document-wide horizontal scrolling');
async function editObject(page) { await page.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').first().click(); await page.locator('#definition-form').waitFor(); }
async function main() {
  report.execution={runnerPath:__filename,runnerSha256:createHash('sha256').update(await fs.readFile(__filename)).digest('hex'),prototypeRoot:root};
  await start(); report.sourceBefore = await fingerprint();
  await check('standalone keeps the existing five-center shell', async page => {
    await page.goto(origin + '/index.html', { waitUntil: 'networkidle' });
    assert.ok(await page.locator('.brand').isVisible()); assert.ok(await page.locator('#center-nav').isVisible());
    assert.equal(await page.locator('#center-nav [data-center]').count(), 5); assert.equal(await page.locator('#module-nav [data-page]').count(), 6);
    assert.ok(await page.locator('#object-search').isVisible()); assert.ok(await page.locator('.mode-badge').isVisible());
  });
  await check('embedded ontology hides duplicate branding and keeps editable themes', async page => {
    await go(page);
    assert.equal(await page.locator('.brand').isVisible(), false); assert.equal(await page.locator('#center-nav').isVisible(), false);
    assert.ok(await page.locator('#embed-notice').isVisible()); assert.match(await text(page.locator('#embed-notice')), /原型.*示例/);
    assert.equal(await page.locator('#module-nav [data-page]').count(), 6); assert.ok(await page.locator('#object-search').isVisible());
    await editObject(page); assert.ok(await page.locator('#definition-form [name="description"]').isEditable());
    await page.locator('#drawer-close').click(); await noOverflow(page);
    await page.screenshot({ path: path.join(output, 'embedded-objects.png'), fullPage: true });
  });
  await check('all six ontology deep links show the requested theme', async page => {
    for (const [id, label] of [['objects','业务伙伴'],['graph','本体图谱'],['semantics','语义与口径'],['actions','本体动作与编排'],['bindings','数据源绑定'],['versions','本体版本与发布']]) {
      await go(page, 'embed=dsh&center=ONTO&page=' + id);
      assert.equal(await page.locator('#module-nav [aria-current="page"]').getAttribute('data-page'), id);
      assert.ok((await text(page.locator('#main-content'))).includes(label));
    }
  });
  await check('AI and shared deep links open their current workbenches with prototype labels', async page => {
    await go(page, 'embed=dsh&center=AI&page=AI-09');
    assert.match(new URL(page.url()).pathname, /ai-center\.html$/);
    assert.ok(await page.locator('#ai-content').isVisible());
    assert.equal(new URL(page.url()).searchParams.get('page'), 'AI-09');
    assert.ok(await page.locator('#embed-notice').isVisible());
    await go(page, 'embed=dsh&center=SHARED&page=SHARED-01');
    assert.match(new URL(page.url()).pathname, /shared-center\.html$/);
    assert.equal(new URL(page.url()).searchParams.get('page'), 'SHARED-01');
    assert.equal(await text(page.locator('#shared-title')), '成员与身份');
    await page.locator('#shared-content [data-act="select"][data-id="user-lin"]').waitFor();
    assert.equal(await page.locator('.brand').isVisible(), false);
    assert.ok(await page.locator('#embed-notice').isVisible());
    assert.match(await text(page.locator('.shared-page-footer')), /均为模拟/);
    await page.screenshot({ path: path.join(output, 'embedded-shared.png'), fullPage: true });
  });
  await check('application routes reuse the existing app prototype and preserve an unsaved form through reload', async page => {
    for (const [id,label] of [['APP-01','应用概览'],['APP-02','表单管理'],['APP-03','业务工作台'],['APP-04','分析与决策'],['APP-05','流程设计'],['APP-06','动作与确认'],['APP-07','流程任务'],['APP-08','版本与发布'],['APP-09','协作记录']]) {
      await go(page, 'embed=dsh&center=APP&page='+id); assert.match(new URL(page.url()).pathname,/application-center\.html$/);
      assert.equal(await text(page.locator('.app-page-header h1')),label);assert.equal(new URL(page.url()).searchParams.get('page'),id);assert.equal(await page.locator('.brand').isVisible(),false);assert.ok(await page.locator('#embed-notice').isVisible());
    }
    await go(page,'embed=dsh&center=APP&page=APP-01');await page.locator('[data-do="edit-app"]').click();await page.locator('#app-form [name="purpose"]').fill('应用未保存表单恢复验收');
    assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);page.once('dialog',dialog=>dialog.accept());await page.reload();
    await page.locator('#app-form').waitFor();assert.equal(await page.locator('#app-form [name="purpose"]').inputValue(),'应用未保存表单恢复验收');assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);
    page.once('dialog',dialog=>dialog.accept());await page.locator('#app-dialog [data-do="close"]').first().click();assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),false);
    await page.screenshot({path:path.join(output,'embedded-application.png'),fullPage:true});
  });
  await check('data routes reuse the asset workbench and recover an unsaved source form', async page=>{
    for(const [id,nav,tab]of [['DATA-01','sources',null],['DATA-02','assets','mapping'],['DATA-03','assets','sync'],['DATA-04','query',null],['DATA-05','assets','overview'],['DATA-06','assets','overview'],['DATA-07','assets','quality'],['DATA-08','operations',null],['DATA-09','jobs',null]]){
      await go(page,'embed=dsh&center=DATA&page='+id);assert.match(new URL(page.url()).pathname,/data-center\.html$/);assert.equal(await page.locator('#data-nav [aria-current="page"]').getAttribute('data-nav'),nav);if(tab)assert.equal(await page.locator('.asset-tabs [aria-selected="true"]').getAttribute('data-tab'),tab);assert.equal(await page.locator('.brand').isVisible(),false);assert.ok(await page.locator('#embed-notice').isVisible());
    }
    await go(page,'embed=dsh&center=DATA&page=DATA-01');await page.locator('[data-action="source-new"]').first().click();await page.locator('#workbench-form [name="name"]').fill('数据未保存表单恢复验收');assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);
    page.once('dialog',dialog=>dialog.accept());await page.reload();await page.locator('#workbench-form').waitFor();assert.equal(await page.locator('#workbench-form [name="name"]').inputValue(),'数据未保存表单恢复验收');assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);
    await page.locator('#workbench-dialog [data-action="dialog-close"]').first().click();await page.locator('#discard-dialog [data-action="discard-confirm"]').click();assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),false);
    await page.screenshot({path:path.join(output,'embedded-data.png'),fullPage:true});
  });
  await check('unknown or executable deep links fail visibly without rendering success', async page => {
    for (const query of ['embed=dsh&center=UNKNOWN&page=objects','embed=dsh&center=ONTO&page=missing','embed=dsh&center=ONTO&page=__proto__','embed=dsh&center=AI&page=DATA-01','embed=dsh&center=ONTO&page=https%3A%2F%2Fexample.com','embed=dsh&center=ONTO&page=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E','embed=dsh&center=ONTO&center=AI&page=objects','embed=other&center=ONTO&page=objects']) {
      await go(page, query); assert.ok(await page.locator('#embed-route-error').isVisible());
      assert.equal(await page.locator('#object-search').count(), 0); assert.equal(await page.locator('#definition-form').count(), 0);
    }
    await page.locator('[data-action="home"]').click(); assert.ok(await page.locator('#object-search').isVisible());
    assert.equal(new URL(page.url()).searchParams.get('center'), 'ONTO'); assert.equal(new URL(page.url()).searchParams.get('page'), 'objects');
    await page.reload(); assert.equal(await page.locator('#embed-route-error').count(), 0);
  });
  await check('object deep links select existing records and reject unknown identifiers', async page => {
    await go(page, 'embed=dsh&center=ONTO&page=objects&objectId=resource'); assert.match(await text(page.locator('.object-heading')), /资源/);
    await go(page, 'embed=dsh&center=ONTO&page=objects&objectId=does-not-exist'); assert.ok(await page.locator('#embed-route-error').isVisible());
    assert.equal(await page.locator('#object-search').count(), 0);
  });
  await check('same-origin parent can detect dirty editors and iframe removal restores only the form buffer', async page => {
    await page.goto(origin + '/index.html');
    await page.evaluate(src => { document.body.replaceChildren(); const iframe=document.createElement('iframe'); iframe.id='business-frame'; iframe.src=src; iframe.style='width:100%;height:900px;border:0';document.body.append(iframe); }, origin + '/metaontoos/index.html?embed=dsh&center=ONTO&page=objects');
    let frame=page.frameLocator('#business-frame'); await frame.locator('#object-search').waitFor();
    assert.equal(await page.evaluate(() => document.querySelector('iframe').contentWindow.MetaOntoOSEmbed.hasUnsavedChanges()), false);
    await frame.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').first().click();
    await frame.locator('#definition-form [name="description"]').fill('被关闭 iframe 后仍可恢复的未保存表单');
    assert.equal(await page.evaluate(() => document.querySelector('iframe').contentWindow.MetaOntoOSEmbed.hasUnsavedChanges()), true);
    assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null')?.working.objects.find(o=>o.id==='partner').description || null, storageKey), null);
    await page.evaluate(() => { const iframe=document.querySelector('iframe'),src=iframe.src;iframe.remove();const next=document.createElement('iframe');next.id='business-frame';next.src=src;next.style='width:100%;height:900px;border:0';document.body.append(next); });
    frame=page.frameLocator('#business-frame');await frame.locator('#definition-form').waitFor();
    assert.equal(await frame.locator('#definition-form [name="description"]').inputValue(), '被关闭 iframe 后仍可恢复的未保存表单');
    assert.equal(await page.evaluate(() => document.querySelector('iframe').contentWindow.MetaOntoOSEmbed.hasUnsavedChanges()), true);
    await frame.locator('#drawer-close').click();await frame.locator('#confirm-dialog [data-choice="discard"]').click();
    assert.equal(await page.evaluate(() => document.querySelector('iframe').contentWindow.MetaOntoOSEmbed.hasUnsavedChanges()), false);
  });
  await check('concurrent ontology iframes synchronize clean views and block stale dirty saves without replacing input',async page=>{
    await page.goto(origin+'/index.html');await page.evaluate(src=>{document.body.replaceChildren();for(const id of ['frame-a','frame-b']){const frame=document.createElement('iframe');frame.id=id;frame.src=src;frame.style='width:49%;height:950px;vertical-align:top';document.body.append(frame);}},origin+'/metaontoos/index.html?embed=dsh&center=ONTO&page=objects');
    const a=page.frameLocator('#frame-a'),b=page.frameLocator('#frame-b');await a.locator('#object-search').waitFor();await b.locator('#object-search').waitFor();
    const edit=async frame=>frame.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').first().click();
    await edit(a);await a.locator('#definition-form [name="description"]').fill('A首次保存并同步');await a.locator('#save-definition').click();await b.locator('.object-heading').filter({hasText:'A首次保存并同步'}).waitFor();
    await edit(a);await edit(b);await a.locator('#definition-form [name="description"]').fill('A并发保存的值');await b.locator('#definition-form [name="description"]').fill('B必须保留的未保存输入');await a.locator('#save-definition').click();await b.locator('#save-definition').click();
    assert.ok(await b.locator('#definition-form').isVisible());assert.equal(await b.locator('#definition-form [name="description"]').inputValue(),'B必须保留的未保存输入');assert.match(await text(b.locator('#definition-errors')),/其他工作台|更新|冲突/);assert.equal((await stored(page)).working.objects.find(o=>o.id==='partner').description,'A并发保存的值');
  });
  await check('same-parent ontology buffers are owned by each iframe and clean frames cannot erase another editor',async page=>{
    await page.goto(origin+'/index.html');await page.evaluate(src=>{document.body.replaceChildren();for(const id of ['frame-a','frame-b']){const frame=document.createElement('iframe');frame.id=id;frame.src=src;frame.style='width:49%;height:950px;vertical-align:top';document.body.append(frame);}},origin+'/metaontoos/index.html?embed=dsh&center=ONTO&page=objects');
    let a=page.frameLocator('#frame-a'),b=page.frameLocator('#frame-b');await a.locator('#object-search').waitFor();await b.locator('#object-search').waitFor();
    await a.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').first().click();await a.locator('#definition-form [name="description"]').fill('A专属表单');
    await b.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').first().click();await b.locator('#drawer-close').click();
    await page.evaluate(()=>{const iframe=document.querySelector('#frame-a'),next=document.createElement('iframe');next.id=iframe.id;next.src=iframe.src;next.style=iframe.style.cssText;iframe.replaceWith(next);});a=page.frameLocator('#frame-a');await a.locator('#definition-form').waitFor();assert.equal(await a.locator('#definition-form [name="description"]').inputValue(),'A专属表单');
    await b.locator('#main-content [data-action="edit"][data-collection="objects"][data-id="partner"]').first().click();await b.locator('#definition-form [name="description"]').fill('B专属表单');
    await page.evaluate(()=>{for(const iframe of [...document.querySelectorAll('iframe')]){const next=document.createElement('iframe');next.id=iframe.id;next.src=iframe.src;next.style=iframe.style.cssText;iframe.replaceWith(next);}});
    a=page.frameLocator('#frame-a');b=page.frameLocator('#frame-b');await a.locator('#definition-form').waitFor();await b.locator('#definition-form').waitFor();assert.equal(await a.locator('#definition-form [name="description"]').inputValue(),'A专属表单');assert.equal(await b.locator('#definition-form [name="description"]').inputValue(),'B专属表单');
  });
  await check('natural language release notes and exception forms retain dirty content on reload',async page=>{
    for(const [action,selector,value] of [['natural','#natural-input','未保存的自然语言意图'],['release','#release-note','未保存的发布说明'],['exception','#exception-note','未保存的例外核对']]){
      await go(page);if(action==='exception'){await page.locator('.object-tabs [data-tab="data"]').click();await page.locator('#main-content [data-action="entity-view"][data-view="detail"]').click();await page.locator('[data-action="exception"]').first().click();}else await page.locator('#main-content [data-action="'+action+'"]').first().click();
      await page.locator(selector).fill(value);assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);page.once('dialog',dialog=>dialog.accept());await page.reload();await page.locator(selector).waitFor();assert.equal(await page.locator(selector).inputValue(),value);assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),true);
      await page.locator('#drawer-close').click();await page.locator('#confirm-dialog [data-choice="discard"]').click();assert.equal(await page.evaluate(()=>window.MetaOntoOSEmbed.hasUnsavedChanges()),false);
    }
  });
  await check('concurrent application pages refresh clean state and preserve conflicting editor input',async(page,context)=>{
    await go(page,'embed=dsh&center=APP&page=APP-01');const b=await context.newPage();await go(b,'embed=dsh&center=APP&page=APP-01');
    await page.locator('[data-do="edit-app"]').click();await page.locator('#app-form [name="purpose"]').fill('APP A首次同步');await page.locator('#app-form button[type="submit"]').click();await b.locator('#main-content').filter({hasText:'APP A首次同步'}).waitFor();
    await page.locator('[data-do="edit-app"]').click();await b.locator('[data-do="edit-app"]').click();await page.locator('#app-form [name="purpose"]').fill('APP A并发保存');await b.locator('#app-form [name="purpose"]').fill('APP B保留输入');await page.locator('#app-form button[type="submit"]').click();await b.locator('#app-form button[type="submit"]').click();assert.ok(await b.locator('#app-form').isVisible());assert.equal(await b.locator('#app-form [name="purpose"]').inputValue(),'APP B保留输入');assert.match(await text(b.locator('#form-error')),/其他工作台|更新|冲突/);assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('metaontoos-application-center-v1')).apps[0].draft.purpose),'APP A并发保存');await b.close();
  });
  await check('saved model drafts survive reload and distinct iframe or conversation lifetimes', async (page, context) => {
    await go(page); await editObject(page); await page.locator('#definition-form [name="description"]').fill('dsh 嵌入草稿持久化验收'); await page.locator('#save-definition').click();
    assert.equal((await stored(page)).working.objects.find(o => o.id === 'partner').description, 'dsh 嵌入草稿持久化验收');
    await page.reload(); assert.match(await text(page.locator('.object-heading')), /dsh 嵌入草稿持久化验收/);
    const next = await context.newPage(); await go(next, 'embed=dsh&center=DATA&page=DATA-01'); await go(next);
    assert.match(await text(next.locator('.object-heading')), /dsh 嵌入草稿持久化验收/); await next.close();
    await page.goto(origin + '/index.html'); assert.match(await text(page.locator('.object-heading')), /dsh 嵌入草稿持久化验收/);
  });
  await check('theme navigation preserves existing unsaved save cancel and discard decisions', async page => {
    await go(page); await editObject(page); await page.locator('#definition-form [name="description"]').fill('尚未保存的修改');
    await page.keyboard.press('Escape'); await page.locator('#confirm-dialog [data-choice="cancel"]').click();
    assert.ok(await page.locator('#definition-form').isVisible()); assert.equal(new URL(page.url()).searchParams.get('page'), 'objects');
    await page.keyboard.press('Escape'); await page.locator('#confirm-dialog [data-choice="discard"]').click(); await page.locator('#module-nav [data-page="graph"]').click();
    assert.ok(await page.locator('.ontology-graph').isVisible()); assert.equal(new URL(page.url()).searchParams.get('page'), 'graph');
    await page.locator('#module-nav [data-page="objects"]').click(); await editObject(page); await page.locator('#definition-form [name="description"]').fill('保存后离开');
    await page.keyboard.press('Escape'); await page.locator('#confirm-dialog [data-choice="save"]').click(); await page.locator('#module-nav [data-page="versions"]').click();
    assert.equal((await stored(page)).working.objects.find(o => o.id === 'partner').description, '保存后离开'); assert.equal(new URL(page.url()).searchParams.get('page'), 'versions');
  });
  await check('narrow embedded pages and editor contain horizontal overflow', async page => {
    for (const route of ['center=ONTO&page=objects','center=ONTO&page=graph','center=ONTO&page=bindings','center=AI&page=AI-01','center=DATA&page=DATA-01','center=APP&page=APP-01','center=SHARED&page=SHARED-01']) {
      await go(page, 'embed=dsh&' + route); await noOverflow(page);
    }
    await go(page); await editObject(page); await noOverflow(page); await page.locator('#drawer-close').click();
    await page.screenshot({ path: path.join(output, 'embedded-mobile.png'), fullPage: true });
  }, { width: 390, height: 844 });
  report.sourceAfter = await fingerprint(); report.sourceChanged=JSON.stringify(report.sourceAfter)!==JSON.stringify(report.sourceBefore);
  report.passed = report.checks.length>0 && report.checks.every(c => c.status === 'passed') && !report.pageErrors.length && !report.consoleErrors.length && !report.externalRequests.length && !report.resourceErrors.length && !report.sourceChanged;
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ passed: report.passed, checks: report.checks.length, pageErrors: report.pageErrors, consoleErrors: report.consoleErrors, externalRequests: report.externalRequests, resourceErrors: report.resourceErrors, report: path.join(output, 'report.json') }, null, 2) + '\n');
  if (!report.passed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await browser?.close(); await new Promise(resolve => server ? server.close(resolve) : resolve()); });
