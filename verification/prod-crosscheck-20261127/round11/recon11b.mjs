// Round11 recon 2: asset candidates for a throwaway columnar snapshot + semantic status shape.
const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const login = await fetch(BASE + PREFIX + '/auth/dev-login', { redirect: 'manual', headers: { origin: BASE } });
const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('metaontoos_session='));
async function get(path) {
  const r = await fetch(BASE + PREFIX + path, { headers: { accept: 'application/json', cookie, 'x-metaontoos-account-match': ACCOUNT } });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* noop */ }
  return { status: r.status, json, text };
}
const assets = await get('/data-api/assets?page=1&pageSize=20');
const items = assets.json?.items ?? [];
console.log('assets', assets.status, 'count', items.length, 'summary', JSON.stringify(assets.json?.summary));
console.log(JSON.stringify(items.slice(0, 12).map((a) => ({ id: a.assetId ?? a.id, kind: a.kind ?? a.assetKind, name: a.name, rowCount: a.rowCount, status: a.status })), null, 1));
const columnar = await get('/data-api/columnar');
const snaps = columnar.json?.items ?? [];
console.log('columnar', columnar.status, 'count', snaps.length);
console.log(JSON.stringify(snaps.slice(0, 10).map((s) => ({ id: s.id, kind: s.sourceKind, source: s.sourceName, rows: s.rowCount })), null, 1));
const sem = await get('/semantic-data-api/status');
console.log('semantic', sem.status, JSON.stringify(sem.json));
console.log('snapshot-full', JSON.stringify((columnar.json?.items ?? []).map((s) => ({ id: s.id, sourceKind: s.sourceKind, sourceId: s.sourceId, rows: s.rowCount })), null, 1));
