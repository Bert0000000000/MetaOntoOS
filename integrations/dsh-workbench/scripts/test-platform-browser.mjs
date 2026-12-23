import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { dismissNativeSetup, openCenter, openPlatformHome } from './browser-support.mjs';

// Use the connected/bundled browser runtime without changing a shared browser or downloading one.
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = JSON.parse(await readFile(process.env.METAONTOOS_RUNTIME_FILE||resolve(root,process.env.METAONTOOS_PLATFORM_DIR||'.local/platform','runtime.json'), 'utf8'));
const output = process.env.METAONTOOS_BROWSER_OUTPUT || resolve(root, 'verification/platform-frontend');
await mkdir(output, { recursive: true });
const report = { generatedAt: new Date().toISOString(), origin: runtime.origin, version: runtime.version, prototypeDigest: runtime.prototypeDigest, checks: [], pageErrors: [], limitations: ['真实宿主使用独立本地 home；未配置企业 Supabase 环境。', 'Supabase 成功和失败流程使用明确的测试协议 fixture，不能替代真实企业身份验收。', '不发送模型消息，不执行业务写操作。'] };
const browser = await chromium.launch({ headless: true, executablePath: process.env.METAONTOOS_CHROMIUM_EXECUTABLE || undefined });
let page;
async function check(name, action) {
  try { await action(); report.checks.push({ name, status: 'passed' }); console.log(`PASS ${name}`); }
  catch (error) { report.checks.push({ name, status: 'failed', error: error.message }); await page?.screenshot({ path: resolve(output, `failure-${report.checks.length}.png`) }).catch(() => {}); throw error; }
}
async function open(context) {
  page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => report.pageErrors.push(error.message));
  await page.goto(runtime.entryUrl, { waitUntil: 'domcontentloaded' });
  // A fresh native profile can show its setup/welcome layer above the platform
  // login; dismiss it before waiting for the auth layer.
  await dismissNativeSetup(page);
  return page;
}
async function onboarding() {
  await page.locator('.moo-auth-layer').waitFor({ state: 'hidden' });
  await dismissNativeSetup(page);
}
async function noOverflow(selector) {
  const result = await page.locator(selector).evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth }));
  assert.ok(result.scroll <= result.width + 1, JSON.stringify(result));
}
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  await open(context);
  await check('未配置认证显示登录和本地预览，背景不可操作', async () => {
    await page.getByTestId('platform-login').waitFor();
    await page.getByRole('heading', { name: '登录工作台' }).waitFor();
    assert.equal(await page.getByRole('button', { name: '登录', exact: true }).isDisabled(), true);
    assert.equal(await page.locator('.moo-auth-layer').evaluate(node => node.matches(':modal')), true);
    await page.screenshot({ path: resolve(output, 'login-desktop.png') });
  });
  await check('登录焦点不能进入背景且本地预览进入平台首页', async () => {
    for (let index = 0; index < 8; index++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="platform-login"]'))), true);
    }
    await page.getByRole('button', { name: '进入本地预览', exact: true }).click();
    await onboarding();
    // The native session can be restored after sign-in; openPlatformHome uses the breadcrumb or account row.
    await openPlatformHome(page);
    await page.frameLocator('[data-testid="platform-home-orbit"]').locator('#stat-objects').waitFor();
    await noOverflow('.moo-home');
    await page.screenshot({ path: resolve(output, 'home-desktop.png') });
  });
  await check('侧栏按业务工作台与平台管理分组，平台首页不在侧栏', async () => {
    const nav = page.locator('[data-metaontoos-primary-nav]');
    await nav.waitFor();
    const groups = await nav.locator('.moo-sidebar-nav__group').evaluateAll(nodes => nodes.map(node => ({
      label: node.querySelector('.moo-sidebar-nav__caption')?.textContent?.trim(),
      items: [...node.querySelectorAll('.moo-sidebar-nav__item')].map(item => item.textContent.trim()),
    })));
    assert.deepEqual(groups, [
      { label: '业务工作台', items: ['本体中心', '数据中心', 'AI 中心', '应用中心'] },
      { label: '平台管理', items: ['共享配置'] },
    ]);
    assert.equal(await nav.getByRole('button', { name: '平台首页', exact: true }).count(), 0);
    assert.equal(await page.locator('[data-metaontoos-sidebar] .moo-sidebar-slot__native').getByRole('button', { name: '新建会话', exact: true }).count(), 1, 'the native New-session row stays host-owned and is not duplicated');
  });
  await check('刷新恢复星图首页，五中心都进入各自业务页面', async () => {
    await page.evaluate(()=>window.stop()).catch(()=>{});await page.reload({waitUntil:"domcontentloaded"});
    await onboarding();
    await openPlatformHome(page);
    for (const [id, name] of [['ONTO','本体中心'],['DATA','数据中心'],['AI','AI 中心'],['APP','应用中心'],['SHARED','共享配置']]) {
      await openCenter(page,id);
      if (id === 'ONTO') { await page.getByRole('button',{name:'新建 / 编辑本体',exact:true}).waitFor(); }
      else if(id==='SHARED')await page.getByTestId('shared-frontend').waitFor();
      else if(id==='AI')await page.getByTestId('ai-frontend').waitFor();
      else if(id==='DATA')await page.getByTestId('data-center').waitFor();
      else await page.getByTestId('application-frontend').waitFor();
      await page.locator(`[data-metaontoos-main="${id}"]`).waitFor();
      assert.equal(await page.locator(`[data-metaontoos-main="${id}"] iframe`).count(),0);
      assert.equal(await page.getByRole('button',{name:/原型/}).count(),0);
      await page.getByTestId('metaontoos-home').click();
      await page.getByTestId('platform-home').waitFor();
    }
  });
  await check('官方侧栏可新建对话并返回星图首页', async () => {
    await page.getByRole('button', { name: '新建会话', exact: true }).first().click();
    await page.locator('[data-conversation-content] [contenteditable="true"]').waitFor();
    assert.equal(await page.locator('[data-conversation-content]').count(), 1);
    await openPlatformHome(page);
    await page.frameLocator('[data-testid="platform-home-orbit"]').locator('#stat-objects').waitFor();
  });
  await check('390px登录和首页不溢出，账户退出清除预览恢复', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    // The inherited official conversation dock uses a fullscreen view on narrow displays.
    const hide = page.getByRole('button', { name: '收起对话', exact: true });
    if (await hide.isVisible()) await hide.click();
    await noOverflow('.moo-home');
    await page.screenshot({ path: resolve(output, 'home-mobile.png') });
    await page.locator('.moo-home__account-trigger').click();
    await page.getByRole('button', { name: '退出预览', exact: true }).click();
    await page.getByTestId('platform-login').waitFor();
    await noOverflow('.mp-login');
    await page.screenshot({ path: resolve(output, 'login-mobile.png') });
    await page.evaluate(()=>window.stop()).catch(()=>{});await page.reload({waitUntil:"domcontentloaded"});
    await page.getByTestId('platform-login').waitFor();
    assert.equal(await page.getByTestId('platform-home').isVisible(), false);
  });
  await context.close();

  const authContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const authOrigin = 'http://127.0.0.1:54321';
  // The native host injects its loopback config into the document head after init
  // scripts run. Keep this test's per-context config authoritative: a plain
  // assignment here is overwritten by that inline null config and the suite would
  // silently exercise the unconfigured preview gate instead.
  await authContext.addInitScript(({ supabaseUrl, supabasePublishableKey }) => {
    const injected = { supabaseUrl, supabasePublishableKey, allowPreview: true };
    Object.defineProperty(window, '__METAONTOOS_PLATFORM_CONFIG__', {
      configurable: true, enumerable: true, get: () => injected, set: () => {},
    });
  }, { supabaseUrl: authOrigin, supabasePublishableKey: 'sb_publishable_protocol_fixture' });
  const user = { id: 'c43e34ac-3815-4b79-bc66-46a35d08c031', aud: 'authenticated', role: 'authenticated', email: 'framework@example.test', created_at: '2026-10-14T00:00:00Z', app_metadata: {}, user_metadata: {} };
  const jwt = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, aud: 'authenticated' })).toString('base64url')}.fixture_signature`;
  let invalid = true;
  let expired = false;
  let logoutFailure = false;
  const authCalls = [];
  await authContext.route(`${authOrigin}/auth/v1/**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    authCalls.push({ path: url.pathname, method: request.method() });
    const headers = { 'access-control-allow-origin': runtime.origin, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-expose-headers': 'x-supabase-api-version', 'x-supabase-api-version': '2024-01-01' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname.endsWith('/token')) return route.fulfill({ status: invalid ? 400 : 200, headers, contentType: 'application/json', body: JSON.stringify(invalid ? { code: 'invalid_credentials', message: 'Invalid credentials' } : { access_token: jwt, refresh_token: 'fixture_refresh', expires_in: 3600, token_type: 'bearer', user }) });
    if (url.pathname.endsWith('/user')) return route.fulfill({ status: expired ? 401 : 200, headers, contentType: 'application/json', body: JSON.stringify(expired ? { code: 'bad_jwt', message: 'Expired fixture' } : user) });
    if (url.pathname.endsWith('/logout')) return logoutFailure ? route.abort('failed') : route.fulfill({ status: 204, headers });
    return route.fulfill({ status: 404, headers });
  });
  await open(authContext);
  await check('已配置认证禁止预览，错误密码反馈后真实SDK协议登录', async () => {
    const login = page.getByTestId('platform-login');
    await login.waitFor();
    assert.equal(await login.getByRole('button', { name: '进入本地预览', exact: true }).count(), 0);
    await login.getByLabel('邮箱', { exact: true }).fill(user.email);
    await login.getByLabel('密码', { exact: true }).fill('fixture-only-password');
    await login.getByRole('button', { name: '登录', exact: true }).click();
    await login.getByRole('alert').filter({ hasText: '邮箱或密码不正确' }).waitFor();
    invalid = false;
    await login.getByLabel('密码', { exact: true }).fill('fixture-only-password');
    await login.getByRole('button', { name: '登录', exact: true }).click();
    await onboarding();
    await openPlatformHome(page);
    assert.ok(authCalls.some(call => call.path.endsWith('/user')));
    assert.equal(await page.locator('.moo-home__preview').count(), 0);
  });
  await check('会话服务失效后恢复请求返回登录', async () => {
    expired = true;
    await page.evaluate(()=>window.stop()).catch(()=>{});await page.reload({waitUntil:"domcontentloaded"});
    const login = page.getByTestId('platform-login');
    await login.waitFor();
    await login.getByRole('alert').waitFor();
    assert.equal(await page.getByTestId('platform-home').isVisible(), false);
  });
  await check('退出服务网络失败仍清除本页会话且刷新保持退出', async () => {
    expired = false;
    const login = page.getByTestId('platform-login');
    await login.getByLabel('邮箱', { exact: true }).fill(user.email);
    await login.getByLabel('密码', { exact: true }).fill('fixture-only-password');
    await login.getByRole('button', { name: '登录', exact: true }).click();
    await onboarding();
    await openPlatformHome(page);
    logoutFailure = true;
    await page.locator('.moo-home__account-trigger').click();
    await page.getByRole('button', { name: '退出登录', exact: true }).click();
    await login.waitFor();
    await login.getByRole('alert').waitFor();
    await page.evaluate(()=>window.stop()).catch(()=>{});await page.reload({waitUntil:"domcontentloaded"});
    await login.waitFor();
    assert.equal(await page.getByTestId('platform-home').isVisible(), false);
  });
  await authContext.close();
  assert.deepEqual(report.pageErrors, []);
} catch (error) {
  report.error = error.message;
  process.exitCode = 1;
  console.error(error.message);
} finally {
  await browser.close();
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
}
