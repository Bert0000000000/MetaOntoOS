import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire('D:/Hermes/Runtime/MetaOntoOS/development/browser-driver/package.json');
const { chromium } = require('playwright-core');
const out = resolve('verification/application-studio-20261225');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: 'C:/Users/houuu/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe',
  args: ['--no-sandbox'],
});
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:3103/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const deadline = Date.now() + 180000;
  while (page.url().includes('/starting') && Date.now() < deadline) {
    await page.waitForTimeout(3000);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  }
  await page.waitForTimeout(6000);
  console.log('URL', page.url());
  console.log('TITLE', await page.title());
  console.log('BODY', (await page.locator('body').innerText()).slice(0, 5000));
  console.log('ERRORS', JSON.stringify(errors.slice(0, 12)));
  await page.screenshot({ path: resolve(out, 'probe-workbench.png'), fullPage: false });
  console.log('FRAMES', page.frames().map(frame => frame.url()));
} finally {
  await browser.close();
}
