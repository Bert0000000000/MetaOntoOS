// Round 8 read-only discovery: find existing >=1200-row data and list data services.
// No writes. Writes only round8/evidence/discover.json.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const here = dirname(fileURLToPath(import.meta.url));
const evidenceDir = join(here, 'evidence');
mkdirSync(evidenceDir, { recursive: true });

let jar = new Map();
function remember(res) {
  for (const raw of res.headers.getSetCookie()) {
    const [pair] = raw.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }
}
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

async function call(path, { method = 'GET', headers = {}, body } = {}) {
  const res = await fetch(BASE + path, {
    method, redirect: 'manual', body,
    headers: { Accept: 'application/json', Origin: BASE, ...headers, ...(jar.size ? { Cookie: cookie() } : {}) },
  });
  remember(res);
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, headers: Object.fromEntries(res.headers), json, text };
}

const login = await call(`${PREFIX}/auth/dev-login`);
const session = await call(`${PREFIX}/auth/session`);
const account = session.json?.user?.id;
const H = account ? { 'x-metaontoos-account-match': account } : {};

const out = { login: { status: login.status, location: login.headers.location ?? null, cookieNames: [...jar.keys()] }, session: { status: session.status, user: session.json?.user ?? null } };

const services = await call(`${PREFIX}/data-api/services`, { headers: H });
out.services = { status: services.status, count: services.json?.items?.length ?? null, sources: [] };
for (const item of services.json?.items ?? []) {
  out.services.sources.push({
    id: item.id, name: item.name, status: item.status, revision: item.revision,
    source: item.definition?.source ?? item.source ?? null,
    maxRows: item.definition?.maxRows ?? null,
    columns: (item.definition?.columns ?? item.columns ?? []).slice(0, 6),
  });
}

const datasets = await call(`${PREFIX}/data-api/integration/datasets?page=1&pageSize=100`, { headers: H });
out.datasets = { status: datasets.status, keys: datasets.json ? Object.keys(datasets.json) : null, total: datasets.json?.total ?? datasets.json?.pagination?.total ?? null, top: [] };
const dsItems = datasets.json?.items ?? datasets.json?.datasets ?? [];
out.datasets.sample = dsItems.length ? Object.keys(dsItems[0]) : null;
out.datasets.top = dsItems.map(d => ({ id: d.id, name: d.name, rowCount: d.rowCount ?? d.row_count, status: d.status, kind: d.kind }))
  .sort((a, b) => Number(b.rowCount ?? 0) - Number(a.rowCount ?? 0)).slice(0, 12);

const assets = await call(`${PREFIX}/data-api/assets?page=1&pageSize=100`, { headers: H });
out.assets = { status: assets.status, total: assets.json?.pagination?.total ?? null, top: [] };
out.assets.sample = assets.json?.items?.[0] ? Object.keys(assets.json.items[0]) : null;
out.assets.top = (assets.json?.items ?? []).map(a => ({ id: a.id, name: a.name, rowCount: a.rowCount, kind: a.kind, status: a.status }))
  .sort((a, b) => Number(b.rowCount ?? 0) - Number(a.rowCount ?? 0)).slice(0, 12);

writeFileSync(join(evidenceDir, 'discover.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({
  login: out.login, sessionStatus: out.session.status, accountMasked: account ? account.slice(0, 4) + '…' : null,
  serviceCount: out.services.count, services: out.services.sources.map(s => ({ name: s.name, status: s.status, kind: s.source?.kind, sourceId: s.source?.id, modelVersion: s.source?.modelVersion, typeId: s.source?.typeId })),
  datasets: { status: out.datasets.status, total: out.datasets.total, sample: out.datasets.sample, top: out.datasets.top },
  assets: { status: out.assets.status, total: out.assets.total, top: out.assets.top },
}, null, 2));
