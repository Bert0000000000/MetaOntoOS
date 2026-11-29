// Round5 #100 (layer isolation): backend 3104 vs workbench 3103 for 429 Retry-After.
// The token is read from the private runtime config and never persisted in evidence.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { login, makeCaller, rawFetch, save, slim, uniq, ACCOUNT } from './lib.mjs';

const cfg = JSON.parse(readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const token = cfg.apiToken;
const direct = (path, opts = {}) => rawFetch(`http://127.0.0.1:3104${path}`, { ...opts, headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(opts.headers ?? {}) } });
const { cookie } = await login();
const call = makeCaller(cookie);
const out = { generatedAt: new Date().toISOString(), issue: '#100-layer', hasToken: typeof token === 'string' && token.length > 20, steps: {}, asserts: {}, result: 'fail' };
const stamp = Date.now().toString(36);

// 1. import parser saturation straight to the backend.
const csv = ['设备编码,设备名称,设备类别,运行状态', `R5D-X001,r5d-并发空压机-${stamp},动力设备,运行`, `R5D-X002,r5d-并发输送机-${stamp},输送设备,运行`].join('\n');
const files = [{ name: `r5d-并发导入-${stamp}.csv`, base64: Buffer.from('\ufeff' + csv, 'utf8').toString('base64') }];
const importId = randomUUID();
const directImports = await Promise.all(Array.from({ length: 8 }, () => direct('/api/data/integration/imports', { method: 'POST', body: { requestId: importId, files } })));
out.directImport = {
  statuses: directImports.map(r => r.status),
  busy: directImports.filter(r => r.status === 429).map(r => ({ retryAfter: r.headers?.['retry-after'] ?? null, code: r.body?.code ?? null })),
  ok: directImports.filter(r => r.status === 200).map(r => ({ retryAfter: r.headers?.['retry-after'] ?? null })),
};
out.asserts.backendImportBusyRetryAfter2 = out.directImport.busy.length > 0 && out.directImport.busy.every(r => r.retryAfter === '2');

// Same shape through the workbench edge, for a side-by-side header comparison.
const edgeImports = await Promise.all(Array.from({ length: 8 }, () => call('/data-api/integration/imports', { method: 'POST', body: { requestId: randomUUID(), files } })));
out.edgeImport = {
  statuses: edgeImports.map(r => r.status),
  busy: edgeImports.filter(r => r.status === 429).map(r => ({ retryAfter: r.headers?.['retry-after'] ?? null, code: r.body?.code ?? null })),
};
out.asserts.edgeImportBusyLacksRetryAfter = out.edgeImport.busy.length > 0 && out.edgeImport.busy.every(r => r.retryAfter === null);

// 2. service consumer quota straight to the backend.
const list = await direct('/api/data/services');
const f5 = (list.body?.items ?? []).find(s => s.name?.includes('F5 语义成品'));
if (f5?.definition) {
  const sid = (await direct('/api/data/services', { method: 'POST', body: { name: `r5d-配额验收服务-${stamp}`, definition: f5.definition } })).body?.id;
  out.serviceId = sid;
  if (sid) {
    out.steps.publish = slim(await direct(`/api/data/services/${sid}/publish`, { method: 'POST', body: {} }));
    const consumer = uniq(`r5d-consumer-${stamp}`);
    out.steps.register = slim(await direct(`/api/data/services/${sid}/consumers`, { method: 'POST', body: { consumerId: consumer, label: 'r5d 配额验收消费方', quotaPerHour: 1 } }));
    out.steps.approve = slim(await direct(`/api/data/services/${sid}/consumers/${encodeURIComponent(consumer)}/approve`, { method: 'POST', body: {} }));
    const i1 = await direct(`/api/data/services/${sid}/invoke`, { method: 'POST', body: { requestId: randomUUID(), consumerId: consumer, page: 1, pageSize: 4 } });
    const i2 = await direct(`/api/data/services/${sid}/invoke`, { method: 'POST', body: { requestId: randomUUID(), consumerId: consumer, page: 1, pageSize: 4 } });
    out.directInvoke = { first: { status: i1.status, rowCount: i1.body?.invocation?.rowCount ?? null }, second: { status: i2.status, code: i2.body?.code ?? null, retryAfter: i2.headers?.['retry-after'] ?? null } };
    out.asserts.backendQuotaRetryAfter3600 = i2.status === 429 && i2.body?.code === 'QUOTA_EXCEEDED' && i2.headers?.['retry-after'] === '3600';
    out.steps.retire = slim(await direct(`/api/data/services/${sid}/retire`, { method: 'POST', body: {} }));
  }
}

// 3. semantic read limiter: burst through the edge and straight to the backend.
const burst = async (fn, n = 130) => { const rs = []; for (let i = 0; i < n; i++) rs.push(await fn()); return rs; };
const semPath = '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=1';
const edgeBurst = await burst(() => call(semPath));
const edge429 = edgeBurst.find(r => r.status === 429);
out.semanticEdge = edge429 ? { status: 429, code: edge429.body?.code ?? null, retryAfter: edge429.headers?.['retry-after'] ?? null } : { statuses: [...new Set(edgeBurst.map(r => r.status))] };
const directBurst = await burst(() => direct('/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=1'));
const direct429 = directBurst.find(r => r.status === 429);
out.semanticDirect = direct429 ? { status: 429, code: direct429.body?.code ?? null, retryAfter: direct429.headers?.['retry-after'] ?? null } : { statuses: [...new Set(directBurst.map(r => r.status))] };
out.asserts.semanticLimiters = { edgeHas429: Boolean(edge429), directHas429: Boolean(direct429), edgeRetryAfter: out.semanticEdge.retryAfter ?? null, directRetryAfter: out.semanticDirect.retryAfter ?? null };

out.result = out.asserts.backendImportBusyRetryAfter2 && out.asserts.backendQuotaRetryAfter3600 && out.asserts.edgeImportBusyLacksRetryAfter ? 'pass' : 'fail';
save('probe-100-layer.json', out);
console.log(JSON.stringify({ result: out.result, asserts: out.asserts, directImport: out.directImport, edgeImport: out.edgeImport, directInvoke: out.directInvoke, semanticEdge: out.semanticEdge, semanticDirect: out.semanticDirect }, null, 1).slice(0, 2600));
