// Round10 scratch: confirm live shapes/status codes for edge probes before writing expectations.
import { login, raw, save, state, summarizeBody } from './core10-lib.mjs';

await login();
const probes = [
  ['GET', '/shared-api/parameters/SHARED/platformName', undefined, {}],
  ['GET', '/shared-api/parameters/ONTO/platformName', undefined, {}],
  ['GET', '/shared-api/parameters/DATA/timezone', undefined, {}],
  ['GET', '/shared-api/parameters/AI/timezone', undefined, {}],
  ['GET', '/shared-api/parameters/APP/platformName', undefined, {}],
  ['GET', '/shared-api/parameters/SHARED/nope', undefined, {}],
  ['GET', '/shared-api/parameters/XX/platformName', undefined, {}],
  ['GET', '/shared-api/state?x=1', undefined, {}],
  ['GET', '/shared-api/evaluate', undefined, {}],
  ['POST', '/shared-api/state', {}, {}],
  ['POST', '/shared-api/evaluate', { subjectId: 'local-operator', resourceId: 'shared', action: 'read' }, {}],
  ['GET', '/shared-api/nope', undefined, {}],
  ['GET', '/shared-api/state', undefined, { cookie: '' }],
  ['POST', '/shared-api/evaluate', { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 0 }, { cookie: '' }],
  ['GET', '/shared-api/state', undefined, { accountMatch: '00000000-0000-4000-8000-000000000000' }],
  ['GET', '/shared-api/state', undefined, { accountMatch: null }],
  ['POST', '/shared-api/evaluate', { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 0 }, { origin: 'https://evil.example' }],
  ['POST', '/shared-api/evaluate', { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 0 }, { origin: false }],
  ['POST', '/shared-api/evaluate', { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 0 }, { headers: { 'sec-fetch-site': 'cross-site' } }],
  ['GET', '/shared-api/history?limit=5', undefined, { headers: { 'sec-fetch-site': 'cross-site' } }],
  ['GET', '/shared-api/../api/shared/state', undefined, {}],
  ['GET', '/shared-api/state/extra', undefined, {}],
  ['GET', '/.well-known/nope', undefined, {}],
  ['GET', '/shared-api/state', undefined, { headers: { 'x-metaontoos-workspace': 'x' } }],
];

const out = [];
for (const [method, p, body, opts] of probes) {
  const r = await raw(method, p, { body, cookie: state.cookie, ...opts });
  out.push({ method, path: p, opts: { ...opts, cookie: opts?.cookie === '' ? '<empty>' : undefined }, status: r.status, body: r.body });
  console.log(`[${r.status}] ${method} ${p} ${JSON.stringify(opts || {})} => ${JSON.stringify(r.body).slice(0, 260)}`);
}
save('scratch.json', { at: new Date().toISOString(), results: out });
