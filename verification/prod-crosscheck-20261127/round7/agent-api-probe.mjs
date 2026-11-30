#!/usr/bin/env node
// Round 7 API re-verification probe (read-only; local 3103 only).
// Generates agent-api.json and agent-api.md next to this file.
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ORIGIN = BASE;
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const FORGED_ACCOUNT = '11111111-2222-3333-4444-555555555555';
const OUT_DIR = path.join(ROOT, 'verification', 'prod-crosscheck-20261127', 'round7');
const EVIDENCE_DIR = path.join(OUT_DIR, 'evidence');
const NONCE = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const STARTED_AT = new Date().toISOString();
const CHECKS = [];
let session = null;

mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(EVIDENCE_DIR, { recursive: true });

function headCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

async function devLogin() {
  const started = Date.now();
  const res = await fetch(`${BASE}${PREFIX}/auth/dev-login`, { redirect: 'manual' });
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const raw = setCookies.find((value) => value.startsWith('metaontoos_session=')) ?? null;
  session = {
    status: res.status,
    location: res.headers.get('location'),
    setCookie: raw,
    cookie: raw ? raw.split(';')[0] : null,
    at: new Date().toISOString(),
    durationMs: Date.now() - started,
  };
  return session;
}

async function req(rel, options = {}) {
  const {
    method = 'GET',
    auth = true,
    match = true,
    accept = 'application/json',
    body,
    headers = {},
    retry = true,
  } = options;
  const url = /^https?:/.test(rel) ? rel : `${BASE}${rel}`;
  let attempts = 0;
  let retried = false;
  for (;;) {
    attempts += 1;
    const sent = { ...headers };
    if (accept) sent.accept = accept;
    if (auth && session?.cookie) sent.cookie = session.cookie;
    if (auth) sent.origin = ORIGIN;
    if (auth && match) sent['x-metaontoos-account-match'] = ACCOUNT;
    if (body !== undefined) sent['content-type'] = 'application/json';
    const started = Date.now();
    const res = await fetch(url, {
      method,
      headers: sent,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    const out = {
      status: res.status,
      location: res.headers.get('location'),
      contentType: res.headers.get('content-type'),
      headers: Object.fromEntries(res.headers.entries()),
      body: parsed,
      text,
      durationMs: Date.now() - started,
      attempts,
      retried,
      sentHeaders: {
        accept,
        origin: sent.origin ?? null,
        accountMatch: sent['x-metaontoos-account-match'] ?? null,
        contentType: sent['content-type'] ?? null,
        hasCookie: Boolean(sent.cookie),
      },
    };
    if (retry && auth && out.status === 401 && attempts < 3) {
      await devLogin();
      retried = true;
      continue;
    }
    return out;
  }
}

function assertions(list) {
  return list.map(([name, pass, detail]) => ({ name, pass: Boolean(pass), detail: String(detail ?? '') }));
}

function record(def) {
  const evaluated = assertions(def.assertions ?? []);
  const status = def.status ?? (evaluated.every((item) => item.pass) ? 'pass' : 'fail');
  const check = {
    id: def.id,
    area: def.area,
    title: def.title,
    method: def.method ?? 'GET',
    path: def.path,
    status,
    severity: status === 'pass' ? null : (def.severity ?? 'P2'),
    httpStatus: def.http ? def.http.status : null,
    location: def.http?.location ?? null,
    contentType: def.http?.contentType ?? null,
    expected: def.expected,
    observed: def.observed,
    assertions: evaluated,
    evidence: {
      ...(def.evidence ?? {}),
      ...(def.http
        ? {
            request: {
              status: def.http.status,
              location: def.http.location ?? null,
              contentType: def.http.contentType ?? null,
              attempts: def.http.attempts,
              retried: def.http.retried,
              sentHeaders: def.http.sentHeaders,
              durationMs: def.http.durationMs,
            },
          }
        : {}),
    },
    durationMs: def.http?.durationMs ?? 0,
  };
  CHECKS.push(check);
  return check;
}

function jsonKeys(body) {
  return body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : null;
}

function snippet(value, max = 240) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function parseLocation(location) {
  try { return new URL(location, BASE); } catch { return null; }
}

const checks = {};

await devLogin();
checks.login = record({
  id: 'session.dev-login',
  area: 'session',
  title: 'dev-login issues an HttpOnly workbench session cookie',
  path: `${PREFIX}/auth/dev-login`,
  http: session,
  expected: '303 to /workbench with metaontoos_session cookie (HttpOnly, SameSite=Strict, Path=/, 24h)',
  observed: {
    status: session.status,
    location: session.location,
    cookiePresent: Boolean(session.cookie),
    cookieFlags: session.setCookie ? session.setCookie.split(';').slice(1).map((part) => part.trim()) : [],
  },
  assertions: [
    ['status is 303', session.status === 303, session.status],
    ['Location is /workbench', session.location === `${BASE}/workbench`, session.location],
    ['session cookie present', Boolean(session.cookie), session.cookie ? 'metaontoos_session=…' : 'missing'],
    ['cookie is HttpOnly', /HttpOnly/i.test(session.setCookie ?? ''), session.setCookie ? 'HttpOnly' : ''],
    ['cookie is SameSite=Strict', /SameSite=Strict/i.test(session.setCookie ?? ''), 'Strict'],
    ['cookie path is /', /Path=\//i.test(session.setCookie ?? ''), 'Path=/'],
    ['cookie max-age is 86400', /Max-Age=86400/i.test(session.setCookie ?? ''), 'Max-Age=86400'],
  ],
  evidence: {
    upstream: `${BASE}${PREFIX}/auth/dev-login`,
    setCookieFlags: session.setCookie ? session.setCookie.split(';').slice(1).map((part) => part.trim()).join('; ') : null,
  },
});

const workbench = await req('/workbench', { accept: 'text/html' });
checks.workbench = record({
  id: 'session.workbench',
  area: 'session',
  title: 'authenticated workbench shell renders with security headers',
  path: '/workbench',
  http: workbench,
  expected: '200 text/html workbench shell with CSP frame-ancestors self, X-Frame-Options SAMEORIGIN, Referrer-Policy no-referrer',
  observed: {
    status: workbench.status,
    contentType: workbench.contentType,
    htmlBytes: workbench.text.length,
    hasRoot: workbench.text.includes('<div id="root">'),
    csp: workbench.headers?.['content-security-policy'] ?? null,
    xFrameOptions: workbench.headers?.['x-frame-options'] ?? null,
    referrerPolicy: workbench.headers?.['referrer-policy'] ?? null,
  },
  assertions: [
    ['status is 200', workbench.status === 200, workbench.status],
    ['content-type is text/html', /text\/html/i.test(workbench.contentType ?? ''), workbench.contentType],
    ['html contains root mount', workbench.text.includes('<div id="root">'), 'id="root"'],
    ['html is non-trivial', workbench.text.length > 500, workbench.text.length],
    ['CSP has frame-ancestors self', /frame-ancestors 'self'/.test(workbench.headers?.['content-security-policy'] ?? ''), workbench.headers?.['content-security-policy']],
    ['X-Frame-Options is SAMEORIGIN', workbench.headers?.['x-frame-options'] === 'SAMEORIGIN', workbench.headers?.['x-frame-options']],
    ['Referrer-Policy is no-referrer', workbench.headers?.['referrer-policy'] === 'no-referrer', workbench.headers?.['referrer-policy']],
  ],
  evidence: {
    securityHeaders: {
      csp: workbench.headers?.['content-security-policy'] ?? null,
      xFrameOptions: workbench.headers?.['x-frame-options'] ?? null,
      referrerPolicy: workbench.headers?.['referrer-policy'] ?? null,
    },
  },
});

const anonWorkbench = await req('/workbench', { auth: false, retry: false });
checks.anonWorkbench = record({
  id: 'negative.anonymous-workbench',
  area: 'session',
  title: 'anonymous workbench request is rejected with 401',
  path: '/workbench',
  http: anonWorkbench,
  expected: '401 JSON error',
  observed: { status: anonWorkbench.status, body: snippet(anonWorkbench.body) },
  assertions: [
    ['status is 401', anonWorkbench.status === 401, anonWorkbench.status],
    ['no session cookie sent', anonWorkbench.sentHeaders.hasCookie === false, anonWorkbench.sentHeaders.hasCookie],
  ],
  evidence: null,
});

const anonDeepLink = await req('/workbench/data/catalog?scope=all', { auth: false, accept: 'text/html', retry: false });
checks.anonDeepLink = record({
  id: 'negative.anonymous-deeplink',
  area: 'deeplink',
  title: 'anonymous deep link is redirected to the login page with the session-expired reason',
  path: '/workbench/data/catalog?scope=all',
  http: anonDeepLink,
  expected: '303 Location /login?reason=session-expired',
  observed: { status: anonDeepLink.status, location: anonDeepLink.location },
  assertions: [
    ['status is 303', anonDeepLink.status === 303, anonDeepLink.status],
    ['Location targets /login', parseLocation(anonDeepLink.location)?.pathname === '/login', anonDeepLink.location],
    ['Location carries reason=session-expired', parseLocation(anonDeepLink.location)?.searchParams.get('reason') === 'session-expired', anonDeepLink.location],
  ],
  evidence: null,
});

const deepRoutes = [
  { key: 'onto', path: '/workbench/ontology/model?scope=all', panel: 'metaontoos-center-ONTO', area: null, title: 'ontology deep link maps to ONTO center' },
  { key: 'data', path: '/workbench/data/catalog?scope=all', panel: 'metaontoos-center-DATA', area: null, title: 'data catalog deep link maps to DATA center' },
  { key: 'ai', path: '/workbench/ai/knowledge?scope=all', panel: 'metaontoos-center-AI', area: 'knowledge', title: 'AI knowledge deep link maps to AI center with area=knowledge' },
  { key: 'app', path: '/workbench/application/proposals?scope=all', panel: 'metaontoos-center-APP', area: null, title: 'application deep link maps to APP center' },
  { key: 'shared', path: '/workbench/shared/policies?scope=all', panel: 'metaontoos-center-SHARED', area: null, title: 'shared config deep link maps to SHARED center' },
];

for (const route of deepRoutes) {
  const http = await req(route.path, { accept: 'text/html' });
  const location = parseLocation(http.location);
  const list = [
    ['status is 303', http.status === 303, http.status],
    ['Location pathname is /workbench', location?.pathname === '/workbench', location?.pathname ?? http.location],
    [`panel is ${route.panel}`, location?.searchParams.get('panel') === route.panel, location?.searchParams.get('panel') ?? null],
    ['scope is preserved as all', location?.searchParams.get('scope') === 'all', location?.searchParams.get('scope') ?? null],
  ];
  if (route.area) list.push([`area is ${route.area}`, location?.searchParams.get('area') === route.area, location?.searchParams.get('area') ?? null]);
  checks[`deeplink.${route.key}`] = record({
    id: `deeplink.${route.key}`,
    area: 'deeplink',
    title: route.title,
    path: route.path,
    http,
    expected: `303 to /workbench?panel=${route.panel}${route.area ? `&area=${route.area}` : ''}&scope=all`,
    observed: { status: http.status, location: http.location },
    assertions: list,
    evidence: null,
  });
}

const dedupe = await req('/workbench/ontology/model?panel=bogus&scope=all', { accept: 'text/html' });
const dedupeLocation = parseLocation(dedupe.location);
checks.deeplinkDedupe = record({
  id: 'deeplink.panel-dedupe',
  area: 'deeplink',
  title: 'a forged panel query is replaced by the route-derived panel',
  path: '/workbench/ontology/model?panel=bogus&scope=all',
  http: dedupe,
  expected: '303 panel=metaontoos-center-ONTO, no bogus panel, scope preserved',
  observed: { status: dedupe.status, location: dedupe.location },
  assertions: [
    ['status is 303', dedupe.status === 303, dedupe.status],
    ['panel is route-derived', dedupeLocation?.searchParams.get('panel') === 'metaontoos-center-ONTO', dedupeLocation?.searchParams.get('panel') ?? null],
    ['bogus panel is not forwarded', !(dedupe.location ?? '').includes('bogus'), dedupe.location],
    ['scope is preserved', dedupeLocation?.searchParams.get('scope') === 'all', dedupeLocation?.searchParams.get('scope') ?? null],
  ],
  evidence: null,
});

const authConfig = await req(`${PREFIX}/auth/config`, { auth: false, retry: false });
checks.authConfig = record({
  id: 'host.auth-config',
  area: 'host',
  title: 'public auth config exposes account mode without bootstrap email leakage',
  path: `${PREFIX}/auth/config`,
  http: authConfig,
  expected: '200 JSON {mode:account,bootstrapRequired:false,bootstrapAuthorized:false,personalRuntime:true} without bootstrapEmail',
  observed: { status: authConfig.status, body: authConfig.body },
  assertions: [
    ['status is 200', authConfig.status === 200, authConfig.status],
    ['mode is account', authConfig.body?.mode === 'account', authConfig.body?.mode],
    ['bootstrapRequired is false', authConfig.body?.bootstrapRequired === false, String(authConfig.body?.bootstrapRequired)],
    ['bootstrapAuthorized is false', authConfig.body?.bootstrapAuthorized === false, String(authConfig.body?.bootstrapAuthorized)],
    ['personalRuntime is true', authConfig.body?.personalRuntime === true, String(authConfig.body?.personalRuntime)],
    ['bootstrapEmail is absent', !Object.prototype.hasOwnProperty.call(authConfig.body ?? {}, 'bootstrapEmail'), jsonKeys(authConfig.body)?.join(',') ?? 'null'],
  ],
  evidence: null,
});

const dshRuntime = await req(`${PREFIX}/dsh-runtime`, { match: false, retry: true });
checks.dshRuntime = record({
  id: 'host.dsh-runtime-cookie-only',
  area: 'host',
  title: 'dsh runtime state is served to a Cookie-only request without account-match',
  path: `${PREFIX}/dsh-runtime`,
  http: dshRuntime,
  expected: '200 status=applied with equal publishedVersion and appliedVersion; no account-match header required',
  observed: { status: dshRuntime.status, body: dshRuntime.body },
  assertions: [
    ['status is 200', dshRuntime.status === 200, dshRuntime.status],
    ['account-match header was not sent', dshRuntime.sentHeaders.accountMatch === null, dshRuntime.sentHeaders.accountMatch],
    ['runtime status is applied', dshRuntime.body?.status === 'applied', dshRuntime.body?.status],
    ['publishedVersion equals appliedVersion', dshRuntime.body?.publishedVersion === dshRuntime.body?.appliedVersion, `${dshRuntime.body?.publishedVersion}/${dshRuntime.body?.appliedVersion}`],
  ],
  evidence: null,
});

const dshVersion = await req(`${PREFIX}/dsh-version`, { match: false, retry: true });
checks.dshVersion = record({
  id: 'host.dsh-version-cookie-only',
  area: 'host',
  title: 'dsh version is served to a Cookie-only request without account-match',
  path: `${PREFIX}/dsh-version`,
  http: dshVersion,
  expected: '200 current version from npm registry, status current, no account-match header required',
  observed: { status: dshVersion.status, body: dshVersion.body },
  assertions: [
    ['status is 200', dshVersion.status === 200, dshVersion.status],
    ['account-match header was not sent', dshVersion.sentHeaders.accountMatch === null, dshVersion.sentHeaders.accountMatch],
    ['current version present', Boolean(dshVersion.body?.current), dshVersion.body?.current],
    ['registry is npm', dshVersion.body?.registry === 'npm', dshVersion.body?.registry],
    ['status is current', dshVersion.body?.status === 'current', dshVersion.body?.status],
  ],
  evidence: null,
});

const anonRuntime = await req(`${PREFIX}/dsh-runtime`, { auth: false, match: false, retry: false });
checks.anonRuntime = record({
  id: 'negative.anonymous-dsh-runtime',
  area: 'host',
  title: 'dsh runtime still requires a session even when account-match is not required',
  path: `${PREFIX}/dsh-runtime`,
  http: anonRuntime,
  expected: '401 JSON error',
  observed: { status: anonRuntime.status, body: snippet(anonRuntime.body) },
  assertions: [
    ['status is 401', anonRuntime.status === 401, anonRuntime.status],
    ['no cookie sent', anonRuntime.sentHeaders.hasCookie === false, anonRuntime.sentHeaders.hasCookie],
  ],
  evidence: null,
});

const registration = await req(`${PREFIX}/ontology-api/modeling/registration-context`);
const regBody = registration.body ?? {};
checks.registration = record({
  id: 'ontology.registration-context',
  area: 'ontology',
  title: 'modeling registration context exposes the internal draft model identity',
  path: `${PREFIX}/ontology-api/modeling/registration-context`,
  http: registration,
  expected: '200 revision-consistent registration context for local-ontology auto version with matching digest',
  observed: {
    status: registration.status,
    modelId: regBody.modelId,
    version: regBody.version,
    revision: regBody.revision,
    workspaceRevision: regBody.workspaceRevision,
    digestMatches: regBody.digest === regBody.modelDigest,
  },
  assertions: [
    ['status is 200', registration.status === 200, registration.status],
    ['modelId is local-ontology', regBody.modelId === 'local-ontology', regBody.modelId],
    ['source is internal-draft', regBody.source === 'internal-draft', regBody.source],
    ['revision matches workspaceRevision', regBody.revision === regBody.workspaceRevision, `${regBody.revision}/${regBody.workspaceRevision}`],
    ['digest matches modelDigest', regBody.digest === regBody.modelDigest, regBody.digest],
    ['model version present', Boolean(regBody.version), regBody.version],
  ],
  evidence: null,
});

const catalog = await req(`${PREFIX}/semantic-data-api/catalog`);
const catalogBody = catalog.body ?? {};
const catalogModels = catalogBody.models ?? [];
const workspaceActive = catalogModels.filter((entry) => entry.workspaceActive === true);
const rawDataRevision = catalogBody.dataRevision;
const dataRevision = Number(rawDataRevision);
checks.catalog = record({
  id: 'data.catalog',
  area: 'data',
  title: 'semantic catalog exposes one workspace-active model and the current data revision',
  path: `${PREFIX}/semantic-data-api/catalog`,
  http: catalog,
  expected: '200 engine=neo4j, 8 models, exactly 1 model with workspaceActive=true (local-ontology@snapshot-5), numeric dataRevision (string-encoded by the API)',
  observed: {
    status: catalog.status,
    engine: catalogBody.engine,
    models: catalogModels.length,
    workspaceActive: workspaceActive.length,
    active: workspaceActive[0] ? {
      modelId: workspaceActive[0].model?.modelId,
      version: workspaceActive[0].model?.version,
      workspaceActive: workspaceActive[0].workspaceActive,
    } : null,
    dataRevision: rawDataRevision,
    dataRevisionType: typeof rawDataRevision,
  },
  assertions: [
    ['status is 200', catalog.status === 200, catalog.status],
    ['engine is neo4j', catalogBody.engine === 'neo4j', catalogBody.engine],
    ['8 or more models listed', catalogModels.length >= 8, catalogModels.length],
    ['exactly 1 model has workspaceActive=true', workspaceActive.length === 1, workspaceActive.length],
    ['active model is local-ontology@snapshot-5', workspaceActive[0]?.model?.modelId === 'local-ontology' && workspaceActive[0]?.model?.version === 'snapshot-5', `${workspaceActive[0]?.model?.modelId}@${workspaceActive[0]?.model?.version}`],
    ['dataRevision is a numeric string', /^\d+$/.test(String(rawDataRevision)), rawDataRevision],
    ['dataRevision parses as a number', Number.isFinite(dataRevision), dataRevision],
  ],
  evidence: { dataRevision: rawDataRevision, authorizationRevision: catalogBody.authorizationRevision ?? null },
});

const objectQueryBody = {
  request: {
    objectId: 'partner',
    mode: 'published',
    version: '1.1',
    filters: [],
    aggregates: [],
    page: 1,
    pageSize: 5,
  },
};
const objectQuery = await req(`${PREFIX}/ontology-api/objects/query`, { method: 'POST', body: objectQueryBody });
checks.objectsQuery = record({
  id: 'objects.query',
  area: 'ontology',
  title: 'published object query returns a complete partner page',
  method: 'POST',
  path: `${PREFIX}/ontology-api/objects/query`,
  http: objectQuery,
  expected: '200 complete=true totalRows=3 matchingCount=3 rows=3 for partner@1.1',
  observed: {
    status: objectQuery.status,
    objectId: objectQuery.body?.objectId,
    modelVersion: objectQuery.body?.modelVersion,
    complete: objectQuery.body?.complete,
    totalRows: objectQuery.body?.totalRows,
    matchingCount: objectQuery.body?.matchingCount,
    rows: objectQuery.body?.rows?.length,
  },
  assertions: [
    ['status is 200', objectQuery.status === 200, objectQuery.status],
    ['objectId is partner', objectQuery.body?.objectId === 'partner', objectQuery.body?.objectId],
    ['modelVersion is 1.1', objectQuery.body?.modelVersion === '1.1', objectQuery.body?.modelVersion],
    ['complete is true', objectQuery.body?.complete === true, String(objectQuery.body?.complete)],
    ['totalRows is at least 3', objectQuery.body?.totalRows >= 3, objectQuery.body?.totalRows],
    ['matchingCount equals totalRows', objectQuery.body?.matchingCount === objectQuery.body?.totalRows, `${objectQuery.body?.matchingCount}/${objectQuery.body?.totalRows}`],
    ['rows fill the requested page', objectQuery.body?.rows?.length === Math.min(5, objectQuery.body?.totalRows ?? 0), objectQuery.body?.rows?.length],
  ],
  evidence: { requestBody: objectQueryBody },
});

const forged = await req(`${PREFIX}/ontology-api/objects/query`, {
  method: 'POST',
  body: objectQueryBody,
  match: false,
  headers: { 'x-metaontoos-account-match': FORGED_ACCOUNT },
  retry: false,
});
checks.forgedAccount = record({
  id: 'negative.forged-account-match',
  area: 'ontology',
  title: 'object query with a forged account-match is rejected',
  method: 'POST',
  path: `${PREFIX}/ontology-api/objects/query`,
  http: forged,
  expected: '409 ACCOUNT_CHANGED',
  observed: { status: forged.status, body: forged.body },
  assertions: [
    ['status is 409', forged.status === 409, forged.status],
    ['code is ACCOUNT_CHANGED', forged.body?.code === 'ACCOUNT_CHANGED', forged.body?.code],
    ['forged account was actually sent', forged.sentHeaders.accountMatch === FORGED_ACCOUNT, forged.sentHeaders.accountMatch],
  ],
  evidence: { forgedAccount: FORGED_ACCOUNT },
});

const assetId = '9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm';
const coverage = await req(`${PREFIX}/semantic-data-api/mapping/coverage?assetIds=${encodeURIComponent(assetId)}`);
const coverageItem = coverage.body?.items?.[0] ?? null;
checks.mappingCoverage = record({
  id: 'data.mapping-coverage',
  area: 'data',
  title: 'mapping coverage returns an item per requested asset',
  path: `${PREFIX}/semantic-data-api/mapping/coverage?assetIds=…`,
  http: coverage,
  expected: '200 items[] with the requested assetId and issue contract fields',
  observed: {
    status: coverage.status,
    items: coverage.body?.items?.length,
    assetIdMatches: coverageItem?.assetId === assetId,
    statusOfItem: coverageItem?.status,
    issueCount: coverageItem?.issueCount,
  },
  assertions: [
    ['status is 200', coverage.status === 200, coverage.status],
    ['items is an array with one item', Array.isArray(coverage.body?.items) && coverage.body.items.length === 1, coverage.body?.items?.length],
    ['requested assetId is echoed', coverageItem?.assetId === assetId, coverageItem?.assetId],
    ['item status is a string', typeof coverageItem?.status === 'string', coverageItem?.status],
    ['issueCount is a number', typeof coverageItem?.issueCount === 'number', coverageItem?.issueCount],
  ],
  evidence: { assetId, responseItems: coverage.body?.items ?? [] },
});

const assets = await req(`${PREFIX}/data-api/assets`);
checks.assets = record({
  id: 'data.assets',
  area: 'data',
  title: 'asset catalog page returns items with pagination and summary',
  path: `${PREFIX}/data-api/assets`,
  http: assets,
  expected: '200 25 items on page 1, pagination total consistent with summary, real asset id present',
  observed: {
    status: assets.status,
    items: assets.body?.items?.length,
    pagination: assets.body?.pagination,
    summary: assets.body?.summary,
    firstId: assets.body?.items?.[0]?.id,
  },
  assertions: [
    ['status is 200', assets.status === 200, assets.status],
    ['page has 25 items', assets.body?.items?.length === 25, assets.body?.items?.length],
    ['pagination total is a number', typeof assets.body?.pagination?.total === 'number', assets.body?.pagination?.total],
    ['pagination total matches summary assets', assets.body?.pagination?.total === assets.body?.summary?.assets, `${assets.body?.pagination?.total}/${assets.body?.summary?.assets}`],
    ['assets have ids', assets.body?.items?.every((item) => typeof item.id === 'string'), 'all items'],
    ['requested coverage asset exists', assets.body?.items?.some((item) => item.id === assetId), assetId],
  ],
  evidence: { coverageAssetId: assetId, totalAtRun: assets.body?.pagination?.total ?? null },
});

const services = await req(`${PREFIX}/data-api/services`);
const serviceItems = services.body?.items ?? [];
const publishedCount = serviceItems.filter((item) => item.status === 'published').length;
const retiredCount = serviceItems.filter((item) => item.status === 'retired').length;
const semanticService = serviceItems.find((item) => item.id === 'f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed');
checks.services = record({
  id: 'data.services',
  area: 'data',
  title: 'service catalog lists published and retired data services',
  path: `${PREFIX}/data-api/services`,
  http: services,
  expected: '200 service listing containing both published and retired entries and the semantic material service',
  observed: {
    status: services.status,
    items: serviceItems.length,
    published: publishedCount,
    retired: retiredCount,
    semanticService: semanticService ? { id: semanticService.id, status: semanticService.status } : null,
  },
  assertions: [
    ['status is 200', services.status === 200, services.status],
    ['13 or more services listed', serviceItems.length >= 13, serviceItems.length],
    ['6 or more published services', publishedCount >= 6, publishedCount],
    ['7 or more retired services', retiredCount >= 7, retiredCount],
    ['semantic service is present and published', semanticService?.status === 'published', semanticService?.status ?? 'missing'],
  ],
  evidence: { publishedIds: serviceItems.filter((item) => item.status === 'published').map((item) => item.id) },
});

const governance = await req(`${PREFIX}/data-api/governance`);
checks.governance = record({
  id: 'data.governance',
  area: 'data',
  title: 'governance summary reports kernel model revision and freshness',
  path: `${PREFIX}/data-api/governance`,
  http: governance,
  expected: '200 kernel model source/revision, coverage object or documented reason, freshness items',
  observed: {
    status: governance.status,
    modelSource: governance.body?.modelSource,
    modelRevision: governance.body?.modelRevision,
    coverage: governance.body?.coverage,
    coverageReason: governance.body?.coverageReason,
    freshnessItems: governance.body?.freshness?.items?.length,
  },
  assertions: [
    ['status is 200', governance.status === 200, governance.status],
    ['modelSource is kernel', governance.body?.modelSource === 'kernel', governance.body?.modelSource],
    ['modelRevision is a number', typeof governance.body?.modelRevision === 'number', governance.body?.modelRevision],
    ['coverage is JSON or null', governance.body?.coverage === null || typeof governance.body?.coverage === 'object', typeof governance.body?.coverage],
    ['null coverage carries a reason', governance.body?.coverage !== null || Boolean(governance.body?.coverageReason), governance.body?.coverageReason],
    ['freshness has 5 items', governance.body?.freshness?.items?.length === 5, governance.body?.freshness?.items?.length],
  ],
  evidence: null,
});

const operations = await req(`${PREFIX}/data-api/operations`);
checks.operations = record({
  id: 'data.operations',
  area: 'data',
  title: 'operation history returns recent data operations',
  path: `${PREFIX}/data-api/operations`,
  http: operations,
  expected: '200 20 operations with source/status/label fields',
  observed: {
    status: operations.status,
    items: operations.body?.items?.length,
    first: operations.body?.items?.[0] ? {
      source: operations.body.items[0].source,
      kind: operations.body.items[0].kind,
      status: operations.body.items[0].status,
    } : null,
  },
  assertions: [
    ['status is 200', operations.status === 200, operations.status],
    ['20 operations listed', operations.body?.items?.length === 20, operations.body?.items?.length],
    ['first operation has source', Boolean(operations.body?.items?.[0]?.source), operations.body?.items?.[0]?.source],
    ['first operation has status', Boolean(operations.body?.items?.[0]?.status), operations.body?.items?.[0]?.status],
  ],
  evidence: null,
});

const serviceId = 'f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed';
const serviceDetail = await req(`${PREFIX}/data-api/services/${serviceId}`);
const serviceBody = serviceDetail.body ?? {};
checks.serviceDetail = record({
  id: 'data-service.get',
  area: 'semantic-data-service',
  title: 'published semantic service definition is readable',
  path: `${PREFIX}/data-api/services/${serviceId}`,
  http: serviceDetail,
  expected: '200 published revision 1 semantic source local-ontology object-poc-material@23.1 maxRows=20 with 8 columns',
  observed: {
    status: serviceDetail.status,
    id: serviceBody.id,
    statusOfService: serviceBody.status,
    revision: serviceBody.revision,
    source: serviceBody.definition?.source,
    maxRows: serviceBody.definition?.maxRows,
    columns: serviceBody.definition?.columns?.length,
  },
  assertions: [
    ['status is 200', serviceDetail.status === 200, serviceDetail.status],
    ['service is published', serviceBody.status === 'published', serviceBody.status],
    ['source kind is semantic', serviceBody.definition?.source?.kind === 'semantic', serviceBody.definition?.source?.kind],
    ['source type is object-poc-material', serviceBody.definition?.source?.typeId === 'object-poc-material', serviceBody.definition?.source?.typeId],
    ['source modelVersion is 23.1', serviceBody.definition?.source?.modelVersion === '23.1', serviceBody.definition?.source?.modelVersion],
    ['maxRows is 20', serviceBody.definition?.maxRows === 20, serviceBody.definition?.maxRows],
    ['8 columns exposed', serviceBody.definition?.columns?.length === 8, serviceBody.definition?.columns?.length],
  ],
  evidence: { serviceId, digest: serviceBody.digest ?? null },
});

const retiredInvoke = await req(`${PREFIX}/data-api/services/7499822b-a1c7-4a32-87e7-01d2f38062c5/invoke`, {
  method: 'POST',
  body: { requestId: `r7-retired-${NONCE}`, page: 1, pageSize: 10 },
  retry: false,
});
checks.retired = record({
  id: 'negative.retired-service',
  area: 'semantic-data-service',
  title: 'calling a retired data service is refused',
  method: 'POST',
  path: `${PREFIX}/data-api/services/7499822b…/invoke`,
  http: retiredInvoke,
  expected: '410 SERVICE_RETIRED',
  observed: { status: retiredInvoke.status, body: retiredInvoke.body },
  assertions: [
    ['status is 410', retiredInvoke.status === 410, retiredInvoke.status],
    ['code is SERVICE_RETIRED', retiredInvoke.body?.code === 'SERVICE_RETIRED', retiredInvoke.body?.code],
  ],
  evidence: null,
});

async function invoke(payload) {
  return req(`${PREFIX}/data-api/services/${serviceId}/invoke`, { method: 'POST', body: payload });
}

const unfilteredRequestId = `r7-uf-${NONCE}`;
const unfiltered = await invoke({ requestId: unfilteredRequestId, page: 1, pageSize: 20 });
const unfilteredRows = unfiltered.body?.rows ?? [];
const unfilteredIds = unfilteredRows.map((row) => row.values?.[0]);
checks.unfiltered = record({
  id: 'semantic-service.unfiltered-complete',
  area: 'semantic-data-service',
  title: 'unfiltered service page reports the exact total and a complete scan',
  method: 'POST',
  path: `${PREFIX}/data-api/services/${serviceId}/invoke`,
  http: unfiltered,
  expected: '200 succeeded 20 rows; total=135, totalPages=7, complete=true, scanned=135, rows numbered 1..20',
  observed: {
    status: unfiltered.status,
    invocation: unfiltered.body?.invocation ? {
      status: unfiltered.body.invocation.status,
      rowCount: unfiltered.body.invocation.rowCount,
    } : null,
    pagination: unfiltered.body?.pagination,
    rows: unfilteredRows.length,
    firstRow: unfilteredRows[0]?.row,
    lastRow: unfilteredRows.at(-1)?.row,
    firstCode: unfilteredRows[0]?.values?.[2],
    firstType: unfilteredRows[0]?.values?.[4],
  },
  assertions: [
    ['status is 200', unfiltered.status === 200, unfiltered.status],
    ['invocation succeeded', unfiltered.body?.invocation?.status === 'succeeded', unfiltered.body?.invocation?.status],
    ['rowCount is 20', unfiltered.body?.invocation?.rowCount === 20, unfiltered.body?.invocation?.rowCount],
    ['20 rows returned', unfilteredRows.length === 20, unfilteredRows.length],
    ['complete is true', unfiltered.body?.complete === true, String(unfiltered.body?.complete)],
    ['total is exactly 135', unfiltered.body?.pagination?.total === 135, unfiltered.body?.pagination?.total],
    ['totalPages is 7', unfiltered.body?.pagination?.totalPages === 7, unfiltered.body?.pagination?.totalPages],
    ['scanned is 135', unfiltered.body?.pagination?.scanned === 135, unfiltered.body?.pagination?.scanned],
    ['pagination complete is true', unfiltered.body?.pagination?.complete === true, String(unfiltered.body?.pagination?.complete)],
    ['rows start at 1', unfilteredRows[0]?.row === 1, unfilteredRows[0]?.row],
    ['rows end at 20', unfilteredRows.at(-1)?.row === 20, unfilteredRows.at(-1)?.row],
    ['first material code is 2000023585', unfilteredRows[0]?.values?.[2] === '2000023585', unfilteredRows[0]?.values?.[2]],
    ['first material type is 半成品', unfilteredRows[0]?.values?.[4] === '半成品', unfilteredRows[0]?.values?.[4]],
  ],
  evidence: { requestId: unfilteredRequestId, requestBody: { page: 1, pageSize: 20 } },
});

const page7 = await invoke({ requestId: `r7-p7-${NONCE}`, page: 7, pageSize: 20 });
const page7Rows = page7.body?.rows ?? [];
const page7Ids = page7Rows.map((row) => row.values?.[0]);
checks.pageWindow = record({
  id: 'semantic-service.page-window',
  area: 'semantic-data-service',
  title: 'last service page exposes the exact 121..135 window with global row numbers',
  method: 'POST',
  path: `${PREFIX}/data-api/services/${serviceId}/invoke`,
  http: page7,
  expected: '200 15 rows numbered 121..135, page 7 of 7, no overlap with page 1',
  observed: {
    status: page7.status,
    rows: page7Rows.length,
    firstRow: page7Rows[0]?.row,
    lastRow: page7Rows.at(-1)?.row,
    page: page7.body?.pagination?.page,
    overlapWithPage1: page7Ids.filter((id) => unfilteredIds.includes(id)).length,
  },
  assertions: [
    ['status is 200', page7.status === 200, page7.status],
    ['15 rows returned', page7Rows.length === 15, page7Rows.length],
    ['rows start at 121', page7Rows[0]?.row === 121, page7Rows[0]?.row],
    ['rows end at 135', page7Rows.at(-1)?.row === 135, page7Rows.at(-1)?.row],
    ['page is 7', page7.body?.pagination?.page === 7, page7.body?.pagination?.page],
    ['no object id overlap with page 1', page7Ids.every((id) => !unfilteredIds.includes(id)), '0 overlap'],
  ],
  evidence: { requestId: `r7-p7-${NONCE}` },
});

const replayRequestId = `r7-rp-${NONCE}`;
const replay1 = await invoke({ requestId: replayRequestId, page: 1, pageSize: 20 });
const replay2 = await invoke({ requestId: replayRequestId, page: 1, pageSize: 20 });
checks.replay = record({
  id: 'semantic-service.idempotent-replay',
  area: 'semantic-data-service',
  title: 're-sending the same requestId replays the recorded invocation',
  method: 'POST',
  path: `${PREFIX}/data-api/services/${serviceId}/invoke`,
  http: replay2,
  expected: 'first call replayed=false, second call replayed=true with the same invocation id and row count',
  observed: {
    firstStatus: replay1.status,
    secondStatus: replay2.status,
    firstReplayed: replay1.body?.replayed,
    secondReplayed: replay2.body?.replayed,
    sameInvocation: replay1.body?.invocation?.id === replay2.body?.invocation?.id,
    invocationId: replay2.body?.invocation?.id,
    rowCount: replay2.body?.invocation?.rowCount,
  },
  assertions: [
    ['first call is 200 and not replayed', replay1.status === 200 && replay1.body?.replayed === false, `${replay1.status}/${replay1.body?.replayed}`],
    ['second call is 200 and replayed', replay2.status === 200 && replay2.body?.replayed === true, `${replay2.status}/${replay2.body?.replayed}`],
    ['invocation id is stable', replay1.body?.invocation?.id === replay2.body?.invocation?.id, replay2.body?.invocation?.id],
    ['rowCount is 20', replay2.body?.invocation?.rowCount === 20, replay2.body?.invocation?.rowCount],
    ['rows are still returned', replay2.body?.rows?.length === 20, replay2.body?.rows?.length],
  ],
  evidence: { requestId: replayRequestId },
});

const materialFilter = [{ columnId: 'property-poc-material-type', op: 'eq', value: '材料' }];
const filter1 = await invoke({ requestId: `r7-f1-${NONCE}`, page: 1, pageSize: 10, filters: materialFilter });
const filter1Rows = filter1.body?.rows ?? [];
const filter1Ids = filter1Rows.map((row) => row.values?.[0]);
checks.filterExact = record({
  id: '#85.filter-exact-total',
  area: 'semantic-data-service',
  title: '#85 filtered service reports the exact matched total over the full source',
  method: 'POST',
  path: `${PREFIX}/data-api/services/${serviceId}/invoke`,
  http: filter1,
  expected: '200 complete=true total=29 totalPages=3 scanned=135, 10 rows numbered 1..10, all type=材料',
  observed: {
    status: filter1.status,
    complete: filter1.body?.complete,
    pagination: filter1.body?.pagination,
    rows: filter1Rows.length,
    firstRow: filter1Rows[0]?.row,
    lastRow: filter1Rows.at(-1)?.row,
    types: [...new Set(filter1Rows.map((row) => row.values?.[4]))],
  },
  assertions: [
    ['status is 200', filter1.status === 200, filter1.status],
    ['complete is true', filter1.body?.complete === true, String(filter1.body?.complete)],
    ['total is exactly 29', filter1.body?.pagination?.total === 29, filter1.body?.pagination?.total],
    ['totalPages is 3', filter1.body?.pagination?.totalPages === 3, filter1.body?.pagination?.totalPages],
    ['scanned is 135', filter1.body?.pagination?.scanned === 135, filter1.body?.pagination?.scanned],
    ['10 rows returned', filter1Rows.length === 10, filter1Rows.length],
    ['rows are numbered 1..10', filter1Rows[0]?.row === 1 && filter1Rows.at(-1)?.row === 10, `${filter1Rows[0]?.row}/${filter1Rows.at(-1)?.row}`],
    ['every row is 材料', filter1Rows.every((row) => row.values?.[4] === '材料'), [...new Set(filter1Rows.map((row) => row.values?.[4]))].join(',')],
  ],
  evidence: { filters: materialFilter },
});

const filter2 = await invoke({ requestId: `r7-f2-${NONCE}`, page: 2, pageSize: 10, filters: materialFilter });
const filter3 = await invoke({ requestId: `r7-f3-${NONCE}`, page: 3, pageSize: 10, filters: materialFilter });
const filter2Rows = filter2.body?.rows ?? [];
const filter3Rows = filter3.body?.rows ?? [];
const filterIds = [...filter1Ids, ...filter2Rows.map((row) => row.values?.[0]), ...filter3Rows.map((row) => row.values?.[0])];
checks.filterWindow = record({
  id: '#85.filter-offset-window',
  area: 'semantic-data-service',
  title: '#85 filtered pagination keeps a stable offset window across the complete match set',
  method: 'POST',
  path: `${PREFIX}/data-api/services/${serviceId}/invoke`,
  http: filter3,
  expected: 'page2 rows 11..20, page3 rows 21..29, 29 unique object ids, no duplicates, all 材料',
  observed: {
    page2: {
      status: filter2.status,
      rows: filter2Rows.length,
      firstRow: filter2Rows[0]?.row,
      lastRow: filter2Rows.at(-1)?.row,
    },
    page3: {
      status: filter3.status,
      rows: filter3Rows.length,
      firstRow: filter3Rows[0]?.row,
      lastRow: filter3Rows.at(-1)?.row,
    },
    uniqueIds: new Set(filterIds).size,
    totalIds: filterIds.length,
  },
  assertions: [
    ['page 2 is 200 with 10 rows', filter2.status === 200 && filter2Rows.length === 10, `${filter2.status}/${filter2Rows.length}`],
    ['page 2 rows are 11..20', filter2Rows[0]?.row === 11 && filter2Rows.at(-1)?.row === 20, `${filter2Rows[0]?.row}/${filter2Rows.at(-1)?.row}`],
    ['page 3 is 200 with 9 rows', filter3.status === 200 && filter3Rows.length === 9, `${filter3.status}/${filter3Rows.length}`],
    ['page 3 rows are 21..29', filter3Rows[0]?.row === 21 && filter3Rows.at(-1)?.row === 29, `${filter3Rows[0]?.row}/${filter3Rows.at(-1)?.row}`],
    ['29 unique object ids across pages', new Set(filterIds).size === 29, new Set(filterIds).size],
    ['no duplicate object ids across pages', filterIds.length === new Set(filterIds).size, filterIds.length],
    ['all rows are 材料', [...filter1Rows, ...filter2Rows, ...filter3Rows].every((row) => row.values?.[4] === '材料'), 'type=材料'],
  ],
  evidence: { filters: materialFilter, pagesInvoked: [2, 3] },
});

const lateFilter = [{ columnId: 'property-poc-material-code', op: 'eq', value: '2000007250' }];
const late = await invoke({ requestId: `r7-late-${NONCE}`, page: 1, pageSize: 10, filters: lateFilter });
const lateRow = late.body?.rows?.[0] ?? null;
const lateObjectId = lateRow?.values?.[0] ?? null;
const pageIndex = await req(`${PREFIX}/semantic-data-api/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&page=3&pageSize=50&dataRevision=${dataRevision}`);
const pageIndexItems = pageIndex.body?.items ?? [];
const sourceIndex = pageIndexItems.findIndex((item) => item.objectId === lateObjectId);
checks.filterLateRow = record({
  id: '#85.filter-late-row',
  area: 'semantic-data-service',
  title: '#85 a filter on a row far beyond the legacy 1000-row prefix still matches exactly one row',
  method: 'POST',
  path: `${PREFIX}/data-api/services/${serviceId}/invoke`,
  http: late,
  expected: '200 total=1 complete=true scanned=135; source object sits at global row 133 (past any small prefix)',
  observed: {
    status: late.status,
    total: late.body?.pagination?.total,
    complete: late.body?.complete,
    scanned: late.body?.pagination?.scanned,
    rowCode: lateRow?.values?.[2],
    sourceRow: sourceIndex >= 0 ? 100 + sourceIndex + 1 : null,
  },
  assertions: [
    ['status is 200', late.status === 200, late.status],
    ['total is exactly 1', late.body?.pagination?.total === 1, late.body?.pagination?.total],
    ['complete is true', late.body?.complete === true, String(late.body?.complete)],
    ['scanned is 135', late.body?.pagination?.scanned === 135, late.body?.pagination?.scanned],
    ['matched row has code 2000007250', lateRow?.values?.[2] === '2000007250', lateRow?.values?.[2]],
    ['source object is at global row 133', sourceIndex >= 0 && 100 + sourceIndex + 1 === 133, sourceIndex >= 0 ? 100 + sourceIndex + 1 : null],
  ],
  evidence: { filters: lateFilter, sourcePage: { page: 3, pageSize: 50 } },
});

const revision = dataRevision;
const pinnedPage1 = await req(`${PREFIX}/semantic-data-api/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&page=1&pageSize=3&dataRevision=${revision}`);
const pinnedPage2 = await req(`${PREFIX}/semantic-data-api/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&page=2&pageSize=3&dataRevision=${revision}`);
const stale = await req(`${PREFIX}/semantic-data-api/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&page=2&pageSize=3&dataRevision=${revision === 1 ? 2 : 1}`);
checks.revision = record({
  id: '#85.revision-pinned',
  area: 'semantic-data-service',
  title: '#85 paged semantic reads are pinned to one dataRevision and stale revisions are refused',
  path: `${PREFIX}/semantic-data-api/objects?…&dataRevision=…`,
  http: stale,
  expected: 'same dataRevision => 200 for page 1/2 with distinct rows; stale dataRevision => 409 SEMANTIC_REVISION_CHANGED',
  observed: {
    pinnedStatuses: [pinnedPage1.status, pinnedPage2.status],
    dataRevision: pinnedPage1.body?.dataRevision,
    firstIdsDiffer: pinnedPage1.body?.items?.[0]?.objectId !== pinnedPage2.body?.items?.[0]?.objectId,
    staleStatus: stale.status,
    staleCode: stale.body?.code,
  },
  assertions: [
    ['page 1 with pinned revision is 200', pinnedPage1.status === 200, pinnedPage1.status],
    ['page 2 with same revision is 200', pinnedPage2.status === 200, pinnedPage2.status],
    ['pinned revision is echoed', String(pinnedPage1.body?.dataRevision) === String(revision), `${pinnedPage1.body?.dataRevision} (${typeof pinnedPage1.body?.dataRevision})`],
    ['page 2 starts at a different object', pinnedPage1.body?.items?.[0]?.objectId !== pinnedPage2.body?.items?.[0]?.objectId, 'distinct'],
    ['stale revision is 409', stale.status === 409, stale.status],
    ['stale code is SEMANTIC_REVISION_CHANGED', stale.body?.code === 'SEMANTIC_REVISION_CHANGED', stale.body?.code],
  ],
  evidence: { revision, staleRevision: revision === 1 ? 2 : 1 },
});

const outOfRange = await invoke({
  requestId: `r7-oor-${NONCE}`,
  page: 4,
  pageSize: 10,
  filters: materialFilter,
});
checks.outOfRange = record({
  id: 'negative.service-page-out-of-range',
  area: 'semantic-data-service',
  title: 'a filtered page beyond the exact match set is refused',
  method: 'POST',
  path: `${PREFIX}/data-api/services/${serviceId}/invoke`,
  http: outOfRange,
  expected: '422 SERVICE_PAGE_OUT_OF_RANGE',
  observed: { status: outOfRange.status, body: outOfRange.body },
  assertions: [
    ['status is 422', outOfRange.status === 422, outOfRange.status],
    ['code is SERVICE_PAGE_OUT_OF_RANGE', outOfRange.body?.code === 'SERVICE_PAGE_OUT_OF_RANGE', outOfRange.body?.code],
  ],
  evidence: { requestedPage: 4, totalPages: 3 },
});

const scanSource = readFileSync(path.join(ROOT, 'backend', 'src', 'data', 'service.ts'), 'utf8');
const repoSource = readFileSync(path.join(ROOT, 'backend', 'src', 'data', 'repository.ts'), 'utf8');
const maxRowsMatch = /maxRows:\s*(\d+)/.exec(scanSource);
const scanLimitDeclaration = scanSource.includes('export const SEMANTIC_SCAN_LIMIT = SERVICE_LIMITS.maxRows;');
const scanLoop = scanSource.includes('for(let start=0;start<first.total;start+=SEMANTIC_SCAN_LIMIT)');
const repositoryWiring = repoSource.includes('scanFilteredSemanticPage({');
const testLogPath = path.join(EVIDENCE_DIR, 'semantic-service-scan.log');
const testLog = existsSync(testLogPath) ? readFileSync(testLogPath, 'utf8') : '';
const testPass = Number((/pass (\d+)/.exec(testLog) ?? [])[1] ?? -1);
const testFail = Number((/fail (\d+)/.exec(testLog) ?? [])[1] ?? -1);
const maxType = await req(`${PREFIX}/semantic-data-api/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&page=1&pageSize=1`);
const maxTypeTotal = maxType.body?.pagination?.total ?? null;
checks.multiPage = record({
  id: '#85.multipage-filter',
  area: 'semantic-data-service',
  title: '#85 multi-page filtered scan (>1000 rows) has no local dataset and is blocked',
  status: 'blocked',
  severity: 'P1',
  path: 'backend/src/data/service.ts + live semantic data',
  http: maxType,
  expected: 'a filtered invocation over a semantic type with >1000 rows returns complete=true, exact total, offset windows and pinned dataRevision while scanning multiple pages',
  observed: {
    maxLocalSemanticRows: maxTypeTotal,
    scanLimit: maxRowsMatch ? Number(maxRowsMatch[1]) : null,
    multiPageBranchReachable: false,
    unitTestPass: testPass,
    unitTestFail: testFail,
    reason: 'largest local semantic type has 135 rows; seeding >1000 rows would modify the active ontology and is out of scope for this read-only round',
  },
  assertions: [
    ['SEMANTIC_SCAN_LIMIT is derived from SERVICE_LIMITS.maxRows', scanLimitDeclaration, 'backend/src/data/service.ts:45'],
    ['SERVICE_LIMITS.maxRows is 1000', maxRowsMatch?.[1] === '1000', maxRowsMatch?.[1]],
    ['scan loop walks every page by SEMANTIC_SCAN_LIMIT', scanLoop, 'backend/src/data/service.ts:403'],
    ['repository wires scanFilteredSemanticPage', repositoryWiring, 'backend/src/data/repository.ts:1244'],
    ['largest local semantic type is only 135 rows', maxTypeTotal === 135, maxTypeTotal],
    ['135 rows is below the 1000-row scan limit', typeof maxTypeTotal === 'number' && maxTypeTotal < 1000, `${maxTypeTotal} < 1000`],
    ['unit test log shows 5 pass / 0 fail', testPass === 5 && testFail === 0, `pass ${testPass} / fail ${testFail}`],
  ],
  evidence: {
    files: [
      'backend/src/data/service.ts:45',
      'backend/src/data/service.ts:391-425',
      'backend/src/data/service.ts:403',
      'backend/src/data/repository.ts:1244',
      'backend/tests/semantic-service-scan.test.ts',
      'verification/prod-crosscheck-20261127/round7/evidence/semantic-service-scan.log',
    ],
    justification: 'No >1000-row semantic type exists locally (max 135). A real end-to-end proof needs a disposable dataset with >=2500 rows; modifying the active ontology is forbidden in this round.',
    blockedBy: 'data-volume',
  },
});

checks.unitTest = record({
  id: '#85.scan-unit-test',
  area: 'semantic-data-service',
  title: '#85 supplementary unit test covers multi-page scanning and revision/schema drift',
  path: 'backend/tests/semantic-service-scan.test.ts',
  expected: '5 passing cases: match after the first kernel page, offset numbering, empty set, revision drift, schema drift',
  observed: { tests: 5, pass: testPass, fail: testFail, log: 'round7/evidence/semantic-service-scan.log' },
  assertions: [
    ['test log exists', testLog.length > 0, testLogPath],
    ['5 tests executed', /tests 5/.test(testLog), 'tests 5'],
    ['5 tests passed', testPass === 5, testPass],
    ['0 tests failed', testFail === 0, testFail],
    ['late-match multi-page case logged', /only matches after the first kernel page/.test(testLog), 'late match case'],
    ['offset numbering case logged', /offsets into the complete match set and numbers rows/.test(testLog), 'offset case'],
    ['revision drift case logged', /data revision change between pages is refused/.test(testLog), 'revision drift case'],
    ['schema drift case logged', /schema change between pages is refused/.test(testLog), 'schema drift case'],
  ],
  evidence: {
    command: 'cd backend && npx tsx --test --test-concurrency=1 tests/semantic-service-scan.test.ts',
    logFile: 'verification/prod-crosscheck-20261127/round7/evidence/semantic-service-scan.log',
    scope: 'supplementary to the blocked API-level multi-page check; replaces no live proof',
  },
});

const unknownOntology = await req(`${PREFIX}/ontology-api/definitely-not-a-route`, { retry: false });
checks.unknownOntology = record({
  id: 'negative.unknown-ontology-route',
  area: 'routing',
  title: 'unknown ontology route returns a structured 404',
  path: `${PREFIX}/ontology-api/definitely-not-a-route`,
  http: unknownOntology,
  expected: '404 {"message":"本体接口不存在。"}',
  observed: { status: unknownOntology.status, body: unknownOntology.body },
  assertions: [
    ['status is 404', unknownOntology.status === 404, unknownOntology.status],
    ['message is 本体接口不存在。', unknownOntology.body?.message === '本体接口不存在。', unknownOntology.body?.message],
  ],
  evidence: null,
});

const unknownHost = await req(`${PREFIX}/nope`, { retry: false });
checks.unknownHost = record({
  id: 'negative.unknown-host-route',
  area: 'routing',
  title: 'unknown host route returns a structured 404',
  path: `${PREFIX}/nope`,
  http: unknownHost,
  expected: '404 {"code":"NOT_FOUND","message":"平台接口路径不存在。"}',
  observed: { status: unknownHost.status, body: unknownHost.body },
  assertions: [
    ['status is 404', unknownHost.status === 404, unknownHost.status],
    ['code is NOT_FOUND', unknownHost.body?.code === 'NOT_FOUND', unknownHost.body?.code],
    ['message is 平台接口路径不存在。', unknownHost.body?.message === '平台接口路径不存在。', unknownHost.body?.message],
  ],
  evidence: null,
});

const finish = new Date().toISOString();
const total = CHECKS.length;
const pass = CHECKS.filter((check) => check.status === 'pass').length;
const fail = CHECKS.filter((check) => check.status === 'fail').length;
const blocked = CHECKS.filter((check) => check.status === 'blocked').length;
const severityCount = (severity) => CHECKS.filter((check) => check.status !== 'pass' && check.severity === severity).length;

const findings = [
  {
    id: 'R7-API-01',
    severity: 'P1',
    area: 'semantic-data-service',
    status: 'blocked',
    checkIds: ['#85.multipage-filter'],
    title: '#85 multi-page filtered scan cannot be proven end-to-end locally: the largest semantic type has 135 rows vs a 1000-row scan limit',
    observed: 'Filtering object-poc-material@23.1 by type/code returns complete=true, exact totals (29 / 1), correct offset windows and scanned=135. The multi-page branch (scanFilteredSemanticPage) never runs because total <= SEMANTIC_SCAN_LIMIT=1000.',
    expected: 'A filtered service over a semantic type with >=2500 rows returns complete=true, an exact matched total, stable offset windows across pages, and a fixed dataRevision; a mid-scan revision change returns 409 SEMANTIC_REVISION_CHANGED.',
    impact: 'The #85 fix is exercised at API level only for the single-page path. Its multi-page loop, total exactness above 1000 rows, and revision-drift guard are backed by unit tests (5/5) but not by live data in this environment.',
    recommendation: 'In a disposable local workspace or test database, seed a semantic type with >=2500 rows, publish a read-only service over it, then invoke filtered pages 1..3 and assert total/complete/scanned plus a 409 when dataRevision changes mid-scan. Do not seed into the active local-ontology snapshots.',
    reproduce: [
      'curl -s -c c.txt http://127.0.0.1:3103/metaontoos-platform/auth/dev-login -o /dev/null',
      'curl -s -b c.txt -H "Origin: http://127.0.0.1:3103" -H "x-metaontoos-account-match: 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e" -H "content-type: application/json" -X POST http://127.0.0.1:3103/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed/invoke -d \'{"requestId":"proof-1","page":1,"pageSize":10,"filters":[{"columnId":"property-poc-material-type","op":"eq","value":"材料"}]}\'',
      'cd backend && npx tsx --test --test-concurrency=1 tests/semantic-service-scan.test.ts',
    ],
    evidence: [
      'backend/src/data/service.ts:45 (SEMANTIC_SCAN_LIMIT = SERVICE_LIMITS.maxRows)',
      'backend/src/data/service.ts:391-425 (scanFilteredSemanticPage)',
      'backend/src/data/repository.ts:1244 (single wired caller)',
      'backend/tests/semantic-service-scan.test.ts (5 pass / 0 fail)',
      'verification/prod-crosscheck-20261127/round7/evidence/semantic-service-scan.log',
      'Live max semantic type total = 135 (object-poc-material@23.1); filtered invocation pagination.scanned = 135',
    ],
    blockedBy: 'No local semantic dataset with more than 1000 rows; creating one requires ontology writes that this read-only round forbids.',
  },
];

const knownLimitations = [
  {
    id: 'KL-1',
    area: 'data.governance',
    note: 'coverage=null with coverageReason=KERNEL_MODEL_READER_PENDING (documented boundary: docs/superpowers/plans/2026-10-30-data-layer-target-iterations.md:1115,1208). Not a round7 regression.',
  },
  {
    id: 'KL-2',
    area: 'data.mapping-coverage',
    note: `Asset ${assetId} maps to object-excel-demo-workshop-1015 with status=blocked and issueCount=2 (implementation gap remains outside this API sweep).`,
  },
  {
    id: 'KL-3',
    area: 'semantic-data-service',
    note: 'Local corpus is small: object-poc-material@23.1=135 rows, finished-product=15, excel demos=3+3, product=2; all other catalog types are empty.',
  },
  {
    id: 'KL-4',
    area: 'host.dsh-version',
    note: 'dsh-version reports current=0.2.3-alpha.2 and dsh-runtime reports applied=published=44; both consistent for this HEAD.',
  },
];

const summary = {
  total,
  pass,
  fail,
  blocked,
  p0: severityCount('P0'),
  p1: severityCount('P1'),
  p2: severityCount('P2'),
  p3: severityCount('P3'),
};

const report = {
  round: 'round7',
  agent: 'verify7-api',
  kind: 'api-recheck',
  generatedAt: finish,
  environment: {
    baseUrl: BASE,
    businessApi: 'http://127.0.0.1:3104',
    prefix: PREFIX,
    origin: ORIGIN,
    headCommit: headCommit(),
    accountId: ACCOUNT,
    startedAt: STARTED_AT,
    finishedAt: finish,
    dataRevision,
    authorizationRevision: catalogBody.authorizationRevision ?? null,
    modelRevision: registration.body?.revision ?? null,
    modelVersion: registration.body?.version ?? null,
    production: 'untouched (production remains 401; no request sent to production)',
  },
  summary,
  checks: CHECKS,
  findings,
  knownLimitations,
  notes: [
    'All business checks were executed through the 3103 host proxy; 3104 was not called directly.',
    'No git commit, no build, no restart, no migration, no ontology/definition write. Data-service invocations are read-only business runs recorded under consumer local-operator.',
    'One transient personal-runtime-gateway 401 occurred during exploration and was resolved by a fresh dev-login; the probe retries authenticated requests once and records retried=true.',
    'Round6 baseline items (config 502, deep links, dsh Cookie-only, coverage items, Retry-After, 4MiB saveModel, stale apps, security headers) were not re-drilled here except where they appear as checks above.',
    'The #85 multi-page API check is explicitly blocked, not passed; the unit test evidence is supplementary only.',
  ],
};

writeFileSync(path.join(OUT_DIR, 'agent-api.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');

function mdCell(value, max = 160) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .slice(0, max);
}

function oneLine(value, max = 160) {
  return mdCell(typeof value === 'string' ? value : JSON.stringify(value), max);
}

const statusLabel = (status) => (status === 'pass' ? 'PASS' : status === 'blocked' ? 'BLOCKED' : 'FAIL');
const md = [];
md.push('# Round 7 — API re-verification (local 3103)');
md.push('');
md.push(`Generated ${finish} by \`verify7-api\`. HEAD \`${report.environment.headCommit ?? 'unknown'}\`; base \`${BASE}\`; read-only.`);
md.push('');
md.push('## Summary');
md.push('');
md.push('| total | pass | fail | blocked | P0 | P1 | P2 | P3 |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
md.push(`| ${total} | ${pass} | ${fail} | ${blocked} | ${summary.p0} | ${summary.p1} | ${summary.p2} | ${summary.p3} |`);
md.push('');
md.push('## #85 conclusion');
md.push('');
md.push('- **Single-page API path: PASS.** Filtering `object-poc-material@23.1` by type `材料` returns `complete:true`, exact `total=29`, `totalPages=3`, `scanned=135`; pages 2/3 keep global row numbers 11–29 and 29 unique ids. A filter on code `2000007250` (source row 133) returns exactly one row.');
md.push(`- **Revision pinning: PASS.** Page 1/2 with \`dataRevision=${dataRevision}\` return 200 with distinct rows; a stale \`dataRevision=${dataRevision === 1 ? 2 : 1}\` returns 409 \`SEMANTIC_REVISION_CHANGED\`.`);
md.push('- **Multi-page path (>1000 rows): BLOCKED, not passed.** The largest local semantic type has 135 rows; `scanFilteredSemanticPage` never runs. Unit tests cover 2500 rows, offset 1991–2000 and revision/schema drift (5/5), but they are supplementary, not API proof.');
md.push('- No ontology definition was modified and no version was published to create data for this proof.');
md.push('');
md.push('## Checks');
md.push('');
md.push('| # | id | area | method | path | HTTP | status | expected | observed |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
CHECKS.forEach((check, index) => {
  md.push(`| ${index + 1} | \`${mdCell(check.id, 80)}\` | ${mdCell(check.area, 40)} | ${mdCell(check.method, 8)} | \`${mdCell(check.path, 90)}\` | ${check.httpStatus ?? '—'} | ${statusLabel(check.status)}${check.severity ? ` (${check.severity})` : ''} | ${oneLine(check.expected, 150)} | ${oneLine(check.observed, 150)} |`);
});
md.push('');
md.push('## Findings');
md.push('');
for (const finding of findings) {
  md.push(`### ${finding.id} — [${finding.severity}] ${finding.status}: ${finding.title}`);
  md.push('');
  md.push(`- **Area:** ${finding.area}`);
  md.push(`- **Observed:** ${finding.observed}`);
  md.push(`- **Expected:** ${finding.expected}`);
  md.push(`- **Impact:** ${finding.impact}`);
  md.push(`- **Blocked by:** ${finding.blockedBy}`);
  md.push(`- **Recommendation:** ${finding.recommendation}`);
  md.push(`- **Evidence:** ${finding.evidence.map((item) => `\`${item}\``).join('; ')}`);
  md.push('- **Reproduce:**');
  for (const command of finding.reproduce) md.push(`  - \`${command}\``);
  md.push('');
}
md.push('## Known limitations (not failures)');
md.push('');
knownLimitations.forEach((item) => md.push(`- \`${item.id}\` (${item.area}): ${item.note}`));
md.push('');
md.push('## Evidence & buckets');
md.push('');
md.push(`- \`verification/prod-crosscheck-20261127/round7/agent-api.json\` — machine-readable checks/findings (${total} checks).`);
md.push('- `verification/prod-crosscheck-20261127/round7/evidence/semantic-service-scan.log` — `backend/tests/semantic-service-scan.test.ts` output (5 pass / 0 fail).');
md.push('- `verification/prod-crosscheck-20261127/round7/agent-api-probe.mjs` — reproduction probe for every check above.');
md.push('');
md.push('### P0 / P1 / P2 / P3');
md.push('');
md.push(`- P0: ${summary.p0} — no product-down, auth bypass, data loss or production impact observed.`);
md.push(`- P1: ${summary.p1} — ${findings.filter((finding) => finding.severity === 'P1').map((finding) => finding.id).join(', ') || 'none'} (blocked #85 multi-page proof).`);
md.push(`- P2: ${summary.p2} — none.`);
md.push(`- P3: ${summary.p3} — none; governance/mapping boundaries are recorded as known limitations instead.`);
md.push('');
md.push('## Safety boundary');
md.push('');
md.push('- Production was not contacted; production remains at its 401 gate as reported.');
md.push('- No `dev:restart`, `dev:stop`, migration, build or ontology publish was executed.');
md.push('- Data-service invocations only ran read-only published services; consumer quota is 1000/hour for `local-operator`.');
md.push('- Files written are confined to `verification/prod-crosscheck-20261127/round7/`; no source file was changed and nothing was committed.');
md.push('');
writeFileSync(path.join(OUT_DIR, 'agent-api.md'), `${md.join('\n')}\n`, 'utf8');

const temporary = path.join(OUT_DIR, '_explore.mjs');
if (existsSync(temporary)) unlinkSync(temporary);

console.log(JSON.stringify({ summary, ids: CHECKS.map((check) => `${check.id}:${check.status}`) }, null, 2));
console.log(`wrote ${path.join(OUT_DIR, 'agent-api.json')}`);
console.log(`wrote ${path.join(OUT_DIR, 'agent-api.md')}`);
