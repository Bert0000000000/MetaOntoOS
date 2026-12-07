import { chromium } from 'file:///C:/Users/houuu/AppData/Local/Temp/dsh-pw/node_modules/playwright/index.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { login, rawFetch, BASE, ACCOUNT, EVID } from './lib.mjs';

const OUT = join(EVID, 'screens-retest');
mkdirSync(OUT, { recursive: true });
const out = { generatedAt: new Date().toISOString(), base: BASE, account: ACCOUNT, api: [], ui: [] };

// ---------- API-level: dsh endpoints with only Cookie (no account-match) ----------
const { cookie } = await login();
const probe = async (path, withHeader) => {
  const headers = { accept: 'application/json', cookie };
  if (withHeader) headers['x-metaontoos-account-match'] = ACCOUNT;
  const r = await rawFetch(BASE + '/metaontoos-platform' + path, { headers });
  return { path, withHeader, status: r.status, body: r.body, headers: r.headers, raw: typeof r.raw === 'string' ? r.raw.slice(0, 300) : null };
};
for (const path of ['/dsh-version', '/dsh-runtime']) {
  out.api.push(await probe(path, false));
  out.api.push(await probe(path, true));
}

// ---------- UI ----------
const browser = await chromium.launch();
const loginIn = async (page) => {
  await page.goto(BASE + '/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
};
const clickText = async (page, re) => {
  const l = page.getByText(re, { exact: false }).first();
  if (await l.count().catch(() => 0)) { await l.click({ timeout: 4000 }).catch(() => {}); return true; }
  return false;
};
const body = async (page) => page.locator('body').innerText().catch(() => '');

// UI-03: shared config -> dsh feature flags
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const net = [];
  page.on('request', r => { if (/dsh-(runtime|version)/.test(r.url())) net.push({ phase: 'request', method: r.method(), url: r.url().replace(BASE, ''), cookie: /metaontoos_session=/.test(r.headers()['cookie'] || ''), accountHeader: r.headers()['x-metaontoos-account-match'] || null }); });
  page.on('response', async r => { if (/dsh-(runtime|version)/.test(r.url())) net.push({ phase: 'response', status: r.status(), url: r.url().replace(BASE, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); });
  await loginIn(page);
  await page.goto(BASE + '/workbench', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3200);
  if ((await body(page)).includes('选择一个工作区')) { await clickText(page, /个人工作区/); await page.waitForTimeout(2200); }
  await clickText(page, /^共享配置$/); await page.waitForTimeout(1800);
  await clickText(page, /功能开关|dsh 功能/); await page.waitForTimeout(2600);
  const text = await body(page);
  await page.screenshot({ path: `${OUT}/retest-ui03-dshflags.png`, fullPage: false });
  out.ui.push({ step: 'UI03.shared.dshFlags', url: page.url(), title: await page.title(), text: text.slice(0, 1600), errorKeywords: ['平台接口路径不存在', '读取失败', '账号已切换', '失败'].filter(k => text.includes(k)), net });
  await ctx.close();
}

// UI-06: data center -> business objects
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const net = [];
  page.on('response', async r => {
    if (/semantic-data-api\/(objects|catalog|status)/.test(r.url())) {
      let b = null; try { b = JSON.parse(await r.text()); } catch {}
      net.push({ method: r.request().method(), url: r.url().replace(BASE, ''), status: r.status(), total: b?.pagination?.total ?? b?.total ?? null, dataRevision: b?.dataRevision ?? null, items: Array.isArray(b?.items) ? b.items.length : null });
    }
  });
  await loginIn(page);
  await page.goto(BASE + '/workbench', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3200);
  if ((await body(page)).includes('选择一个工作区')) { await clickText(page, /个人工作区/); await page.waitForTimeout(2200); }
  await clickText(page, /^数据中心$/); await page.waitForTimeout(1600);
  await clickText(page, /业务对象/); await page.waitForTimeout(3000);
  const text = await body(page);
  await page.screenshot({ path: `${OUT}/retest-ui06-objects.png`, fullPage: false });
  out.ui.push({ step: 'UI06.businessObjects', url: page.url(), title: await page.title(), text: text.slice(0, 1600), errorKeywords: ['INVALID_SEMANTIC_RESPONSE', '本体数据响应无效', '重新读取'].filter(k => text.includes(k)), net });
  await ctx.close();
}

// F04: authenticated deep links
for (const [label, path, marker] of [['ontology', '/workbench/ontology', /本体|对象类型|建模/], ['knowledge-sources', '/workbench/knowledge?section=sources', /知识|文档|来源/]]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  await loginIn(page);
  const resp = await page.goto(BASE + path, { waitUntil: 'domcontentloaded' }).catch(() => null);
  await page.waitForTimeout(3500);
  const text = await body(page);
  await page.screenshot({ path: `${OUT}/retest-f04-${label}.png`, fullPage: false });
  out.ui.push({ step: `F04.${label}`, target: path, finalUrl: page.url(), status: resp?.status() ?? null, title: await page.title(), text: text.slice(0, 1200), chooserOnly: /选择一个工作区/.test(text) && !marker.test(text), markerMatched: marker.test(text) });
  await ctx.close();
}

await browser.close();
writeFileSync(join(EVID, 'agent-cross-retest-raw.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ api: out.api.map(x => ({ path: x.path, withHeader: x.withHeader, status: x.status, code: x.body?.code, publishedVersion: x.body?.publishedVersion, appliedVersion: x.body?.appliedVersion })), ui: out.ui.map(x => ({ step: x.step, url: x.url || x.finalUrl, err: x.errorKeywords, net: x.net?.slice(0, 6), chooserOnly: x.chooserOnly, marker: x.markerMatched, head: x.text?.slice(0, 160) })) }, null, 1));
