import { createRequire } from 'node:module';
const require = createRequire('D:/Hermes/Runtime/MetaOntoOS/development/browser-driver/package.json');
const { chromium } = require('playwright-core');
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Users/houuu/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe', args: ['--no-sandbox'] });
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:3103/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForURL('http://127.0.0.1:3103/workbench', { timeout: 90000 });
  await page.waitForTimeout(3000);
  console.log('HTML', (await page.locator('html').innerHTML()).slice(0, 1500));
  const resources = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name));
  const interesting = resources.filter(url => /assets\/index|platform-frontend|client\.js/.test(url));
  for (const url of interesting.slice(0, 8)) {
    const r = await page.evaluate(async URL => { const res = await fetch(URL); const text = await res.text(); return { status: res.status, len: text.length, hasNew: text.includes('application-runtime'), hasNew2: text.includes('application-studio'), hasVersion: text.includes('应用编排'), hasOld: text.includes('提案、人工确认与执行') }; }, url);
    console.log('ASSET', url.slice(0, 240), JSON.stringify(r));
  }
} finally { await browser.close(); }
