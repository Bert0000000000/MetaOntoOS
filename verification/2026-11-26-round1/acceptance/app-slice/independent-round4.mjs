import fs from 'node:fs';
import path from 'node:path';

const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const out = path.resolve(import.meta.dirname);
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
const step = (name, data) => { result.steps.push({ name, ...data }); };
try {
  const login = await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
  if (login?.status() !== 200) throw new Error(`login ${login?.status()}`);
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', { name: '登录并进入工作台' }).click();
  await page.waitForURL('**/workbench', { timeout: 30000 });
  step('after-login', { url: page.url() });

  const active = await probe('/metaontoos-platform/ontology-kernel-api/models/active');
  step('active', { status: active.status, version: active.json?.definition?.version, revision: active.json?.revision, partnerReleases: (active.json?.definition?.sections?.releases ?? []).filter((r) => r.objectId === 'partner').map((r) => ({ version: r.version, objectId: r.objectId, scope: r.scope, publication: r.publication })) });

  for (const version of ['1.0', '1.1']) {
    const capability = await probe('/metaontoos-platform/application-api/capability', { method: 'POST', body: JSON.stringify({ objectId: 'partner', version, actionId: 'maintain-partner', flowId: 'partner-maintenance' }) });
    step(`capability-${version}`, { status: capability.status, body: capability.text.slice(0, 1200) });
  }

  const list = await probe('/metaontoos-platform/application-api/proposals?limit=20');
  step('proposals', { status: list.status, body: list.text.slice(0, 4000) });
  const proposal = await probe('/metaontoos-platform/application-api/proposals/5dc89823-dbfa-4883-bea4-aadf7bb1bcf0');
  step('proposal', { status: proposal.status, body: proposal.text.slice(0, 6000) });

  const employees = await probe('/metaontoos-platform/ai-api/employees');
  step('employees', { status: employees.status, body: employees.text.slice(0, 3000) });

  for (const version of ['1.0', '1.1']) {
    const objects = await probe(`/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=${version}&limit=1`);
    step(`objects-${version}`, { status: objects.status, body: objects.text.slice(0, 1200) });
  }
} catch (error) {
  step('uncaught', { message: String(error?.stack ?? error) });
}
result.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(out, 'independent-round4.json'), JSON.stringify(result, null, 2));
await browser.close();
