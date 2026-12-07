// E2E chain step 1: import a CSV file asset, read it back, prove import idempotency.
import { randomUUID } from 'node:crypto';
import { login, makeCaller, save, slim, brief } from './lib.mjs';

const { cookie, status: loginStatus } = await login();
const call = makeCaller(cookie);
const out = { startedAt: new Date().toISOString(), loginStatus, steps: [] };
const log = (label, r, extra = {}) => {
  const item = { label, ...slim(r, extra) };
  out.steps.push(item);
  console.log(label, '->', r.status, r.ms + 'ms', brief(r.body, 240));
  return item;
};

const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const csv = [
  '设备编码,设备名称,设备类别,运行状态',
  `R4C-E001,r4c-验收空压机-${stamp},动力设备,运行`,
  `R4C-E002,r4c-验收数控机床-${stamp},加工设备,停机检修`,
  `R4C-E003,r4c-验收输送机-${stamp},输送设备,运行`,
].join('\n');
const base64 = Buffer.from('\ufeff' + csv, 'utf8').toString('base64');
const requestId = randomUUID();
const file = { name: `r4c-验收数据-${stamp}.csv`, base64 };
const r1 = await call('/data-api/integration/imports', { method: 'POST', body: { requestId, files: [file] } });
log('import.csv', r1);
out.requestId = requestId;
const assetIds = r1.body?.assetIds ?? [];
out.assetIds = assetIds;
if (assetIds.length) {
  const assetId = assetIds[0];
  out.assetId = assetId;
  log('asset.detail', await call(`/data-api/assets/${encodeURIComponent(assetId)}`));
  const rows = await call(`/data-api/assets/${encodeURIComponent(assetId)}/rows?page=1&pageSize=20`);
  log('asset.rows', rows, { rowCount: rows.body?.rows?.length });
  out.assetColumns = (rows.body?.columns ?? []).map(c => ({ id: c.id, name: c.name, types: c.types }));
  out.sampleRows = (rows.body?.rows ?? []).slice(0, 3);
  // the asset must be discoverable in the mapping context (join key for the chain)
  const ctx = await call('/semantic-data-api/mapping/context');
  const hit = (ctx.body?.sources ?? []).find(s => s.assetId === assetId);
  log('mapping.context.contains', { status: ctx.status, path: '/semantic-data-api/mapping/context', body: hit ?? null, headers: ctx.headers, ms: ctx.ms }, { found: !!hit });
  out.mappingSource = hit ?? null;
  // idempotency: same requestId + same bytes returns the same receipt
  const r2 = await call('/data-api/integration/imports', { method: 'POST', body: { requestId, files: [file] } });
  log('import.replay.sameBytes', r2, { sameAssetIds: JSON.stringify(r2.body?.assetIds) === JSON.stringify(assetIds) });
  // same requestId + different bytes must be rejected as a conflict, not silently re-run
  const r3 = await call('/data-api/integration/imports', { method: 'POST', body: { requestId, files: [{ name: file.name, base64: Buffer.from(csv + '\nR4C-E004,r4c-追加,加工设备,运行', 'utf8').toString('base64') }] } });
  log('import.replay.diffBytes', r3);
  // negative: malformed import payloads
  log('import.negative.emptyFiles', await call('/data-api/integration/imports', { method: 'POST', body: { requestId: randomUUID(), files: [] } }));
  log('import.negative.notBase64', await call('/data-api/integration/imports', { method: 'POST', body: { requestId: randomUUID(), files: [{ name: 'r4c-bad.csv', base64: '!!!not-base64!!!' }] } }));
  log('import.negative.queryParam', await call('/data-api/integration/imports?x=1', { method: 'POST', body: { requestId: randomUUID(), files: [file] } }));
}
save('chain-01-import.json', out);
console.log('saved chain-01-import.json');
