// Round3 rate limit: a throw-away session fires 122 kernel/model reads within one 60s window.
// Expects the first 120 to be 2xx and later calls to be 429 RATE_LIMITED with Retry-After,
// then proves the main session bucket is unaffected (per-cookie keying).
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
async function login() {
  const res = await fetch(`${UI}/metaontoos-platform/auth/dev-login`, { redirect: 'manual' });
  return jarCookie(res);
}
const burnCookie = await login();
if (!burnCookie) throw new Error('no burn session');
const mainJar = fs.readFileSync(path.join(RAW, 'cookies.txt'), 'utf8').match(/metaontoos_session\s+(\S+)/)?.[1];
if (!mainJar) throw new Error('no main cookie');

const hit = async (cookie, label) => {
  const t0 = performance.now();
  const res = await fetch(`${API}/api/data/semantic/catalog`, {
    headers: { accept: 'application/json', authorization: `Bearer ${cfg.apiToken}`, cookie: `metaontoos_session=${cookie}` },
  });
  const text = await res.text();
  return { label, status: res.status, ms: Math.round(performance.now() - t0), retryAfter: res.headers.get('retry-after'), code: (() => { try { return JSON.parse(text).code; } catch { return undefined; } })(), body: text.slice(0, 160) };
};

const rows = [];
for (let i = 0; i < 122; i += 1) rows.push(await hit(burnCookie, `burn-${i + 1}`));
const first429 = rows.findIndex((r) => r.status === 429);
const burnSummary = {
  total: rows.length,
  ok2xx: rows.filter((r) => r.status >= 200 && r.status < 300).length,
  first429At: first429 + 1,
  after429: rows.slice(first429).map((r) => ({ status: r.status, code: r.code, retryAfter: r.retryAfter })),
  ms: rows.map((r) => r.ms),
};
const isolation = await hit(mainJar, 'main-after-burn');
fs.writeFileSync(path.join(RAW, 'ratelimit.json'), JSON.stringify({ at: new Date().toISOString(), burnSummary, isolation }, null, 2));

const checks = [
  { id: 'burst125.2xx', ok: burnSummary.ok2xx === 120, got: burnSummary.ok2xx, want: 120 },
  { id: 'first429', ok: burnSummary.first429At === 121, got: burnSummary.first429At, want: 121 },
  { id: 'allAfter429', ok: burnSummary.after429.every((r) => r.status === 429), got: burnSummary.after429.map((r) => r.status).join(','), want: '429' },
  { id: 'code.RATE_LIMITED', ok: burnSummary.after429.every((r) => r.code === 'RATE_LIMITED'), got: burnSummary.after429.map((r) => r.code).join(','), want: 'RATE_LIMITED' },
  { id: 'retry-after', ok: burnSummary.after429.every((r) => r.retryAfter), got: burnSummary.after429.map((r) => r.retryAfter).join(','), want: 'present' },
  { id: 'isolation.main', ok: isolation.status === 200, got: isolation.status, want: 200 },
];
const out = { at: new Date().toISOString(), checks, pass: checks.filter((c) => c.ok).length, fail: checks.filter((c) => !c.ok).length, burnSummary, isolation: { status: isolation.status, ms: isolation.ms } };
fs.writeFileSync(path.join(OUT, 'ratelimit.json'), JSON.stringify(out, null, 2));
for (const c of checks) console.log(c.ok ? 'PASS' : 'FAIL', c.id, c.got, '(want ' + c.want + ')');
console.log(`RATELIMIT PASS=${out.pass} FAIL=${out.fail}`);
