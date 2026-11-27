import fs from 'node:fs';
import path from 'node:path';

const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const root = path.resolve(import.meta.dirname, '..');
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const out = path.join(root, 'acceptance', 'runtime-smoke');
fs.mkdirSync(out, { recursive: true });
const result = { startedAt: new Date().toISOString(), checks: [] };
const record = (name, ok, detail) => { result.checks.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail ?? ''}`); };

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const probe = async (pathname, init = {}) => page.evaluate(async ({ url, requestInit }) => {
  const response = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json', ...(requestInit.body ? { 'content-type': 'application/json' } : {}) }, ...requestInit });
  const text = await response.text();
  return { status: response.status, text };
}, { url: pathname, requestInit: init });

try {
  const login = await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
  record('login-status', login?.status() === 200, `status=${login?.status()}`);
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', { name: '登录并进入工作台' }).click();
  await page.waitForURL('**/workbench', { timeout: 30000 });
  record('login-redirect', page.url().endsWith('/workbench'), page.url());
  await page.waitForTimeout(5000);
  const body = await page.locator('body').innerText().catch(() => '');
  record('workbench-rendered', /本体中心/.test(body) && /数据中心/.test(body), body.slice(0, 120).replace(/\s+/g, ' '));
  await page.screenshot({ path: path.join(out, 'workbench.png'), fullPage: true });

  const missing = await probe('/metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/999');
  record('ontology-missing-version-404', missing.status === 404 && /MODEL_NOT_FOUND/.test(missing.text), `status=${missing.status} body=${missing.text.slice(0, 120)}`);

  const kb = await probe('/metaontoos-platform/knowledge-api/search', { method: 'POST', body: JSON.stringify({ query: '设备' }) });
  record('kb-search-device', kb.status === 200 && kb.text.includes('设备维护说明') && !kb.text.includes('\uFFFD'), `status=${kb.status} len=${kb.text.length}`);

  const employees = await probe('/metaontoos-platform/ai-api/employees');
  record('ai-employees-via-host', employees.status === 200, `status=${employees.status} body=${employees.text.slice(0, 100)}`);

  await page.getByText('本体中心', { exact: true }).first().click();
  await page.waitForTimeout(3500);
  await page.getByText('设备信息', { exact: true }).first().click();
  await page.waitForTimeout(3000);
  const editorText = await page.locator('body').innerText();
  const back = page.getByRole('button', { name: '返回本体列表' });
  record('a6-back-button-visible', editorText.includes('返回本体列表') && await back.count() === 1, `count=${await back.count()}`);
  await back.first().click();
  await page.waitForTimeout(1200);
  record('a6-back-returns-to-list', (await page.locator('body').innerText()).includes('共 34 个本体对象'), 'list restored');
  await page.screenshot({ path: path.join(out, 'a6-after-back.png'), fullPage: true });

  const home = await page.goto('http://127.0.0.1:3103/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  record('website-root-after-build', home?.status() === 200, `status=${home?.status()}`);
} catch (error) {
  record('uncaught', false, String(error?.stack ?? error));
} finally {
  result.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 2));
  await browser.close();
}
const failed = result.checks.filter(c => !c.ok);
console.log(`SUMMARY ${result.checks.length - failed.length}/${result.checks.length} pass; evidence=${path.join(out, 'result.json')}`);
process.exit(failed.length ? 1 : 0);
