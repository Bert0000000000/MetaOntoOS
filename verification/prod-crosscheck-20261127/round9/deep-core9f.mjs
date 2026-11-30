// Round9: proposal digest/revision guard negatives (all must reject before any write).
import fs from 'node:fs';
import path from 'node:path';

const H = 'http://127.0.0.1:3103/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const EMAIL = process.env.METAONTOOS_EMAIL || 'admin@metaontoos.com';
const PASSWORD = process.env.METAONTOOS_PASSWORD;
const OUT = path.join(import.meta.dirname, 'evidence-core9');
const results = [];

const summarize = (v) => {
  if (v === null || v === undefined || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.slice(0, 3).map(summarize);
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'digest' && typeof x === 'string') out[k] = x.slice(0, 16) + '…';
    else out[k] = summarize(x);
  }
  return out;
};

async function call(p, init = {}, cookie = null) {
  const headers = { accept: 'application/json', 'x-metaontoos-account-match': ACCOUNT, ...(init.headers || {}) };
  if (init.body) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  if ((init.method || 'GET') !== 'GET') headers.origin = 'http://127.0.0.1:3103';
  const res = await fetch(H + p, { ...init, headers, redirect: 'manual' });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 300); }
  return { status: res.status, body, setCookie: res.headers.getSetCookie?.() || [] };
}

const login = await call('/auth/login', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
const cookie = login.setCookie.map((c) => c.split(';')[0]).join('; ');
if (login.status !== 200 || !cookie) { console.error('login failed', login.status); process.exit(1); }

async function probe(id, method, p, body) {
  const r = await call(p, body === undefined ? { method } : { method, body: JSON.stringify(body) }, cookie);
  results.push({ id, method, path: p, status: r.status, body: summarize(r.body) });
  console.log(`[${r.status}] ${id} ${method} ${p}`);
  return r;
}

const ZERO = '0'.repeat(64);

// T1: proposal list to find pending/succeeded ids + revisions.
const list = await probe('T1-proposals-list', 'POST', '/application-api/proposals/list', { limit: 10 });
const items = list.body?.items || [];
results.push({ id: 'T1b-proposal-summary', status: list.status, body: items.map((p) => ({ id: p.id, status: p.status, revision: p.revision, digest: p.digest?.slice(0, 16), objectId: p.objectId, actionId: p.actionId })) });
const pending = items.find((p) => p.status === 'pending');
const succeeded = items.find((p) => p.status === 'succeeded');

if (pending) {
  await probe('T2-confirm-pending-wrong-digest', 'POST', `/application-api/proposals/${pending.id}/confirm`,
    { digest: ZERO, revision: pending.revision, idempotencyKey: 'r9-confirm-neg-1' });
  await probe('T3-execute-pending', 'POST', `/application-api/proposals/${pending.id}/execute`,
    { digest: ZERO, revision: pending.revision, idempotencyKey: 'r9-execute-neg-1' });
}
if (succeeded) {
  await probe('T4-compensate-succeeded-wrong-digest', 'POST', `/application-api/proposals/${succeeded.id}/compensate`,
    { digest: ZERO, revision: succeeded.revision, idempotencyKey: 'r9-compensate-neg-1' });
  await probe('T5-execute-succeeded', 'POST', `/application-api/proposals/${succeeded.id}/execute`,
    { digest: ZERO, revision: succeeded.revision, idempotencyKey: 'r9-execute-neg-2' });
}

// T6: verify proposals list unchanged (no state transitions from rejected calls).
const after = await probe('T6-proposals-list-after', 'POST', '/application-api/proposals/list', { limit: 10 });
results.push({ id: 'T6b-status-compare', status: after.status, body: {
  before: items.map((p) => `${p.id}:${p.status}:${p.revision}`),
  after: (after.body?.items || []).map((p) => `${p.id}:${p.status}:${p.revision}`),
} });

fs.writeFileSync(path.join(OUT, 'deep6.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.log(`wrote deep6.json (${results.length} results)`);
