import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire('D:/Hermes/Runtime/MetaOntoOS/development/browser-driver/package.json');
const { chromium } = require('playwright-core');
const out = resolve('verification/application-studio-20261225');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Users/houuu/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe', args: ['--no-sandbox'] });
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:3103/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForURL('http://127.0.0.1:3103/workbench', { timeout: 90000 });
  await page.getByRole('button', { name: '应用中心', exact: true }).click();
  await page.waitForTimeout(3000);
  console.log('URL', page.url());
  console.log('TABS', await page.getByRole('tab').allTextContents());
  console.log('BUTTONS', await page.getByRole('button').allTextContents());
  console.log('MAIN', (await page.locator('main').innerText()).slice(0, 10000));
  console.log('ERRORS', JSON.stringify(errors.slice(0, 12)));
  await page.screenshot({ path: resolve(out, 'center-after-build.png'), fullPage: true });
} finally { await browser.close(); }
