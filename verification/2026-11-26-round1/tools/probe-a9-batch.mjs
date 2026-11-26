// Acceptance probe: materialized objects expose a stable source batch identity
// alongside mappingRunId/planDigest/inputDigest. Writes evidence only.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '..', 'acceptance/a9-batch');
fs.mkdirSync(outDir, {recursive: true});
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

const browser = await chromium.launch({headless: true});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'networkidle', timeout: 30000});
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', {name: '登录并进入工作台'}).click();
await page.waitForSelector('text=数据中心', {timeout: 60000});
await page.waitForTimeout(1000);

const call = async (prefix, method, pathname) => page.evaluate(async ({prefix, method, pathname}) => {
  const response = await fetch(`/metaontoos-platform/${prefix}${pathname}`, {method, credentials: 'same-origin'});
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* keep raw */ }
  return {status: response.status, body: parsed ?? text};
}, {prefix, method, pathname});

const list = await call('semantic-data-api', 'GET', '/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&pageSize=5');
const items = Array.isArray(list.body?.items) ? list.body.items : [];
const checks = items.map((item) => {
  const source = item.source ?? {};
  return {
    objectId: item.objectId,
    hasBatchId: typeof source.batchId === 'string' && /^[a-f0-9]{32}$/.test(source.batchId),
    batchId: source.batchId ?? null,
    mappingRunId: source.mappingRunId ?? null,
    planDigest: source.planDigest ?? null,
    inputDigest: source.inputDigest ?? null,
  };
});
const batchIds = [...new Set(checks.map(c => c.batchId).filter(Boolean))];
const verdict = list.status === 200
  && items.length === 5
  && checks.every(c => c.hasBatchId && c.mappingRunId && c.planDigest && c.inputDigest)
  && batchIds.length === 1;
const result = {probedAt: new Date().toISOString(), status: list.status, itemCount: items.length, checks, batchIds, verdict};
fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2) + '\n');
await browser.close();
console.log(JSON.stringify(result, null, 2));
if (!verdict) process.exit(1);
