// Round6 C2/C10 context probe: import an isolated CSV asset, then read mapping context.
// Writes only acceptance/round6-probes/data/*.json. No product changes.
import { here, openSession, save, brief } from './round6-data-lib.mjs';

const stamp = Date.now();
const csv = [
  '编号,名称,金额',
  'R6-1001,Alpha,100',
  'R6-1002,Beta,200',
  'R6-1003,Gamma,300',
].join('\n');
const name = `round6-orders-${stamp}.csv`;

const { call } = await openSession();
const imported = await call('data-api', 'POST', '/integration/imports', {
  requestId: crypto.randomUUID(),
  files: [{ name, base64: Buffer.from(csv, 'utf8').toString('base64') }],
});
const importedBrief = brief(imported.body);
console.error('IMPORT', imported.status, JSON.stringify(importedBrief).slice(0, 1200));

const context = await call('semantic-data-api', 'GET', '/mapping/context');
const body = context.body || {};
const assets = (body.sources || body.assets || []).filter((s) => s.kind === 'asset');
const assetIds = imported.body?.assetIds || [];
const mine = assets.filter((s) => assetIds.includes(s.assetId));
const types = (body.targets || []).map((t) => ({
  modelId: t.modelId, version: t.version, digest: t.digest, typeId: t.typeId, name: t.name,
  identityProperties: (t.properties || []).filter((p) => p.identity).map((p) => p.id),
  properties: (t.properties || []).map((p) => ({ id: p.id, name: p.name, kind: p.kind, required: p.required })),
}));
save(`c2-context-${stamp}.json`, { stamp, name, imported: importedBrief, mappingContextStatus: context.status, assets: mine, targetCount: types.length, types });
console.log(JSON.stringify({
  stamp, name,
  importStatus: imported.status,
  assetIds,
  asset: mine[0] && { assetId: mine[0].assetId, datasetId: mine[0].datasetId, sourceRunId: mine[0].sourceRunId, assetRevision: mine[0].assetRevision, rowCount: mine[0].rowCount, columns: mine[0].columns },
  contextStatus: context.status,
  typeSample: types.slice(0, 6),
}, null, 2));
process.exit(0);
