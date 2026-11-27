import { createRequire } from 'node:module';
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE ?? 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const delay = ms => new Promise(r => setTimeout(r, ms));
const origin = 'http://127.0.0.1:3103';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1480, height: 960 } });
try {
  await page.goto(origin + '/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.goto(origin + '/workbench', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await delay(2500);
  const info = async tag => {
    const btns = await page.evaluate(() => Array.from(document.querySelectorAll('button')).map(b => ({ t: (b.innerText || '').trim().slice(0, 40), a: b.getAttribute('aria-label'), d: b.disabled, vis: !!b.offsetParent, cls: b.className.slice(0, 40) })).filter(x => /新建|创建|返回|草稿箱|对象目录/.test(x.t + x.a)));
    const dialogs = await page.evaluate(() => Array.from(document.querySelectorAll('dialog,[role="dialog"]')).map(d => ({ open: d.hasAttribute('open'), testid: d.getAttribute('data-testid'), vis: !!d.offsetParent, inertBg: !!document.querySelector('[inert]') })));
    console.log(tag, JSON.stringify({ nNew: await page.getByRole('button', { name: '新建本体' }).count(), nNewW: await page.getByRole('button', { name: '新建本体' }).count(), btns, dialogs }).slice(0, 2000));
  };
  console.log('workbench', page.url());
  await info('before');
  await page.locator('button[aria-label="本体中心"]').first().click({ timeout: 20000 });
  await delay(2500);
  await info('after-center');
  const inbox = page.getByRole('button', { name: '关闭草稿箱' });
  console.log('inbox count', await inbox.count());
  if (await inbox.count()) { await inbox.first().click().catch(() => {}); await delay(800); await info('after-close-inbox'); }
  const newBtn = page.getByRole('button', { name: '新建本体' }).first();
  console.log('new count after', await newBtn.count());
  if (await newBtn.count()) {
    await newBtn.click();
    await delay(2000);
    const texts = await page.evaluate(() => Array.from(document.querySelectorAll('button')).map(b => (b.innerText || '').trim()).filter(Boolean).slice(0, 80));
    console.log('buttons after new', JSON.stringify(texts));
    console.log('has create', await page.getByRole('button', { name: '创建对象' }).count(), 'url', page.url());
    await page.screenshot({ path: 'shots/debug-after-new.png' });
    const create = page.getByRole('button', { name: '创建对象' }).first();
    if (await create.count()) {
      await create.click();
      await delay(1200);
      console.log('dialog visible', await page.locator('[data-testid="object-creation"]').isVisible().catch(() => false));
      await page.keyboard.press('Escape');
      await delay(1000);
      console.log('after esc url', page.url(), 'inbox', await page.locator('[data-testid="object-draft-inbox"]').isVisible().catch(() => false), 'list main', await page.locator('main[aria-label="本体对象列表"]').isVisible().catch(() => false));
      await page.screenshot({ path: 'shots/debug-after-escape.png' });
    }
  }
} catch (e) { console.log('ERR', String(e).slice(0, 800)); } finally { await browser.close(); }
