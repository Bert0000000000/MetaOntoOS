import fs from 'node:fs';
import { createRequire } from 'node:module';
process.env.METAONTOOS_PLAYWRIGHT_PACKAGE = 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json';
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE);
const { chromium } = require('playwright');
const WEB = 'http://127.0.0.1:3103';
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1480, height: 960 } });
const page = await ctx.newPage();
const r = await page.goto(WEB + '/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(e => ({ err: String(e) }));
console.log('devlogin status', r?.status?.(), 'url', page.url());
await page.waitForTimeout(1500);
console.log('body1', (await page.locator('body').innerText().catch(() => '')).slice(0, 200));
await page.goto(WEB + '/workbench', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(3000);
console.log('url2', page.url(), 'hasWorkbench', (await page.locator('body').innerText().catch(() => '')).slice(0, 120));
const host = await page.evaluate(async () => {
  const one = async (label, path, init) => { const r = await fetch(path, init); const t = await r.text(); return { label, status: r.status, body: t.slice(0, 200) }; };
  const post = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' };
  return [
    await one('catalog', '/metaontoos-platform/semantic-data-api/catalog'),
    await one('objects.23.1', '/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=23.1&page=1&pageSize=2'),
    await one('objects.auto-23', '/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=auto-23&page=1&pageSize=2'),
    await one('objects.no-params', '/metaontoos-platform/semantic-data-api/objects'),
    await one('kernel.models', '/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=10'),
    await one('kernel.command.empty', '/metaontoos-platform/ontology-kernel-api/commands', post),
    await one('ontology.modeling.command', '/metaontoos-platform/ontology-api/modeling/command', post),
    await one('ontology.model.read', '/metaontoos-platform/ontology-api/model'),
  ];
});
console.log(JSON.stringify(host, null, 2));
fs.writeFileSync('verify2-host.json', JSON.stringify({ at: new Date().toISOString(), host, url: page.url() }, null, 2));
await browser.close();
