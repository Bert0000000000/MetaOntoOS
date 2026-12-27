import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import {createHash} from 'node:crypto';

const impl = await import('../src/account-auth-host.mjs').catch(() => ({}));
const prefix = '/metaontoos-platform/auth';
const session = { user: { id: 'account-1', email: 'admin@example.com', principalId: 'principal-1', label: 'Administrator' }, expiresAt: '2099-01-01T00:00:00.000Z' };
const account = { id: 'account-1', email: 'admin@example.com', principalId: 'principal-1' };
const missingHandler = (_req, res) => { res.writeHead(404); res.end(); };
const createHandler = options => impl.createAccountAuthHandler?.(options) ?? missingHandler;
async function instance(t, handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}
function json(res, status, payload, headers = {}) { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(payload)); }
async function proxy(t, upstream, options = {}) {
  let origin;
  const host = await instance(t, createHandler({ config: { origin: upstream.url, token: 'fixture-private-transport', authMode: 'account' }, authorize: () => 401, origin: () => origin, ...options }));
  origin = host.url;
  return host;
}
function post(origin, body = '{}', type = 'application/json') { return { method: 'POST', headers: { Origin: origin, 'Content-Type': type }, body, redirect: 'manual' }; }

test('bootstrap authorization survives a new handler and is consumed only by administrator initialization',async t=>{
  const proof='owned-initialization-fixture',writes=[];let required=true;
  const upstream=await instance(t,async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    if(req.url==='/api/auth/config')return json(res,200,{mode:'account',bootstrapRequired:required,bootstrapEmail:'admin@example.com',bootstrapAuthorized:true});
    if(req.url==='/api/auth/initialize'){writes.push(JSON.parse(body));required=false;return json(res,200,session,{'Set-Cookie':'metaontoos_session=fixture-session; HttpOnly; Path=/'});}
    return json(res,401,{message:'unauthorized'});
  });
  const config={origin:upstream.url,token:'owned-host-transport-fixture-long-enough',authMode:'account',bootstrapTokenHash:createHash('sha256').update(proof).digest('hex')};
  const host=await proxy(t,upstream,{config});
  assert.equal((await (await fetch(host.url+prefix+'/config')).json()).bootstrapAuthorized,false);
  const response=await fetch(host.url+prefix+'/bootstrap',post(host.url,JSON.stringify({bootstrapToken:proof})));
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true});
  const header=response.headers.get('set-cookie');assert.match(header,/HttpOnly/);assert.equal(header.includes(proof),false);
  const cookie=header.split(';')[0];
  host.server.removeAllListeners('request');host.server.on('request',createHandler({config,authorize:()=>401,origin:host.url}));
  const authorized=await fetch(host.url+prefix+'/config',{headers:{Cookie:cookie}});assert.equal((await authorized.json()).bootstrapAuthorized,true);
  const enter=await fetch(host.url+prefix+'/enter',{...post(host.url,'','application/x-www-form-urlencoded'),headers:{...post(host.url,'','application/x-www-form-urlencoded').headers,Cookie:cookie}});assert.equal(enter.status,303);assert.equal(enter.headers.get('location'),host.url+'/login');
  const initialize=await fetch(host.url+prefix+'/initialize',{...post(host.url,JSON.stringify({email:'admin@example.com',password:'Fixture-Only-Password-1!'})),headers:{...post(host.url).headers,Cookie:cookie}});
  assert.equal(initialize.status,200);assert.deepEqual(writes,[{email:'admin@example.com',password:'Fixture-Only-Password-1!',bootstrapToken:proof}]);
  assert.ok(initialize.headers.getSetCookie().some(value=>value.startsWith('metaontoos_bootstrap=')&&value.includes('Max-Age=0')));
  const closed=await fetch(host.url+prefix+'/config',{headers:{Cookie:cookie}});const closedBody=await closed.json();assert.equal(closedBody.bootstrapAuthorized,false);assert.equal(Object.hasOwn(closedBody,'bootstrapEmail'),false);
});

test('bootstrap authorization rejects wrong proof, cross-origin exchange and initialization without a valid grant',async t=>{
  let initializations=0;
  const upstream=await instance(t,(req,res)=>{if(req.url==='/api/auth/initialize')initializations++;json(res,200,{mode:'account',bootstrapRequired:true,bootstrapEmail:'admin@example.com'});});
  const config={origin:upstream.url,token:'owned-host-transport-fixture-long-enough',authMode:'account',bootstrapTokenHash:createHash('sha256').update('correct-proof').digest('hex')};
  const host=await proxy(t,upstream,{config});
  const wrong=await fetch(host.url+prefix+'/bootstrap',post(host.url,JSON.stringify({bootstrapToken:'wrong-proof'})));assert.equal(wrong.status,403);assert.equal(wrong.headers.get('set-cookie'),null);
  const foreign=await fetch(host.url+prefix+'/bootstrap',post('https://outside.example',JSON.stringify({bootstrapToken:'correct-proof'})));assert.equal(foreign.status,403);
  const bare=await fetch(host.url+prefix+'/initialize',post(host.url,JSON.stringify({email:'admin@example.com',password:'Fixture-Only-Password-1!'})));assert.equal(bare.status,403);assert.equal(initializations,0);
});

test('session capability projection retains only a real dshAdmin boolean and old sessions grant nothing', () => {
  assert.deepEqual(impl.sessionProjection(session), session);
  for (const dshAdmin of [true, false]) {
    assert.deepEqual(impl.sessionProjection({ ...session, dshAdmin: true, capabilities: { dshAdmin, superuser: true, secret: 'discard' } }), { ...session, capabilities: { dshAdmin } });
  }
});

test('session capability projection rejects malformed flags instead of coercing them to administrators', () => {
  for (const capabilities of [null, [], true, {}, { dshAdmin: 'true' }, { dshAdmin: 'false' }, { dshAdmin: 1 }, { dshAdmin: 0 }, { dshAdmin: null }, { dshAdmin: new Boolean(true) }]) {
    assert.throws(() => impl.sessionProjection({ ...session, capabilities }), /Invalid session/);
  }
});

test('HTTP session projection rejects malformed capability flags before they reach the browser', async t => {
  let capabilities = { dshAdmin: true, unrelatedPrivilege: true };
  const upstream = await instance(t, (_req, res) => json(res, 200, { ...session, capabilities }));
  const host = await proxy(t, upstream);
  const valid = await fetch(host.url + prefix + '/session');
  assert.equal(valid.status, 200);
  assert.deepEqual(await valid.json(), { ...session, capabilities: { dshAdmin: true } });
  for (const value of [{ dshAdmin: 'true' }, { dshAdmin: null }, {}, [], null]) {
    capabilities = value;
    const rejected = await fetch(host.url + prefix + '/session');
    assert.equal(rejected.status, 502);
    assert.deepEqual(await rejected.json(), { message: '账号服务响应无效，请重试。' });
  }
});

test('public account config passes the official trust fence and exposes only public bootstrap fields', async t => {
  let seen;
  const upstream = await instance(t, (req, res) => { seen = { path: req.url, auth: req.headers.authorization, cookie: req.headers.cookie, user: req.headers['x-user-id'] }; json(res, 200, { mode: 'account', bootstrapRequired: true, bootstrapEmail: 'admin@example.com', serviceRoleKey: 'fixture-provider-secret', access_token: 'fixture-provider-access' }); });
  const host = await proxy(t, upstream);
  const response = await fetch(host.url + prefix + '/config', { headers: { Cookie: 'dsh_fixture=official; metaontoos_session=fixture-session; unrelated=discard', Authorization: 'Bearer caller', 'X-User-Id': 'spoof' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { mode: 'account', bootstrapRequired: true, bootstrapEmail: 'admin@example.com',bootstrapAuthorized:false });
  assert.deepEqual(seen, { path: '/api/auth/config', auth: 'Bearer fixture-private-transport', cookie: 'metaontoos_session=fixture-session', user: undefined });
});

test('auth writes map only approved paths and preserve trusted session Set-Cookie without provider tokens', async t => {
  const seen = [];
  const cookie = 'metaontoos_session=fixture-session; HttpOnly; SameSite=Strict; Path=/';
  const upstream = await instance(t, async (req, res) => {
    let body = ''; for await (const part of req) body += part;
    seen.push({ path: req.url, method: req.method, body: JSON.parse(body), cookie: req.headers.cookie, origin: req.headers.origin });
    const payload = req.url === '/api/auth/accounts' ? account : req.url === '/api/auth/logout' ? { ok: true } : { ...session, access_token: 'fixture-provider-access', refresh_token: 'fixture-provider-refresh' };
    json(res, 200, payload, { 'Set-Cookie': cookie, Authorization: 'fixture-provider-secret' });
  });
  const host = await proxy(t, upstream);
  for (const [route, body, expected] of [['login', { email: 'admin@example.com', password: 'fixture-password' }, session], ['initialize', { email: 'admin@example.com', password: 'fixture-password', bootstrapToken: 'fixture-bootstrap' }, session], ['logout', {}, { ok: true }], ['accounts', { principalId: 'principal-1', email: 'admin@example.com', password: 'fixture-password' }, account]]) {
    const response = await fetch(host.url + prefix + '/' + route, { ...post(host.url, JSON.stringify(body)), headers: { ...post(host.url).headers, Cookie: 'other=discard; metaontoos_session=fixture-session' } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), expected);
    assert.deepEqual(response.headers.getSetCookie(), route === 'logout' ? [cookie, 'metaontoos_session_view=; Path=/; Max-Age=0'] : [cookie]);
    assert.equal(response.headers.get('authorization'), null);
    assert.deepEqual(seen.at(-1), { path: '/api/auth/' + route, method: 'POST', body, cookie: 'metaontoos_session=fixture-session', origin: host.url });
  }
});

test('business session and account-management denials are backend decisions even without dsh admission', async t => {
  const upstream = await instance(t, (req, res) => json(res, req.url === '/api/auth/accounts' ? 403 : 401, { message: 'denied' }));
  const host = await proxy(t, upstream);
  for (const [route, expected] of [['session', 401], ['accounts', 403]]) {
    const response = await fetch(host.url + prefix + '/' + route);
    assert.equal(response.status, expected);
    assert.deepEqual(await response.json(), { message: 'denied' });
  }
});

test('auth boundary rejects cross-origin, invalid JSON, identity writes, oversized bodies and path abuse before upstream', async t => {
  let requests = 0;
  const upstream = await instance(t, (_req, res) => { requests++; json(res, 200, session); });
  const host = await proxy(t, upstream, { maxBytes: 64 });
  const cases = [
    ['/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }, 403],
    ['/login', post('https://hostile.example'), 403],
    ['/config', { headers: { Origin: 'https://hostile.example' } }, 403],
    ['/login', post(host.url, '{}', 'text/plain'), 415],
    ['/login', post(host.url, '{}', 'application/json-evil'), 415],
    ['/login', post(host.url, '{'), 400],
    ['/login', post(host.url, 'x'.repeat(65)), 413],
    ['/login', { ...post(host.url), headers: { ...post(host.url).headers, Authorization: 'Bearer caller', 'X-Workspace-Id': 'spoof' } }, 400],
    ['/login?returnUrl=https://hostile.example', post(host.url), 400],
    ['/%6cogin', post(host.url), 400],
    ['/unknown', {}, 404],
    ['/session', post(host.url), 405],
  ];
  for (const [path, options, expected] of cases) assert.equal((await fetch(host.url + prefix + path, options)).status, expected, path);
  assert.equal(requests, 0);
});

test('official Host/Origin rejection applies to public identity requests before any upstream contact', async t => {
  let requests = 0;
  const upstream = await instance(t, (_req, res) => { requests++; json(res, 200, session); });
  const host = await proxy(t, upstream, { authorize: () => 403 });
  for (const route of ['config', 'session', 'accounts']) assert.equal((await fetch(host.url + prefix + '/' + route)).status, 403);
  for (const route of ['login', 'initialize', 'logout', 'enter']) assert.equal((await fetch(host.url + prefix + '/' + route, post(host.url))).status, 403);
  assert.equal(requests, 0);
});

test('enter grants only a validated backend session and current account-management permission', async t => {
  const seen = [];
  const upstream = await instance(t, (req, res) => { seen.push({ path: req.url, cookie: req.headers.cookie, auth: req.headers.authorization }); json(res, 200, req.url === '/api/auth/session' ? session : { accounts: [account] }); });
  const grants = [];
  const host = await proxy(t, upstream, { authenticatedUrl: url => { grants.push(url); return url + '?fixture-admission'; } });
  const response = await fetch(host.url + prefix + '/enter', { ...post(host.url, '', 'application/x-www-form-urlencoded'), headers: { ...post(host.url, '', 'application/x-www-form-urlencoded').headers, Cookie: 'dsh_fixture=discard; metaontoos_session=fixture-session' } });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), host.url + '/workbench?fixture-admission');
  assert.deepEqual(grants, [host.url + '/workbench']);
  assert.deepEqual(seen, [{ path: '/api/auth/session', cookie: 'metaontoos_session=fixture-session', auth: 'Bearer fixture-private-transport' }, { path: '/api/auth/accounts', cookie: 'metaontoos_session=fixture-session', auth: 'Bearer fixture-private-transport' }]);
});

test('account navigation restores only a canonical application entry and never forwards its cookie upstream', async t => {
  const app='11111111-1111-4111-8111-111111111111';
  let sessionStatus=401;
  const seen=[];
  const upstream=await instance(t, async(req,res)=>{
    for await(const chunk of req){/* consume the POST body */}
    seen.push({path:req.url,cookie:req.headers.cookie});
    if(req.url==='/api/auth/session')return sessionStatus===200?json(res,200,session):json(res,sessionStatus,{message:'missing'});
    if(req.url==='/api/auth/accounts')return json(res,200,{accounts:[account]});
    if(req.url==='/api/auth/logout')return json(res,200,{ok:true});
    return json(res,404,{message:'not found'});
  });
  const host=await proxy(t,upstream,{authenticatedUrl:url=>url+'?fixture-admission&signal=a%20b'});
  const landing=host.url+'/workbench?fixture-admission&signal=a%20b';
  const encoded=encodeURIComponent(`/workbench?panel=metaontoos-center-APP&app=${app}`);
  const cleanup=response=>response.headers.getSetCookie().find(cookie=>cookie.startsWith('metaontoos_workbench_return='));
  const submit=cookie=>fetch(host.url+prefix+'/enter',{
    method:'POST',redirect:'manual',body:'',
    headers:{Origin:host.url,'Content-Type':'application/x-www-form-urlencoded',Cookie:cookie},
  });
  const first=await submit(`metaontoos_session=fixture-session; metaontoos_workbench_return=${encoded}`);
  assert.equal(first.status,303);
  assert.equal(first.headers.get('location'),host.url+'/login');
  assert.equal(cleanup(first),undefined,'a failed session keeps the handoff for the actual login');
  sessionStatus=200;
  const entered=await submit(`dsh_fixture=discard; metaontoos_session=fixture-session; metaontoos_workbench_return=${encoded}`);
  assert.equal(entered.status,303);
  assert.equal(entered.headers.get('location'),`${landing}&panel=metaontoos-center-APP&app=${app}`);
  assert.match(cleanup(entered)??'',/^metaontoos_workbench_return=; Path=\/metaontoos-platform\/auth; HttpOnly; SameSite=Lax; Max-Age=0$/);
  assert.ok(seen.every(request=>request.cookie==='metaontoos_session=fixture-session'));

  for(const [value,params] of [
    [encodeURIComponent('/workbench?panel=metaontoos-center-APP&panel=metaontoos-center-DATA&app='+app),`app=${app}`],
    [encodeURIComponent('/workbench?panel=metaontoos-center-APP&app='+app+'&token=secret&returnTo=https://outside.example'),`panel=metaontoos-center-APP&app=${app}`],
    [encodeURIComponent('/workbench?token=secret'),''],
    ['https%3A%2F%2Foutside.example%2Fworkbench',''],
    ['%2Fworkbench%2Fdata',''],
    [encodeURIComponent('/workbench?panel=metaontoos-center-DATA#fragment'),''],
  ]){
    const response=await submit(`metaontoos_session=fixture-session; metaontoos_workbench_return=${value}`);
    assert.equal(response.status,303,value);
    assert.equal(response.headers.get('location'),`${landing}${params?'&'+params:''}`,value);
    assert.match(cleanup(response)??'',/Max-Age=0/,value);
  }
  const logout=await fetch(host.url+prefix+'/logout',{
    method:'POST',redirect:'manual',headers:{Origin:host.url,'Content-Type':'application/json',Cookie:`metaontoos_session=fixture-session; metaontoos_workbench_return=${encoded}`},body:'{}',
  });
  assert.equal(logout.status,200);
  assert.equal(cleanup(logout)?.endsWith('Max-Age=0'),true);
  const getLogout=await fetch(host.url+prefix+'/logout',{
    redirect:'manual',headers:{Cookie:`metaontoos_session=fixture-session; metaontoos_workbench_return=${encoded}`},
  });
  assert.equal(getLogout.status,303);
  assert.equal(getLogout.headers.get('location'),host.url+'/login?reason=signed-out');
  assert.equal(cleanup(getLogout)?.endsWith('Max-Age=0'),true);
  assert.equal(impl.workbenchReturnCookieHeader(host.url,'https://outside.example/workbench'),null);
  assert.equal(impl.withWorkbenchReturn('https://outside.example/workbench?keep=1',{headers:{cookie:`metaontoos_workbench_return=${encoded}`}},host.url),'https://outside.example/workbench?keep=1');
});

test('enter returns members 403 and sends missing, malformed or expired sessions to the fixed login page', async t => {
  let sessionPayload = session, status = 200, managementStatus = 403, grants = 0;
  const upstream = await instance(t, (req, res) => json(res, req.url === '/api/auth/session' ? status : managementStatus, req.url === '/api/auth/session' ? sessionPayload : { message: 'denied' }));
  const host = await proxy(t, upstream, { authenticatedUrl: () => { grants++; return 'unused'; } });
  const submit = () => fetch(host.url + prefix + '/enter', { ...post(host.url, '', 'application/x-www-form-urlencoded'), headers: { ...post(host.url, '', 'application/x-www-form-urlencoded').headers, Cookie: 'metaontoos_session=fixture-session' } });
  assert.equal((await submit()).status, 403);
  managementStatus = 200;
  for (const [responseStatus, payload] of [[401, { message: 'missing' }], [200, {}], [200, { ...session, user: { id: 'account-1' } }], [200, { ...session, expiresAt: '2000-01-01T00:00:00.000Z' }], [200, { ...session, expiresAt: 'invalid' }]]) {
    status = responseStatus; sessionPayload = payload;
    const response = await submit();
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), host.url + '/login');
  }
  assert.equal(grants, 0);
});

test('enter accepts only an empty same-origin form and cannot take a return URL', async t => {
  let requests = 0;
  const upstream = await instance(t, (_req, res) => { requests++; json(res, 200, session); });
  const host = await proxy(t, upstream, { authenticatedUrl: () => 'unused' });
  for (const [path, options, expected] of [
    ['/enter', {}, 405], ['/enter', post(host.url), 415], ['/enter', post(host.url, 'returnUrl=/other', 'application/x-www-form-urlencoded'), 400], ['/enter?returnUrl=/other', post(host.url, '', 'application/x-www-form-urlencoded'), 400], ['/enter', post('https://hostile.example', '', 'application/x-www-form-urlencoded'), 403],
  ]) assert.equal((await fetch(host.url + prefix + path, options)).status, expected);
  assert.equal(requests, 0);
});

test('unconfigured instances explicitly advertise preview and other account routes fail closed', async t => {
  let origin;
  const host = await instance(t, createHandler({ config: null, authorize: () => 401, origin: () => origin })); origin = host.url;
  const response = await fetch(host.url + prefix + '/config');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { mode: 'preview' });
  assert.equal((await fetch(host.url + prefix + '/session')).status, 503);
  assert.equal((await fetch(host.url + prefix + '/login', post(host.url))).status, 503);
});

test('configured upstream failures never fall back to preview or expose invalid upstream payloads', async t => {
  let payload = '<html>unavailable</html>', type = 'text/html';
  const upstream = await instance(t, (_req, res) => { res.writeHead(200, { 'Content-Type': type }); res.end(payload); });
  const host = await proxy(t, upstream);
  assert.equal((await fetch(host.url + prefix + '/config')).status, 502);
  type = 'application/json'; payload = '{';
  assert.equal((await fetch(host.url + prefix + '/config')).status, 502);
  payload = '{"mode":"preview"}';
  assert.equal((await fetch(host.url + prefix + '/config')).status, 502);
});

test('dev-login mints one loopback session and lands the browser on the workbench', async t => {
  const seen = [];
  const cookie = 'metaontoos_session=fixture-dev-session; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400';
  const upstream = await instance(t, (req, res) => {
    seen.push({ path: req.url, method: req.method, origin: req.headers.origin, cookie: req.headers.cookie });
    if (req.url === '/api/auth/session') return json(res, 401, { message: 'missing' });
    if (req.url === '/api/auth/dev-session') return json(res, 200, session, { 'Set-Cookie': cookie });
    return json(res, 404, { message: 'missing' });
  });
  const host = await proxy(t, upstream, { authenticatedUrl: url => url });
  const response = await fetch(host.url + prefix + '/dev-login', { redirect: 'manual' });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), host.url + '/workbench');
  assert.deepEqual(response.headers.getSetCookie(), [cookie]);
  assert.deepEqual(seen.at(-1), { path: '/api/auth/dev-session', method: 'POST', origin: host.url, cookie: undefined });
});

test('dev-login reuses a live session instead of minting another one', async t => {
  let minted = 0;
  const upstream = await instance(t, (req, res) => {
    if (req.url === '/api/auth/session') return json(res, 200, session);
    minted++; json(res, 200, session);
  });
  const host = await proxy(t, upstream, { authenticatedUrl: url => url });
  const response = await fetch(host.url + prefix + '/dev-login', { redirect: 'manual', headers: { Cookie: 'metaontoos_session=fixture-session' } });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), host.url + '/workbench');
  assert.equal(response.headers.getSetCookie().length, 0);
  assert.equal(minted, 0);
});

test('dev-login stays invisible when the private configuration keeps it disabled', async t => {
  const upstream = await instance(t, (_req, res) => json(res, 403, { code: 'DEV_LOGIN_DISABLED', message: '本机一键登录未开启。' }));
  const host = await proxy(t, upstream, { authenticatedUrl: url => url });
  const response = await fetch(host.url + prefix + '/dev-login', { redirect: 'manual' });
  assert.equal(response.status, 404);
  assert.equal(response.headers.getSetCookie().length, 0);
  assert.deepEqual(await response.json(), { message: '账号接口不存在。' });
});

test('dev-login reports an account service outage as 503 instead of a missing route', async t => {
  const upstream = await instance(t, (req, res) => {
    if (req.url === '/api/auth/session') return json(res, 401, { message: 'missing' });
    if (req.url === '/api/auth/dev-session') return json(res, 503, { message: 'unavailable' });
    return json(res, 404, { message: 'missing' });
  });
  const host = await proxy(t, upstream, { authenticatedUrl: url => url });
  const response = await fetch(host.url + prefix + '/dev-login', { redirect: 'manual' });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { message: '本机一键登录暂不可用，请使用登录页。' });
});

// GitHub #92 D6: sign-out used to be POST only, so a plain navigation link (or a
// bookmark) answered 405 and the workbench had no way out. A GET must end the
// session and explain where the visitor landed.
test('a plain GET logout link revokes the session, clears the cookie and lands on the sign-out notice', async t => {
  const calls = [];
  const upstream = await instance(t, (req, res) => {
    if (req.url === '/api/auth/logout') {
      calls.push({ method: req.method, cookie: req.headers.cookie });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'metaontoos_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
      return res.end('{"ok":true}');
    }
    json(res, 200, { ok: true });
  });
  const host = await proxy(t, upstream);
  const response = await fetch(host.url + prefix + '/logout', { headers: { Cookie: 'metaontoos_session=admin-session', Origin: host.url }, redirect: 'manual' });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), host.url + '/login?reason=signed-out');
  assert.ok(response.headers.getSetCookie().some(value => value.startsWith('metaontoos_session=') && value.includes('Max-Age=0')));
  assert.deepEqual(calls, [{ method: 'POST', cookie: 'metaontoos_session=admin-session' }]);
});

test('account proxy forwards Retry-After from a rate-limited login', async t => {
  const upstream = await instance(t, (_req, res) => json(res, 429, { message: 'too many', code: 'RATE_LIMITED' }, { 'Retry-After': '37' }));
  const host = await proxy(t, upstream);
  const response = await fetch(host.url + prefix + '/login', post(host.url, JSON.stringify({ email: 'admin@example.com', password: 'Fixture-Only-Password-1!' })));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '37');
});

test('GET logout still clears this browser when the backend cannot confirm the revocation', async t => {
  const upstream = await instance(t, (_req, res) => json(res, 503, { message: 'unavailable' }));
  const host = await proxy(t, upstream);
  const response = await fetch(host.url + prefix + '/logout', { headers: { Cookie: 'metaontoos_session=admin-session', Origin: host.url }, redirect: 'manual' });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), host.url + '/login?reason=signed-out');
  const cleared = response.headers.getSetCookie().find(value => value.startsWith('metaontoos_session='));
  assert.ok(cleared, 'the browser must not keep presenting a session it asked to end');
  assert.match(cleared, /Max-Age=0/);
});

// GitHub #112: after `npm run dev:restart` the first dev-login took 69.5s because the
// workbench navigation had to wait for this account's container to boot (60-85s inside
// the container itself). The personal runtime now answers with a progress page that
// polls readiness and lands the browser on the same workbench URL, so the browser never
// sits on a blank navigation that times out first.
const readinessPath = '/metaontoos-platform/personal-runtime';
async function personal(t, upstream, { authenticatedUrl = url => url, readiness = { status: 200, payload: { status: 'ready' } } } = {}) {
  let origin;
  const auth = createHandler({ config: { origin: upstream.url, token: 'fixture-private-transport', authMode: 'account' }, authorize: () => 401, origin: () => origin, authenticatedUrl, personalRuntime: true });
  const host = await instance(t, (req, res) => req.url === readinessPath ? json(res, readiness.status, readiness.payload) : auth(req, res));
  origin = host.url;
  return host;
}

test('personal dev-login hands the browser a progress page instead of the workbench navigation', async t => {
  const cookie = 'metaontoos_session=fixture-dev-session; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400';
  const upstream = await instance(t, (req, res) => {
    if (req.url === '/api/auth/session') return json(res, 401, { message: 'missing' });
    if (req.url === '/api/auth/dev-session') return json(res, 200, session, { 'Set-Cookie': cookie });
    return json(res, 404, { message: 'missing' });
  });
  const host = await personal(t, upstream);
  const response = await fetch(host.url + prefix + '/dev-login', { redirect: 'manual' });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), host.url + prefix + '/dev-login/starting');
  assert.deepEqual(response.headers.getSetCookie(), [cookie]);
});

test('personal dev-login keeps the single redirect when a live session is reused', async t => {
  let minted = 0;
  const upstream = await instance(t, (req, res) => {
    if (req.url === '/api/auth/session') return json(res, 200, session);
    minted++; json(res, 200, session);
  });
  const host = await personal(t, upstream);
  const response = await fetch(host.url + prefix + '/dev-login', { redirect: 'manual', headers: { Cookie: 'metaontoos_session=fixture-session' } });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), host.url + prefix + '/dev-login/starting');
  assert.equal(minted, 0);
});

test('the progress page polls readiness and lands the browser on the workbench', async t => {
  const calls = [];
  const upstream = await instance(t, (req, res) => { calls.push(req.url); json(res, 404, { message: 'missing' }); });
  const host = await personal(t, upstream);
  const response = await fetch(host.url + prefix + '/dev-login/starting');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const nonce = /script-src 'nonce-([a-z0-9]+)'/.exec(response.headers.get('content-security-policy') ?? '')?.[1];
  assert.ok(nonce, 'the page must pin its own script with a nonce');
  const html = await response.text();
  assert.match(html, new RegExp(`<script nonce="${nonce}">`));
  assert.ok(html.includes(`fetch('${readinessPath}'`), 'the page must poll this origin readiness route');
  assert.ok(html.includes(JSON.stringify(host.url + '/workbench')), 'the page must land on this origin workbench');
  assert.match(html, /个人工作台正在启动/);
  assert.deepEqual(calls, [], 'serving the page must not touch the account service or the runtime');
});

test('the progress page is served even while the runtime is still starting', async t => {
  const upstream = await instance(t, (_req, res) => json(res, 500, { message: 'unexpected' }));
  const host = await personal(t, upstream, { readiness: { status: 503, payload: { code: 'PERSONAL_RUNTIME_UNAVAILABLE' } } });
  assert.equal((await fetch(host.url + prefix + '/dev-login/starting')).status, 200);
});

test('a hostile landing URL cannot break out of the progress page script', async t => {
  const upstream = await instance(t, (_req, res) => json(res, 404, { message: 'missing' }));
  const landing = 'https://example.test/workbench?next=</script><script>alert(1)</script>';
  const host = await personal(t, upstream, { authenticatedUrl: () => landing });
  const html = await (await fetch(host.url + prefix + '/dev-login/starting')).text();
  assert.ok(!html.includes('</script><script>alert(1)'));
  assert.ok(html.includes('\\u003c/script\\u003e'));
});

test('the progress page stays a missing route outside the personal runtime', async t => {
  const upstream = await instance(t, (_req, res) => json(res, 200, session));
  const host = await proxy(t, upstream, { authenticatedUrl: url => url });
  const response = await fetch(host.url + prefix + '/dev-login/starting');
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { message: '账号接口不存在。' });
});
