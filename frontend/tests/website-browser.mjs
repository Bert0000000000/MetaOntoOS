import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { dismissNativeSetup, openPlatformHome } from '../../integrations/dsh-workbench/scripts/browser-support.mjs';
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const origin = process.env.METAONTOOS_WEBSITE_ORIGIN || 'http://127.0.0.1:3101';
const output = resolve(root, 'verification');
await mkdir(output, { recursive: true });
const report = { generatedAt: new Date().toISOString(), origin, label: '正式官网 / 登录 / 官方 dsh 前端流程', checks: [], pageErrors: [], externalRequests: [], limitations: ['使用本地前端体验，企业认证与意向登记后端未配置。', '登记只保存当前浏览器；导出内容使用虚构测试数据。', '官方 dsh 不发送模型消息或真实业务写操作。'] };
const browser = await chromium.launch({ headless: true });
let page;
async function check(name, work) {
  try { await work(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) { report.checks.push({ name, status: 'failed', error: error.message }); await page?.screenshot({ path: resolve(output, `failure-${report.checks.length}.png`), fullPage: true }).catch(() => {}); throw error; }
}
async function overflow() {
  const dimensions = await page.evaluate(() => ({ viewport: innerWidth, scroll: document.documentElement.scrollWidth }));
  assert.ok(dimensions.scroll <= dimensions.viewport + 1, JSON.stringify(dimensions));
}
async function onboarding() {
  await dismissNativeSetup(page);
}
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  page = await context.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.on('request', request => { if (new URL(request.url()).origin !== origin && !request.url().startsWith('data:')) report.externalRequests.push(new URL(request.url()).origin); });
  await check('匿名官网可访问，官方工作台保持本地 admission', async () => {
    assert.equal((await context.request.get(`${origin}/`)).status(), 200);
    // The login layer needs the browser-safe bootstrap config before any session
    // exists; it must be public and must not carry secrets.
    const platformConfig = await context.request.get(`${origin}/metaontoos-platform/config`);
    assert.equal(platformConfig.status(), 200);
    const platformValue = await platformConfig.json();
    assert.equal(platformValue.supabaseUrl, null);
    assert.equal(platformValue.supabasePublishableKey, null);
    assert.equal(typeof platformValue.allowPreview, 'boolean');
    assert.equal(Object.hasOwn(platformValue, 'authMode'), false);
    assert.equal((await context.request.get(`${origin}/website/`)).status(), 200);
    assert.equal((await context.request.post(`${origin}/metaontoos-platform/preview-entry`, { headers: { Origin: 'http://outside.test' } })).status(), 403);
    assert.equal((await context.request.get(`${origin}/metaontoos-platform/preview-entry`)).status(), 405);
    // Exercise the real Vite proxy too: another same-site local port must not be promoted.
    assert.equal((await context.request.post('http://127.0.0.1:5174/metaontoos-platform/preview-entry', { headers: { Origin: 'http://127.0.0.1:5999', 'Sec-Fetch-Site': 'same-site' }, maxRedirects: 0 })).status(), 403);
    assert.equal((await context.request.post('http://127.0.0.1:5174/metaontoos-platform/preview-entry', { headers: { Origin: 'http://127.0.0.1:5174', 'Sec-Fetch-Site': 'same-origin' }, maxRedirects: 0 })).status(), 303);
  });
  await page.goto(`${origin}/`); await page.waitForLoadState('networkidle');
  await check('官网完整内容与桌面黑色视觉', async () => {
    await page.getByRole('heading', { name: /^为企业，构建\s*可行动的硅基大脑。$/ }).waitFor();
    for (const id of ['platform','problems','architecture','contact']) assert.equal(await page.locator(`#${id}`).count(), 1);
    assert.equal(await page.locator('.contact-detail strong').innerText(), '待公布');
    assert.equal(await page.locator('.hero canvas').getAttribute('data-motion'), 'animated');
    await overflow(); await page.screenshot({ path: resolve(output, 'website-desktop.png') });
    report.websiteHtmlSha256 = createHash('sha256').update(await (await context.request.get(`${origin}/website/`)).body()).digest('hex');
  });
  await check('客户问题与架构中心交互展示职责', async () => {
    await page.getByRole('button', { name: /AI 能回答，却很难参与真实工作/ }).click();
    await page.getByRole('heading', { name: '让智能协作进入有依据的业务上下文。' }).waitFor();
    await page.getByRole('button', { name: /应用中心.*APPLICATIONS/ }).click();
    assert.equal(await page.locator('.architecture-explainer strong').innerText(), '应用中心');
    assert.match(await page.locator('.architecture-explainer p').innerText(), /授权/);
  });
  await check('意向登记先校验，未经同意不保存，错误联系方式有反馈', async () => {
    await page.getByLabel('姓名', { exact: true }).fill('官网测试访客');
    await page.getByLabel('企业名称', { exact: true }).fill('官网验收示例企业');
    await page.getByLabel('联系方式', { exact: true }).fill('invalid');
    await page.getByRole('button', { name: '保存意向登记' }).click();
    assert.equal(await page.getByText('已保存在此浏览器', { exact: true }).count(), 0);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: '保存意向登记' }).click();
    await page.getByRole('alert').filter({ hasText: '有效的联系方式' }).waitFor();
  });
  await check('本地登记保存、刷新读回、导出、修改与删除', async () => {
    await page.getByLabel('联系方式', { exact: true }).fill('visitor@example.test');
    await page.getByLabel('关注方向', { exact: true }).selectOption('数据集成');
    await page.getByLabel(/需求说明/).fill('此内容仅为前端验收数据。');
    await page.getByRole('button', { name: '保存意向登记' }).click();
    await page.getByText('已保存在此浏览器', { exact: true }).waitFor();
    await page.reload(); await page.getByText('已保存在此浏览器', { exact: true }).waitFor();
    const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: '导出登记副本' }).click();
    const download = await downloaded; const file = await download.path();
    assert.match(await readFile(file, 'utf8'), /官网验收示例企业/);
    await page.getByRole('button', { name: '修改登记' }).click();
    assert.equal(await page.getByLabel('联系方式', { exact: true }).inputValue(), 'visitor@example.test');
    await page.getByLabel('企业名称', { exact: true }).fill('官网验收修改企业');
    await page.getByRole('button', { name: '更新本地登记' }).click();
    await page.getByText(/官网验收修改企业/).waitFor();
    await page.getByRole('button', { name: '删除本地登记' }).click();
    await page.reload(); await page.getByRole('button', { name: '保存意向登记' }).waitFor();
    assert.equal(await page.getByText('已保存在此浏览器', { exact: true }).count(), 0);
  });
  await check('隐私说明与暂停动效可用', async () => {
    await page.getByRole('button', { name: '登记信息说明', exact: true }).click();
    await page.getByRole('dialog', { name: '你的登记信息留在此浏览器' }).waitFor();
    await page.getByRole('button', { name: '了解并关闭' }).click();
    await page.getByRole('button', { name: '暂停动效', exact: true }).click();
    assert.equal(await page.locator('.hero canvas').getAttribute('data-motion'), 'static');
    await page.getByRole('button', { name: '开启动效', exact: true }).click();
    assert.equal(await page.locator('.hero canvas').getAttribute('data-motion'), 'animated');
  });
  await check('390和768布局、移动导航及减少动态效果', async () => {
    for (const width of [390,768]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => scrollTo(0,0));
      await overflow();
      const toggle=page.getByRole('button', { name:'展开导航',exact:true });await toggle.click();
      await page.getByRole('navigation',{name:'移动导航'}).getByRole('link',{name:'平台架构',exact:true}).click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      for (const id of ['platform','problems','architecture','contact']) { await page.locator(`#${id}`).scrollIntoViewIfNeeded(); await overflow(); }
      if(width===390) {await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:resolve(output,'website-mobile.png')});}
    }
    await page.getByRole('button',{name:'跟随系统',exact:true}).click();
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.getByRole('button',{name:'播放特效',exact:true}).waitFor();
    assert.equal(await page.locator('.hero canvas').getAttribute('data-motion'),'static');
    assert.equal(await page.getByRole('button',{name:'播放特效',exact:true}).isEnabled(),true);
    await page.setViewportSize({width:1440,height:1000});
    for(const id of ['platform','problems','architecture','contact'])await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await page.evaluate(()=>scrollTo(0,0));
    await page.screenshot({path:resolve(output,'website-full.png'),fullPage:true});
  });
  await check('官网登录页面同品牌设计，点击登录进入官方平台主页面', async () => {
    await page.goto(`${origin}/login`);await page.waitForLoadState('networkidle');
    await page.getByRole('heading',{name:'登录平台',exact:true}).waitFor();
    await overflow();await page.screenshot({path:resolve(output,'login-desktop.png')});
    await page.setViewportSize({width:390,height:844});await overflow();await page.screenshot({path:resolve(output,'login-mobile.png')});
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();
    // alpha.5 restores the native session first; dismiss its setup layer, then
    // select the platform home panel explicitly (it is not the default panel).
    await onboarding();await openPlatformHome(page);
    assert.equal(new URL(page.url()).pathname,'/workbench');assert.equal(new URL(page.url()).search,'');assert.equal(new URL(page.url()).hash,'');
    // The formal workbench home is now the ontology graph itself, not the legacy
    // iframe/star-map panel. Wait for its settled state in this unconfigured runtime.
    await page.getByTestId('ontology-graph-home').waitFor();
    await page.locator('[data-testid="ontology-graph-viewport"], [data-testid="ontology-graph-empty"], [data-testid="ontology-graph-error"]').first().waitFor();
    await page.screenshot({path:resolve(output,'workbench-home.png')});
  });
  await check('平台中心、主区官网保留会话草稿与退出返回正式登录均可用', async () => {
    await page.getByTestId('metaontoos-center-ONTO').click();
    // alpha.5 opens the ontology center on its model workspace; the module main
    // The ontology center now opens the kernel model workspace directly.
    await page.getByRole('button',{name:'新建 / 编辑本体',exact:true}).waitFor();
    await page.locator('[data-metaontoos-main="ONTO"]').waitFor();
    await page.getByTestId('metaontoos-home').click();
    await page.getByRole('button',{name:'新建会话',exact:true}).filter({hasText:'新会话'}).click();await onboarding();
    const editor=page.locator('[data-conversation-content] [contenteditable="true"]'),picker=page.getByRole('button',{name:'选择工作区',exact:true});
    await picker.waitFor();
    if(await picker.innerText()!=='默认工作区'||!await editor.isEditable().catch(()=>false)){
      await picker.click();
      // The native workspace menu may decorate the default row (shortcut/check),
      // so match its text instead of the exact accessible name.
      const defaultWorkspace=page.getByRole('menuitem',{name:/默认工作区/}).first();
      try{await defaultWorkspace.waitFor({timeout:6000});await defaultWorkspace.click();}catch{await page.keyboard.press('Escape');}
    }
    await page.locator('[data-conversation-content][data-conversation-session]:not([data-conversation-session=""])').waitFor();await editor.waitFor();
    const session=await page.locator('[data-conversation-content]').getAttribute('data-conversation-session');assert.ok(session);
    const draft='官网切换验收草稿，请勿发送';await editor.fill(draft);
    const website=page.getByRole('link',{name:'官方网站',exact:true});
    const roleBounds=await page.getByRole('button',{name:'返回平台首页与账户',exact:true}).boundingBox(),websiteBounds=await website.boundingBox();
    assert.ok(websiteBounds.y>=roleBounds.y+roleBounds.height-1);assert.ok(Math.abs(websiteBounds.x-roleBounds.x)<=1);
    await website.click();
    const frame=page.frameLocator('iframe[title="HuntianOS 官方网站"]');
    await frame.getByRole('heading',{name:/^为企业，构建\s*可行动的硅基大脑。$/}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/workbench');assert.equal(await editor.count(),1);
    assert.equal(await page.locator('[data-conversation-content]').getAttribute('data-conversation-session'),session);assert.equal(await editor.innerText(),draft);
    await page.screenshot({path:resolve(output,'workbench-website.png')});
    await frame.locator('main').getByRole('link',{name:'进入工作台',exact:true}).click();
    await openPlatformHome(page);
    assert.equal(await page.locator('[data-conversation-content]').getAttribute('data-conversation-session'),session);assert.equal(await editor.innerText(),draft);await editor.fill('');
    await page.locator('.moo-home__account-trigger').click();
    await page.getByRole('button',{name:'退出预览',exact:true}).click();
    await page.waitForURL('**/login');await page.getByRole('button',{name:'登录并进入工作台',exact:true}).waitFor();
  });
  assert.deepEqual(report.pageErrors,[]);assert.deepEqual(report.externalRequests,[]);
  await context.close();
} catch(error) {report.error=error.message;process.exitCode=1;console.error(error.message);}
finally {await browser.close();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}
