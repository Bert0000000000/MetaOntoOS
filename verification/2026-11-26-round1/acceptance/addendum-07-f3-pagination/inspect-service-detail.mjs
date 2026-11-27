import fs from 'node:fs';
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser = await chromium.launch({headless: true});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'domcontentloaded'});
await page.locator('input[type=email]').first().fill(account.email);
await page.locator('input[type=password]').first().fill(account.password);
await page.getByRole('button', {name: /登录/}).first().click();
await page.waitForURL(url => !url.pathname.startsWith('/login'), {timeout: 60000});
await page.waitForTimeout(500);
const result = await page.evaluate(async () => {
  const url = '/metaontoos-platform/data-api/services/32ce328b-a5ab-4c07-8b77-a0fc8ce153b7';
  const response = await fetch(url, {credentials: 'same-origin'});
  const text = await response.text();
  return {status: response.status, contentType: response.headers.get('content-type'), body: text.slice(0, 4000)};
});
console.log(JSON.stringify(result, null, 2));
await browser.close();
