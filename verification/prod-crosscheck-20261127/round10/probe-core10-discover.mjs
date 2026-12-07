// Round10 discovery: read the current shapes so the regression checks can assert on live values.
import { login, raw, save, state, summarizeBody } from './core10-lib.mjs';

const loginInfo = await login();
console.log('LOGIN', JSON.stringify(loginInfo));

const endpoints = [
  ['GET', '/dsh-runtime'],
  ['GET', '/dsh-version'],
  ['GET', '/config'],
  ['GET', '/shared-api/state'],
  ['GET', '/shared-api/history?limit=5'],
  ['GET', '/ontology-kernel-api/models?page=1&pageSize=50'],
  ['GET', '/ontology-kernel-api/models/active'],
  ['GET', '/semantic-data-api/status'],
  ['GET', '/semantic-data-api/catalog'],
  ['GET', '/ontology-api/drafts'],
  ['GET', '/ontology-api/archive/model'],
  ['GET', '/ontology-api/model'],
  ['GET', '/ontology-api/modeling/registration-context'],
  ['GET', '/knowledge-api/documents?page=1&pageSize=5'],
  ['GET', '/ai-api/employees'],
  ['GET', '/ai-api/model-credentials'],
  ['GET', '/ai-api/resources'],
  ['GET', '/ai-api/runs?limit=5'],
  ['POST', '/application-api/apps/list', { limit: 20 }],
  ['POST', '/application-api/proposals/list', { limit: 20 }],
];

const out = [];
for (const [method, p, body] of endpoints) {
  const r = await raw(method, p, { body, cookie: state.cookie });
  out.push({ method, path: p, status: r.status, summary: summarizeBody(r.body), body: r.body });
  console.log(`[${r.status}] ${method} ${p}`);
}
save('discover.json', { at: new Date().toISOString(), login: loginInfo, results: out });

// compact extracts the later checks depend on
const shared = out.find((x) => x.path === '/shared-api/state')?.body;
const models = out.find((x) => x.path.startsWith('/ontology-kernel-api/models?'))?.body;
const active = out.find((x) => x.path === '/ontology-kernel-api/models/active')?.body;
const catalog = out.find((x) => x.path === '/semantic-data-api/catalog')?.body;
const docs = out.find((x) => x.path.startsWith('/knowledge-api/documents'))?.body;
const apps = out.find((x) => x.path === '/application-api/apps/list')?.body;
const proposals = out.find((x) => x.path === '/application-api/proposals/list')?.body;
const employees = out.find((x) => x.path === '/ai-api/employees')?.body;
const creds = out.find((x) => x.path === '/ai-api/model-credentials')?.body;

save('discover-extract.json', {
  sharedRevision: shared?.state?.revision,
  sharedCounts: shared ? {
    members: shared.state.members?.length,
    roles: shared.state.roles?.length,
    policies: shared.state.policies?.length,
    groups: shared.state.groups?.length,
    credentials: shared.state.credentials?.length,
    resources: shared.state.resources?.length,
    parameters: Object.keys(shared.state.parameters || {}),
  } : null,
  sharedSample: {
    member: shared?.state?.members?.[0],
    role: shared?.state?.roles?.[0],
    policy: shared?.state?.policies?.[0],
    credential: shared?.state?.credentials?.[0],
    resource: shared?.state?.resources?.[0],
    parameterKeys: Object.keys(shared?.state?.parameters || {}).slice(0, 5),
  },
  models: models ? {
    count: (models.items || []).length,
    statuses: (models.items || []).reduce((a, m) => { a[m.status] = (a[m.status] || 0) + 1; return a; }, {}),
    first: (models.items || [])[0],
    draft: (models.items || []).find((m) => m.status === 'draft'),
    published: (models.items || []).find((m) => m.status === 'published'),
  } : null,
  active: active ? { modelId: active.definition?.modelId, version: active.definition?.version, revision: active.revision ?? active.definition?.revision, digest: active.definition?.digest ?? active.digest, keys: Object.keys(active) } : null,
  catalog: catalog ? { count: (catalog.models || []).length, models: (catalog.models || []).map((m) => ({ ...m.model, active: m.active, counts: m.counts })).slice(0, 20) } : null,
  docs: docs ? { count: (docs.items || []).length, first: (docs.items || [])[0] } : null,
  apps: apps ? { count: (apps.items || []).length, first: (apps.items || [])[0] } : null,
  proposals: proposals ? { count: (proposals.items || []).length, statuses: (proposals.items || []).reduce((a, p) => { a[p.status] = (a[p.status] || 0) + 1; return a; }, {}), first: (proposals.items || [])[0] } : null,
  employees: employees ? { count: (employees.employees || []).length, first: (employees.employees || [])[0] } : null,
  creds: creds ? { count: (creds.credentials || creds.items || []).length, raw: summarizeBody(creds) } : null,
});
console.log('wrote discover.json + discover-extract.json');
