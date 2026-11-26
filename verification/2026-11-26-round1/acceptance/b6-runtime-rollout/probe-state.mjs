// B6 preflight: read-only inspection of shared state, dsh runtime projection and the
// shared-config UI. No mutations are performed by this script.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'verification/2026-11-26-round1/acceptance/b6-runtime-rollout');
fs.mkdirSync(outDir, { recursive: true });
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));
await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', { name: '登录并进入工作台' }).click();
await page.waitForURL('**/workbench', { timeout: 30000 });
await page.waitForFunction(() => {
  const text = document.body?.innerText ?? '';
  return text.includes('新会话') && text.includes('数据中心') && !text.includes('Loading plugins');
}, { timeout: 120000 });
await page.waitForTimeout(1000);

const api = async (url, options = {}) => page.evaluate(async ({ url, options }) => {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: response.status, json, text: text.slice(0, 3000) };
}, { url, options });

const state = await api('/metaontoos-platform/shared-api/state');
const runtime = await api('/metaontoos-platform/dsh-runtime');
const rpc = await page.evaluate(async () => {
  const response = await fetch('/api/settings/describe', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: 'b6-preflight', method: 'settings/describe', payload: { args: {} } }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: response.status, json, text: text.slice(0, 3000) };
});

const navCandidates = await page.getByText('共享配置', { exact: true }).count();
let sharedNav = null;
if (navCandidates) {
  sharedNav = page.getByText('共享配置', { exact: true }).first();
  await sharedNav.click();
}
try {
  await page.waitForSelector('[data-testid="shared-frontend"]', { timeout: 20000 });
  await page.getByRole('button', { name: 'dsh 功能开关' }).click();
  await page.waitForSelector('text=功能配置', { timeout: 20000 });
  await page.waitForTimeout(1500);
} catch (error) {
  pageErrors.push('ui-navigation: ' + String(error));
}
const dshRows = await page.evaluate(() => {
  const section = document.querySelector('[data-testid="shared-frontend"]');
  if (!section) return { found: false, text: document.body.innerText.slice(0, 2000) };
  const tables = [...section.querySelectorAll('table')];
  const table = tables.find((item) => (item.innerText ?? '').includes('MCP 服务与工具')) ?? null;
  return {
    found: true,
    heading: section.innerText.slice(0, 300),
    tableText: table?.innerText ?? null,
    rows: table ? [...table.querySelectorAll('tbody tr')].map((row) => ({
      text: row.innerText,
      cells: [...row.querySelectorAll('td')].map((cell) => cell.innerText),
      switches: [...row.querySelectorAll('[role="switch"]')].map((item) => ({ label: item.getAttribute('aria-label'), checked: item.getAttribute('aria-checked') })),
    })) : [],
  };
});
const screenshot = path.join(outDir, 'preflight.png');
await page.screenshot({ path: screenshot, fullPage: false });

const result = {
  probedAt: new Date().toISOString(),
  pageUrl: page.url(),
  navCandidates,
  stateStatus: state.status,
  revision: state.json?.state?.revision ?? null,
  dsh: state.json?.state?.dsh ?? null,
  runtimeStatus: runtime.status,
  runtime: runtime.json ?? null,
  settingsStatus: rpc.status,
  settingsNamespaces: rpc.json?.result?.value?.namespaces?.map((item) => ({ ns: item.ns, enabled: item.value?.enabled ?? null, value: item.value ?? null })) ?? null,
  dshRows,
  pageErrors,
  screenshot,
};
fs.writeFileSync(path.join(outDir, 'preflight.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await browser.close();
