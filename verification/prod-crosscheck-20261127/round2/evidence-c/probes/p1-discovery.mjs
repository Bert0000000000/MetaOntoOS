import { call, authHeaders, save, summarize, ACCOUNT } from './c-common.mjs';

const out = { phase: 'discovery', at: new Date().toISOString(), results: [] };
const push = (label, r, extra) => { out.results.push(summarize(r, extra)); return r; };

// A. session/auth surface
push('auth.session', await call('/metaontoos-platform/auth/session', { headers: authHeaders(), label: 'auth.session' }));
push('auth.config', await call('/metaontoos-platform/auth/config', { headers: { accept: 'application/json' }, label: 'auth.config' }));
push('platform.config', await call('/metaontoos-platform/config', { headers: authHeaders(), label: 'platform.config' }));

// B. does data-api need account-match / origin / cookie?
const paths = {
  assets: '/metaontoos-platform/data-api/assets?page=1&pageSize=2',
  operations: '/metaontoos-platform/data-api/operations/runs?page=1&pageSize=2',
  governance: '/metaontoos-platform/data-api/governance/quality-checks?page=1&pageSize=2',
  services: '/metaontoos-platform/data-api/services?page=1&pageSize=2',
  compute: '/metaontoos-platform/data-api/compute/definitions?page=1&pageSize=2',
  records: '/metaontoos-platform/data-api/records/runs?page=1&pageSize=2',
  kernelModel: '/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=2',
  kernelObjects: '/metaontoos-platform/ontology-kernel-api/objects?page=1&pageSize=2',
  applicationProposals: '/metaontoos-platform/application-api/proposals?page=1&pageSize=2',
  knowledgeDocs: '/metaontoos-platform/knowledge-api/documents?page=1&pageSize=2',
  sharedState: '/metaontoos-platform/shared-api/state',
  sharedHistory: '/metaontoos-platform/shared-api/history',
  aiEmployees: '/metaontoos-platform/ai-api/employees',
  semanticRegistration: '/metaontoos-platform/ontology-api/modeling/registration-context',
};
for (const [k, p] of Object.entries(paths)) push(`full.${k}`, await call(p, { headers: authHeaders(), label: `full.${k}` }));

// matrix on one endpoint
for (const [k, p] of [['assets', paths.assets], ['kernelObjects', paths.kernelObjects], ['applicationProposals', paths.applicationProposals], ['sharedState', paths.sharedState]]) {
  push(`m.noAccount.${k}`, await call(p, { headers: authHeaders({ account: false }), label: `m.noAccount.${k}` }));
  push(`m.noCookie.${k}`, await call(p, { headers: authHeaders({ cookie: undefined }), label: `m.noCookie.${k}` }));
  push(`m.wrongOrigin.${k}`, await call(p, { headers: authHeaders({ origin: 'https://evil.example' }), label: `m.wrongOrigin.${k}` }));
  push(`m.wrongAccount.${k}`, await call(p, { headers: { ...authHeaders(), 'x-metaontoos-account-match': '00000000-0000-4000-8000-000000000000' }, label: `m.wrongAccount.${k}` }));
  push(`m.badCookie.${k}`, await call(p, { headers: authHeaders({ cookie: 'metaontoos_session=deadbeef' }), label: `m.badCookie.${k}` }));
  push(`m.noOriginGet.${k}`, await call(p, { headers: { ...authHeaders(), origin: undefined }, label: `m.noOriginGet.${k}` }));
}

out.summary = out.results.map(r => `${r.status} ${r.method} ${r.path} <= ${r.label}${r.error ? ' ERR ' + r.error : ''}`);
console.log(out.summary.join('\n'));
save('evidence/discovery-matrix.json', out);
