import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {createOntologySeed} from '../../../frontend/packages/workbench/src/services/ontology-service.ts';
import {dismissNativeSetup, openCenter} from './browser-support.mjs';

const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const platformDir=process.env.METAONTOOS_PLATFORM_DIR||'.local/platform';
const runtime = JSON.parse(await readFile(process.env.METAONTOOS_RUNTIME_FILE||resolve(root,platformDir,'runtime.json'), 'utf8'));
const baseline = process.argv.includes('--baseline');
const output = process.env.METAONTOOS_BROWSER_OUTPUT || resolve(root, 'verification/floating-input', baseline ? 'baseline' : 'current');
const client = await readFile(resolve(root,platformDir,'plugin/client.js'), 'utf8');
const hash = value => createHash('sha256').update(value).digest('hex');
const report = { generatedAt: new Date().toISOString(), origin: runtime.origin, clientSha256: hash(client), servedClientMatches: false, checks: [], pageErrors: [], resourceErrors: [], promptRequests: [], limitations: ['独立浏览器上下文，不操作用户当前页面；不发送模型消息或执行模块业务写入。', '使用本地预览身份，未验证企业 Supabase 身份。'] };
const clean = message => String(message).split(runtime.entryUrl).join('[private entry URL]').replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi, '$1[redacted]');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1680, height: 1050 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const page = await context.newPage();
// Layout is independent of the business workspace's existing object count.
const layoutModel=createOntologySeed();
await page.route('**/metaontoos-platform/ontology-api/model',route=>route.request().method()==='GET'?route.fulfill({contentType:'application/json',body:JSON.stringify({schemaVersion:1,source:'database',revision:1,updatedAt:new Date().toISOString(),model:layoutModel})}):route.abort('blockedbyclient'));
await page.route('**/metaontoos-platform/ontology-api/modeling/local-sources**',route=>{
  if(route.request().method()!=='GET')return route.abort('blockedbyclient');
  const objectId=new URL(route.request().url()).searchParams.get('objectId');
  const objects=layoutModel.working.objects.filter(object=>!objectId||object.id===objectId).map(object=>({objectId:object.id,objectName:object.name,propertyCount:object.properties.length,origin:'unknown',files:[],storage:{table:'metaontoos_ontology.objects',objectKey:object.key,status:'available',definitionRecords:1,businessRecords:null,columns:[],fields:object.properties}}));
  return route.fulfill({json:{revision:1,objectId,objects}});
});
report.limitations.push('本体定义及本地来源信息使用一致的独立只读HTTP fixture验证布局；不修改数据库模型。');
page.setDefaultTimeout(12000);
page.on('pageerror', error => report.pageErrors.push(clean(error.message)));
page.on('response', async response => {
  if (response.status() >= 400) report.resourceErrors.push({ path: new URL(response.url()).pathname, status: response.status() });
  if (new URL(response.url()).pathname === '/plugins/' || response.url().includes('@metaontoos/platform-frontend/client.js')) {
    try { report.servedClientMatches ||= (await response.text()).includes(client); }
    catch (error) { report.clientReadError = clean(error.message); }
  }
});
page.on('request', request => {
  if (request.method() === 'POST' && /\b(?:prompt|send-message|chat\/completions|responses)\b/.test(new URL(request.url()).pathname)) report.promptRequests.push(new URL(request.url()).pathname);
});
const dock = () => page.getByTestId('metaontoos-chat-dock');
const editor = () => page.locator('[data-conversation-content] [contenteditable="true"]:visible');
const draft = '主内容区域悬浮输入验收草稿，保留但不发送';
let savedDraft;
let sessionId;
let roster;
async function check(name, action) {
  try { await action(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) { report.checks.push({ name, status: 'failed', error: clean(error.message) }); await page.screenshot({ path: resolve(output, `failure-${report.checks.length}.png`) }); throw error; }
}
async function presentation(value) {
  if (await dock().getAttribute('data-presentation') !== value) await page.getByRole('button', { name: value === 'compact' ? '收起对话' : '展开对话', exact: true }).click();
  await page.waitForFunction(expected => document.querySelector('[data-testid="metaontoos-chat-dock"]')?.dataset.presentation === expected, value);
}
async function compactGeometry() {
  await page.waitForFunction(() => {
    const column = document.querySelector('[data-rightbar-col]')?.previousElementSibling?.getBoundingClientRect();
    const dock = document.querySelector('[data-testid="metaontoos-chat-dock"]')?.getBoundingClientRect();
    const bottom = document.querySelector('[data-shell-bottom]')?.getBoundingClientRect();
    return column && dock && bottom && bottom.height < 1 && dock.left >= column.left + 8 && dock.right <= column.right - 8 && dock.bottom <= column.bottom - 8 && dock.top > column.top && column.bottom >= innerHeight - 1;
  }, undefined, { timeout: baseline ? 2200 : 12000 });
  return page.evaluate(() => {
    const main = document.querySelector('[data-rightbar-col]').previousElementSibling;
    const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    return { main: box(main), sidebar: box(main.previousElementSibling), dock: box(document.querySelector('[data-testid="metaontoos-chat-dock"]')), shellBottom: box(document.querySelector('[data-shell-bottom]')) };
  });
}
async function singleComposer() {
  await editor().waitFor();
  assert.equal(await page.locator('[data-conversation-content]').count(), 1);
  assert.equal(await page.locator('[data-conversation-content] [contenteditable="true"]').count(), 1);
  if (sessionId) {
    assert.equal(await page.locator('[data-conversation-content]').getAttribute('data-conversation-session'), sessionId);
    assert.equal(await editor().innerText(), draft);
    // Native narrow mode unmounts the sidebar tree; read its roster again once
    // the desktop sidebar is present rather than treating no rendered rows as
    // removed sessions.
    const renderedRoster = await page.locator('[data-row-key^="session:"]').evaluateAll(nodes => nodes.map(node => node.dataset.rowKey).sort());
    if (renderedRoster.length) {
      assert.deepEqual(renderedRoster, roster);
    }
  }
}
async function center(id) {
  await openCenter(page,id);
  await page.locator(`[data-metaontoos-main="${id}"]`).waitFor();
  await singleComposer();
  await page.locator('[data-metaontoos-main] [data-metaontoos-scroll], [data-metaontoos-main] [data-metaontoos-composer-scroll]').waitFor();
  assert.equal(await page.locator('[data-metaontoos-main] iframe').count(),0);
}
async function canvasEnd() {
  return page.locator('[data-metaontoos-main] [data-metaontoos-scroll], [data-metaontoos-main] [data-metaontoos-composer-scroll]').evaluate(node => {
    node.scrollTo({top:node.scrollHeight,behavior:'instant'});
    return {bottom:node.lastElementChild.getBoundingClientRect().bottom,clearance:parseFloat(node.style.getPropertyValue('--metaontoos-composer-clearance'))};
  });
}
try {
  await page.goto(runtime.entryUrl, { waitUntil: 'domcontentloaded' });
  await dismissNativeSetup(page);
  await page.getByRole('button', { name: '进入本地预览', exact: true }).click();
  await dismissNativeSetup(page);
  if(await page.getByTestId('metaontoos-home').count())await page.getByTestId('metaontoos-home').click();
  await page.getByTestId('platform-home').waitFor();
  await check('首页输入区悬浮在主区内，侧栏保持整页高度', async () => {
    await presentation('compact');
    report.desktop = await compactGeometry();
    assert.equal(report.desktop.sidebar.height, 1050);
    await page.screenshot({ path: resolve(output, 'home-desktop.png') });
  });
  if (!baseline) {
    await page.getByRole('button', { name: '新建会话', exact: true }).first().click();
    const picker = page.getByRole('button', { name: '选择工作区', exact: true });
    await picker.waitFor();
    if (await picker.innerText() !== '默认工作区' || !await editor().isEditable().catch(() => false)) {
      await picker.click();
      try{await page.getByRole('menuitem', { name: '默认工作区', exact: true }).click({timeout:5000});}catch{/* default workspace stays active */}
    }
    await editor().waitFor();
    savedDraft = await editor().innerText();
    sessionId = await page.locator('[data-conversation-content]').getAttribute('data-conversation-session');
    roster = await page.locator('[data-row-key^="session:"]').evaluateAll(nodes => nodes.map(node => node.dataset.rowKey).sort());
    await editor().fill(draft);
    await check('五中心主区铺满宿主列直到下边缘，单个悬浮输入区不挤压页面且草稿保留', async () => {
      for (const id of ['ONTO', 'DATA', 'AI', 'APP', 'SHARED']) {
        await center(id); await presentation('compact'); const column = (await compactGeometry()).main;
        const root = await page.locator(`[data-platform-frame="${id}"]`).boundingBox();
        const input = await dock().boundingBox();
        assert.ok(Math.abs(root.y - column.top) < 1, `${id} root starts at host column top`);
        assert.ok(Math.abs(root.y + root.height - column.bottom) < 1, `${id} root fills behind floating composer to host column bottom`);
        assert.ok(input.y > root.y && input.y + input.height <= column.bottom + 1, `${id} composer floats inside the full-height page`);
      }
      await center('ONTO');
      await page.screenshot({ path: resolve(output, 'module-desktop.png') });
    });
    await check('画布占满主区，输入沿内容列对齐，页面末尾能滚到输入框上方', async () => {
      report.canvasLayouts = [];
      for (const id of ['ONTO', 'DATA', 'AI', 'APP', 'SHARED']) {
        await center(id); await compactGeometry();
        const main = await page.locator(`[data-metaontoos-main="${id}"]`).boundingBox();
        const canvas = page.locator('[data-metaontoos-main] [data-metaontoos-scroll], [data-metaontoos-main] [data-metaontoos-composer-scroll]');
        const box = await canvas.boundingBox();
        const input = await dock().boundingBox();
        assert.ok(Math.abs(box.y + box.height - main.y - main.height) < 1, 'native canvas reaches the bottom of the main area');
        assert.ok(input.width <= 800 && input.height < 160);
        const metrics = await canvasEnd();
        await compactGeometry();
        // Canvas replacement schedules its business-column alignment through the
        // host MutationObserver/rAF; being inside main is an earlier condition.
        const alignmentBefore=await page.evaluate(()=>{const dock=document.querySelector('[data-testid="metaontoos-chat-dock"]')?.getBoundingClientRect(),bounds=document.querySelector('[data-metaontoos-input-bounds]')?.getBoundingClientRect()||document.querySelector('[data-metaontoos-main] [data-metaontoos-composer-scroll], [data-metaontoos-main] [data-metaontoos-scroll]')?.getBoundingClientRect();return dock&&bounds?dock.left+dock.width/2-bounds.left-bounds.width/2:null;});
        await page.waitForFunction(()=>{const dock=document.querySelector('[data-testid="metaontoos-chat-dock"]')?.getBoundingClientRect(),bounds=document.querySelector('[data-metaontoos-input-bounds]')?.getBoundingClientRect()||document.querySelector('[data-metaontoos-main] [data-metaontoos-composer-scroll], [data-metaontoos-main] [data-metaontoos-scroll]')?.getBoundingClientRect();return dock&&bounds&&Math.abs(dock.left+dock.width/2-bounds.left-bounds.width/2)<1;});
        const current = await dock().boundingBox();
        const bounds=await page.locator('[data-metaontoos-input-bounds]').count()?await page.locator('[data-metaontoos-input-bounds]').boundingBox():await page.locator('[data-metaontoos-main] [data-metaontoos-composer-scroll], [data-metaontoos-main] [data-metaontoos-scroll]').first().boundingBox();
        assert.ok(Math.abs(current.x + current.width / 2 - bounds.x - bounds.width / 2) < 1, 'input is centred on business content');
        assert.ok(metrics.clearance >= current.height + 24);
        assert.ok(metrics.bottom < current.y, 'last content can scroll above the input');
        report.canvasLayouts.push({ center: id, mainHeight: main.height, canvasHeight: box.height, inputWidth: current.width, inputHeight: current.height, clearance: metrics.clearance, alignmentBefore, alignmentAfter:current.x+current.width/2-bounds.x-bounds.width/2 });
      }
      await center('ONTO');
    });
    await check('AI长员工表单使用实际整页滚动容器，桌面及390px末项保存按钮不被官方输入遮挡', async () => {
      await center('AI');
      await page.getByRole('button', {name:'新建数字员工',exact:true}).click();
      const form = page.getByRole('article',{name:'数字员工详情',exact:true});
      await form.getByLabel('员工标识',{exact:true}).fill('layout_unsent_employee');
      await form.getByLabel('员工名称',{exact:true}).fill('未提交的长员工布局验收');
      await form.getByLabel('员工描述',{exact:true}).fill(Array.from({length:12},(_,i)=>`布局说明${i+1}`).join('\n'));
      await form.getByLabel('角色',{exact:true}).fill('资料分析员');
      await form.getByLabel('职责',{exact:true}).fill(Array.from({length:7},(_,i)=>`职责第${i+1}项，仅用于未提交表单布局验收`).join('\n'));
      await form.getByLabel('工作指令',{exact:true}).fill('确认末项和保存按钮可以滚动到官方输入框上方');
      for(let i=1;i<=2;i++){
        await form.getByRole('button',{name:'添加技能',exact:true}).click();
        await form.getByLabel(`技能 ${i} 名称`,{exact:true}).fill(`资料核对${i}`);
        await form.getByLabel(`技能 ${i} 描述`,{exact:true}).fill('仅验证未提交技能表单布局');
        await form.getByLabel(`技能 ${i} 正文`,{exact:true}).fill(Array.from({length:8},(_,n)=>`技能步骤${n+1}：核对来源并输出出处。`).join('\n'));
      }
      await form.locator('summary').filter({hasText:'高级配置'}).click();
      await form.getByLabel('适用场景',{exact:true}).fill('来源核对');
      await form.getByLabel('能力边界',{exact:true}).fill('不执行外部写入');
      await form.getByLabel('输入要求',{exact:true}).fill('给定资料和问题');
      await form.getByLabel('输出要求',{exact:true}).fill('结论和出处');
      await form.getByLabel('允许工具',{exact:true}).fill('skill');
      report.aiLongFormLayouts=[];
      for(const size of [{width:1680,height:1050},{width:390,height:844}]){
        await page.setViewportSize(size);await compactGeometry();await singleComposer();
        const canvas=page.locator('[data-metaontoos-main="AI"] [data-metaontoos-scroll], [data-metaontoos-main="AI"] [data-metaontoos-composer-scroll]');
        const scroll=await canvas.evaluate(node=>({height:node.clientHeight,total:node.scrollHeight,overflow:getComputedStyle(node).overflowY}));
        assert.match(scroll.overflow,/^(auto|scroll)$/,'the marked AI canvas is the actual scrollport');
        assert.ok(scroll.total>scroll.height+500,'long employee configuration overflows the marked scrollport');
        await canvasEnd();
        const main=await page.getByTestId('ai-frontend').boundingBox(),box=await canvas.boundingBox(),input=await dock().boundingBox();
        assert.ok(Math.abs(box.y+box.height-main.y-main.height)<1,'AI scrollport reaches the full-height main bottom');
        const save=form.getByRole('button',{name:'保存草稿',exact:true}),last=form.getByLabel('允许工具',{exact:true});
        for(const control of [last,save]){
          const rect=await control.boundingBox();
          assert.ok(rect.y>=box.y&&rect.y+rect.height<input.y,'last employee field and save remain above the composer');
          assert.equal(await control.evaluate(node=>{const r=node.getBoundingClientRect();return node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));}),true,'last employee controls receive pointer input');
        }
        await save.focus();assert.equal(await save.evaluate(node=>node===document.activeElement),true);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        assert.equal(await form.getByLabel('工作指令',{exact:true}).inputValue(),'确认末项和保存按钮可以滚动到官方输入框上方');
        report.aiLongFormLayouts.push({viewport:size,scroll,...{canvasHeight:box.height,inputHeight:input.height,saveBottom:(await save.boundingBox()).y+(await save.boundingBox()).height,inputTop:input.y}});
        await page.screenshot({path:resolve(output,`ai-long-form-${size.width}.png`)});
      }
      await page.setViewportSize({width:1680,height:1050});
      // The employee draft remains unsaved in this isolated browser's edit store.
      // No create/save request is sent by the layout gate.
      await center('ONTO');await compactGeometry();await singleComposer();
    });
    await check('多行输入保持发送工具可见，展开按钮在同一工具栏内', async () => {
      const resident = await editor().elementHandle();
      await editor().fill(Array.from({ length: 12 }, (_, index) => `第 ${index + 1} 行布局验收文本，不发送`).join('\n'));
      await page.waitForFunction(() => {
        const card = document.querySelector('[data-testid="metaontoos-chat-dock"]')?.getBoundingClientRect();
        const seat = document.querySelector('[data-composer-seat]')?.getBoundingClientRect();
        return card && seat && Math.abs(card.height - seat.height) < 1;
      });
      const input = await dock().boundingBox();
      for (const name of ['展开对话', '发送消息']) {
        const button = page.getByRole('button', { name, exact: true });
        const box = await button.boundingBox();
        assert.ok(box.y >= input.y && box.y + box.height <= input.y + input.height);
        assert.equal(await button.isEnabled(), true);
      }
      assert.equal(await page.getByRole('button', { name: '展开对话', exact: true }).evaluate(node => Boolean(node.closest('[data-composer-seat]'))), true);
      assert.equal(await editor().evaluate(node => {
        for (let current = node; current && !current.hasAttribute('data-composer-seat'); current = current.parentElement) {
          if (current.scrollHeight > current.clientHeight && /^(auto|scroll)$/.test(getComputedStyle(current).overflowY)) return true;
        }
        return false;
      }), true, 'long drafts scroll inside the editor area');
      assert.equal(await resident.evaluate(node => node === document.querySelector('[data-conversation-content] [contenteditable="true"]')), true);
      await editor().fill(draft); await singleComposer();
    });
    await check('编辑表单时输入暂时退让，关闭后恢复同一个草稿', async () => {
      await center('ONTO');
      const resident = await editor().elementHandle();
      await page.getByRole('button', { name: '修改对象', exact: true }).click();
      const dialog=page.getByRole('dialog',{name:'编辑对象',exact:true});
      await dialog.waitFor();
      await dock().waitFor({ state: 'hidden' });
      assert.equal(await page.locator('[data-conversation-content]').count(), 1);
      assert.equal(await dock().evaluate(node => node.inert), true);
      assert.equal(await resident.evaluate(node => node.isConnected), true);
      await page.screenshot({ path: resolve(output, 'form-without-input-overlay.png') });
      await dialog.getByRole('button',{name:'关闭对象编辑',exact:true}).click();
      await dialog.waitFor({ state: 'hidden' });
      await dock().waitFor(); await singleComposer();
      assert.equal(await resident.evaluate(node => node === document.querySelector('[data-conversation-content] [contenteditable="true"]')), true);
    });
    await check('隔离生命周期场景：替换模块及异步主页面后滚动空间正确转移', async () => {
      const fixture = await context.newPage();
      try {
        await fixture.route(`${runtime.origin}/composer-layout-fixture`, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><main id="fixture-main" style="width:900px;height:700px"></main></body></html>' }));
        await fixture.goto(`${runtime.origin}/composer-layout-fixture`);
        await fixture.evaluate(() => {
          const section = document.createElement('section'); section.dataset.metaontoosMain = 'ONTO';
          const frame = document.createElement('iframe'); frame.src = '/metaontoos/index.html?embed=dsh&center=ONTO&page=objects'; frame.style.cssText = 'width:900px;height:700px';
          section.appendChild(frame); document.querySelector('#fixture-main').appendChild(section);
        });
        await fixture.frameLocator('iframe').locator('#main-content').waitFor();
        const source = await readFile(resolve(root, 'src/composer-canvas.mjs'), 'utf8');
        await fixture.addScriptTag({ content: source.replace('export function observeComposerCanvas', 'function observeComposerCanvas') + '\nwindow.observeComposerCanvasFixture = observeComposerCanvas;' });
        await fixture.evaluate(() => {
          const frame = document.querySelector('iframe'); const root = frame.contentDocument.documentElement;
          root.setAttribute('data-metaontoos-composer-canvas', 'original'); root.style.setProperty('--metaontoos-composer-clearance', '7px');
          window.canvasFixtureOldDocument = frame.contentDocument;
          window.canvasFixture = window.observeComposerCanvasFixture(document.querySelector('#fixture-main'), () => {});
          window.canvasFixture.setClearance(180);
          frame.replaceWith(frame.cloneNode(false));
        });
        await fixture.waitForFunction(() => {
          const doc = document.querySelector('iframe')?.contentDocument;
          return doc?.querySelector('style[data-metaontoos-composer-canvas]') && doc.documentElement.style.getPropertyValue('--metaontoos-composer-clearance') === '180px';
        });
        const restored = await fixture.evaluate(() => ({ marker: window.canvasFixtureOldDocument.documentElement.getAttribute('data-metaontoos-composer-canvas'), clearance: window.canvasFixtureOldDocument.documentElement.style.getPropertyValue('--metaontoos-composer-clearance'), styles: window.canvasFixtureOldDocument.querySelectorAll('style[data-metaontoos-composer-canvas]').length }));
        assert.deepEqual(restored, { marker: 'original', clearance: '7px', styles: 0 });
        await fixture.evaluate(() => document.querySelector('#fixture-main').replaceChildren());
        await fixture.evaluate(() => {
          const scroll = document.createElement('div'); scroll.id = 'fixture-scroll'; scroll.style.cssText = 'width:900px;height:700px;overflow-y:auto';
          scroll.setAttribute('data-metaontoos-composer-scroll', 'original');
          document.querySelector('#fixture-main').appendChild(scroll);
        });
        await fixture.waitForFunction(() => document.querySelector('#fixture-scroll')?.getAttribute('data-metaontoos-composer-scroll') === '');
        await fixture.evaluate(() => {
          const old = document.querySelector('#fixture-scroll'); old.hidden = true;
          const next = old.cloneNode(false); next.id = 'fixture-scroll-next'; next.hidden = false;
          next.setAttribute('data-metaontoos-composer-scroll', 'next-original');
          document.querySelector('#fixture-main').appendChild(next);
        });
        await fixture.waitForFunction(() => document.querySelector('#fixture-scroll-next')?.getAttribute('data-metaontoos-composer-scroll') === '');
        assert.equal(await fixture.locator('#fixture-scroll').getAttribute('data-metaontoos-composer-scroll'), 'original');
        await fixture.evaluate(() => window.canvasFixture.dispose());
        assert.equal(await fixture.locator('#fixture-scroll-next').getAttribute('data-metaontoos-composer-scroll'), 'next-original');
        report.canvasLifecycleFixture = { actualModuleReplacement: true, nativeAsyncMountSimulated: true, previousAttributesRestored: true };
      } finally { await fixture.close(); }
    });
    await check('侧栏拖拽和收起后输入区跟随主内容范围', async () => {
      const initial = await compactGeometry();
      const handle = await page.locator('[data-side="sidebar"]').boundingBox();
      await page.mouse.move(handle.x + handle.width / 2, 400); await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2 + 80, 400, { steps: 10 }); await page.mouse.up();
      const resized = await compactGeometry();
      assert.ok(resized.main.left > initial.main.left + 40);
      await page.getByRole('button', { name: '收起侧边栏', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('[data-sidebar-collapsed="true"]'));
      await compactGeometry(); await singleComposer();
      await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
    });
    await check('展开和收起复用同一编辑器，恢复右侧聊天栏', async () => {
      const resident = await editor().elementHandle();
      await presentation('expanded'); await singleComposer();
      await page.waitForFunction(() => {
        const main = document.querySelector('[data-metaontoos-main]')?.getBoundingClientRect();
        const chat = document.querySelector('[data-testid="metaontoos-chat-dock"]')?.getBoundingClientRect();
        return main && chat && chat.left >= main.right - 1 && Math.abs(chat.right - innerWidth) < 1;
      });
      assert.equal(await resident.evaluate(node => node === document.querySelector('[data-conversation-content] [contenteditable="true"]')), true);
      const initial = await dock().boundingBox();
      const handle = await page.locator('[data-side="rightbar"]').boundingBox();
      await page.mouse.move(handle.x + handle.width / 2, 400); await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2 - 80, 400, { steps: 10 }); await page.mouse.up();
      await page.waitForFunction(width => document.querySelector('[data-testid="metaontoos-chat-dock"]').getBoundingClientRect().width > width + 40, initial.width);
      await page.screenshot({ path: resolve(output, 'expanded-desktop.png') });
      await presentation('compact'); await compactGeometry(); await singleComposer();
      assert.equal(await resident.evaluate(node => node === document.querySelector('[data-conversation-content] [contenteditable="true"]')), true);
    });
    await check('原生非聊天页沿用悬浮输入，回到聊天页恢复原布局', async () => {
      // A collapsed official sidebar unmounts its session rows. Exercise that
      // real navigation state, then use its visible control before selecting.
      const collapse = page.getByRole('button', { name: '收起侧边栏', exact: true });
      if (await collapse.isVisible()) await collapse.click();
      await page.locator('[data-sidebar-collapsed="true"]').waitFor();
      for (const name of ['插件', '自动化任务']) {
        await page.getByRole('button', { name, exact: true }).click(); await compactGeometry(); await singleComposer();
      }
      await center('ONTO');
      assert.equal(await page.getByRole('dialog',{name:'编辑对象',exact:true}).count(),0,'returning to a module must not reopen its dismissed editor');
      await page.getByRole('button',{name:'继续对象或属性编辑',exact:true}).waitFor();
      const retained=await page.evaluate(()=>JSON.parse(sessionStorage.getItem([...Array(sessionStorage.length)].map((_,i)=>sessionStorage.key(i)).find(key=>key.startsWith('metaontoos-ontology-edit-buffer-v1:')&&!key.endsWith(':selection')))));
      assert.equal(retained.kind,'object','closed editor input remains available for explicit resume');
      await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
      await page.locator(`[data-row-key="session:${sessionId}"]`).waitFor();
      const restoredRoster = await page.locator('[data-row-key^="session:"]').evaluateAll(nodes => nodes.map(node => node.dataset.rowKey).sort());
      assert.deepEqual(restoredRoster, roster, 'opening the sidebar restores the same session roster');
      await singleComposer();
      report.nativeSessionReturn = { enteredWithCollapsedSidebar: true, sessionId, restoredRoster };
      await page.locator(`[data-row-key="session:${sessionId}"]`).click(); await singleComposer();
      assert.equal(await dock().count(), 0);
      assert.equal(await page.locator('.metaontoos-chat-dock-expand').count(), 0);
      assert.equal(await page.locator('[data-shell-bottom]').evaluate(node => node.getBoundingClientRect().height), 0);
    });
    await check('390px和短窗口内输入区仍在主区内且可编辑', async () => {
      for (const size of [{ width: 390, height: 844 }, { width: 960, height: 480 }]) {
        await page.setViewportSize(size); await center('ONTO'); await compactGeometry(); await singleComposer();
        const button = page.getByRole('button', { name: '展开对话', exact: true });
        await button.click(); await singleComposer(); await presentation('compact'); await compactGeometry();
        assert.equal(await editor().isEditable(), true);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await page.getByTestId('ontology-frontend').waitFor();
        await page.screenshot({ path: resolve(output, `module-${size.width}.png`) });
      }
      await page.setViewportSize({ width: 1680, height: 1050 });
      await compactGeometry(); await singleComposer();
      await page.locator('[data-row-key^="session:"]').first().waitFor({ state: 'attached' });
      assert.deepEqual(await page.locator('[data-row-key^="session:"]').evaluateAll(nodes => nodes.map(node => node.dataset.rowKey).sort()), roster);
    });
    await check('模拟键盘仅缩小可视视口时，两种模式输入区均可见', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await center('ONTO'); await compactGeometry();
      try {
        // Geometry fixture only: this does not emulate a physical keyboard.
        await page.evaluate(() => {
          Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 500 });
          window.visualViewport.dispatchEvent(new Event('resize'));
        });
        for (const mode of ['compact', 'expanded']) {
          await presentation(mode);
          await page.waitForFunction(() => {
            const rect = document.querySelector('[data-testid="metaontoos-chat-dock"]')?.getBoundingClientRect();
            return rect && rect.top >= 0 && rect.height > 0 && rect.bottom <= 500;
          });
          await singleComposer();
          assert.equal(await page.evaluate(() => innerHeight), 844);
          assert.equal(await editor().isEditable(), true);
          if (mode === 'compact') {
            const input = await dock().boundingBox();
            const end = await canvasEnd();
            assert.ok(end.bottom < input.y, 'the last business control can scroll above the input with a keyboard open');
            assert.ok(end.clearance >= 344 + input.height + 24);
          }
        }
        await page.setViewportSize({ width: 960, height: 844 });
        await presentation('expanded'); await singleComposer();
        await page.waitForFunction(() => {
          return document.querySelector('[data-metaontoos-main] [data-metaontoos-scroll], [data-metaontoos-main] [data-metaontoos-composer-scroll]')?.style.getPropertyValue('--metaontoos-composer-clearance') === '344px';
        });
        const end = await canvasEnd();
        assert.ok(end.bottom <= 500, 'the last left-canvas control remains reachable with an expanded chat and keyboard');
        report.visualViewportFixture = { layoutHeight: 844, visibleHeight: 500, physicalKeyboardTested: false };
      } finally {
        await page.evaluate(() => { delete window.visualViewport.height; window.visualViewport.dispatchEvent(new Event('resize')); });
        await presentation('compact');
        await page.setViewportSize({ width: 1680, height: 1050 });
        await compactGeometry();
      }
    });
    await check('实际送达客户端与构建一致，无页面错误或模型请求', async () => {
      if (!report.servedClientMatches) {
        // The load-time response listener can miss the bundle when the shell serves it from a
        // cached or differently-shaped response; fetch the served plugin explicitly so this
        // check asserts delivered bytes instead of a listener race.
        try {
          const served = await page.request.get(runtime.origin + '/plugins/');
          if (served.ok()) report.servedClientMatches = (await served.text()).includes(client);
        } catch (error) { report.clientReadError = clean(error.message); }
      }
      assert.equal(report.servedClientMatches, true);
      assert.deepEqual(report.pageErrors, []); assert.deepEqual(report.promptRequests, []);
      // These two services are intentionally unconfigured in the isolated
      // layout fixture: the kernel has no Neo4j binding and preview mode has no
      // account service. Every other failed request still fails this check.
      const expectedUnavailable=new Set(['/metaontoos-platform/ontology-kernel-api/models','/metaontoos-platform/application-api/proposals/list']);
      assert.deepEqual(report.resourceErrors.filter(item=>!(item.status===503&&expectedUnavailable.has(item.path))),[]);
      assert.equal(hash(await readFile(resolve(root,platformDir,'plugin/client.js'), 'utf8')), report.clientSha256);
    });
  }
  report.ok = true;
} catch (error) {
  report.ok = false; report.error = clean(error.message); console.error(report.error); process.exitCode = 1;
} finally {
  if (savedDraft !== undefined && await editor().count() === 1) {
    await editor().fill(savedDraft).catch(() => {});
    if (report.ok) {
      await page.waitForFunction(() => {
        const row = document.querySelector('[data-row-key^="session:"]');
        if (!row || document.querySelector('[data-animating]')) return false;
        for (let node = row; node; node = node.parentElement) {
          if (Number(getComputedStyle(node).opacity) < .95) return false;
        }
        return true;
      });
      await page.screenshot({ path: resolve(output, 'input-only-desktop.png') });
    }
  }
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close();
  console.log(JSON.stringify({ ok: report.ok, checks: report.checks.length, output }));
}
