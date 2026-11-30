// Cold dev-login probe for GitHub #112.
// Read-only against the running local instances except for the dev-session it
// creates on purpose (that is what a login is). It never prints the host token
// or the session cookie value.

import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(dirname(dirname(here)));
const { createAccountAuthHandler } = await import(
  pathToFileURL(join(root, 'integrations', 'dsh-workbench', 'src', 'account-auth-host.mjs')).href
);

const privatePath = 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
const raw = JSON.parse(await readFile(privatePath, 'utf8'));
if (typeof raw.apiToken !== 'string' || raw.apiToken.length !== 64 || !Number.isInteger(raw.port)) {
  throw new Error('the private development config is not the expected platform config');
}
if (typeof raw.webOrigin !== 'string' || !raw.webOrigin.startsWith('http')) {
  throw new Error('the private development config has no platform web origin');
}
const apiOrigin = `http://127.0.0.1:${raw.port}`;
const webOrigin = raw.webOrigin;
// Same shape start-personal-runtime.mjs:15 checks before it boots the gateway.
const hostConfig = { origin: apiOrigin, token: raw.apiToken, authMode: 'account' };
const prefix = '/metaontoos-platform/auth';
const readinessPath = '/metaontoos-platform/personal-runtime';
const rows = [];
const record = (stage, ms, detail) => {
  rows.push({ stage, ms: Math.round(ms), detail });
  console.log(`  ${String(Math.round(ms)).padStart(7)}ms  ${stage}  ${detail ?? ''}`);
};

const now = () => Number(process.hrtime.bigint() / 1_000n) / 1000;
async function timed(stage, run) {
  const started = now();
  const result = await run();
  record(stage, now() - started, result.detail);
  return result;
}

// ---------------------------------------------------------------- 1. identity
// The platform refuses a dev-session unless Origin is the configured web origin
// (403 仅允许当前平台的同源操作 otherwise), which is exactly what the 3103 host sends.
console.log('== 1. identity path against the live platform (warm) ==');
const hostHeaders = { Authorization: `Bearer ${hostConfig.token}` };
const webHeaders = { ...hostHeaders, Origin: webOrigin };

const configProbe = await timed('/api/auth/config', async () => {
  const res = await fetch(`${apiOrigin}/api/auth/config`, { headers: hostHeaders, signal: AbortSignal.timeout(30000) });
  return { res, detail: `${res.status} ${res.headers.get('content-type')}` };
});
await configProbe.res.text();

await timed('/api/auth/session (no cookie)', async () => {
  const res = await fetch(`${apiOrigin}/api/auth/session`, { headers: hostHeaders, signal: AbortSignal.timeout(30000) });
  return { res, detail: `${res.status}` };
});

await timed('POST /api/auth/dev-session (foreign origin)', async () => {
  const res = await fetch(`${apiOrigin}/api/auth/dev-session`, {
    method: 'POST',
    headers: { ...hostHeaders, Origin: apiOrigin, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(30000),
  });
  return { res, detail: `${res.status} ${(await res.text()).slice(0, 80)}` };
});

const devSession = await timed('POST /api/auth/dev-session', async () => {
  const res = await fetch(`${apiOrigin}/api/auth/dev-session`, {
    method: 'POST',
    headers: { ...webHeaders, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(60000),
  });
  return { res, detail: `${res.status}` };
});
const sessionSetCookie = devSession.res.headers.getSetCookie?.() ?? [];
const sessionBody = await devSession.res.json().catch(() => undefined);
record('dev-session body', 0, `account=${sessionBody?.user?.email ?? 'n/a'}; cookies=${sessionSetCookie.length}`);

await timed('/api/shared/state (no cookie)', async () => {
  const res = await fetch(`${apiOrigin}/api/shared/state`, { headers: hostHeaders, signal: AbortSignal.timeout(30000) });
  return { res, detail: `${res.status}` };
});

// ------------------------------------------------- 2. host with a fake runtime
// The handler is wired exactly like personal-runtime-gateway.mjs:73: config points at the
// platform API, origin() is the public web origin, and personalRuntime turns the progress
// page on. The 3103 port itself belongs to the live gateway, so the probe binds a spare port
// and reads the page from there while the redirect keeps the production web origin.
console.log('== 2. account-auth host with personalRuntime + simulated cold boot ==');
const coldMs = Number(process.env.PROBE_COLD_MS || 3000);
const readyAt = now() + coldMs;
let readinessHits = 0;
const handler = createAccountAuthHandler({
  config: hostConfig,
  authorize: () => 401,
  origin: () => webOrigin,
  authenticatedUrl: url => url,
  personalRuntime: true,
});
const host = createServer((req, res) => {
  const path = (req.url || '').split('?')[0];
  if (path === readinessPath) {
    readinessHits += 1;
    const ready = now() >= readyAt;
    res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(ready ? { status: 'ready', accountId: 'probe' } : { status: 'starting' }));
    return;
  }
  void handler(req, res);
});
await new Promise(done => host.listen(0, '127.0.0.1', done));
host.url = `http://127.0.0.1:${host.address().port}`;
console.log(`  host on ${host.url}, web origin ${webOrigin}, simulated cold boot ${coldMs}ms`);

const login = await timed('GET /auth/dev-login (personal, redirect manual)', async () => {
  const res = await fetch(`${host.url}${prefix}/dev-login`, {
    redirect: 'manual',
    headers: { Accept: 'text/html', Origin: webOrigin },
    signal: AbortSignal.timeout(30000),
  });
  return { res, detail: `${res.status} -> ${res.headers.get('location')}` };
});
const loginLocation = login.res.headers.get('location');
const startCookie = (login.res.headers.getSetCookie?.() ?? []).map(value => value.split(';', 1)[0]).join('; ');

const page = await timed('GET /auth/dev-login/starting', async () => {
  const res = await fetch(`${host.url}${prefix}/dev-login/starting`, {
    headers: { Accept: 'text/html', Cookie: startCookie },
    signal: AbortSignal.timeout(30000),
  });
  return { res, detail: `${res.status} ${res.headers.get('content-type')}` };
});
const pageBody = await page.res.text();
const nonce = /script-src 'nonce-([a-z0-9]+)'/.exec(page.res.headers.get('content-security-policy') || '')?.[1];

// The page's own loop: relative readiness poll, then location.replace(landing).
const pollStarted = now();
let polls = 0;
let landed = false;
while (now() - pollStarted < 30000) {
  polls += 1;
  const res = await fetch(`${host.url}${readinessPath}`, {
    headers: { Accept: 'application/json', Cookie: startCookie },
    signal: AbortSignal.timeout(20000),
  });
  const payload = await res.json().catch(() => ({}));
  if (res.status === 200 && payload.status === 'ready') {
    landed = true;
    break;
  }
  await new Promise(done => setTimeout(done, 300));
}
const pollMs = now() - pollStarted;
record('progress page poll -> ready', pollMs, `polls=${polls} landed=${landed}`);

const session = await timed('GET /auth/session with the minted cookie', async () => {
  const res = await fetch(`${host.url}${prefix}/session`, {
    headers: { Cookie: startCookie },
    signal: AbortSignal.timeout(30000),
  });
  const payload = await res.json().catch(() => ({}));
  return { res, detail: `${res.status} account=${payload?.account?.email ?? payload?.user?.email ?? 'n/a'}` };
});

// ------------------------------------------------------------- 3. assertions
console.log('== 3. assertions ==');
const devLoginMs = rows.find(row => row.stage.startsWith('GET /auth/dev-login'))?.ms ?? Number.NaN;
const checks = [
  ['dev-login answers 303', login.res.status === 303],
  ['dev-login lands on the progress page', loginLocation === `${webOrigin}${prefix}/dev-login/starting`],
  ['dev-login minted one session cookie', startCookie.length > 0],
  ['dev-login does not wait for the cold boot', devLoginMs < 1500 && coldMs >= 1500],
  ['progress page is html', (page.res.headers.get('content-type') || '').startsWith('text/html')],
  ['progress page is not cached', page.res.headers.get('cache-control') === 'no-store'],
  ['progress page carries a nonce CSP', Boolean(nonce)],
  ['progress page script has the same nonce', pageBody.includes(`nonce="${nonce}"`)],
  ['progress page polls the readiness endpoint', pageBody.includes(`fetch('${readinessPath}'`)],
  ['progress page lands on the workbench', pageBody.includes(JSON.stringify(`${webOrigin}/workbench`))],
  ['progress page never calls the backend port', !pageBody.includes(`:${raw.port}`)],
  ['the minted session is live', session.res.status === 200],
  ['the poll reached ready', landed],
];
for (const [name, ok] of checks) console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`);
const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
record(
  'cold-login shape',
  0,
  `a single redirect would have blocked ${coldMs}ms; the progress page arrives in ${devLoginMs}ms and lands ${Math.round(pollMs)}ms later`,
);

host.close();
const output = {
  generatedAt: new Date().toISOString(),
  platformApi: apiOrigin,
  webOrigin,
  simulatedColdBootMs: coldMs,
  readinessHits,
  rows,
  checks: Object.fromEntries(checks),
  failed,
};
await writeFile(join(here, 'probe-cold-login.json'), `${JSON.stringify(output, null, 2)}\n`);
if (failed.length) {
  console.error(`FAILED: ${failed.join(' | ')}`);
  process.exitCode = 1;
} else {
  console.log('cold-login probe passed');
}
