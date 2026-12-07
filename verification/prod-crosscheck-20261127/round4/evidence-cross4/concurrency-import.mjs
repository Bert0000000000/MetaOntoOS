import { randomUUID } from 'node:crypto';
import { login, makeCaller, save } from './lib.mjs';
const { cookie } = await login();
const call = makeCaller(cookie);
const stamp = Date.now();
const csv = ['设备编码,设备名称,设备类别,运行状态', `R4C-X001,r4c-并发空压机-${stamp},动力设备,运行`, `R4C-X002,r4c-并发输送机-${stamp},输送设备,运行`].join('\n');
const requestId = randomUUID();
const files = [{ name: `r4c-并发导入-${stamp}.csv`, base64: Buffer.from('\ufeff' + csv, 'utf8').toString('base64') }];
const t0 = Date.now();
const rs = await Promise.all(Array.from({ length: 8 }, () => call('/data-api/integration/imports', { method: 'POST', body: { requestId, files } })));
const summary = rs.map(r => ({ status: r.status, retryAfter: r.headers?.['retry-after'] ?? null, body: r.status === 200 ? { assetIds: r.body?.assetIds, reused: r.body?.reusedAssets } : r.body }));
console.log('8 concurrent imports:', JSON.stringify(summary.map(s => ({ status: s.status, retryAfter: s.retryAfter, reused: s.body?.reused })), null, 0));
console.log('distinct asset ids:', JSON.stringify([...new Set(rs.filter(r => r.status === 200).map(r => JSON.stringify(r.body?.assetIds)))]));
console.log('ms', Date.now() - t0, 'statuses', rs.map(r => r.status).join(','));
const final = {
  requestId, statuses: rs.map(r => r.status),
  retryAfter: rs.find(r => r.status === 429)?.headers?.['retry-after'] ?? null,
  bodies: rs.map(r => ({ status: r.status, headers: r.headers, body: r.status === 200 ? r.body : r.body })),
  distinct: [...new Set(rs.filter(r => r.status === 200).map(r => JSON.stringify(r.body?.assetIds)))],
  elapsedMs: Date.now() - t0,
};
save('concurrency-import.json', final);
console.log('saved concurrency-import.json');
