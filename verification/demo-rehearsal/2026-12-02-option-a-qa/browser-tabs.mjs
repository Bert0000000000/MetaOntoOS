import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';

const BASE = 'http://127.0.0.1:3107';
const OUT = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/.agents/worktrees/option-a-demo/verification/demo-rehearsal/2026-12-02-option-a-qa/screens';
mkdirSync(OUT, {recursive: true});

const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 1440, height: 900}});
const consoleErrors = [];
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 200)); });

await page.goto(BASE + '/metaontoos-platform/auth/dev-login', {waitUntil: 'domcontentloaded'});
await page.waitForURL(/\/workbench/, {timeout: 180000}).catch(() => {});
await page.waitForTimeout(8000);
await page.getByText('数据中心', {exact: true}).first().click();
await page.waitForTimeout(3000);
await page.getByText('业务对象', {exact: true}).first().click();
await page.waitForTimeout(5000);
const explorer = page.locator('[data-testid="release-object-explorer"]');
console.log('explorer', await explorer.count());

const tabs = ['物料', '库存情况', '仓库', '供应商', '采购订单主体', '采购订单明细', 'BOM'];
for (const tab of tabs) {
  const button = page.locator('[data-testid="release-object-explorer"] button', {hasText: new RegExp(`^${tab}$`)}).first();
  if (!(await button.count())) { console.log('tab-missing', tab); continue; }
  await button.click().catch(() => {});
  await page.waitForTimeout(3500);
  const summary = await page.locator('[data-testid="release-object-summary"]').first().innerText().catch(() => '(none)');
  const errorBlock = await page.locator('[data-testid="release-object-error"]').first().innerText().catch(() => '');
  console.log('tab', tab, '::', summary.replace(/\n/g, ' '), errorBlock ? '| ERROR: ' + errorBlock.replace(/\n/g, ' ') : '');
  await page.screenshot({path: `${OUT}/tab-${tab}.png`});
}
console.log('consoleErrors', JSON.stringify([...new Set(consoleErrors)].slice(0, 10)));
await browser.close();
