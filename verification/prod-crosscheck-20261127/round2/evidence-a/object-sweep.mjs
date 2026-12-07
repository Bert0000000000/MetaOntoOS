import { readFile, writeFile } from 'node:fs/promises';
const dir = new URL('.', import.meta.url).pathname.replace(/^\//, '');
const token = JSON.parse(await readFile(dir + 'token.json', 'utf8')).apiToken;
const cookie = process.env.PROBE_COOKIE || 'metaontoos_session=9p7WHAHNnPPXHGwR1GL9TB_JnTWDOqdaoaM36_qcf-U';
const archive = JSON.parse(await readFile(dir + 'b14-archive-model.body.json', 'utf8'));
const model = archive.model || archive;
const types = (model.working?.objects || model.objects || []).map(o => o.id);
const base = 'http://127.0.0.1:3104';
const origin = 'http://127.0.0.1:3103';
async function query(body) {
  const started = Date.now();
  const res = await fetch(base + '/api/ontology/objects/query', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, ms: Date.now() - started, bytes: text.length, json, text };
}
const rows = [];
for (const objectId of types) {
  const draft = await query({ request: { objectId, mode: 'draft', pageSize: 1 } });
  const published = await query({ request: { objectId, mode: 'published', pageSize: 1 } });
  rows.push({
    objectId,
    draft: { status: draft.status, ms: draft.ms, bytes: draft.bytes, items: Array.isArray(draft.json?.items) ? draft.json.items.length : null, complete: draft.json?.complete ?? null, error: draft.json?.code ?? null },
    published: { status: published.status, ms: published.ms, items: Array.isArray(published.json?.items) ? published.json.items.length : null, error: published.json?.code ?? null, message: published.json?.message ?? null },
  });
}
const boundaries = [];
const boundaryCases = [
  ['page-max', { objectId: 'partner', mode: 'draft', page: 50000, pageSize: 100 }],
  ['page-over', { objectId: 'partner', mode: 'draft', page: 50001 }],
  ['page-zero', { objectId: 'partner', mode: 'draft', page: 0 }],
  ['ten-filters', { objectId: 'partner', mode: 'draft', filters: Array.from({ length: 10 }, (_, i) => ({ propertyId: 'p' + i, op: 'eq', value: 'x' })) }],
  ['aggregate-count', { objectId: 'partner', mode: 'draft', aggregates: [{ op: 'count', propertyId: 'name' }] }],
  ['sort-valid', { objectId: 'partner', mode: 'draft', sort: [{ propertyId: 'name', direction: 'asc' }] }],
  ['sort-bad-direction', { objectId: 'partner', mode: 'draft', sort: [{ propertyId: 'name', direction: 'up' }] }],
  ['filter-control-char', { objectId: 'partner', mode: 'draft', filters: [{ propertyId: 'name', op: 'eq', value: 'a\u0007b' }] }],
];
for (const [name, request] of boundaryCases) {
  const r = await query({ request });
  boundaries.push({ name, status: r.status, error: r.json?.code ?? null, message: r.json?.message ?? null, items: Array.isArray(r.json?.items) ? r.json.items.length : null });
}
await writeFile(dir + 'results-object-sweep.json', JSON.stringify({ types: types.length, rows, boundaries }, null, 2));
const ok = rows.filter(r => r.draft.status === 200).length;
const pub = rows.filter(r => r.published.status === 200).length;
console.log('object types', types.length, 'draft200', ok, 'published200', pub);
for (const r of rows) console.log(r.objectId.padEnd(52), 'draft', r.draft.status, String(r.draft.items ?? '').padEnd(3), 'pub', r.published.status, r.published.error ?? '');
for (const b of boundaries) console.log(b.name.padEnd(22), b.status, b.error ?? '', b.message ?? '');
