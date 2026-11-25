import fs from 'node:fs';
import path from 'node:path';

const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'acceptance', 'app-slice');
fs.mkdirSync(out, { recursive: true });
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const result = { startedAt: new Date().toISOString(), steps: [] };
const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
const probe = async (pathname, init = {}) => page.evaluate(async ({ url, requestInit }) => {
  const response = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json', ...(requestInit.body ? { 'content-type': 'application/json' } : {}) }, ...requestInit });
  const text = await response.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: response.status, text, json };
}, { url: pathname, requestInit: init });
const step = (name, data) => { result.steps.push({ name, ...data }); console.log(name, JSON.stringify(data).slice(0, 1200)); };
try {
  const login = await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
  if (login?.status() !== 200) throw new Error(`login ${login?.status()}`);
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', { name: '登录并进入工作台' }).click();
  await page.waitForURL('**/workbench', { timeout: 30000 });

  const active = await probe('/metaontoos-platform/ontology-kernel-api/models/active');
  step('active', { status: active.status, body: active.text.slice(0, 800) });
  const selection = { objectId: 'partner', version: '1.0', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
  const capability = await probe('/metaontoos-platform/application-api/capability', { method: 'POST', body: JSON.stringify(selection) });
  step('capability', { status: capability.status, body: capability.text.slice(0, 2000) });
  const filter = [{ propertyId: 'partner-quantity', op: 'eq', value: 8 }];
  const proposal = await probe('/metaontoos-platform/application-api/proposals', { method: 'POST', body: JSON.stringify({ ...selection, filters: filter, parameters: {}, idempotencyKey: 'seed-partner-acceptance-2' }) });
  step('proposal', { status: proposal.status, body: proposal.text.slice(0, 2000) });
  if (proposal.status === 200 && proposal.json?.id) {
    const current = await probe(`/metaontoos-platform/application-api/proposals/${proposal.json.id}`);
    step('proposal-read', { status: current.status, body: current.text.slice(0, 2000) });
    fs.writeFileSync(path.join(out, 'proposal.json'), JSON.stringify(current.json, null, 2));
  }
} catch (error) {
  step('uncaught', { message: String(error?.stack ?? error) });
}
result.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(out, 'probe-result.json'), JSON.stringify(result, null, 2));
await browser.close();
console.log(`evidence=${path.join(out, 'probe-result.json')}`);
