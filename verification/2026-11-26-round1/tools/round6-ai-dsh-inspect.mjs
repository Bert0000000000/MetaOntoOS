import fs from 'node:fs';
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', { name: '登录并进入工作台' }).click();
await page.waitForURL('**/workbench', { timeout: 30000 });
const started = Date.now();
for (let i = 0; i < 120; i++) {
  const text = await page.evaluate(() => document.body.innerText);
  if (text && !text.includes('Loading plugins')) break;
  await page.waitForTimeout(1000);
}
await page.waitForTimeout(2000);
console.log(JSON.stringify({
  elapsedMs: Date.now() - started,
  url: page.url(),
  title: await page.title(),
  text: (await page.evaluate(() => document.body.innerText)).slice(0, 3000),
  buttons: await page.locator('button').allInnerTexts(),
  links: (await page.locator('a').allInnerTexts()).slice(0, 50),
  bodyChildren: await page.evaluate(() => document.body.children.length),
  hasIframe: await page.locator('iframe').count(),
}, null, 2));
await page.screenshot({ path: 'verification/2026-11-26-round1/acceptance/round6-probes/ai-dsh/inspect-workbench.png', fullPage: false });
await browser.close();
