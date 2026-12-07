import { chromium } from 'file:///C:/Users/houuu/AppData/Local/Temp/dsh-pw/node_modules/playwright/index.mjs';
import { mkdirSync } from 'node:fs';
const OUT = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/prod-crosscheck-20261127/round4/evidence-cross4/screens';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' });
const events = [];
page.on('console', m => { if (m.type() === 'error') events.push({ kind: 'console', text: m.text().slice(0, 300) }); });
page.on('response', r => { if (r.status() >= 400) events.push({ kind: 'http', status: r.status(), url: r.url().replace(/^http:\/\/127\.0\.0\.1:3103/, '') }); });
await page.goto('http://127.0.0.1:3103/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded' });
const afterLogin = { url: page.url(), title: await page.title() };
await page.goto('http://127.0.0.1:3103/workbench', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
const body = (await page.locator('body').innerText()).slice(0, 3000);
const buttons = await page.locator('button, [role="tab"], a').allInnerTexts();
await page.screenshot({ path: `${OUT}/ui-r4-workbench-home.png`, fullPage: false });
console.log(JSON.stringify({ afterLogin, url: page.url(), title: await page.title(), bodyHead: body.slice(0, 1200), buttons: [...new Set(buttons.filter(t => t.trim()).map(t => t.trim()))].slice(0, 60), events: events.slice(0, 20) }, null, 2));
await browser.close();


