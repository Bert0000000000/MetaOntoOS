import { login, makeCaller } from './lib.mjs';
const call = makeCaller((await login()).cookie);
const r = await call('/ontology-kernel-api/models?page=1&pageSize=50');
console.log(JSON.stringify((r.body?.items ?? []).filter(m=>m.modelId?.includes('r8x-objrelease')), null, 1));
const a = await call('/ontology-kernel-api/models/active');
console.log('workspace active', a.body?.definition?.modelId, a.body?.definition?.version, 'rev', a.body?.revision);
