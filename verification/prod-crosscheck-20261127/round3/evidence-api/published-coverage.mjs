// Round3 published-object coverage: ontology object store vs semantic projection for every object type.
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const RAW = path.join(OUT, 'raw');
const API = 'http://127.0.0.1:3104';
const cfg = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const cookie = fs.readFileSync(path.join(RAW, 'cookies.txt'), 'utf8').match(/metaontoos_session\s+(\S+)/)?.[1];
const H = { accept: 'application/json', authorization: `Bearer ${cfg.apiToken}`, cookie: `metaontoos_session=${cookie}` };
fs.mkdirSync(RAW, { recursive: true });

const get = async (p) => {
  const r = await fetch(API + p, { headers: H });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = undefined; }
  return { status: r.status, bytes: Buffer.byteLength(t), json: j, text: t };
};
const post = async (p, body) => {
  const r = await fetch(API + p, { method: 'POST', headers: { ...H, 'content-type': 'application/json', origin: 'http://127.0.0.1:3103' }, body: JSON.stringify(body) });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = undefined; }
  return { status: r.status, bytes: Buffer.byteLength(t), json: j, text: t };
};

const active = await get('/api/ontology/kernel/models/active');
const types = active.json?.definition?.objectTypes || [];
const model = active.json?.definition?.modelId;
const version = active.json?.definition?.version;

const rowsOut = [];
for (const t of types) {
  const ontology = await post('/api/ontology/objects/query', { request: { objectId: t.id, mode: 'published', page: 1, pageSize: 1 } });
  const semantic = await get(`/api/data/semantic/objects?modelId=${encodeURIComponent(model)}&version=${encodeURIComponent(version)}&typeId=${encodeURIComponent(t.id)}&page=1&pageSize=1`);
  rowsOut.push({
    typeId: t.id,
    name: t.name ?? undefined,
    ontologyStatus: ontology.status,
    ontologyTotalRows: ontology.json?.totalRows ?? undefined,
    ontologyRows: ontology.json?.rows?.length ?? undefined,
    ontologyCode: ontology.json?.code ?? undefined,
    semanticStatus: semantic.status,
    semanticTotal: semantic.json?.pagination?.total ?? undefined,
    semanticCode: semantic.json?.code ?? undefined,
  });
}

// draft depth for the inventory type (how many rows exist to paginate at all)
const inventoryDraft = await post('/api/ontology/objects/query', { request: { objectId: 'object-poc-inventory', mode: 'draft', page: 1, pageSize: 100 } });
const inventoryTotal = inventoryDraft.json?.totalRows ?? inventoryDraft.json?.rows?.length ?? null;

const publishedRows = rowsOut.filter((r) => (r.ontologyTotalRows ?? 0) > 0);
const withStatus = (s) => rowsOut.filter((r) => r.ontologyStatus === s).length;
const summary = {
  at: new Date().toISOString(),
  model, version,
  typeCount: types.length,
  publishedTypes: publishedRows.map((r) => ({ typeId: r.typeId, totalRows: r.ontologyTotalRows })),
  publishedObjectTypes: publishedRows.length,
  publishedObjectRows: publishedRows.reduce((a, r) => a + (r.ontologyTotalRows || 0), 0),
  ontologyStatusCounts: Object.fromEntries([...new Set(rowsOut.map((r) => r.ontologyStatus))].map((s) => [s, withStatus(s)])),
  semanticNonEmpty: rowsOut.filter((r) => (r.semanticTotal ?? 0) > 0).length,
  semanticEmpty: rowsOut.filter((r) => r.semanticStatus === 200 && (r.semanticTotal ?? 0) === 0).length,
  inventoryDraftTotalRows: inventoryTotal,
  divergence: publishedRows.filter((r) => (r.semanticTotal ?? 0) === 0).map((r) => r.typeId),
};
const out = { summary, rows: rowsOut };
fs.writeFileSync(path.join(OUT, 'published-coverage.json'), JSON.stringify(out, null, 2));
fs.writeFileSync(path.join(RAW, 'published-coverage.json'), JSON.stringify(out, null, 2));
console.log('model', model, 'version', version, 'types', types.length);
console.log('published object types', summary.publishedObjectTypes, 'published rows', summary.publishedObjectRows, 'ontology statuses', JSON.stringify(summary.ontologyStatusCounts));
console.log('semantic non-empty types', summary.semanticNonEmpty, 'semantic empty 200 types', summary.semanticEmpty, 'inventory draft rows', inventoryTotal);
console.log('divergent published types (ontology rows >0, semantic total 0):', summary.divergence.join(', ') || 'none');
for (const r of publishedRows) console.log('PUB', r.typeId, 'ontology=' + r.ontologyTotalRows, 'semantic=' + r.semanticTotal);
