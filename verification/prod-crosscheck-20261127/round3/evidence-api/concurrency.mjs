// Round3 concurrency: 16 simultaneous dev-logins (checks sign-in serialization) and 16 mixed reads.
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const RAW = path.join(OUT, 'raw');
const UI = 'http://127.0.0.1:3103';
const API = 'http://127.0.0.1:3104';
const cfg = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
fs.mkdirSync(RAW, { recursive: true });

function jarCookie(res) {
  const list = res.headers.getSetCookie?.() || [];
  const m = list.map((c) => c.match(/^metaontoos_session=([^;]*)/)).find(Boolean);
  return m ? m[1] : null;
}
const stat = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
  return { min: s[0], p50: q(50), p95: q(95), max: s[s.length - 1], avg: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) };
};

// Phase A: 16 concurrent dev-logins, each on a fresh jar (no cookie), redirect manual.
async function loginOnce(i) {
  const t0 = performance.now();
  const res = await fetch(`${UI}/metaontoos-platform/auth/dev-login`, { redirect: 'manual' });
  const text = await res.text();
  return { i, status: res.status, ms: Math.round(performance.now() - t0), cookie: jarCookie(res), bytes: Buffer.byteLength(text) };
}
const t0 = performance.now();
const logins = await Promise.all(Array.from({ length: 16 }, (_, i) => loginOnce(i)));
const loginsWall = Math.round(performance.now() - t0);
fs.writeFileSync(path.join(RAW, 'concurrency-logins.json'), JSON.stringify({ at: new Date().toISOString(), wallMs: loginsWall, logins }, null, 2));

const cookie = logins.find((l) => l.cookie)?.cookie;
if (!cookie) throw new Error('no session cookie from concurrent logins');
const jar = `metaontoos_session=${cookie}`;
const accountMatch = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';

// Phase B: 16 concurrent mixed reads on one session.
const reads = [
  ['session', `${UI}/metaontoos-platform/auth/session`, {}],
  ['assets', `${API}/api/data/assets`, {}],
  ['services', `${API}/api/data/services`, {}],
  ['governance', `${API}/api/data/governance`, {}],
  ['runs', `${API}/api/data/integration/runs`, {}],
  ['schedules', `${API}/api/data/integration/schedules`, {}],
  ['semantic-status', `${API}/api/data/semantic/status`, {}],
  ['kernel-models', `${API}/api/data/semantic/catalog`, {}],
  ['shared-state', `${API}/api/shared/state`, {}],
  ['ai-resources', `${API}/api/ai/resources`, {}],
  ['knowledge-docs', `${API}/api/knowledge/documents`, {}],
  ['archive-model', `${API}/api/ontology/archive/model`, {}],
  ['drafts', `${API}/api/ontology/drafts`, {}],
  ['workspace-assets', `${UI}/metaontoos-platform/data-api/assets`, {}],
  ['workspace-semantic', `${UI}/metaontoos-platform/semantic-data-api/status`, {}],
  ['workspace-shared', `${UI}/metaontoos-platform/shared-api/state`, {}],
];
async function readOnce([name, url]) {
  const t0 = performance.now();
  const headers = { accept: 'application/json', authorization: `Bearer ${cfg.apiToken}`, cookie: jar };
  if (url.startsWith(UI)) headers['x-metaontoos-account-match'] = accountMatch; // gateway deletes it; the backend semantic routes reject caller identity headers
  const res = await fetch(url, { headers, redirect: 'manual' });
  const buf = Buffer.from(await res.arrayBuffer());
  return { name, url, status: res.status, ms: Math.round(performance.now() - t0), bytes: buf.length };
}
const t1 = performance.now();
const readResults = await Promise.all(reads.map(readOnce));
const readsWall = Math.round(performance.now() - t1);
fs.writeFileSync(path.join(RAW, 'concurrency-reads.json'), JSON.stringify({ at: new Date().toISOString(), wallMs: readsWall, reads: readResults }, null, 2));

const loginMs = logins.map((l) => l.ms);
const readMs = readResults.map((r) => r.ms);
const summary = {
  at: new Date().toISOString(),
  logins: { count: logins.length, statuses: logins.map((l) => l.status), wallMs: loginsWall, latency: stat(loginMs), serializationRatio: +(loginsWall / Math.max(...loginMs)).toFixed(2) },
  reads: { count: readResults.length, wallMs: readsWall, latency: stat(readMs), statuses: Object.fromEntries([...new Set(readResults.map((r) => r.status))].map((s) => [s, readResults.filter((r) => r.status === s).length])), errors5xx: readResults.filter((r) => r.status >= 500).length, conflicts409: readResults.filter((r) => r.status === 409).length },
  verdict: 'PASS',
};
summary.verdict = logins.every((l) => l.status === 303) && readResults.every((r) => [200, 401].includes(r.status)) ? 'PASS' : 'FAIL';
fs.writeFileSync(path.join(OUT, 'concurrency.json'), JSON.stringify({ summary, logins, reads: readResults }, null, 2));
console.log('logins:', JSON.stringify(summary.logins));
console.log('reads :', JSON.stringify(summary.reads));
console.log(`CONCURRENCY ${summary.verdict}`);
