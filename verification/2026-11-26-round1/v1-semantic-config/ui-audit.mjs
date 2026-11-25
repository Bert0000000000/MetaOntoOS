import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE ?? 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = resolve(HERE, 'shots');
mkdirSync(SHOTS, { recursive: true });
const origin = 'http://127.0.0.1:3103';
const delay = ms => new Promise(r => setTimeout(r, ms));
const report = { steps: [], console: [], failedRequests: [], shots: [] };
const note = (name, ok, detail) => { report.steps.push({ name, ok, at: new Date().toISOString(), detail }); console.log(name, ok ? 'OK' : 'FAIL', JSON.stringify(detail).slice(0, 700)); };
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1480, height: 960 } });
page.on('console', m => { if (m.type() === 'error') report.console.push(m.text().slice(0, 300)); });
page.on('response', async r => { if (r.status() >= 400 && r.url().startsWith(origin) && !/favicon/.test(r.url())) report.failedRequests.push({ status: r.status(), url: r.url().slice(0, 180) }); });
const shot = async name => { await page.screenshot({ path: resolve(SHOTS, name + '.png'), fullPage: false }); report.shots.push(name + '.png'); };
const text = async sel => (await page.locator(sel).first().innerText().catch(() => '')).slice(0, 4000);
const clickCenter = async name => {
  const byAria = page.locator(`button[aria-label="${name}"]`).first();
  if (await byAria.count()) { await byAria.click({ timeout: 15000 }); }
  else { await page.getByRole('button', { name, exact: true }).first().click({ timeout: 15000 }); }
  await delay(1200);
};
try {
  await page.goto(origin + '/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForURL(u => !u.pathname.includes('dev-login'), { timeout: 30000 }).catch(() => {});
  await page.goto(origin + '/workbench', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
  await delay(2000);
  note('workbench-loaded', true, { url: page.url(), title: await page.title(), main: (await text('[data-metaontoos-main]')).slice(0, 300) });
  await shot('01-workbench');

  // A1 ontology center entry + list
  await clickCenter('本体中心');
  await page.locator('[data-metaontoos-main="ONTO"], main[aria-label="本体对象列表"], main[aria-label="本体列表"]').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  await delay(1500);
  const ontoText = await text('[data-metaontoos-main="ONTO"]');
  const dirText = await page.locator('.model-directory, [aria-label="本体列表"], [aria-label="本体版本目录"]').first().innerText().catch(() => '');
  note('ontology-center-list', dirText.length > 0, { dirText: dirText.slice(0, 1200), mainText: ontoText.slice(0, 500) });
  await shot('02-ontology-list');

  // A6 known P2: 新建本体 -> 创建对象 -> Escape
  const newBtn = page.getByRole('button', { name: '新建本体' }).first();
  const hasNew = await newBtn.count();
  let p2 = { hasNew };
  if (hasNew) {
    await newBtn.click({ timeout: 15000 }).catch(e => { p2.clickError = String(e).slice(0, 200); });
    await delay(1800);
    await shot('03-after-new-ontology');
    p2.afterNew = { url: page.url(), dialogs: await page.locator('dialog[open], [role="dialog"]').count(), bodyText: (await text('body')).slice(0, 900) };
    const createObj = page.getByRole('button', { name: '创建对象' }).first();
    p2.hasCreateObject = await createObj.count();
    p2.hasNext = await page.getByRole('button', { name: '下一步' }).count();
    p2.hasBackToList = await page.getByRole('button', { name: /返回(本体)?(列表|目录)/ }).count();
    if (p2.hasCreateObject) {
      await createObj.click({ timeout: 15000 }).catch(e => { p2.createClickError = String(e).slice(0, 200); });
      await delay(1200);
      await shot('04-after-create-object');
      await page.keyboard.press('Escape');
      await delay(1200);
      await shot('05-after-escape');
      p2.afterEscape = {
        url: page.url(),
        creationVisible: await page.locator('[data-testid="object-creation"]').isVisible().catch(() => false),
        draftInboxVisible: await page.locator('[data-testid="object-draft-inbox"]').isVisible().catch(() => false),
        backToList: await page.getByRole('button', { name: /返回(本体)?(列表|目录)/ }).count(),
        closeInbox: await page.getByRole('button', { name: '关闭草稿箱' }).count(),
        listVisible: await page.locator('main[aria-label="本体对象列表"], [aria-label="本体列表"]').first().isVisible().catch(() => false),
        bodyText: (await text('body')).slice(0, 900)
      };
      // try to get back
      const close = page.getByRole('button', { name: '关闭草稿箱' }).first();
      if (await close.count()) await close.click().catch(() => {});
      await delay(900);
      p2.afterCloseInbox = { draftInboxVisible: await page.locator('[data-testid="object-draft-inbox"]').isVisible().catch(() => false), listVisible: await page.locator('main[aria-label="本体对象列表"], [aria-label="本体列表"]').first().isVisible().catch(() => false) };
      await shot('06-after-close-inbox');
    }
  }
  note('A6-p2-escape-flow', Boolean(hasNew), p2);
  report.p2 = p2;

  // recover navigation to workbench home
  await page.goto(origin + '/workbench', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
  await delay(1500);

  // B shared config
  await clickCenter('共享配置');
  await page.locator('[data-testid="shared-frontend"]').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  await delay(1500);
  const shared = { nav: await page.locator('nav[aria-label="共享配置主题"]').innerText().catch(() => ''), heading: (await text('main.moo-shared-main')).slice(0, 600) };
  note('B-shared-config-load', shared.nav.length > 0, shared);
  await shot('07-shared-config');
  const clickTab = async name => { await page.locator('nav[aria-label="共享配置主题"] button', { hasText: name }).first().click({ timeout: 10000 }).catch(() => {}); await delay(1200); };
  await clickTab('成员与身份');
  shared.members = (await text('main.moo-shared-main')).slice(0, 1500);
  await shot('08-shared-members');
  await clickTab('角色与授权');
  shared.roles = (await text('main.moo-shared-main')).slice(0, 1500);
  await shot('09-shared-roles');
  await clickTab('凭据引用');
  shared.credentials = (await text('main.moo-shared-main')).slice(0, 1500);
  shared.credentialsSecretLeak = /(?:password|secret|apiKey|token)\s*[:=]\s*\S{8,}/i.test(shared.credentials);
  await shot('10-shared-credentials');
  await clickTab('公共参数');
  shared.parameters = (await text('main.moo-shared-main')).slice(0, 1200);
  await clickTab('dsh 功能开关');
  shared.dsh = (await text('main.moo-shared-main')).slice(0, 2500);
  await shot('11-shared-dsh');
  await clickTab('变更记录');
  shared.history = (await text('main.moo-shared-main')).slice(0, 1500);
  await shot('12-shared-history');
  note('B-tabs', true, shared);
  report.shared = shared;

  // C data center business objects
  await clickCenter('数据中心');
  await page.locator('[data-testid="data-center"], [data-metaontoos-main="DATA"]').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  await delay(1200);
  await page.getByRole('button', { name: '业务对象', exact: true }).first().click({ timeout: 15000 }).catch(() => {});
  await delay(6000);
  const dataObjects = (await text('[data-metaontoos-main="DATA"]')).slice(0, 3000);
  note('C-data-center-objects', dataObjects.length > 0, { text: dataObjects, versionShown: /v?23\.1/.test(dataObjects), modelShown: /local-ontology/.test(dataObjects), editControls: await page.getByRole('button', { name: /编辑.*(对象|本体|类型)/ }).count() });
  await shot('13-data-objects');
  report.dataObjects = { text: dataObjects };
} catch (e) {
  note('script', false, { error: String(e).slice(0, 800) });
  await shot('99-error').catch(() => {});
} finally {
  await browser.close();
  writeFileSync(resolve(HERE, 'ui-audit.json'), JSON.stringify(report, null, 2));
  console.log('WROTE ui-audit.json');
}
