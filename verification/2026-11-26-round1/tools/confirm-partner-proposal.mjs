import fs from 'node:fs';
import path from 'node:path';

const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'acceptance', 'app-slice');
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

  const list = await probe('/metaontoos-platform/application-api/proposals/list', { method: 'POST', body: JSON.stringify({ limit: 20 }) });
  step('list', { status: list.status, body: list.text.slice(0, 1500) });
  const item = (list.json?.items ?? []).find((entry) => entry.selection?.objectId === 'partner' && entry.selection?.version === '1.1' && entry.status === 'pending');
  if (!item) throw new Error('pending partner proposal not found');
  const current = await probe(`/metaontoos-platform/application-api/proposals/${item.id}`);
  step('read', { status: current.status, body: current.text.slice(0, 1500) });
  const proposal = current.json?.proposal ?? current.json;
  const digest = proposal?.digest;
  const revision = proposal?.revision;
  if (typeof digest !== 'string' || !Number.isSafeInteger(revision)) throw new Error('proposal digest/revision missing');
  const confirm = await probe(`/metaontoos-platform/application-api/proposals/${item.id}/confirm`, { method: 'POST', body: JSON.stringify({ digest, revision, idempotencyKey: 'seed-partner-confirm-11' }) });
  step('confirm', { status: confirm.status, body: confirm.text.slice(0, 1500) });
  const confirmed = confirm.json?.proposal ?? confirm.json;
  const nextRevision = confirmed?.revision;
  if (confirm.status !== 200 || !Number.isSafeInteger(nextRevision)) throw new Error('confirm failed');
  const execute = await probe(`/metaontoos-platform/application-api/proposals/${item.id}/execute`, { method: 'POST', body: JSON.stringify({ digest, revision: nextRevision, idempotencyKey: 'seed-partner-execute-11' }) });
  step('execute', { status: execute.status, body: execute.text.slice(0, 2000) });
  const after = await probe(`/metaontoos-platform/application-api/proposals/${item.id}`);
  step('after', { status: after.status, body: after.text.slice(0, 1500) });
  const capability = await probe('/metaontoos-platform/application-api/capability', { method: 'POST', body: JSON.stringify({ objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' }) });
  step('capability-after', { status: capability.status, body: capability.text.slice(0, 1000) });
} catch (error) {
  step('uncaught', { message: String(error?.stack ?? error) });
}
result.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(out, 'confirm-result.json'), JSON.stringify(result, null, 2));
await browser.close();
console.log(`evidence=${path.join(out, 'confirm-result.json')}`);
