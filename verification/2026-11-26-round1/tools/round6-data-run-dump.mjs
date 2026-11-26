import { openSession } from './round6-data-lib.mjs';
const runs = {
  v1: 'afb3071a-e4e1-4c2b-b653-aaa4cdca8e7b',
  v2: '70a3fd61-ff89-4e47-aaf1-a4f1e468f780',
  v3conflict: 'eedfdafd-c220-45d2-b272-2ce1ccef424f',
  v4: '56795ade-b424-411f-8bcb-3faf4fc8a3fd',
  v5: '60586b29-2039-4a93-82da-ac9bd78dc1fd',
};
const { call } = await openSession();
const out = {};
for (const [name, id] of Object.entries(runs)) {
  const r = await call('semantic-data-api', 'GET', `/mapping/runs/${id}`);
  const b = r.body || {};
  out[name] = {
    status: r.status,
    code: b.code ?? null,
    message: b.message ?? null,
    body: r.status === 200 ? {
      id: b.id, status: b.status, revision: b.revision, planDigest: b.planDigest,
      summary: b.summary, issueCodes: (b.issues || []).map((i) => i.code),
      outcome: b.outcome ?? null, createdAt: b.createdAt, updatedAt: b.updatedAt,
      keys: Object.keys(b).sort(),
    } : b,
  };
}
const list = await call('semantic-data-api', 'GET', '/mapping/runs?pageSize=50');
out.list = { status: list.status, count: (list.body?.items || []).length, items: (list.body?.items || []).slice(0, 12).map((i) => ({ id: i.id, status: i.status, revision: i.revision, planDigest: i.planDigest && i.planDigest.slice(0, 16), assetId: i.assetId, datasetId: i.datasetId && i.datasetId.slice(0, 12), summary: i.summary })) };
console.log(JSON.stringify(out, null, 1));
process.exit(0);
