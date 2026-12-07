// Round11 availability monitor: 15-minute, low-rate health sampling through the 3103 host.
// Writes JSONL samples + summary; the session cookie stays in memory only.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = path.join(import.meta.dirname, 'evidence-api11');
fs.mkdirSync(OUT, { recursive: true });
const DURATION_MS = 15 * 60 * 1000;
const TICK_MS = 20 * 1000;

const login = await fetch(BASE + PREFIX + '/auth/dev-login', { redirect: 'manual', headers: { origin: BASE } });
const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('metaontoos_session='));
if (!cookie) { console.error('login failed', login.status); process.exit(2); }

const endpoints = [
  ['semantic-status', PREFIX + '/semantic-data-api/status'],
  ['dsh-runtime', PREFIX + '/dsh-runtime'],
  ['data-assets', PREFIX + '/data-api/assets?page=1&pageSize=5'],
  ['shared-history', PREFIX + '/shared-api/history?limit=1'],
];

const jsonl = path.join(OUT, 'availability15m.jsonl');
fs.writeFileSync(jsonl, '');
const samples = [];
const failures = [];
let idx = 0;
const startedAt = new Date();

async function once(name, url) {
  const t0 = Date.now();
  try {
    const r = await fetch(BASE + url, {
      headers: { accept: 'application/json', cookie, 'x-metaontoos-account-match': ACCOUNT },
      signal: AbortSignal.timeout(10000),
    });
    await r.text();
    return { at: new Date().toISOString(), name, status: r.status, ms: Date.now() - t0 };
  } catch (e) {
    return { at: new Date().toISOString(), name, status: 0, ms: Date.now() - t0, error: String(e?.name ?? e?.message ?? e) };
  }
}

console.log('monitor start', startedAt.toISOString(), 'durationMin', DURATION_MS / 60000);
while (Date.now() - startedAt.getTime() < DURATION_MS) {
  const [name, url] = endpoints[idx % endpoints.length];
  idx += 1;
  let s = await once(name, url);
  if (s.status === 503) {
    s.retryAfterMs = 2000;
    await new Promise((r) => setTimeout(r, 2000));
    s.retry = await once(name, url);
  }
  samples.push(s);
  fs.appendFileSync(jsonl, JSON.stringify(s) + '\n');
  if (s.status === 0 || s.status >= 500) failures.push(s);
  const remaining = DURATION_MS - (Date.now() - startedAt.getTime());
  if (remaining <= 0) break;
  await new Promise((r) => setTimeout(r, Math.min(TICK_MS, remaining)));
}

const summary = {
  startedAt: startedAt.toISOString(),
  finishedAt: new Date().toISOString(),
  durationMinutes: DURATION_MS / 60000,
  samples: samples.length,
  byStatus: samples.reduce((acc, s) => { const k = String(s.status); acc[k] = (acc[k] ?? 0) + 1; return acc; }, {}),
  fiveXx: samples.filter((s) => s.status >= 500).length,
  fetchFailed: samples.filter((s) => s.status === 0).length,
  retries: samples.filter((s) => s.retry).length,
  failures,
};
fs.writeFileSync(path.join(OUT, 'availability15m.summary.json'), JSON.stringify(summary, null, 2));
console.log('monitor done', JSON.stringify(summary));
