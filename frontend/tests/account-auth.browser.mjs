import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(resolve(root, 'integrations/dsh-workbench/package.json'));
const { build } = require('esbuild');
const browserRequire = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = browserRequire('playwright');
const origin = 'https://account.fixture';
const accountConfig = { mode: 'account', bootstrapRequired: false, bootstrapEmail: 'admin@metaontoos.com' };
const session = { user: { id: 'account-alice', email: 'alice@example.test', principalId: 'person-alice', label: '相同名称' }, expiresAt: '2099-10-15T12:00:00Z' };
let browser, bundle, websiteStyles, frameworkStyles;
before(async () => {
  browser = await chromium.launch({ headless: true });
  websiteStyles = (await Promise.all(['tokens', 'global', 'login', 'motion'].map(name => readFile(resolve(root, `frontend/apps/website/src/styles/${name}.css`), 'utf8')))).join('\n');
  frameworkStyles = await readFile(resolve(root, 'integrations/dsh-workbench/src/framework/login.css'), 'utf8') + await readFile(resolve(root, 'frontend/packages/workbench/src/features/shared/shared.css'), 'utf8');
  const compiled = await build({ stdin: { contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {LoginPage} from './frontend/apps/website/src/features/auth/LoginPage';
    import {AuthGate} from './integrations/dsh-workbench/src/framework/AuthGate';
    import {useLoginBarrier} from './integrations/dsh-workbench/src/framework/use-login-barrier';
    import {SharedPage} from './frontend/packages/workbench/src/features/shared/SharedPage';
    import {WorkbenchUIProvider} from './frontend/packages/workbench/src/ui/WorkbenchUI';
    const root=createRoot(document.getElementById('root'));
    const config={authMode:'account',supabaseUrl:null,supabasePublishableKey:null,allowPreview:true};
    const view=new URLSearchParams(location.search).get('view');
    const members=[{id:'person-admin',name:'管理员',kind:'human',status:'active',email:'admin@example.test',roleIds:[],delegateId:''},{id:'person-bob',name:'有效人员',kind:'human',status:'active',email:'bob@example.test',roleIds:[],delegateId:''},{id:'person-disabled',name:'停用人员',kind:'human',status:'disabled',email:'disabled@example.test',roleIds:[],delegateId:''},{id:'agent-1',name:'自动助手',kind:'agent',status:'active',email:'',roleIds:[],delegateId:''}];
    const state={schemaVersion:1,revision:1,updatedAt:'2026-10-15T01:00:00Z',members,groups:[],resources:[],roles:[],policies:[],credentials:[],retiredCredentialIds:[],identity:{draft:{sessionMinutes:30},effective:{sessionMinutes:30},version:1},settings:{draft:{},effective:{},version:1,overrides:[],draftOverrides:[]},dsh:{draft:{},effective:{},version:1}};
    const service={load:async()=>({state,operatorId:'person-admin',canManage:window.canManageOverride??view!=='readonly',runtime:{dsh:'not-connected',identity:'account'}})};
    const UI={Button:({variant,size,icon,...props})=><button {...props}>{icon}{props.children}</button>,Input:({icon,...props})=><input {...props}/>,Modal:()=>null,Icon:()=>null};
    function BarrierFixture(){const ref=React.useRef(null);useLoginBarrier(ref,true);return <><button data-testid="background">背景操作</button><dialog ref={ref} tabIndex={-1} className="moo-auth-layer" onCancel={event=>event.preventDefault()}><AuthGate config={config}>{()=>null}</AuthGate></dialog></>;}
    window.mount=()=>root.render(<React.StrictMode>{['accounts','readonly','preview'].includes(view)
      ?<WorkbenchUIProvider value={UI}><SharedPage service={service} authMode={view==='preview'?undefined:'account'}/></WorkbenchUIProvider>
      :view==='barrier'?<BarrierFixture/>
      :view==='gate'
      ?<AuthGate config={config}>{(user,exit)=><main data-testid="verified"><span data-testid="identity">{user.id}:{user.principalId}</span><button onClick={()=>void exit()}>退出账号</button></main>}</AuthGate>
      :<LoginPage/>}</React.StrictMode>);
    window.unmount=()=>root.unmount();window.mount();
  `, resolveDir: root, loader: 'tsx' }, bundle: true, write: false, format: 'iife', platform: 'browser', alias: { react: resolve(root, 'frontend/node_modules/react'), 'react-dom': resolve(root, 'frontend/node_modules/react-dom') }, nodePaths: [resolve(root, 'integrations/dsh-workbench/node_modules')], define: { 'process.env.NODE_ENV': '"development"' } });
  bundle = compiled.outputFiles[0].text;
});
after(async () => { await browser?.close(); });

async function fixture(t, { view = 'login', hash = '', api, mobile = false, clock = false } = {}) {
  const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 } });
  t.after(() => context.close());
  const writes = [];
  await context.addInitScript(() => { window.storageWrites = []; const write = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { window.storageWrites.push({ key, value }); return write.call(this, key, value); }; });
  const page = await context.newPage(); page.setDefaultTimeout(2500);
  if (clock) await page.clock.install();
  const errors = []; page.on('pageerror', error => errors.push(error.message)); t.after(() => assert.deepEqual(errors, []));
  const styles = ['accounts','readonly','preview','gate','barrier'].includes(view) ? frameworkStyles : websiteStyles;
  const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + styles + '</style></head><body><div id="root"></div><script>' + bundle.replaceAll('</script', '<\\/script') + '</script></body></html>';
  await context.route(origin + '/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const reply = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (request.method() === 'POST') writes.push({ path, body: request.postData(), headers: request.headers() });
    if (path.startsWith('/metaontoos-platform/') && api && await api({ route, request, path, reply })) return;
    if (path.startsWith('/metaontoos-platform/auth/')) {
      if (path.endsWith('/config')) return reply(accountConfig);
      if (path.endsWith('/session')) return reply({ code: 'UNAUTHORIZED' }, 401);
      if (path.endsWith('/accounts') && request.method() === 'GET') return reply({ accounts: [] });
      if (path.endsWith('/enter')) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<h1>准入已核验</h1>' });
      if (path.endsWith('/logout')) return reply({ ok: true });
      return reply({ code: 'INVALID_CREDENTIALS' }, 401);
    }
    await route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
  });
  await page.goto(origin + (view === 'gate' ? '/workbench' : '/login') + '?view=' + view + hash, { timeout: 15_000 });
  return { page, writes, context };
}

test('account login clears password after failure, retains email, and submits no credential in the admission form', async t => {
  let release, attempts = 0;
  const waiting = new Promise(resolve => { release = resolve; });
  const { page, writes } = await fixture(t, { api: async ({ path, reply }) => {
    if (!path.endsWith('/login')) return false;
    attempts++;
    if (attempts === 1) { await waiting; await reply({ code: 'INVALID_CREDENTIALS', message: 'provider-secret-fixture' }, 401); }
    else await reply(session);
    return true;
  } });
  const email = page.getByLabel('工作邮箱', { exact: true }), password = page.getByLabel('密码', { exact: true });
  await email.fill('alice@example.test'); await password.fill('Fixture-only-123!');
  assert.equal(await email.getAttribute('autocomplete'), 'username');
  assert.equal(await password.getAttribute('autocomplete'), 'current-password');
  await page.getByRole('button', { name: '登录并进入工作台', exact: true }).click();
  assert.equal(await password.isDisabled(), true);
  release();
  await page.getByRole('alert').filter({ hasText: '邮箱或密码' }).waitFor();
  assert.equal(await password.inputValue(), ''); assert.equal(await email.inputValue(), 'alice@example.test');
  assert.equal((await page.locator('body').innerText()).includes('provider-secret-fixture'), false);
  await password.fill('Fixture-only-123!'); await page.getByRole('button', { name: '登录并进入工作台', exact: true }).click();
  await page.getByRole('heading', { name: '准入已核验' }).waitFor();
  assert.equal(writes.filter(item => item.path.endsWith('/login')).length, 2);
  const enter = writes.find(item => item.path.endsWith('/enter'));
  assert.ok(enter); assert.equal(enter.body, null);
});

test('bootstrap fragment is consumed in StrictMode without entering DOM or storage', async t => {
  let bootstrapAuthorized=false;
  const { page, writes } = await fixture(t, { hash: '#setup=fixture-initializer', mobile: true, api: async ({ path, reply }) => {
    if (path.endsWith('/config')) { await reply({ ...accountConfig, bootstrapRequired: true,bootstrapAuthorized }); return true; }
    if (path.endsWith('/bootstrap')) { bootstrapAuthorized=true;await reply({ok:true});return true; }
    if (path.endsWith('/initialize')) { await reply(session); return true; }
    return false;
  } });
  await page.getByRole('heading', { name: '初始化管理员账号' }).waitFor();
  assert.equal(new URL(page.url()).hash, '');
  const email = page.getByLabel('管理员邮箱');
  assert.equal(await email.inputValue(), 'admin@metaontoos.com');
  assert.equal(await email.getAttribute('readonly'), '');
  assert.equal(await page.locator('input[type="hidden"]').count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  await page.getByLabel('设置密码', { exact: true }).fill('Fixture-only-123!');
  await page.getByLabel('确认密码').fill('Different-only-123!');
  await page.getByRole('button', { name: '初始化并进入工作台' }).click();
  await page.getByRole('alert').filter({ hasText: '两次输入的密码不一致' }).waitFor();
  assert.equal(writes.filter(item=>item.path.endsWith('/initialize')).length,0);
  await page.getByLabel('确认密码').fill('Fixture-only-123!');
  await page.getByRole('button', { name: '初始化并进入工作台' }).click();
  await page.getByRole('heading', { name: '准入已核验' }).waitFor();
  const initialize = writes.find(item => item.path.endsWith('/initialize'));
  assert.deepEqual(JSON.parse(initialize.body), { email: 'admin@metaontoos.com', password: 'Fixture-only-123!' });
  assert.ok(writes.some(item=>item.path.endsWith('/bootstrap')&&JSON.parse(item.body).bootstrapToken==='fixture-initializer'));
  assert.equal(await page.evaluate(() => JSON.stringify(window.storageWrites || []).includes('fixture-initializer')), false);
});

test('bootstrap requires server-backed setup authorization and config failure never enables preview', async t => {
  const first = await fixture(t, { api: async ({ path, reply }) => { if (path.endsWith('/config')) { await reply({ ...accountConfig, bootstrapRequired: true }); return true; } return false; } });
  await first.page.getByText('请使用管理员提供的初始化入口。', { exact: true }).waitFor();
  assert.equal(await first.page.getByRole('button', { name: '初始化并进入工作台' }).isDisabled(), true);
  const second = await fixture(t, { api: async ({ path, reply }) => { if (path.endsWith('/config')) { await reply({}, 503); return true; } return false; } });
  await second.page.getByRole('alert').waitFor();
  assert.equal(await second.page.getByRole('button', { name: '登录并进入工作台', exact: true }).count(), 0);
  assert.equal((await second.page.locator('body').innerText()).includes('前端体验模式'), false);
});

test('account gate restores only a server session, rechecks on focus and blocks immediately on business 401', async t => {
  let current = session;
  const { page } = await fixture(t, { view: 'gate', api: async ({ path, reply }) => { if (path.endsWith('/session')) { await reply(current); return true; } return false; } });
  await page.getByTestId('verified').waitFor();
  assert.equal(await page.getByTestId('identity').innerText(), 'account-alice:person-alice');
  assert.deepEqual(await page.evaluate(() => window.storageWrites), []);
  current = { ...session, user: { ...session.user, id: 'account-bob', principalId: 'person-bob' } };
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByTestId('identity').filter({ hasText: 'account-bob:person-bob' }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('metaontoos:session-expired')));
  await page.getByRole('link', { name: '前往登录' }).waitFor();
  assert.equal(await page.getByTestId('verified').count(), 0);
  assert.equal(await page.getByRole('button', { name: '进入本地预览' }).count(), 0);
});

test('account logout reaches the server and returns to the public login page', async t => {
  const { page, writes } = await fixture(t, { view: 'gate', api: async ({ path, reply }) => { if (path.endsWith('/session')) { await reply(session); return true; } return false; } });
  await page.getByTestId('verified').waitFor();
  await page.getByRole('button', { name: '退出账号' }).click();
  await page.waitForURL('**/login');
  assert.equal(writes.filter(item => item.path.endsWith('/logout')).length, 1);
  assert.deepEqual(JSON.parse(writes.find(item => item.path.endsWith('/logout')).body), {});
});

test('shared administrators bind an active human account and secrets never enter edit recovery storage', async t => {
  const accounts = [{ id: 'account-admin', principalId: 'person-admin', email: 'admin@example.test' }];
  const { page, writes } = await fixture(t, { view: 'accounts', api: async ({ path, request, reply }) => {
    if (!path.endsWith('/accounts')) return false;
    if (request.method() === 'POST') { const input = request.postDataJSON(); const created = { id: 'account-bob', principalId: input.principalId, email: input.email }; accounts.push(created); await reply(created); }
    else await reply({ accounts });
    return true;
  } });
  await page.getByRole('heading', { name: '登录账号', exact: true }).waitFor();
  const principal = page.getByLabel('绑定人员');
  await principal.locator('option').filter({ hasText: '有效人员' }).waitFor({ state: 'attached' });
  assert.equal(await principal.locator('option').filter({ hasText: /停用人员|自动助手|管理员/ }).count(), 0);
  await principal.selectOption('person-bob');
  await page.getByLabel('登录邮箱').fill('bob@example.test');
  await page.getByLabel('初始密码').fill('Fixture-only-123!');
  await page.getByRole('button', { name: '创建登录账号', exact: true }).click();
  await page.getByRole('status').filter({ hasText: '登录账号已创建' }).waitFor();
  assert.equal(await page.getByLabel('初始密码').inputValue(), '');
  assert.equal(await principal.locator('option').filter({ hasText: '有效人员' }).count(), 0);
  assert.equal(writes.filter(item => item.path.endsWith('/accounts')).length, 1);
  assert.deepEqual(JSON.parse(writes.find(item => item.path.endsWith('/accounts')).body), { principalId: 'person-bob', email: 'bob@example.test', password: 'Fixture-only-123!' });
  assert.equal(await page.evaluate(() => JSON.stringify(window.storageWrites).includes('Fixture-only-123!')), false);
});

test('readonly people pages cannot request or create account bindings and historical previews omit the component', async t => {
  let calls = 0;
  const api = async ({ path, reply }) => { if (path.endsWith('/accounts')) { calls++; await reply({ accounts: [] }); return true; } return false; };
  const readonly = await fixture(t, { view: 'readonly', api });
  await readonly.page.getByText('当前权限无法管理登录账号。', { exact: true }).waitFor();
  assert.equal(await readonly.page.getByRole('button', { name: '创建登录账号', exact: true }).count(), 0);
  const preview = await fixture(t, { view: 'preview', api });
  await preview.page.getByRole('heading', { name: '成员与身份', exact: true }).waitFor();
  assert.equal(await preview.page.getByRole('heading', { name: '登录账号', exact: true }).count(), 0);
  assert.equal(calls, 0);
});

test('a delayed login response cannot enter the workbench after its form is unmounted', async t => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const { page, writes } = await fixture(t, { api: async ({ path, reply }) => {
    if (!path.endsWith('/login')) return false;
    await wait; await reply(session); return true;
  } });
  await page.getByLabel('工作邮箱', { exact: true }).fill('alice@example.test');
  await page.getByLabel('密码', { exact: true }).fill('Fixture-only-123!');
  const started = page.waitForRequest(request => request.url().endsWith('/auth/login'));
  await page.getByRole('button', { name: '登录并进入工作台', exact: true }).click();
  await started;
  await page.evaluate(() => window.unmount());
  release();
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 40)));
  assert.equal(writes.filter(item => item.path.endsWith('/enter')).length, 0);
});

test('account session is checked periodically and an older in-flight verification cannot restore an invalidated gate', async t => {
  let calls = 0, hold = false, release;
  const wait = new Promise(resolve => { release = resolve; });
  const { page } = await fixture(t, { view: 'gate', clock: true, api: async ({ path, reply }) => {
    if (!path.endsWith('/session')) return false;
    calls++; if (hold) await wait; await reply(session); return true;
  } });
  await page.getByTestId('verified').waitFor();
  const baseline = calls;
  const periodic = page.waitForResponse(response => response.url().endsWith('/auth/session'));
  await page.clock.fastForward(60_000);
  await periodic;
  assert.ok(calls > baseline);
  hold = true;
  const started = page.waitForRequest(request => request.url().endsWith('/auth/session'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await started;
  await page.evaluate(() => window.dispatchEvent(new Event('metaontoos:session-expired')));
  release();
  await page.getByRole('link', { name: '前往登录' }).waitFor();
  assert.equal(await page.getByTestId('verified').count(), 0);
});

test('a failed logout stays blocked across focus and permits an explicit server logout retry', async t => {
  let logoutCalls = 0;
  const { page } = await fixture(t, { view: 'gate', api: async ({ path, reply }) => {
    if (path.endsWith('/session')) { await reply(session); return true; }
    if (path.endsWith('/logout')) { logoutCalls++; await reply({}, logoutCalls === 1 ? 503 : 200); return true; }
    return false;
  } });
  await page.getByTestId('verified').waitFor(); await page.getByRole('button', { name: '退出账号' }).click();
  await page.getByRole('button', { name: '重试退出' }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await page.getByTestId('verified').count(), 0);
  await page.getByRole('button', { name: '重试退出' }).click();
  await page.waitForURL('**/login'); assert.equal(logoutCalls, 2);
});

test('account permission loss aborts a pending create and permission restoration unlocks a fresh empty-password form', async t => {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const { page } = await fixture(t, { view: 'accounts', api: async ({ path, request, reply }) => {
    if (!path.endsWith('/accounts')) return false;
    if (request.method() === 'POST') { await waiting; await reply({ code: 'FORBIDDEN' }, 403); }
    else await reply({ accounts: [] });
    return true;
  } });
  await page.getByLabel('绑定人员').selectOption('person-bob');
  await page.getByLabel('登录邮箱').fill('bob@example.test'); await page.getByLabel('初始密码').fill('Fixture-only-123!');
  await page.getByRole('button', { name: '创建登录账号', exact: true }).click();
  await page.evaluate(() => { window.canManageOverride = false; });
  await page.getByRole('button', { name: '刷新配置', exact: true }).click();
  await page.getByText('当前权限无法管理登录账号。', { exact: true }).waitFor();
  release();
  await page.evaluate(() => { window.canManageOverride = true; });
  await page.getByRole('button', { name: '刷新配置', exact: true }).click();
  await page.getByLabel('绑定人员').selectOption('person-bob');
  assert.equal(await page.getByLabel('初始密码').inputValue(), '');
  assert.equal(await page.getByLabel('初始密码').isDisabled(), false);
});

test('the real modal barrier lets keyboard users reach and activate the account login link', async t => {
  const { page } = await fixture(t, { view: 'barrier' });
  await page.getByRole('link', { name: '前往登录' }).waitFor();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), '前往登录→');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), '前往登录→');
  assert.equal(await page.getByTestId('background').evaluate(node => node === document.activeElement), false);
  await page.keyboard.press('Enter');
  await page.waitForURL('**/login');
});

for (const flow of ['login', 'initialize']) test(`non-administrator ${flow} stays on the public login page instead of navigating to a denied admission response`, async t => {
  let authenticated = false, permissionChecks = 0,bootstrapAuthorized=false;
  const { page, writes } = await fixture(t, { hash: flow === 'initialize' ? '#setup=fixture-initializer' : '', api: async ({ path, reply }) => {
    if (path.endsWith('/config')) { await reply({ ...accountConfig, bootstrapRequired: flow === 'initialize',bootstrapAuthorized }); return true; }
    if (path.endsWith('/bootstrap')) {bootstrapAuthorized=true;await reply({ok:true});return true;}
    if (path.endsWith('/' + flow)) { authenticated = true; await reply(session); return true; }
    if (path.endsWith('/accounts')) { assert.equal(authenticated, true); permissionChecks++; await reply({ code: 'FORBIDDEN', message: 'provider-secret-fixture' }, 403); return true; }
    return false;
  } });
  if (flow === 'initialize') {
    await page.getByLabel('设置密码', { exact: true }).fill('Fixture-only-123!');
    await page.getByLabel('确认密码').fill('Fixture-only-123!');
  } else {
    await page.getByLabel('工作邮箱', { exact: true }).fill('reader@example.test');
    await page.getByLabel('密码', { exact: true }).fill('Fixture-only-123!');
  }
  await page.getByRole('button', { name: flow === 'initialize' ? '初始化并进入工作台' : '登录并进入工作台', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '此账号暂无工作台访问权限，请联系管理员。' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/login');
  assert.equal(permissionChecks, 1);
  assert.equal(writes.filter(item => item.path.endsWith('/enter')).length, 0);
  assert.equal((await page.locator('body').innerText()).includes('provider-secret-fixture'), false);
});

test('personal runtime admits a verified ordinary account without requesting account administration',async t=>{
 let permissionChecks=0;
 const {page,writes}=await fixture(t,{api:async({path,reply})=>{
  if(path.endsWith('/config')){await reply({...accountConfig,personalRuntime:true});return true;}
  if(path.endsWith('/login')){await reply(session);return true;}
  if(path.endsWith('/accounts')){permissionChecks++;await reply({code:'FORBIDDEN'},403);return true;}
  return false;
 }});
 await page.getByLabel('工作邮箱',{exact:true}).fill('reader@example.test');await page.getByLabel('密码',{exact:true}).fill('Fixture-only-123!');
 await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();
 await page.getByRole('heading',{name:'准入已核验'}).waitFor();assert.equal(permissionChecks,0);assert.equal(writes.filter(item=>item.path.endsWith('/enter')).length,1);
});
