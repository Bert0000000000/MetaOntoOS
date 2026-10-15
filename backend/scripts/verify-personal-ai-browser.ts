/** Controlled HTTP identity fixture; actual Nest API, PostgreSQL and production host handlers. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID, createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { readConfig } from '../src/config.ts';
import { createApp } from '../src/app.ts';
import { providerFixture } from '../tests/identity-provider-fixture.ts';
import { verifyPersonalAiNative } from './verify-personal-ai-native.ts';
// @ts-ignore production JavaScript boundary
import { createAccountAuthHandler } from '../../integrations/dsh-workbench/src/account-auth-host.mjs';
// @ts-ignore production JavaScript boundary
import { createPersonalAiApiHandler } from '../../integrations/dsh-workbench/src/personal-ai-api-host.mjs';
// @ts-ignore production JavaScript boundary
import { createWebsiteHandler } from '../../integrations/dsh-workbench/src/website-host.mjs';
// @ts-ignore browser acceptance
import { verifyPersonalAiBrowser } from '../../frontend/tests/personal-ai.browser.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const nativeOnly=process.argv.includes('--native-only');
assert.ok(!nativeOnly||process.env.CI!=='true','CI must run the complete personal AI suite');
const base = await readConfig(), database = new URL(base.databaseUrl).pathname.slice(1);
if (process.env.CI === 'true')
    assert.ok(process.env.METAONTOOS_CI_DATABASE_URL && database === 'postgres', 'Explicit disposable CI fixture required');
else
    assert.ok(process.env.NODE_ENV === 'test' && /^metaontoos_personal_ai_[a-f0-9]{10}$/.test(database) && database === process.env.METAONTOOS_TEST_DATABASE_NAME, 'Dedicated test database required');
const adminUrl = JSON.parse(await readFile(new URL('../.local/migration-admin.json', import.meta.url), 'utf8')).databaseUrl;
assert.equal(new URL(adminUrl).pathname, '/' + database, 'Migration connection must target the same disposable database');
assert.equal(new URL(adminUrl).host, new URL(base.databaseUrl).host, 'Migration connection must target the same local server');
if (process.env.CI === 'true')
    assert.equal(new URL(adminUrl).href, new URL(process.env.METAONTOOS_CI_DATABASE_URL!).href, 'Explicit CI fixture must match its configured migration connection');
const admin = postgres(adminUrl, { max: 1, onnotice: () => { } }), provider = await providerFixture(), workspaceId = 'personal-browser-' + randomUUID(), password = 'Browser-Fixture-Password-729!', bootstrapToken = randomUUID();
let app: Awaited<ReturnType<typeof createApp>> | undefined, browser: any;
const output = resolve(root, 'integrations/dsh-workbench/verification/personal-ai');
await mkdir(output, { recursive: true });
const report = { generatedAt: new Date().toISOString(), scope: 'Controlled HTTP identity provider fixture; actual Nest API + PostgreSQL + production account/personal/website handlers', database, viewports: [1440,390], checks: [] as string[], errors: [] as string[], runtime: 'not-connected', appliedRevision: null, completed: false, workspaceCleanup: false, nativeSettings: null as unknown };
let authHandler: any, personalHandler: any, websiteHandler: any;
const host = createServer((req, res) => { const url = req.url ?? ''; const handler = url.startsWith('/metaontoos-platform/auth') ? authHandler : url.startsWith('/metaontoos-platform/personal-ai-api') ? personalHandler : websiteHandler; if (!handler) {
    res.writeHead(503);
    res.end();
    return;
} void handler(req, res); });
await new Promise<void>(r => host.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + (host.address() as {
    port: number;
}).port;
try {
    const config = { ...base, workspaceId, webOrigin: origin, auth: { url: provider.url, anonKey: 'fixture-anon-key', serviceRoleKey: 'fixture-service-key', bootstrapEmail: 'admin@example.test', bootstrapTokenHash: createHash('sha256').update(bootstrapToken).digest('hex') } };
    app = await createApp(config);
    await app.listen(0, '127.0.0.1');
    const apiOrigin = await app.getUrl();
    const call = async (cookie: string | undefined, path: string, payload?: unknown) => { const response = await fetch(apiOrigin + path, { method: payload === undefined ? 'GET' : 'POST', headers: { Authorization: 'Bearer ' + config.apiToken, Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) }); assert.equal(response.status, 200, 'Fixture setup API must succeed'); return { body: await response.json() as any, cookie: response.headers.get('set-cookie')?.split(';')[0] }; };
    const owner = (await call(undefined, '/api/auth/initialize', { email: config.auth.bootstrapEmail, password, bootstrapToken })).cookie!;
    let shared = (await call(owner, '/api/shared/state')).body.state;
    for (const id of ['alice', 'bob']) {
        shared = (await call(owner, '/api/shared/commands', { revision: shared.revision, action: 'member-save', payload: { id, name: id, kind: 'human', email: id + '@example.test', roleIds: [], delegateId: '' } })).body.state;
        await call(owner, '/api/auth/accounts', { principalId: id, email: id + '@example.test', password });
    }
    const proxy = { authMode: 'account', origin: apiOrigin, token: config.apiToken };
    const authorize = () => 401;
    authHandler = createAccountAuthHandler({ config: proxy, authorize, origin, authenticatedUrl: () => { throw new Error('Ordinary member must never gain native admission'); } });
    personalHandler = createPersonalAiApiHandler({ config: proxy, authorize, origin });
    websiteHandler = await createWebsiteHandler({ root: resolve(root, 'frontend/apps/website/dist'), authorize });
    const { chromium } = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || resolve(root, '.github/ci/package.json'))('playwright');
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage();
    page.setDefaultTimeout(7000);
    const keys = [randomUUID(), randomUUID(), randomUUID()];
    page.on('pageerror', () => report.errors.push('Page runtime error'));
    const login = async (id: string) => { await page.getByLabel('工作邮箱', { exact: true }).fill(id + '@example.test'); await page.getByLabel('密码', { exact: true }).fill(password); await page.getByRole('button', { name: '登录并进入工作台', exact: true }).click(); await page.waitForURL(origin + '/website/ai-settings'); await page.getByText(id + '@example.test', { exact: true }).waitFor(); };
    const check = async (name: string, run: () => Promise<void>) => { console.log('CHECK ' + name); await run(); report.checks.push(name); console.log('PASS ' + name); };
    const expire = async () => { await admin `update metaontoos_identity.sessions set expires_at=created_at+interval '1 millisecond' where workspace_id=${workspaceId}`; };
    const personalFingerprint=async()=>{
        const configs=await admin`select account_id,revision,state from metaontoos_personal_ai.configs where workspace_id=${workspaceId} order by account_id`;
        const secrets=await admin`select account_id,provider_id,version,envelope from metaontoos_personal_ai.secrets where workspace_id=${workspaceId} order by account_id,provider_id,version`;
        // Compare both accounts' actual stored bytes without returning encrypted material to the browser or artifacts.
        return createHash('sha256').update(JSON.stringify({configs,secrets})).digest('hex');
    };
    if(!nativeOnly)await verifyPersonalAiBrowser({ page, origin, login, password, keys, out: output, expire, check, personalFingerprint });
    report.nativeSettings=await verifyPersonalAiNative({root,config,browser,password,output,check});
    assert.deepEqual(report.errors, []);
    report.completed = true;
}
catch {
    console.error('Personal AI browser acceptance failed; private details withheld.');
    process.exitCode = 1;
}
finally {
    await browser?.close();
    await new Promise<void>(r => host.close(() => r()));
    await app?.close();
    await provider.close();
    for (const table of ['metaontoos_personal_ai.secrets', 'metaontoos_personal_ai.configs', 'metaontoos_identity.sessions', 'metaontoos_identity.accounts', 'metaontoos_shared.history', 'metaontoos_shared.secrets'])
        await admin `delete from ${admin(table)} where workspace_id=${workspaceId}`;
    await admin `delete from metaontoos_shared.workspaces where id=${workspaceId}`;
    for (const table of ['metaontoos_personal_ai.secrets', 'metaontoos_personal_ai.configs', 'metaontoos_identity.sessions', 'metaontoos_identity.accounts', 'metaontoos_shared.history', 'metaontoos_shared.secrets'])
        assert.equal((await admin `select 1 from ${admin(table)} where workspace_id=${workspaceId}`).length, 0, 'Owned fixture rows must be removed');
    report.workspaceCleanup = true;
    await admin.end();
    await writeFile(nativeOnly?resolve(root,'integrations/dsh-workbench/.local/personal-ai-native-report.json'):resolve(output,'report.json'), JSON.stringify({...report,nativeOnly}, null, 2));
    if (report.completed)
        console.log('Personal AI browser acceptance passed; private values withheld; owned workspace rows cleaned.');
}
