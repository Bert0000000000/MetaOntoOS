import fs from 'node:fs';

const BASE = 'http://127.0.0.1:3104';
const WEB = 'http://127.0.0.1:3103';
const cfg = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const token = cfg.apiToken;
const results = [];
const log = [];

function rec(id, method, url, status, headers, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  results.push({
    id, method, url, status,
    apiVersion: headers?.get?.('x-metaontoos-api-version') ?? null,
    contentType: headers?.get?.('content-type') ?? null,
    location: headers?.get?.('location') ?? null,
    body: text.length > 1200 ? text.slice(0, 1200) + '…' : text,
  });
  log.push(`${id} ${method} ${url} -> ${status} ${text.slice(0, 220)}`);
}

async function call(id, method, path, { body, cookie, bearer = true, origin, base = BASE } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (bearer) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  rec(id, method, path, res.status, res.headers, text);
  return { status: res.status, text };
}

const login = await fetch(WEB + '/metaontoos-platform/auth/dev-login', { redirect: 'manual' });
const setCookie = login.headers.getSetCookie?.() ?? [login.headers.get('set-cookie')];
const cookie = (setCookie[0] || '').split(';')[0];
rec('dev-login', 'GET', '/metaontoos-platform/auth/dev-login', login.status, login.headers, `cookie=${cookie ? cookie.split('=')[0] + '=***' : 'none'}`);

// A8 auth boundaries
await call('unauth.catalog', 'GET', '/api/data/semantic/catalog', { bearer: false });
await call('bearer-no-session.catalog', 'GET', '/api/data/semantic/catalog', { bearer: true });
await call('session-no-bearer.catalog', 'GET', '/api/data/semantic/catalog', { bearer: false, cookie });
await call('host-no-session.catalog', 'GET', '/metaontoos-platform/semantic-data-api/catalog', { base: WEB, bearer: false });
await call('web-workbench-no-session', 'GET', '/workbench?space=home', { base: WEB, bearer: false });

// C1 published / unpublished reads (API path)
await call('catalog', 'GET', '/api/data/semantic/catalog', { cookie });
await call('objects.23.1', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=23.1&page=1&pageSize=2', { cookie });
await call('objects.auto-23', 'GET', '/api/data/semantic/objects?modelId=local-ontology&version=auto-23&page=1&pageSize=2', { cookie });
await call('relations.23.1', 'GET', '/api/data/semantic/relations?modelId=local-ontology&version=23.1&page=1&pageSize=2', { cookie });
await call('kernel.models', 'GET', '/api/ontology/kernel/models?page=1&pageSize=50', { cookie });
await call('semantic.status', 'GET', '/api/data/semantic/status', { cookie });

// A3 publish failure must not move active pointer
await call('kernel.active.before', 'GET', '/api/ontology/kernel/models/active', { cookie });
const badPublish = await call('kernel.publish.wrongRevision', 'POST', '/api/ontology/kernel/commands', {
  cookie,
  body: { operationId: 'audit-publish-wrong-rev-20261126', expectedRevision: 0, kind: 'publishModel', payload: { modelId: 'local-ontology', version: 'auto-23' } },
});
await call('kernel.active.after', 'GET', '/api/ontology/kernel/models/active', { cookie });
await call('kernel.publish.missingModel', 'POST', '/api/ontology/kernel/commands', {
  cookie,
  body: { operationId: 'audit-publish-missing-20261126', expectedRevision: 0, kind: 'publishModel', payload: { modelId: 'audit-definitely-missing', version: '0.0.0' } },
});

// B2 authorization decisions
await call('evaluate.allow', 'POST', '/api/shared/evaluate', {
  cookie,
  body: { subjectId: 'local-operator', resourceId: 'shared', action: 'read', ownerId: 'local-operator' },
});
await call('evaluate.deny-session', 'POST', '/api/shared/evaluate', {
  cookie,
  body: { subjectId: 'local-operator', resourceId: 'data', action: 'read', sessionAgeMinutes: 100000 },
});
await call('evaluate.deny-unknown-resource', 'POST', '/api/shared/evaluate', {
  cookie,
  body: { subjectId: 'local-operator', resourceId: 'no-such-resource', action: 'read' },
});
await call('evaluate.deny-unknown-subject', 'POST', '/api/shared/evaluate', {
  cookie,
  body: { subjectId: 'no-such-subject', resourceId: 'shared', action: 'read' },
});
await call('credential.allow-shared', 'POST', '/api/shared/credentials/check', {
  cookie,
  body: { id: '223313eb-0f67-4b9e-88eb-ba07e6eee14c', subjectId: 'local-operator', resourceId: 'shared' },
});
await call('credential.deny-data', 'POST', '/api/shared/credentials/check', {
  cookie,
  body: { id: '223313eb-0f67-4b9e-88eb-ba07e6eee14c', subjectId: 'local-operator', resourceId: 'data' },
});

// B3 state shape and secret leakage
const state = await call('shared.state', 'GET', '/api/shared/state', { cookie });
try {
  const parsed = JSON.parse(state.text);
  const s = parsed.state ?? parsed;
  log.push('state.keys=' + Object.keys(parsed).join(','));
  log.push('state.credentials=' + JSON.stringify(s.credentials?.map(c => Object.keys(c))));
  log.push('state.dsh=' + JSON.stringify(s.dsh));
  log.push('state.identityCount=' + (s.identities?.length ?? 'n/a') + ' roles=' + (s.roles?.length ?? 'n/a'));
  const raw = state.text;
  log.push('secretPatterns=' + JSON.stringify({
    skPrefix: /sk-[A-Za-z0-9]{8,}/.test(raw),
    secretKey: /"secret"\s*:/.test(raw),
    apiKeyKey: /"apiKey"\s*:/.test(raw),
    tokenKey: /"token"\s*:/.test(raw),
  }));
} catch (e) { log.push('state.parse.error ' + e.message); }

// B5 audit
await call('shared.history', 'GET', '/api/shared/history', { cookie });
// B4 runtime dsh readback
await call('internal.dsh.config', 'GET', '/api/internal/dsh/config', { cookie });
await call('internal.dsh.version', 'GET', '/api/internal/dsh/version', { cookie });

// C1/C2 via host proxy (browser path, 3103)
const origin = WEB;
await call('host.catalog', 'GET', '/metaontoos-platform/semantic-data-api/catalog', { base: WEB, cookie, bearer: false, origin });
await call('host.objects.23.1', 'GET', '/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=23.1&page=1&pageSize=2', { base: WEB, cookie, bearer: false, origin });
await call('host.objects.auto-23', 'GET', '/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=auto-23&page=1&pageSize=2', { base: WEB, cookie, bearer: false, origin });
await call('host.kernel.models', 'GET', '/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=10', { base: WEB, cookie, bearer: false, origin });
await call('host.kernel.command.empty', 'POST', '/metaontoos-platform/ontology-kernel-api/commands', {
  base: WEB, cookie, bearer: false, origin, body: {},
});
await call('host.kernel.command.no-origin', 'POST', '/metaontoos-platform/ontology-kernel-api/commands', {
  base: WEB, cookie, bearer: false, body: {},
});
await call('host.ontology.write-route', 'POST', '/metaontoos-platform/ontology-api/modeling/command', { base: WEB, cookie, bearer: false, origin, body: {} });

// A8: legacy model read retired + missing kernel read params
await call('legacy.model', 'GET', '/api/ontology/model', { cookie });
await call('objects.missing-params', 'GET', '/api/data/semantic/objects', { cookie });

fs.writeFileSync('probe2-result.json', JSON.stringify({ at: new Date().toISOString(), results, log }, null, 2));
console.log(log.join('\n'));
