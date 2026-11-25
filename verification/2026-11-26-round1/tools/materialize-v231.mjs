// Materialize one real mapping run against the active v23.1 model, using the existing BOM plan.
// This is an environment/data operation (no product code change) and is fully evidenced.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser = await chromium.launch({headless: true});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'networkidle', timeout: 30000});
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', {name: '登录并进入工作台'}).click();
await page.waitForURL('**/workbench', {timeout: 30000});
await page.waitForTimeout(1200);

const call = async (method, url, body) => page.evaluate(async ({method, url, body}) => {
  const response = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body === undefined ? undefined : {'content-type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* raw */ }
  return {status: response.status, body: parsed ?? text};
}, {method, url, body});

const base = '/metaontoos-platform/semantic-data-api';
const previous = await call('GET', `${base}/mapping/runs/3172c93f-396f-4d75-bb05-49c933f14713`);
const active = await call('GET', '/metaontoos-platform/ontology-kernel-api/models/active');
if (previous.status !== 200) throw new Error(`run read failed: ${previous.status} ${JSON.stringify(previous.body)}`);
if (active.status !== 200) throw new Error(`model read failed: ${active.status}`);
const plan = previous.body.plan;
plan.model = {modelId: active.body.definition.modelId, version: active.body.definition.version, digest: active.body.digest};
const check = await call('POST', `${base}/mapping/checks`, {requestId: randomUUID(), plan, previousRunId: previous.body.id});
const evidence = {checkedAt: new Date().toISOString(), plan, previous: {id: previous.body.id, status: previous.body.status, revision: previous.body.revision}, active: {version: plan.model.version, digest: plan.model.digest}, check};
let applied = null;
if (check.status === 200 && ['ready', 'blocked'].includes(check.body.status)) {
  applied = await call('POST', `${base}/mapping/runs/${check.body.id}/apply`, {revision: check.body.revision});
  evidence.apply = applied;
}
const objects = await call('GET', '/metaontoos-platform/semantic-data-api/objects?page=1&pageSize=5');
evidence.objectsAfter = objects;
const outDir = path.join(here, '../fixes/mapping');
fs.mkdirSync(outDir, {recursive: true});
fs.writeFileSync(path.join(outDir, 'v231-materialize.json'), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({
  checkStatus: check.status, run: check.body?.id, runStatus: check.body?.status, issues: check.body?.issues?.length,
  applyStatus: applied?.status, applyBody: applied?.body, objectsStatus: objects.status,
  objectTotal: objects.body?.total ?? objects.body?.items?.length,
}, null, 2));
await browser.close();
