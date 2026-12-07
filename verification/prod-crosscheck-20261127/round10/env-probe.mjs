// Round 10 environment probe (read-only): is the stale runningRevision a real stale build,
// or only a stale receipt label? Answers with (a) dev-login session, (b) host-contract probes
// that only pass when the fd575641 host fixes are loaded, (c) served HTML/JS cache metadata.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'evidence-ui10');
const BASE = 'http://127.0.0.1:3103';
const P = '/metaontoos-platform';

const out = { generatedAt: new Date().toISOString(), base: BASE, steps: {} };

async function get(url, opts = {}) {
  const res = await fetch(url, { redirect: 'manual', ...opts });
  const text = await res.text().catch(() => '');
  return { status: res.status, headers: Object.fromEntries(res.headers.entries()), body: text };
}

// 1. dev-login -> cookie
const login = await get(`${BASE}${P}/auth/dev-login`);
const setCookie = login.headers['set-cookie'] ?? '';
const cookie = setCookie.split(';')[0];
out.steps.login = { status: login.status, location: login.headers.location ?? null, cookiePresent: /metaontoos_session=/.test(cookie) };

const H = { cookie, accept: 'application/json' };

// 2. host-contract probes: these behaviours exist only in fd575641 (working tree at 14:37-14:41)
const columnarOk = await get(`${BASE}${P}/data-api/columnar?sourceKind=compute-result`, { headers: H });
const columnarBad = await get(`${BASE}${P}/data-api/columnar?sourceKind=bogus`, { headers: H });
const historyOk = await get(`${BASE}${P}/shared-api/history?limit=5`, { headers: H });
const historyBad = await get(`${BASE}${P}/shared-api/history?limit=0`, { headers: H });
const sharedState = await get(`${BASE}${P}/shared-api/state`, { headers: H });
out.steps.hostContracts = {
  'columnar?sourceKind=compute-result': { status: columnarOk.status, head: columnarOk.body.slice(0, 160) },
  'columnar?sourceKind=bogus': { status: columnarBad.status, head: columnarBad.body.slice(0, 160) },
  'shared-api/history?limit=5': { status: historyOk.status, head: historyOk.body.slice(0, 160) },
  'shared-api/history?limit=0': { status: historyBad.status, head: historyBad.body.slice(0, 160) },
  'shared-api/state': { status: sharedState.status, bytes: sharedState.body.length },
};
out.steps.verdict = {
  computeResultAccepted: columnarOk.status === 200 && columnarBad.status === 400,
  sharedHistoryQueryAccepted: historyOk.status === 200 && historyBad.status === 400,
};

// 3. served shell + client asset cache metadata
const page = await get(`${BASE}/workbench`, { headers: { accept: 'text/html' } });
const assetMatch = [...page.body.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(m => m[1]);
out.steps.shell = {
  status: page.status,
  bytes: page.body.length,
  cacheControl: page.headers['cache-control'] ?? null,
  etag: page.headers.etag ?? null,
  lastModified: page.headers['last-modified'] ?? null,
  assets: assetMatch.slice(0, 12),
};
const assets = [];
for (const rel of assetMatch.filter(a => a.endsWith('.js')).slice(0, 6)) {
  const url = new URL(rel, BASE).toString();
  const res = await get(url);
  assets.push({
    url: url.replace(BASE, ''),
    status: res.status,
    bytes: res.body.length,
    etag: res.headers.etag ?? null,
    lastModified: res.headers['last-modified'] ?? null,
    cacheControl: res.headers['cache-control'] ?? null,
    markers: {
      'metaontoos-home': res.body.includes('metaontoos-home'),
      'moo-home--orbit': res.body.includes('moo-home--orbit'),
      'moo-shared-main': res.body.includes('moo-shared-main'),
      'moo-data-work-nav': res.body.includes('moo-data-work-nav'),
      'application-authoring-list-item': res.body.includes('application-authoring-list-item'),
    },
  });
}
out.steps.assets = assets;

// 4. API revision label surfaces
const dshVersion = await get(`${BASE}${P}/dsh-api/version`, { headers: H });
out.steps.dshVersion = { status: dshVersion.status, head: dshVersion.body.slice(0, 240) };

await mkdir(OUT, { recursive: true });
await writeFile(path.join(OUT, 'env-probe.json'), JSON.stringify(out, null, 2), 'utf8');
console.log(JSON.stringify({ verdict: out.steps.verdict, shell: out.steps.shell.status, assets: assets.map(a => ({ url: a.url, status: a.status, bytes: a.bytes, etag: a.etag })), hostContracts: Object.fromEntries(Object.entries(out.steps.hostContracts).map(([k, v]) => [k, v.status])), dshVersion: out.steps.dshVersion }, null, 2));
