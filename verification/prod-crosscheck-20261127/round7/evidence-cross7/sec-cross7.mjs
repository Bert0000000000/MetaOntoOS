// Round7 security / boundary probe: unauth, forged account header, unknown routes, deep-link panels, rate limit.
import { rawFetch, API, ACCOUNT, login, makeCaller, save, uniq } from './lib.mjs';

const tag = uniq('r7sec');
const state = { tag, cases: {} };
const put = (id, r, extra = {}) => {
  state.cases[id] = {
    path: r.path ?? r.url, method: r.method, status: r.status, ms: r.ms, bytes: r.bytes,
    headers: r.headers, body: typeof r.body === 'string' ? r.body.slice(0, 400) : r.body, error: r.error, ...extra,
  };
  console.log(id, r.status, r.headers?.location ?? JSON.stringify(r.body).slice(0, 120));
  return r;
};

// 1. unauthenticated API (JSON) + unauthenticated HTML deep link
put('unauth.api.services', await rawFetch(API + '/data-api/services', { headers: { accept: 'application/json' } }));
put('unauth.workbench.html', await rawFetch('/workbench/ontology/objects/partner', { headers: { accept: 'text/html' } }));

// 2. forged account-match with a real session cookie
const session = await login();
const forged = await rawFetch(API + '/data-api/services', {
  headers: {
    accept: 'application/json',
    cookie: session.cookie,
    'x-metaontoos-account-match': '00000000-0000-4000-8000-000000000000',
  },
});
put('forged.accountMatch', forged);

// 3. unknown routes: platform API + legacy ontology prefix
put('unknown.platformApi', await rawFetch(API + `/zzz-${tag}`, {
  headers: { accept: 'application/json', cookie: session.cookie, 'x-metaontoos-account-match': ACCOUNT },
}));
put('unknown.ontologyApi', await rawFetch(`/ontology-api/zzz-${tag}`, {
  headers: { accept: 'application/json', cookie: session.cookie, 'x-metaontoos-account-match': ACCOUNT },
}));

// 4. deep links with a real session: valid panels + unknown segment + forged panel query
const html = { accept: 'text/html', cookie: session.cookie };
put('deeplink.ontology', await rawFetch('/workbench/ontology/objects/partner?foo=1', { headers: html }));
put('deeplink.data', await rawFetch('/workbench/data/assets/abc', { headers: html }));
put('deeplink.apps', await rawFetch('/workbench/apps/list', { headers: html }));
put('deeplink.shared', await rawFetch('/workbench/shared/config', { headers: html }));
put('deeplink.unknownSegment', await rawFetch(`/workbench/zzz-${tag}/view`, { headers: html }));
put('deeplink.forgedPanelQuery', await rawFetch('/workbench?panel=metaontoos-center-EVIL', { headers: html }));

// 5. deep-link whitelist unit test (static)
const unit = await (async () => {
  try {
    const mod = await import('../../../integrations/dsh-workbench/src/workbench-deep-link.mjs');
    const dir = new URL('../../../integrations/dsh-workbench/src/workbench-deep-link.mjs', import.meta.url);
    void dir;
    state.deepLinkUnit = {
      panelPattern: String(mod.panelPattern ?? ''),
      valid: ['metaontoos-center-ONTO', 'metaontoos-center-DATA', 'metaontoos-center-AI', 'metaontoos-center-APP', 'metaontoos-center-SHARED'].map(p => [p, mod.panelFromWorkbenchSearch?.(`?panel=${p}`)]),
      invalid: ['metaontoos-center-EVIL', 'metaontoos-center-', 'evil', ''].map(p => [p, mod.panelFromWorkbenchSearch?.(`?panel=${p}`)]),
      route: ['/workbench/ontology/objects/partner', '/workbench/zzz/view', '/workbench/'].map(p => [p, mod.panelForWorkbenchPath?.(p)]),
    };
  } catch (error) { state.deepLinkUnit = { error: String(error?.message || error) }; }
})();

// 6. rate limit: fresh session, burst a low-cost endpoint until 429, capture Retry-After
const burstSession = await login();
const burstCaller = makeCaller(burstSession.cookie);
const burst = { attempts: 0, first429At: null, statuses: {}, lastOkMs: null, sample429: null, sampleOk: null };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
for (let i = 1; i <= 140; i += 1) {
  const r = await burstCaller('/semantic-data-api/catalog');
  burst.attempts = i;
  burst.statuses[r.status] = (burst.statuses[r.status] ?? 0) + 1;
  if (r.status === 200) {
    burst.lastOkMs = r.ms;
    if (!burst.sampleOk) burst.sampleOk = { status: r.status, ms: r.ms, headers: r.headers };
  }
  if (r.status === 429) {
    burst.first429At = i;
    burst.sample429 = { status: r.status, ms: r.ms, headers: r.headers, body: r.body };
    break;
  }
  if (i % 20 === 0) console.log('burst', i, JSON.stringify(burst.statuses));
}
state.rateLimit = burst;
console.log('rateLimit', JSON.stringify({ attempts: burst.attempts, first429At: burst.first429At, statuses: burst.statuses, retryAfter: burst.sample429?.headers?.['retry-after'] ?? null }));

const file = save('sec-cross7.json', state);
console.log('saved', file);
