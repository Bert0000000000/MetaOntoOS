import fs from 'node:fs';
import path from 'node:path';
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'acceptance', 'app-slice');
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
const evidence = { startedAt: new Date().toISOString() };
try {
  await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', { name: '登录并进入工作台' }).click();
  await page.waitForURL('**/workbench', { timeout: 30000 });
  await page.goto('http://127.0.0.1:3103/workbench?center=application', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(12000);
  const nav = page.getByText('应用中心', { exact: true }).first();
  if (await nav.count()) { await nav.click({ timeout: 10000 }).catch(() => {}); await page.waitForTimeout(4000); }
  const card = page.getByText('执行成功（持久化回执）').first();
  if (await card.count()) { await card.click({ timeout: 10000 }).catch(() => {}); await page.waitForTimeout(3000); }
  const body = await page.locator('body').innerText();
  await page.screenshot({ path: path.join(out, 'ui-executed.png'), fullPage: true });
  evidence.executedBody = body.slice(0, 6000);
  evidence.url = page.url();
  evidence.body = body.slice(0, 4000);
  evidence.hasPartnerAction = /业务伙伴|维护业务伙伴|partner/i.test(body);
  evidence.hasExecutable = /可执行|待确认|确认执行/.test(body);
  await page.screenshot({ path: path.join(out, 'ui.png'), fullPage: true });
} catch (error) {
  evidence.error = String(error?.stack ?? error);
  try { await page.screenshot({ path: path.join(out, 'ui-error.png'), fullPage: true }); } catch {}
}
evidence.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(out, 'ui.json'), JSON.stringify(evidence, null, 2));
await browser.close();
console.log(JSON.stringify({ url: evidence.url, hasPartnerAction: evidence.hasPartnerAction, hasExecutable: evidence.hasExecutable, error: evidence.error?.slice(0, 300), excerpt: evidence.body?.slice(0, 1000) }, null, 2));
