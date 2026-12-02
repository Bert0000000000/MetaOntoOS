import {chromium} from 'playwright';
import {readFileSync, mkdirSync} from 'node:fs';

const BASE = 'http://127.0.0.1:3107';
const PREFIX = '/metaontoos-platform';
const OUT = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/.agents/worktrees/option-a-demo/verification/demo-rehearsal/2026-12-02-option-a-qa/screens';
mkdirSync(OUT, {recursive: true});
const credentials = JSON.parse(readFileSync('D:/Hermes/Runtime/MetaOntoOS/demo/seed/identity-credentials.json', 'utf8'));

const login = await fetch(BASE + PREFIX + '/auth/login', {
  method: 'POST',
  headers: {'content-type': 'application/json', origin: BASE},
  body: JSON.stringify({email: credentials['demo-viewer'].email, password: credentials['demo-viewer'].password}),
});
const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('metaontoos_session='));
if (!cookie) throw new Error('viewer login failed');
const value = cookie.split('=').slice(1).join('=');

const browser = await chromium.launch();
const context = await browser.newContext({viewport: {width: 1440, height: 900}});
await context.addCookies([{name: 'metaontoos_session', value, domain: '127.0.0.1', path: '/'}]);
const page = await context.newPage();
const errors = [];
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text().slice(0, 160)); });

await page.goto(BASE + '/workbench', {waitUntil: 'domcontentloaded'});
await page.waitForTimeout(12000);
console.log('url', page.url(), 'title', await page.title());
for (const label of ['数据中心', '业务对象']) {
  const target = page.getByText(label, {exact: true}).first();
  if (await target.count()) { await target.click().catch(() => {}); await page.waitForTimeout(5000); }
}
const explorer = page.locator('[data-testid="release-object-explorer"]');
const summary = await page.locator('[data-testid="release-object-summary"]').first().innerText().catch(() => '(none)');
const body = await page.locator('body').innerText().catch(() => '');
const table = await page.locator('.moo-release-table').first().innerText().catch(() => '');
const safetyVisible = body.includes('安全库存');
console.log('explorer', await explorer.count());
console.log('summary', summary.replace(/\n/g, ' '));
console.log('safetyVisibleInPage', safetyVisible);
console.log('safetyVisibleInTable', table.includes('安全库存'));
console.log('errors', JSON.stringify([...new Set(errors)].slice(0, 6)));
await page.screenshot({path: OUT + '/viewer-release-objects.png'});
await browser.close();
