// Read-only C6 evidence check: list compute definition and its runs through the host data API.
import fs from 'node:fs';
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', { name: '登录并进入工作台' }).click();
await page.waitForURL('**/workbench', { timeout: 30000 });
const call = async (method, path) => page.evaluate(async ({ method, path }) => {
  const response = await fetch(`/metaontoos-platform/data-api${path}`, { method, credentials: 'same-origin' });
  const text = await response.text();
  let body; try { body = JSON.parse(text); } catch { body = text.slice(0, 500); }
  return { status: response.status, body };
}, { method, path });
const definitionId = 'c9d0a542-0e27-48f4-b950-77befbabfd85';
const definition = await call('GET', `/compute/definitions/${definitionId}`);
const runs = await call('GET', `/compute/runs?definitionId=${definitionId}&limit=10`);
const summary = (runs.body.items ?? []).map((run) => ({
  id: run.id,
  status: run.status,
  requestId: run.evidence?.requestId,
  definition: run.evidence?.definition,
  output: run.evidence?.output,
  sources: run.evidence?.sources,
  startedAt: run.startedAt,
  finishedAt: run.finishedAt,
}));
const out = { checkedAt: new Date().toISOString(), definition: { status: definition.status, id: definition.body.id, revision: definition.body.revision, digest: definition.body.digest, name: definition.body.name, definition: definition.body.definition }, runsStatus: runs.status, runCount: summary.length, runs: summary };
fs.writeFileSync('verification/2026-11-26-round1/acceptance/c6-compute/independent-runs.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
await browser.close();
