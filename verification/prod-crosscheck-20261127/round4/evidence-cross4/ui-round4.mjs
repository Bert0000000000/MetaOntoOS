import { chromium } from 'file:///C:/Users/houuu/AppData/Local/Temp/dsh-pw/node_modules/playwright/index.mjs';
import { mkdirSync } from 'node:fs';
const OUT = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/prod-crosscheck-20261127/round4/evidence-cross4/screens';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const out = { generatedAt: new Date().toISOString(), steps: [] };

{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'zh-CN' });
  const p = await ctx.newPage();
  const ev = [];
  p.on('response', r => { if (r.status() >= 400) ev.push({ status: r.status(), url: r.url().replace(/^http:\/\/127\.0\.0\.1:3103/, '') }); });
  await p.goto('http://127.0.0.1:3103/login', { waitUntil: 'domcontentloaded' }).catch(e => out.loginErr = String(e).slice(0, 120));
  await p.waitForTimeout(2500);
  const text = await p.locator('body').innerText().catch(() => '');
  await p.screenshot({ path: `${OUT}/ui-r4-login.png` });
  out.steps.push({ step: 'login.anon', url: p.url(), title: await p.title(), head: text.slice(0, 400), hasLoginForm: /登录|账号|开发登录|继续/.test(text), events: ev.slice(0, 8) });
  await ctx.close();
}

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const page = await ctx.newPage();
let current = { events: [], errors: [] };
page.on('console', m => { if (m.type() === 'error') current.errors.push(m.text().slice(0, 200)); });
page.on('response', r => { if (r.status() >= 400) current.events.push({ status: r.status(), url: r.url().replace(/^http:\/\/127\.0\.0\.1:3103/, '') }); });
const visit = async (label, action, file) => {
  current = { events: [], errors: [] };
  if (action) await action();
  await page.waitForTimeout(2600);
  const text = await page.locator('body').innerText().catch(() => '');
  if (file) await page.screenshot({ path: `${OUT}/${file}`, fullPage: false });
  const snippets = ['失败', '错误', '无效', '无法', 'INVALID', 'not found', '加载失败', '不支持'].filter(k => text.includes(k));
  out.steps.push({ step: label, url: page.url(), head: text.slice(0, 500), errorKeywords: snippets, http: current.events.slice(0, 14), console: current.errors.slice(0, 6) });
};
const tryClick = async (re) => { const l = page.getByText(re, { exact: false }).first(); if (await l.count().catch(() => 0)) { await l.click({ timeout: 4000 }).catch(() => {}); return true; } return false; };

await page.goto('http://127.0.0.1:3103/metaontoos-platform/auth/dev-login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page.goto('http://127.0.0.1:3103/workbench', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
await visit('workbench.initial', null, 'ui-r4-workbench-initial.png');
if ((await page.locator('body').innerText()).includes('选择一个工作区')) {
  await tryClick(/个人工作区/);
  await page.waitForTimeout(2500);
  if (!/数据中心/.test(await page.locator('body').innerText())) { await tryClick(/^选择工作区$/); await page.waitForTimeout(1200); }
}
await visit('workbench.explore', null, 'ui-r4-workbench-explore.png');
await visit('dataCenter', () => tryClick(/^数据中心$/), 'ui-r4-data-center.png');
await visit('dataCenter.businessObjects', () => tryClick(/业务对象/), 'ui-r4-data-objects.png');
await visit('dataCenter.dataServices', () => tryClick(/数据服务/), 'ui-r4-data-services.png');
await visit('ontology', () => tryClick(/^本体中心$/), 'ui-r4-ontology.png');
await visit('ai', () => tryClick(/^AI 中心$/), 'ui-r4-ai.png');
await visit('shared', () => tryClick(/^共享配置$/), 'ui-r4-shared.png');
await visit('shared.policies', () => tryClick(/执行策略/), 'ui-r4-shared-policies.png');
await visit('shared.dshFlags', () => tryClick(/功能开关|dsh 功能/), 'ui-r4-shared-dshflags.png');

console.log(JSON.stringify(out, null, 2));
await browser.close();
