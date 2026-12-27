import { createRequire } from 'node:module';
const require = createRequire('D:/Hermes/Runtime/MetaOntoOS/development/browser-driver/package.json');
const { chromium } = require('playwright-core');
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Users/houuu/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe', args: ['--no-sandbox'] });
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:3103/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForURL('http://127.0.0.1:3103/workbench', { timeout: 90000 });
  await page.getByRole('button', { name: '应用中心', exact: true }).click();
  await page.waitForTimeout(4000);
  console.log('IFRAMES', page.frames().map(frame => frame.url()));
  console.log('TESTIDS', JSON.stringify(await page.locator('[data-testid]').evaluateAll(nodes => nodes.map(node => ({ id: node.getAttribute('data-testid'), tag: node.tagName, cls: node.className, text: (node.innerText || '').slice(0, 70) }))), null, 2).slice(0, 8000));
  console.log('MAIN', await page.locator('main').evaluate(node => node.outerHTML.slice(0, 3000)));
} finally { await browser.close(); }
