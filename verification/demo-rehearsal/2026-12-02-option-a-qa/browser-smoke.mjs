import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';

const BASE = 'http://127.0.0.1:3107';
const OUT = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/.agents/worktrees/option-a-demo/verification/demo-rehearsal/2026-12-02-option-a-qa/screens';
mkdirSync(OUT, {recursive: true});

const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 1440, height: 900}});
const consoleErrors = [];
const queries = [];
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300)); });
page.on('response', async (response) => {
  if (response.url().includes('/objects/query')) {
    let body = '';
    try { body = (await response.text()).slice(0, 240); } catch {}
    queries.push({status: response.status(), body});
  }
});

await page.goto(BASE + '/metaontoos-platform/auth/dev-login', {waitUntil: 'domcontentloaded'});
await page.waitForURL(/\/workbench/, {timeout: 180000}).catch(() => console.log('workbench-url-timeout'));
await page.waitForTimeout(10000);
console.log('url', page.url());
console.log('title', await page.title());
const body = await page.locator('body').innerText().catch(() => '');
console.log('body-head', body.slice(0, 800).replace(/\n+/g, ' | '));
await page.screenshot({path: OUT + '/00-workbench.png', fullPage: false});

// Try the data centre navigation that the runbook uses.
for (const label of ['数据中心', '业务对象']) {
  const target = page.getByText(label, {exact: true}).first();
  const count = await target.count();
  console.log('nav', label, 'count', count);
  if (count) {
    await target.click({timeout: 8000}).catch((error) => console.log('click-fail', label, String(error).slice(0, 120)));
    await page.waitForTimeout(4000);
  }
}
await page.waitForTimeout(4000);
const explorer = page.locator('[data-testid="release-object-explorer"]');
console.log('release-explorer', await explorer.count());
if (await explorer.count()) {
  const summary = page.locator('[data-testid="release-object-summary"]');
  console.log('summary', await summary.first().innerText().catch(() => '(none)'));
  const error = page.locator('[data-testid="release-object-error"]');
  console.log('error-block', await error.count());
}
const text2 = await page.locator('body').innerText().catch(() => '');
console.log('body-after', text2.slice(0, 1200).replace(/\n+/g, ' | '));
console.log('queries', JSON.stringify(queries));
console.log('consoleErrors', JSON.stringify(consoleErrors.slice(0, 8)));
await page.screenshot({path: OUT + '/01-release-objects.png', fullPage: false});
await browser.close();
