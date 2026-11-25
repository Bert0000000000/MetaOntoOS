import fs from 'node:fs';
import { createRequire } from 'node:module';
process.env.METAONTOOS_PLAYWRIGHT_PACKAGE = 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json';
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE);
const { chromium } = require('playwright');
const WEB = 'http://127.0.0.1:3103';
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const out = { at: new Date().toISOString(), host: [], a6: {} };

async function login(page) {
  await page.goto(WEB + '/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1800);
  await page.goto(WEB + '/workbench', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2500);
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1480, height: 960 } });
const page = await ctx.newPage();
await login(page);

out.host = await page.evaluate(async () => {
  const one = async (label, path, init) => {
    try {
      const r = await fetch(path, init);
      const t = await r.text();
      return { label, path, status: r.status, body: t.slice(0, 300) };
    } catch (e) { return { label, path, error: String(e) }; }
  };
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

await page.locator('button[aria-label="鏈綋涓績"]').first().click();
await page.waitForTimeout(1800);
const newBtn = page.getByRole('button', { name: '鏂板缓鏈綋' });
if (await newBtn.count()) {
  await newBtn.first().click();
} else {
  const inboxClose = page.getByRole('button', { name: '鍏抽棴鑽夌绠? });
  if (await inboxClose.count()) await inboxClose.click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: '鏂板缓鏈綋' }).first().click();
}
await page.waitForTimeout(2200);
await page.getByRole('button', { name: '鍒涘缓瀵硅薄' }).first().click();
await page.waitForTimeout(900);
await page.keyboard.press('Escape');
await page.waitForTimeout(900);
const inboxVisible = await page.locator('[data-testid="object-draft-inbox"]').isVisible().catch(() => false);
const closeBtn = page.getByRole('button', { name: '鍏抽棴鑽夌绠? });
if (inboxVisible && await closeBtn.count()) await closeBtn.click().catch(() => {});
await page.waitForTimeout(1200);
const bodyText = await page.locator('body').innerText();
const navTexts = await page.locator('nav button').allInnerTexts().catch(() => []);
const backCandidates = await page.getByRole('button', { name: /杩斿洖|鏈綋鍒楄〃|鍏抽棴宸ヤ綔鍙? }).allInnerTexts().catch(() => []);
out.a6 = {
  inboxVisible,
  afterClose: {
    url: page.url(),
    listVisible: await page.locator('main[aria-label="鏈綋瀵硅薄鍒楄〃"]').isVisible().catch(() => false),
    editorVisible: await page.locator('nav[aria-label="鏈綋涓氬姟瀵艰埅"]').isVisible().catch(() => false),
    breadcrumbLinks: await page.locator('nav[aria-label="闈㈠寘灞?] a, nav[aria-label="闈㈠寘灞?] button').count(),
    navTexts: navTexts.slice(0, 10),
    backCandidates,
    text: bodyText.slice(0, 900),
  },
};
await page.screenshot({ path: 'shots/a6-after-close-inbox.png', fullPage: false });

await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
await page.waitForTimeout(1500);
out.a6.afterBrowserBack = {
  url: page.url(),
  listVisible: await page.locator('main[aria-label="鏈綋瀵硅薄鍒楄〃"]').isVisible().catch(() => false),
  bodyHasList: (await page.locator('body').innerText().catch(() => '')).includes('鏈綋鍒楄〃'),
};
await page.screenshot({ path: 'shots/a6-after-browser-back.png', fullPage: false });

fs.writeFileSync('verify2a.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
await browser.close();

