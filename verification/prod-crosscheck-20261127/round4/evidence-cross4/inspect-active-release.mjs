import { login, makeCaller, save, EVID } from './lib.mjs';
const { cookie } = await login();
const call = makeCaller(cookie);
const T = 'object-excel-demo-workshop-1015';
const a = await call('/ontology-kernel-api/models/active');
const d = a.body.definition;
const w = d.sections?.source?.working ?? {};
console.log('active', a.status, d.modelId, d.version, a.body.revision, 'digest', String(a.body.digest).slice(0, 12));
console.log('working keys', Object.keys(w).join(','));
console.log('counts', Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v])));
const owner = (w.objects ?? []).find(o => o.id === T);
console.log('owner', JSON.stringify(owner));
const own = {
  objects: (w.objects ?? []).filter(o => o.id === T),
  relations: (w.relations ?? []).filter(r => (r.from ?? r.roles?.[0]?.objectTypeIds?.[0]) === T),
  actions: (w.actions ?? []).filter(x => x.objectId === T),
  flows: (w.flows ?? []).filter(x => x.objectId === T),
  bindings: (w.bindings ?? []).filter(x => x.objectId === T),
  rules: (w.rules ?? []).filter(x => x.objectId === T),
  identityRules: (w.identityRules ?? []).filter(x => x.objectId === T),
  valueRules: (w.valueRules ?? []).filter(x => x.objectId === T),
  measures: (w.measures ?? []).filter(x => x.objectId === T),
};
console.log('owned', Object.fromEntries(Object.entries(own).map(([k, v]) => [k, v.length])), 'bindings', JSON.stringify(own.bindings).slice(0, 600));
console.log('releases', JSON.stringify((d.sections?.releases ?? []).map(r => ({ objectId: r.objectId, version: r.version, publication: r.publication, at: r.createdAt }))));
console.log('target release entries', JSON.stringify((d.sections?.releases ?? []).filter(r => r.objectId === T)));
save('active-before-release.json', a.body);
console.log('saved active-before-release.json');
