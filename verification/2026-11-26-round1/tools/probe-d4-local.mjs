// Local D4 probe: AI provider failures, secret non-echo, destination policy.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
const root = process.cwd();
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const providerSecret = 'd4-local-secret-' + Date.now();
let mode = 'ok';
const seen = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  let parsed = null;
  try { parsed = JSON.parse(body); } catch {}
  seen.push({ path: req.url, model: parsed?.model, auth: Boolean(req.headers.authorization), mode });
  if (mode === 'timeout') return; // keep socket open until client deadline
  if (mode === 'rate') { res.writeHead(429, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'rate limited', key: providerSecret } })); }
  if (mode === 'fail') { res.writeHead(503, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'upstream unavailable', key: providerSecret } })); }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'OK' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
});
await new Promise((resolve) => server.listen(3138, '127.0.0.1', resolve));

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', { name: '登录并进入工作台' }).click();
await page.waitForURL('**/workbench', { timeout: 30000 });
const call = async (p, m, pathname, body) => page.evaluate(async ({ p, m, pathname, body }) => {
  const r = await fetch(`/metaontoos-platform/${p}${pathname}`, { method: m, credentials: 'same-origin', headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json, text: text.slice(0, 1000) };
}, { p, m, pathname, body });
const credentials = await call('ai-api', 'GET', '/model-credentials');
if (credentials.status !== 200 || !credentials.json?.credentials?.length) throw new Error('no credentials ' + credentials.status);
const credentialRef = credentials.json.credentials[0].id;
const created = [];
const one = async (name, config) => {
  const resource = await call('ai-api', 'POST', '/resources', { key: `d4-${name}-${Date.now()}`, kind: 'model', name: `D4 ${name}`, config });
  if (resource.status !== 200) return { name, createStatus: resource.status, createBody: resource.json };
  const id = resource.json.id;
  created.push({ id, name });
  const published = await call('ai-api', 'POST', `/resources/${id}/publish`, { revision: resource.json.revision });
  if (published.status !== 200) return { name, id, publishStatus: published.status, publishBody: published.json };
  const revision = published.json.revision;
  mode = name;
  const started = await call('ai-api', 'POST', `/resources/${id}/check`, { idempotencyKey: `d4-${name}-${Date.now()}`, selection: { kind: 'version', version: 1, revision } });
  if (started.status !== 200) return { name, id, startStatus: started.status, startBody: started.json };
  const callId = started.json.id;
  let final = started.json;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const got = await call('ai-api', 'GET', `/model-calls/${callId}`);
    if (got.status !== 200) { final = got.json; break; }
    final = got.json;
    if (['completed', 'failed', 'unknown', 'cancelled'].includes(final.status)) break;
  }
  const serialized = JSON.stringify(final);
  return { name, id, callId, status: final.status, errorCode: final.errorCode ?? null, error: final.error ?? null, output: final.output ?? null, secretLeaked: serialized.includes(providerSecret), raw: final };
};
const base = {
  description: '', mode: 'internal', protocol: 'openai-completions', modelId: 'd4-fixture', endpoint: 'http://127.0.0.1:3138/v1',
  credentialRef, capabilities: ['text'], contextLimit: 8192, maxOutputTokens: 64, parameters: {}, taskTypes: ['conversation'],
  timeoutMs: 1200, retries: 0, allowBackup: false, backup: null,
};
const results = [];
results.push(await one('ok', { ...base }));
results.push(await one('rate', { ...base }));
results.push(await one('fail', { ...base }));
results.push(await one('timeout', { ...base }));
// An unapproved local port must be rejected before any HTTP attempt.
results.push(await one('origin', { ...base, endpoint: 'http://127.0.0.1:3139/v1' }));
for (const item of created) {
  const current = await call('ai-api', 'GET', `/resources/${item.id}`);
  if (current.status === 200) await call('ai-api', 'POST', `/resources/${item.id}/status`, { revision: current.json.revision, status: 'disabled' });
}
const checks = {
  okCompleted: results[0].status === 'succeeded' && results[0].output === 'OK',
  rateCode: results[1].errorCode === 'PROVIDER_RATE_LIMITED',
  failCode: results[2].errorCode === 'PROVIDER_UNAVAILABLE',
  timeoutCode: results[3].errorCode === 'PROVIDER_TIMEOUT',
  originRejected: results[4].errorCode === 'MODEL_ORIGIN_NOT_APPROVED' || results[4].startBody?.code === 'MODEL_ORIGIN_NOT_APPROVED',
  noSecretLeak: results.every((r) => !r.secretLeaked),
  providerSawOnlyApprovedCalls: seen.length === 4 && seen.every((s) => s.auth === true),
};
const out = { verdict: Object.values(checks).every(Boolean), checks, results, seen, completedAt: new Date().toISOString() };
const dir = path.join(root, 'verification/2026-11-26-round1/acceptance/d4-local');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ verdict: out.verdict, checks, results: results.map(({ raw, ...rest }) => rest) }, null, 2));
await browser.close();
server.closeAllConnections();
await new Promise((resolve) => server.close(resolve));
if (!out.verdict) process.exit(1);
