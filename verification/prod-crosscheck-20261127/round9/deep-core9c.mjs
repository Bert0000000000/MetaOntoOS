// Round9 core-domain negative/guard probes (read-only; no model/policy writes).
import fs from 'node:fs';
import path from 'node:path';

const GW = 'http://127.0.0.1:3103';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const EMAIL = process.env.METAONTOOS_EMAIL || 'admin@metaontoos.com';
const PASSWORD = process.env.METAONTOOS_PASSWORD;
const ORIGIN = 'http://127.0.0.1:3103';
const OUT = path.join(import.meta.dirname, 'evidence-core9');
const results = [];

function summarize(v) {
  if (v === null || v === undefined) return v;
  if (Array.isArray(v)) return v.slice(0, 3).map(summarize);
  if (typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === 'digest' && typeof x === 'string') out[k] = x.slice(0, 16) + '…';
      else if (k === 'content' && typeof x === 'string') out[k] = `<${x.length} chars>`;
      else if (k === 'cookie' || /authorization/i.test(k)) out[k] = '<redacted>';
      else out[k] = summarize(x);
    }
    return out;
  }
  return v;
}

async function call(base, p, init = {}, cookie = null) {
  const headers = {
    accept: 'application/json',
    'x-metaontoos-account-match': ACCOUNT,
    ...(init.headers || {}),
  };
  if (init.body) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  if ((init.method || 'GET') !== 'GET') headers.origin = ORIGIN;
  const started = Date.now();
  const res = await fetch(base + p, { ...init, headers, redirect: 'manual' });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 400); }
  const setCookie = res.headers.getSetCookie?.() || [];
  const item = { method: init.method || 'GET', path: p, status: res.status, ms: Date.now() - started, body: summarize(body) };
  if (setCookie.length) item.setCookie = '<set-cookie present>';
  return { item, body, setCookie };
}

const login = await call(GW, '/metaontoos-platform/auth/login', {
  method: 'POST',
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
const cookie = login.setCookie.map((c) => c.split(';')[0]).join('; ');
if (login.item.status !== 200 || !cookie) {
  console.error('login failed', login.item.status, JSON.stringify(login.item.body).slice(0, 300));
  process.exit(1);
}

async function probe(id, base, method, p, body) {
  const init = { method };
  if (body !== undefined) init.body = JSON.stringify(body);
  const r = await call(base, p, init, cookie);
  r.item.id = id;
  results.push(r.item);
  console.log(`[${r.item.status}] ${id} ${method} ${p}`);
  return r;
}

const H = `${GW}/metaontoos-platform`;
const OBJ = 'src_0016f11cfda56beb8e222496c5c2e257aed2372576df9eea1178560208b6ac9a';
const APP = 'acb6ec56-66f2-461b-a041-498f579674f5';
const baseObj = `/semantic-data-api/objects/${OBJ}?modelId=local-ontology&version=snapshot-5`;

// P13-P15: object detail revision semantics.
await probe('P13-object-detail-rev1', `${H}`, 'GET', `${baseObj}&revision=1`);
await probe('P14-object-detail-rev80', `${H}`, 'GET', `${baseObj}&revision=80`);
await probe('P15-object-detail-rev-abc', `${H}`, 'GET', `${baseObj}&revision=abc`);
await probe('P16-objects-pagesize-51', `${H}`, 'GET',
  '/semantic-data-api/objects?modelId=local-ontology&version=snapshot-5&page=1&pageSize=51');
await probe('P17-paths-depth-5', `${H}`, 'GET',
  '/semantic-data-api/paths?modelId=local-ontology&version=snapshot-5&fromObjectId=partner&toObjectId=work-item&maxDepth=5&limit=10');

// P18-P20: application guards (no writes expected; all must reject before persistence).
const appDraft = {
  name: '验收应用-合作伙伴状态',
  description: 'D1/D2 运行态验收：绑定正式伙伴动作、线性流程与表单字段。',
  modelId: 'local-ontology', modelVersion: 'snapshot-5',
  objectId: 'partner', objectVersion: '1.1',
  actionId: 'maintain-partner', flowId: 'partner-maintenance',
  forms: [{ id: 'form-1', name: '业务表单', fields: [{ label: '业务状态', required: true, propertyId: 'partner-status' }] }],
  tasks: [{ id: 'task-1', name: '执行任务', formId: 'form-1' }],
};
await probe('P18-app-save-published', `${H}`, 'POST', '/application-api/apps/save',
  { id: APP, revision: 1, app: appDraft });
await probe('P19-app-publish-published', `${H}`, 'POST', `/application-api/apps/${APP}/publish`, { revision: 1 });
await probe('P20-app-save-invalid', `${H}`, 'POST', '/application-api/apps/save', { app: {} });

// P21-P23: shared-config guard rails.
await probe('P21-param-invalid-centre', `${H}`, 'GET', '/shared-api/parameters/FOO/platformName');
const sharedState = await call(`${H}`, '/shared-api/state', {}, cookie);
const credential = sharedState.body?.state?.credentials?.[0];
results.push({ id: 'P21b-shared-state-credential-shape', method: 'GET', path: '/shared-api/state', status: sharedState.item.status,
  body: { credential: credential ? { id: credential.id, name: credential.name, version: credential.version, subjectIds: credential.subjectIds, resourceIds: credential.resourceIds } : null } });
await probe('P22-cred-check-mismatch', `${H}`, 'POST', '/shared-api/credentials/check',
  { id: credential?.id, subjectId: credential?.subjectIds?.[0], resourceId: 'data' });
await probe('P23-evaluate-unknown-action', `${H}`, 'POST', '/shared-api/evaluate',
  { subjectId: 'local-operator', resourceId: 'shared', action: 'nope' });

// P24: confirm active pointer unchanged after read-only probes.
await probe('P24-kernel-active-after', `${H}`, 'GET', '/ontology-kernel-api/models/active');
await probe('P25-registration-context-after', `${H}`, 'GET', '/ontology-api/modeling/registration-context');

fs.writeFileSync(path.join(OUT, 'deep3.json'), JSON.stringify({ at: new Date().toISOString(), head: process.env.HEAD || 'ede4f620', results }, null, 2));
console.log(`wrote ${path.join(OUT, 'deep3.json')} (${results.length} results)`);
