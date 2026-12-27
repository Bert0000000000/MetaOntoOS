import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createAccountAuthHandler } from '../src/account-auth-host.mjs';
import { createSharedApiHandler } from '../src/shared-api-host.mjs';
import {createPersonalAiApiHandler} from '../src/personal-ai-api-host.mjs';
import { createAiApiHandler } from '../src/ai-api-host.mjs';
import {createSemanticApiHandler} from '../src/semantic-api-host.mjs';
import {createDataApiHandler} from '../src/data-api-host.mjs';
import {createApplicationApiHandler,applicationApiPrefix} from '../src/application-api-host.mjs';
import { registerWebsiteHost } from '../src/website-host.mjs';
import { readOntologyApiConfigSync } from '../src/ontology-api-host.mjs';

const impl = await import('../src/account-webserver.mjs').catch(() => ({}));
const factory = impl.createAccountWebServerClass ?? (Base => Base);
const account = { id: 'account-1', email: 'admin@example.com', principalId: 'principal-1' };
const adminCookie = 'dsh_fixture=old-official; metaontoos_session=admin-session';
const memberCookie = 'dsh_fixture=old-official; metaontoos_session=member-session';

// Exercise the public WebServer registration contract over real HTTP and upgrade sockets.
// The official package is installed by setup after CI's dependency-free source test tier.
class HttpRegistrationBase {
  constructor(_ctx, config) {
    this.config = config;
    this.routes = []; this.upgrades = []; this.sockets = new Set(); this.requestListeners = [];
    const peer = { principal: { kind: 'owner' }, signal: new AbortController().signal };
    this.server = createServer(async (req, res) => {
      const url = new URL(req.url, 'http://fixture');
      for (const listener of this.requestListeners) {
        let nextCalled = false;
        await listener({ headers: req.headers, method: req.method, url: req.url, signal: new AbortController().signal, socket: req.socket }, res, async () => { nextCalled = true; });
        if (!nextCalled) return;
      }
      const path = url.pathname;
      const route = this.routes.find(route => route.kind === 'exact' && route.path === path) ?? this.routes.filter(route => route.kind === 'prefix' && (path === route.path || path.startsWith(route.path + '/'))).sort((a, b) => b.path.length - a.path.length)[0];
      const handler = route?.handler ?? this.fallback;
      if (handler) await handler(req, res, peer); else { res.writeHead(404); res.end(); }
    });
    this.server.on('connection', socket => { this.sockets.add(socket); socket.once('close', () => this.sockets.delete(socket)); });
    this.server.on('upgrade', async (req, socket, head) => { const route = this.upgrades.find(route => route.path === new URL(req.url, 'http://fixture').pathname); if (route) await route.handler(req, socket, head, peer); else socket.destroy(); });
    this.server.listen(config.port, config.host);
  }
  get port() { return this.server.address().port; }
  get host() { return this.config.host; }
  get protocol() { return 'http:'; }
  register(route) { this.routes.push(route); return () => { this.routes.splice(this.routes.indexOf(route), 1); }; }
  registerUpgrade(route) { this.upgrades.push(route); return () => { this.upgrades.splice(this.upgrades.indexOf(route), 1); }; }
  registerFallback(handler) { this.fallback = handler; return () => { this.fallback = undefined; }; }
  on(event, listener) { if (event !== 'webserver/request') return () => {}; this.requestListeners.push(listener); return () => { this.requestListeners = this.requestListeners.filter(item => item !== listener); }; }
}

async function backend(t, handler) {
  const server = createServer(handler); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { origin: `http://127.0.0.1:${server.address().port}`, token: 'fixture-private-transport', authMode: 'account' };
}
function respond(res, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(status === 200 ? { accounts: [account] } : { message: 'denied' })); }
async function carrier(t, config, { authorize = () => undefined, recheckMs = 25, loadConfig = async () => config } = {}) {
  const effects = [];
  const connection = { requestRejection: authorize };
  const ctx = { root: { get: () => connection }, get: () => connection, connection, on: (event, listener) => ctx.webServer ? ctx.webServer.on(event, listener) : (() => {}), effect: create => { const dispose = create(); effects.push(dispose); return dispose; } };
  const Carrier = factory(HttpRegistrationBase, { loadConfig, recheckMs });
  const host = new Carrier(ctx, { host: '127.0.0.1', port: 0 });
  await once(host.server, 'listening');
  t.after(async () => { for (const dispose of effects.reverse()) await dispose?.(); for (const socket of host.sockets) socket.destroy(); await new Promise(resolve => host.server.close(resolve)); });
  return { host, ctx, origin: `http://127.0.0.1:${host.port}` };
}
function ordinary(_req, res) { res.writeHead(200); res.end('native content'); }
function stream(_req, res) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('data: ready\n\n'); }
async function upgrade(t, origin, cookie) {
  const url = new URL(origin);
  const socket = connect(Number(url.port), url.hostname); socket.on('error', () => {});
  t.after(() => socket.destroy()); await once(socket, 'connect');
  const ready = once(socket, 'data');
  socket.write(`GET /api/remote.mux HTTP/1.1\r\nHost: ${url.host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nCookie: ${cookie}\r\n\r\n`);
  const [head] = await ready;
  return { socket, status: Number(head.toString().split(' ', 3)[1]) };
}
function acceptsUpgrade(_req, socket) { socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'); }
async function closedWithin(socket, action) {
  let timer;
  const closed = new Promise(resolve => { socket.once('close', () => resolve(true)); timer = setTimeout(() => resolve(false), 1000); });
  try { await action(); return await closed; } finally { clearTimeout(timer); }
}

test('account carrier applies framing, CSP and HSTS to accepted, rejected and deep-link responses', async t => {
  const config = await backend(t, (_req, res) => respond(res, 200));
  const { host, origin } = await carrier(t, config);
  host.register({ kind: 'exact', path: '/native', handler: ordinary });
  host.registerFallback(ordinary);
  const responses = [
    await fetch(origin + '/native', { headers: { Cookie: adminCookie } }),
    await fetch(origin + '/native'),
    await fetch(origin + '/workbench/data/assets', { headers: { Accept: 'text/html' }, redirect: 'manual' }),
  ];
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 303, 401]);
  for (const response of responses) {
    assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'self'/);
    assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000');
  }
});

test('account carrier forwards the official admitted peer to native routes and fallback', async t => {
  const config = await backend(t, (_req, res) => respond(res, 200));
  const { host, origin } = await carrier(t, config);
  const seen = [];
  const native = (label) => (req, res, peer) => {
    seen.push({ label, path: req.url, peer });
    res.writeHead(200); res.end(label);
  };
  // Official 0.2.3 routes take (req, res, admission.peer). Dropping the third argument
  // leaves transport handlers waiting forever even though the carrier admitted them.
  host.register({ kind: 'prefix', path: '/api', handler: native('rpc') });
  host.register({ kind: 'exact', path: '/native', handler: native('exact') });
  host.registerFallback(native('fallback'));
  for (const [path, label] of [['/api/example', 'rpc'], ['/native', 'exact'], ['/unmatched', 'fallback']]) {
    const response = await fetch(origin + path, { headers: { Cookie: adminCookie } });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), label);
  }
  assert.deepEqual(seen.map(item => item.label), ['rpc', 'exact', 'fallback']);
  assert.ok(seen.every(item => item.peer?.principal?.kind === 'owner' && item.peer.signal instanceof AbortSignal));
});

test('preview carrier forwards the official admitted peer without consulting the account backend', async t => {
  const { host, origin } = await carrier(t, { authMode: 'preview' });
  const seen = [];
  const native = (label) => (req, res, peer) => {
    seen.push({ label, peer });
    res.writeHead(200); res.end(label);
  };
  host.register({ kind: 'prefix', path: '/api', handler: native('rpc') });
  host.registerFallback(native('fallback'));
  for (const [path, label] of [['/api/example', 'rpc'], ['/unmatched', 'fallback']]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), label);
  }
  assert.deepEqual(seen.map(item => item.label), ['rpc', 'fallback']);
  assert.ok(seen.every(item => item.peer?.principal?.kind === 'owner' && item.peer.signal instanceof AbortSignal));
});

test('account carrier protects exact, prefix and fallback native routes against old dsh cookies and members', async t => {
  const seen = [];
  const config = await backend(t, (req, res) => { seen.push({ path: req.url, cookie: req.headers.cookie, auth: req.headers.authorization, user: req.headers['x-user-id'] }); respond(res, req.headers.cookie === 'metaontoos_session=admin-session' ? 200 : 403); });
  const { host, origin } = await carrier(t, config);
  assert.equal(host.accountGuarded, true);
  assert.throws(() => { host.accountGuarded = false; }, TypeError);
  host.register({ kind: 'exact', path: '/native', handler: ordinary }); host.register({ kind: 'prefix', path: '/api', handler: ordinary }); host.registerFallback(ordinary);
  for (const path of ['/workbench', '/native', '/api/remote-call']) {
    assert.equal((await fetch(origin + path, { headers: { Cookie: 'dsh_fixture=old-official' } })).status, 401);
    assert.equal((await fetch(origin + path, { headers: { Cookie: memberCookie } })).status, 403);
    assert.equal((await fetch(origin + path, { headers: { Cookie: adminCookie, Authorization: 'Bearer caller', 'X-User-Id': 'spoof' } })).status, 200);
  }
  assert.equal(seen.length, 6);
  assert.ok(seen.every(item => item.path === '/api/auth/accounts' && item.auth === 'Bearer fixture-private-transport' && item.user === undefined && !item.cookie.includes('dsh_fixture')));
});

test('anonymous HTML workbench navigation redirects to the fixed login page without admitting an old dsh cookie or return query', async t => {
  let upstreamRequests = 0, nativeCalls = 0;
  const config = await backend(t, (_req, res) => { upstreamRequests++; respond(res); });
  const { host, origin } = await carrier(t, config);
  host.registerFallback((_req, res) => { nativeCalls++; ordinary(_req, res); });
  for (const [path, accept] of [['/workbench', 'text/html'], ['/workbench?token=fixture-old-launch', 'text/html,application/xhtml+xml,*/*;q=0.8'], ['/workbench?returnUrl=https://hostile.example', 'application/json,text/html;q=0.9']]) {
    const response = await fetch(origin + path, { headers: { Accept: accept, Cookie: 'dsh_fixture=old-official' }, redirect: 'manual' });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/login?reason=session-expired');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal(upstreamRequests, 0);
  assert.equal(nativeCalls, 0);
});

test('expired business identity redirects only HTML workbench navigation while API, generic accepts and unsafe methods retain denial', async t => {
  let nativeCalls = 0;
  const config = await backend(t, (_req, res) => respond(res, 401));
  const { host, origin } = await carrier(t, config);
  host.registerFallback((_req, res) => { nativeCalls++; ordinary(_req, res); });
  for (const [path, method, accept, status] of [
    ['/workbench', 'GET', 'text/html', 303], ['/workbench/', 'HEAD', 'text/html', 303], ['/workbench', 'GET', '*/*', 401], ['/workbench', 'GET', 'application/json', 401], ['/workbench', 'GET', 'text/html;q=0,*/*', 401], ['/workbench', 'GET', 'text/html-evil', 401], ['/workbench', 'POST', 'text/html', 401], ['/api/remote-call', 'GET', 'text/html', 401],
  ]) {
    const response = await fetch(origin + path, { method, headers: { Accept: accept, Cookie: adminCookie }, redirect: 'manual' });
    assert.equal(response.status, status, `${method} ${path} ${accept}`);
    assert.equal(response.headers.get('location'), status === 303 ? '/login?reason=session-expired' : null);
  }
  assert.equal(nativeCalls, 0);
});

test('HTML workbench navigation preserves administrator admission, member denial and the official trust fence', async t => {
  let nativeCalls = 0;
  const config = await backend(t, (req, res) => respond(res, req.headers.cookie === 'metaontoos_session=admin-session' ? 200 : 403));
  const { host, origin } = await carrier(t, config, { authorize: req => req.headers.origin === 'https://hostile.example' ? 403 : undefined });
  host.registerFallback((_req, res) => { nativeCalls++; ordinary(_req, res); });
  for (const [cookie, attachedOrigin, status] of [[adminCookie, origin, 200], [memberCookie, origin, 403], [adminCookie, 'https://hostile.example', 403]]) {
    const response = await fetch(origin + '/workbench', { headers: { Accept: 'text/html', Cookie: cookie, Origin: attachedOrigin }, redirect: 'manual' });
    assert.equal(response.status, status);
    assert.equal(response.headers.get('location'), null);
  }
  assert.equal(nativeCalls, 1);
});

test('registered public root and login serve the website independently of native admission', async t => {
  let identityCalls=0,nativeCalls=0;
  const config=await backend(t,(_req,res)=>{identityCalls++;respond(res,503);});
  const {host,ctx,origin}=await carrier(t,config);
  const root=await mkdtemp(join(tmpdir(),'public-entry-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'frontend/apps/website/dist'),{recursive:true});
  await writeFile(join(root,'frontend/apps/website/dist/index.html'),'<html><h1>Public website</h1></html>');
  ctx.webServer=host;
  await registerWebsiteHost(ctx,{packageRoot:join(root,'integrations/dsh-workbench'),config:{authMode:'account'}});
  host.registerFallback((req,res)=>{nativeCalls++;assert.equal(req.url,'/');ordinary(req,res);});
  for(const cookie of ['',adminCookie,memberCookie])for(const path of ['/','/login','/login/','/website/login']){
    const response=await fetch(origin+path,{headers:{Cookie:cookie},redirect:'manual'});
    assert.equal(response.status,200,path);assert.match(await response.text(),/Public website/);
  }
  assert.equal(identityCalls,0);assert.equal(nativeCalls,0);
  assert.equal((await fetch(origin+'/workbench',{headers:{Accept:'text/html'},redirect:'manual'})).headers.get('location'), '/login?reason=session-expired');
  const unavailable=await fetch(origin+'/workbench',{headers:{Cookie:adminCookie},redirect:'manual'});assert.equal(unavailable.status,503);
});

test('workbench maps the native index and cleans official launch-token redirects without losing cookies',async t=>{
  const config=await backend(t,(_req,res)=>respond(res));
  const {host,origin}=await carrier(t,config);
  host.registerFallback((req,res)=>{
    assert.equal(req.url,'/?token=fixture');
    res.writeHead(303,{'location':'./','set-cookie':'dsh_fixture=admitted; HttpOnly; Path=/','referrer-policy':'no-referrer'});res.end();
  });
  const response=await fetch(origin+'/workbench?token=fixture',{headers:{Cookie:adminCookie,Accept:'text/html'},redirect:'manual'});
  assert.equal(response.status,303);assert.equal(response.headers.get('location'),'/workbench');
  assert.match(response.headers.get('set-cookie'),/dsh_fixture=admitted/);
  assert.equal(response.headers.get('referrer-policy'),'no-referrer');
});

test('account-mode workbench deep links keep only the allowlisted entry and remember it through login and launch-token handoff', async t => {
  const config = await backend(t, (_req, res) => respond(res, 503));
  const { host, ctx, origin } = await carrier(t, config);
  const root = await mkdtemp(join(tmpdir(), 'entry-link-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'frontend/apps/website/dist'), { recursive: true });
  await writeFile(join(root, 'frontend/apps/website/dist/index.html'), '<html><h1>Public website</h1></html>');
  ctx.webServer = host;
  await registerWebsiteHost(ctx, { packageRoot: join(root, 'integrations/dsh-workbench'), config });
  host.registerFallback(ordinary);
  const app = '11111111-1111-4111-8111-111111111111';
  const target = `/workbench?panel=metaontoos-center-APP&app=${app}`;
  const returnCookie = response => response.headers.getSetCookie().find(value => value.startsWith('metaontoos_workbench_return='));

  const first = await fetch(origin + target, { headers: { Accept: 'text/html' }, redirect: 'manual' });
  assert.equal(first.status, 303);
  assert.equal(first.headers.get('location'), '/login?reason=session-expired');
  const remembered = returnCookie(first);
  assert.ok(remembered, 'an unauthenticated entry must survive the account login round trip');
  assert.match(remembered, /; Path=\/metaontoos-platform\/auth; HttpOnly; SameSite=Lax; Max-Age=600$/);
  const pair = remembered.split(';', 1)[0];
  assert.equal(decodeURIComponent(pair.slice('metaontoos_workbench_return='.length)), target);

  for (const [path, expected] of [
    [`${target}&returnTo=https%3A%2F%2Foutside.example`, target],
    [`${target}&panel=metaontoos-center-DATA`, `/workbench?app=${app}`],
    [`/workbench?panel=metaontoos-center-APP&app=not-a-uuid`, '/workbench?panel=metaontoos-center-APP'],
    [`/workbench/?panel=metaontoos-center-APP&app=${app}`, target],
    ['/workbench/?returnTo=https%3A%2F%2Foutside.example', '/workbench'],
  ]) {
    const cleaned = await fetch(origin + path, { headers: { Accept: 'text/html' }, redirect: 'manual' });
    assert.equal(cleaned.status, 303, path);
    assert.equal(cleaned.headers.get('location'), expected, path);
    assert.equal(returnCookie(cleaned), undefined, `${path} must not remember an untrusted or non-canonical entry`);
  }

  const launch = `${target}&token=fixture&returnTo=${encodeURIComponent('https://outside.example')}`;
  const handedOff = await fetch(origin + launch, { headers: { Accept: 'text/html' }, redirect: 'manual' });
  assert.equal(handedOff.status, 303);
  assert.equal(handedOff.headers.get('location'), `/${new URL(origin + launch).search}`);
  const marker = handedOff.headers.getSetCookie().find(value => value.startsWith('metaontoos_workbench='));
  assert.ok(marker);
  assert.equal(decodeURIComponent(marker.split(';', 1)[0].slice('metaontoos_workbench='.length)), target);
  const resumed = await fetch(origin + '/', { headers: { Accept: 'text/html', Cookie: marker.split(';', 1)[0] }, redirect: 'manual' });
  assert.equal(resumed.status, 303);
  assert.equal(resumed.headers.get('location'), target);
  assert.match(resumed.headers.getSetCookie().find(value => value.startsWith('metaontoos_workbench=')) ?? '', /Max-Age=0/);
  const unsafeMarker = await fetch(origin + '/', { headers: { Accept: 'text/html', Cookie: `metaontoos_workbench=${encodeURIComponent('https://outside.example/workbench')}` }, redirect: 'manual' });
  assert.equal(unsafeMarker.status, 200);
  assert.equal(unsafeMarker.headers.get('location'), null);
});

test('a workbench deep link serves the shell with an origin base so relative assets resolve',async t=>{
  const config=await backend(t,(_req,res)=>respond(res));
  const {host,origin}=await carrier(t,config);
  host.registerFallback((_req,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end('<!doctype html><html><head><title>shell</title></head><body></body></html>');});
  const response=await fetch(origin+'/workbench/ontology/model',{headers:{Cookie:adminCookie,Accept:'text/html'},redirect:'manual'});
  assert.equal(response.status,200);
  assert.match(await response.text(),/<head><base href="\/">/);
});

test('unadmitted preview workbench navigation reaches login while native API denials stay unchanged',async t=>{
  const {host,origin}=await carrier(t,null);
  host.registerFallback((_req,res)=>{res.writeHead(401);res.end();});
  const response=await fetch(origin+'/workbench',{headers:{Accept:'text/html'},redirect:'manual'});
  assert.equal(response.status,303);assert.equal(response.headers.get('location'), '/login?reason=session-expired');
  assert.equal((await fetch(origin+'/api/native',{headers:{Accept:'text/html'},redirect:'manual'})).status,401);
});

test('public website and auth routes remain reachable while business proxy handlers retain their own authorization', async t => {
  let requests = 0;
  const config = await backend(t, (_req, res) => { requests++; respond(res, 403); });
  const { host, origin } = await carrier(t, config);
  for (const path of ['/website', '/metaontoos-platform/auth', '/metaontoos-platform/ontology-api', '/metaontoos-platform/shared-api']) host.register({ kind: 'prefix', path, handler: ordinary });
  host.registerFallback(ordinary);
  for (const path of ['/website/login', '/metaontoos-platform/auth/config', '/metaontoos-platform/ontology-api/model', '/metaontoos-platform/shared-api/state']) assert.equal((await fetch(origin + path)).status, 200);
  assert.equal((await fetch(origin + '/website-other')).status, 401);
  assert.equal(requests, 0);
});

test('strict semantic, kernel, data and application APIs use current business permissions without native administrator admission',async t=>{
 const seen=[];let businessAllowed=true;
 const config=await backend(t,(req,res)=>{
  seen.push({path:req.url,cookie:req.headers.cookie});if(req.url==='/api/auth/accounts')return respond(res,403);
  const status=!req.headers.cookie?401:req.headers.cookie!=='metaontoos_session=member-session'||!businessAllowed?403:200;
  res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(status===200?{scope:'current-domain'}:{code:'CURRENT_SHARED_DENIED'}));
 });
 const {host,origin}=await carrier(t,config,{recheckMs:10000});
 const semantic=createSemanticApiHandler({config,authorize:()=>undefined,origin});
 for(const path of ['/metaontoos-platform/semantic-data-api','/metaontoos-platform/ontology-kernel-api'])host.register({kind:'prefix',path,handler:semantic});
 host.register({kind:'prefix',path:'/metaontoos-platform/data-api',handler:createDataApiHandler({config,authorize:()=>undefined,origin})});
 host.register({kind:'prefix',path:applicationApiPrefix,handler:createApplicationApiHandler({config,authorize:()=>undefined,origin})});
 host.registerFallback(ordinary);host.registerUpgrade({path:'/api/remote.mux',handler:acceptsUpgrade});
 const paths=['/metaontoos-platform/semantic-data-api/mapping/context','/metaontoos-platform/ontology-kernel-api/operations/operation-one','/metaontoos-platform/data-api/assets',applicationApiPrefix+'/proposals/11111111-1111-4111-8111-111111111111'];
 for(const path of paths){const r=await fetch(origin+path,{headers:{Cookie:memberCookie}});assert.equal(r.status,200,path);assert.deepEqual(await r.json(),{scope:'current-domain'});}
 assert.equal(seen.some(r=>r.path==='/api/auth/accounts'),false,'domain calls must not invoke unrelated account/manage policy');
 for(const path of paths){assert.equal((await fetch(origin+path)).status,401,path);assert.equal((await fetch(origin+path,{headers:{Cookie:'metaontoos_session=denied'}})).status,403,path);}
 businessAllowed=false;for(const path of paths)assert.equal((await fetch(origin+path,{headers:{Cookie:memberCookie}})).status,403,path+' current Shared revocation');
 assert.equal((await fetch(origin+'/workbench',{headers:{Cookie:memberCookie}})).status,403);assert.equal((await upgrade(t,origin,memberCookie)).status,403);
 for(const prefix of ['/metaontoos-platform/semantic-data-api','/metaontoos-platform/ontology-kernel-api','/metaontoos-platform/data-api',applicationApiPrefix])assert.equal((await fetch(origin+prefix+'-other/read',{headers:{Cookie:memberCookie}})).status,403,'near-prefix route retains native gate');
});

test('an in-flight slow native check neither delays nor tracks a strict semantic business request',async t=>{
 let begin,release,accounts=0,businessSocket;const started=new Promise(r=>{begin=r;}),hold=new Promise(r=>{release=r;});t.after(()=>release());
 const config=await backend(t,async(req,res)=>{if(req.url==='/api/auth/accounts'){accounts++;begin();await hold;return respond(res,503);}res.writeHead(200,{'Content-Type':'application/json'});res.end('{"scope":"business"}');});
 const {host,origin}=await carrier(t,config,{recheckMs:10000});host.registerFallback(ordinary);
 const strict=createSemanticApiHandler({config,authorize:()=>undefined,origin});host.register({kind:'prefix',path:'/metaontoos-platform/semantic-data-api',handler:async(req,res)=>{businessSocket=req.socket;return strict(req,res);}});
 const native=fetch(origin+'/native',{headers:{Cookie:adminCookie}});await started;
 const business=await fetch(origin+'/metaontoos-platform/semantic-data-api/mapping/context',{headers:{Cookie:adminCookie}});assert.equal(business.status,200);assert.deepEqual(await business.json(),{scope:'business'});assert.equal(accounts,1,'only native admission makes the slow check');
 assert.equal([...host.accountGate.sessions.values()].some(sockets=>sockets.has(businessSocket)),false,'business transport is not a tracked native stream');release();assert.equal((await native).status,503);
});

test('logout revokes native sockets without destroying a business response already accepted by its own handler',async t=>{
 let began,release,revoked=false;const started=new Promise(r=>{began=r;}),hold=new Promise(r=>{release=r;});t.after(()=>release());
 const config=await backend(t,async(req,res)=>{
  if(req.url==='/api/auth/accounts')return respond(res,revoked?401:200);
  if(req.url==='/api/data/semantic/mapping/context'){began();await hold;res.writeHead(200,{'Content-Type':'application/json'});res.end('{"scope":"accepted-domain-lease"}');return;}
  respond(res,403);
 });
 const {host,origin}=await carrier(t,config,{recheckMs:10000});
 host.registerUpgrade({path:'/api/remote.mux',handler:acceptsUpgrade});
 host.register({kind:'prefix',path:'/metaontoos-platform/semantic-data-api',handler:createSemanticApiHandler({config,authorize:()=>undefined,origin})});
 host.register({kind:'prefix',path:'/metaontoos-platform/auth',handler:(_req,res)=>{revoked=true;res.writeHead(200);res.end('{}');}});
 const socket=await upgrade(t,origin,adminCookie);assert.equal(socket.status,101);
 const pending=fetch(origin+'/metaontoos-platform/semantic-data-api/mapping/context',{headers:{Cookie:adminCookie}});pending.catch(()=>{});await started;
 assert.equal(await closedWithin(socket.socket,async()=>{assert.equal((await fetch(origin+'/metaontoos-platform/auth/logout',{method:'POST',headers:{Cookie:adminCookie,Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,200);}),true);
 release();const response=await pending;assert.equal(response.status,200);assert.deepEqual(await response.json(),{scope:'accepted-domain-lease'});assert.equal((await upgrade(t,origin,adminCookie)).status,401);
});

test('native grants are checked again for every completed request and never borrowed across cookies',async t=>{
 const seen=[];let allowed=true;
 const config=await backend(t,(req,res)=>{seen.push(req.headers.cookie);respond(res,req.headers.cookie==='metaontoos_session=admin-session'&&allowed?200:403);});
 const {host,origin}=await carrier(t,config,{recheckMs:10000});host.register({kind:'exact',path:'/native',handler:ordinary});
 assert.equal((await fetch(origin+'/native',{headers:{Cookie:adminCookie}})).status,200);
 assert.equal((await fetch(origin+'/native',{headers:{Cookie:memberCookie}})).status,403);
 allowed=false;assert.equal((await fetch(origin+'/native',{headers:{Cookie:adminCookie}})).status,403);
 assert.deepEqual(seen,['metaontoos_session=admin-session','metaontoos_session=member-session','metaontoos_session=admin-session']);
});

test('ordinary member personal configuration is delegated without gaining native dsh admission',async t=>{
 const requests=[];
 const snapshot={state:{revision:0,providers:[],defaultProviderId:null,defaultModel:null},runtime:{status:'not-connected',appliedRevision:null}};
 const config=await backend(t,(req,res)=>{requests.push(req.url);if(req.url==='/api/personal-ai/config'&&req.headers.cookie==='metaontoos_session=member-session'&&req.headers['x-metaontoos-account-match']==='member-account'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(snapshot));}else respond(res,403);});
 const {host,origin}=await carrier(t,config);
 host.register({kind:'prefix',path:'/metaontoos-platform/personal-ai-api',handler:createPersonalAiApiHandler({config,authorize:()=>401,origin})});host.registerFallback(ordinary);
 assert.deepEqual(await (await fetch(origin+'/metaontoos-platform/personal-ai-api/config',{headers:{Cookie:memberCookie,'X-MetaOntoOS-Account-Match':'member-account'}})).json(),snapshot);
 assert.equal((await fetch(origin+'/api/remote-call',{headers:{Cookie:memberCookie}})).status,403);
 assert.deepEqual(requests,['/api/personal-ai/config','/api/auth/accounts']);
});
test('AI business proxy admits a read-authorized non-admin while domain writes and native workbench remain forbidden', async t => {
  const seen = [];
  const config = await backend(t, (req, res) => {
    seen.push({path:req.url,method:req.method,cookie:req.headers.cookie,auth:req.headers.authorization});
    if (req.url === '/api/auth/accounts') return respond(res, 403);
    const reader = req.headers.cookie === 'metaontoos_session=member-session';
    const status = !req.headers.cookie ? 401 : reader && req.method === 'GET' ? 200 : 403;
    res.writeHead(status, {'Content-Type':'application/json'});
    res.end(JSON.stringify(status === 200 ? {resources:[],principalId:'reader',canWrite:false,canPublish:false} : {message:'AI domain permission denied'}));
  });
  const {host,origin} = await carrier(t, config);
  host.register({kind:'prefix',path:'/metaontoos-platform/ai-api',handler:createAiApiHandler({config,authorize:()=>undefined,origin})});
  host.registerFallback(ordinary);
  const url = origin + '/metaontoos-platform/ai-api/resources';
  const read = await fetch(url, {headers:{Cookie:memberCookie}});
  assert.equal(read.status, 200);
  assert.deepEqual(await read.json(), {resources:[],principalId:'reader',canWrite:false,canPublish:false});
  const write = await fetch(url, {method:'POST',headers:{Cookie:memberCookie,Origin:origin,'Content-Type':'application/json'},body:'{}'});
  assert.equal(write.status, 403);assert.equal((await write.json()).message,'AI domain permission denied');
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url,{headers:{Cookie:'metaontoos_session=denied-session'}})).status, 403);
  assert.equal((await fetch(origin + '/', {headers:{Cookie:memberCookie}})).status, 403);
  const beforeHostile = seen.length;
  assert.equal((await fetch(url,{headers:{Cookie:memberCookie,Origin:'https://hostile.example'}})).status,403);
  assert.equal(seen.length,beforeHostile);
  assert.deepEqual(seen.slice(0,2),[
    {path:'/api/ai/resources',method:'GET',cookie:'metaontoos_session=member-session',auth:'Bearer fixture-private-transport'},
    {path:'/api/ai/resources',method:'POST',cookie:'metaontoos_session=member-session',auth:'Bearer fixture-private-transport'}
  ]);
});

test('official hostile-host rejection wins before current business-session checks', async t => {
  let requests = 0;
  const config = await backend(t, (_req, res) => { requests++; respond(res); });
  const { host, origin } = await carrier(t, config, { authorize: () => 403 });
  host.registerFallback(ordinary);
  assert.equal((await fetch(origin + '/', { headers: { Cookie: adminCookie } })).status, 403);
  assert.equal(requests, 0);
});

test('native upgrades require current administrator permission and periodic revocation closes active sockets', async t => {
  let allowed = true;
  const config = await backend(t, (req, res) => respond(res, req.headers.cookie === 'metaontoos_session=admin-session' && allowed ? 200 : 403));
  const { host, origin } = await carrier(t, config);
  host.registerUpgrade({ path: '/api/remote.mux', handler: acceptsUpgrade });
  assert.equal((await upgrade(t, origin, 'dsh_fixture=old-official')).status, 401);
  assert.equal((await upgrade(t, origin, memberCookie)).status, 403);
  const admin = await upgrade(t, origin, adminCookie);
  assert.equal(admin.status, 101);
  assert.equal(await closedWithin(admin.socket, async () => { allowed = false; }), true);
});

test('logout immediately closes that session native socket while another administrator remains connected', async t => {
  const config = await backend(t, (_req, res) => respond(res));
  const { host, origin } = await carrier(t, config, { recheckMs: 10000 });
  host.registerUpgrade({ path: '/api/remote.mux', handler: acceptsUpgrade });
  host.register({ kind: 'prefix', path: '/metaontoos-platform/auth', handler: (_req, res) => { res.writeHead(200); res.end('{}'); } });
  const admin = await upgrade(t, origin, adminCookie);
  const other = await upgrade(t, origin, 'metaontoos_session=other-admin');
  assert.equal(admin.status, 101); assert.equal(other.status, 101);
  assert.equal(await closedWithin(admin.socket, async () => {
    const response = await fetch(origin + '/metaontoos-platform/auth/logout', { method: 'POST', headers: { Cookie: adminCookie, Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 200);
  }), true);
  assert.equal(other.socket.destroyed, false);
});

test('shared permission mutation closes native sockets and blocks reconnect until it finishes', async t => {
  const config = await backend(t, (_req, res) => respond(res));
  const { host, origin } = await carrier(t, config, { recheckMs: 10000 });
  host.registerUpgrade({ path: '/api/remote.mux', handler: acceptsUpgrade });
  host.registerFallback(ordinary);
  let begin, finish;
  const started = new Promise(resolve => { begin = resolve; });
  const hold = new Promise(resolve => { finish = resolve; }); t.after(() => finish());
  host.register({ kind: 'prefix', path: '/metaontoos-platform/shared-api', handler: async (_req, res) => { begin(); await hold; res.writeHead(200); res.end('{}'); } });
  const admin = await upgrade(t, origin, adminCookie);
  let request;
  assert.equal(await closedWithin(admin.socket, async () => { request = fetch(origin + '/metaontoos-platform/shared-api/commands', { method: 'POST', headers: { Cookie: adminCookie, Origin: origin, 'Content-Type': 'application/json' }, body: '{}' }); request.catch(() => {}); await started; }), true);
  assert.equal((await fetch(origin + '/', { headers: { Cookie: adminCookie } })).status, 503);
  assert.equal((await upgrade(t, origin, adminCookie)).status, 503);
  finish(); assert.equal((await request).status, 200);
  assert.equal((await fetch(origin + '/', { headers: { Cookie: adminCookie } })).status, 200);
});

test('rejected account and shared permission writes cannot disconnect an administrator native connection', async t => {
  const config = await backend(t, (req, res) => respond(res, req.headers.cookie === 'metaontoos_session=admin-session' ? 200 : 403));
  const { host, origin } = await carrier(t, config, { recheckMs: 10000 });
  let adminSocket;
  host.registerUpgrade({ path: '/api/remote.mux', handler: (req, socket) => { adminSocket = socket; acceptsUpgrade(req, socket); } });
  host.register({ kind: 'prefix', path: '/metaontoos-platform/auth', handler: createAccountAuthHandler({ config, authorize: () => 401, origin }) });
  host.register({ kind: 'prefix', path: '/metaontoos-platform/shared-api', handler: createSharedApiHandler({ config, authorize: () => undefined, origin }) });
  assert.equal((await upgrade(t, origin, adminCookie)).status, 101);
  for (const path of ['/metaontoos-platform/auth/accounts', '/metaontoos-platform/shared-api/commands']) {
    for (const [headers, status] of [
      [{ 'Content-Type': 'application/json' }, 403],
      [{ Origin: origin, 'Content-Type': 'application/json' }, 403],
      [{ Origin: origin, 'Content-Type': 'application/json', Cookie: memberCookie }, 403],
      [{ Origin: 'https://hostile.example', 'Content-Type': 'application/json', Cookie: adminCookie }, 403],
      [{ 'Content-Type': 'application/json', Cookie: adminCookie }, 403],
      [{ Origin: origin, 'Content-Type': 'text/plain', Cookie: adminCookie }, 415],
    ]) {
      const response = await fetch(origin + path, { method: 'POST', headers, body: '{}' });
      assert.equal(response.status, status);
      assert.equal(adminSocket.destroyed, false, `${path} denial must preserve the native socket`);
    }
  }
});

test('rejected session changes cannot disconnect native sessions before same-origin JSON validation', async t => {
  const config = await backend(t, (_req, res) => respond(res));
  const { host, origin } = await carrier(t, config, { recheckMs: 10000 });
  let adminSocket;
  host.registerUpgrade({ path: '/api/remote.mux', handler: (req, socket) => { adminSocket = socket; acceptsUpgrade(req, socket); } });
  host.register({ kind: 'prefix', path: '/metaontoos-platform/auth', handler: createAccountAuthHandler({ config, authorize: () => 401, origin }) });
  assert.equal((await upgrade(t, origin, adminCookie)).status, 101);
  for (const route of ['logout', 'login', 'initialize']) {
    for (const [headers, status] of [
      [{ 'Content-Type': 'application/json', Cookie: adminCookie }, 403],
      [{ Origin: 'https://hostile.example', 'Content-Type': 'application/json', Cookie: adminCookie }, 403],
      [{ Origin: origin, 'Content-Type': 'text/plain', Cookie: adminCookie }, 415],
    ]) {
      const response = await fetch(origin + '/metaontoos-platform/auth/' + route, { method: 'POST', headers, body: '{}' });
      assert.equal(response.status, status);
      assert.equal(adminSocket.destroyed, false);
    }
  }
});

test('SSE native requests are disconnected when account-management permission is revoked', async t => {
  let allowed = true;
  const config = await backend(t, (_req, res) => respond(res, allowed ? 200 : 403));
  const { host, origin } = await carrier(t, config);
  let activeSocket;
  host.register({ kind: 'exact', path: '/events', handler: (req, res) => { activeSocket = req.socket; stream(req, res); } });
  const response = await fetch(origin + '/events', { headers: { Cookie: adminCookie } });
  assert.equal(response.status, 200);
  const reader = response.body.getReader(); await reader.read();
  assert.equal(await closedWithin(activeSocket, async () => { allowed = false; }), true);
  await assert.rejects(reader.read());
});

test('preview carrier keeps legacy native routes and upgrades intact without backend checks', async t => {
  const { host, origin } = await carrier(t, null);
  host.registerFallback(ordinary); host.registerUpgrade({ path: '/api/remote.mux', handler: acceptsUpgrade });
  assert.equal((await fetch(origin + '/')).status, 200);
  assert.equal((await upgrade(t, origin, '')).status, 101);
});

test('native admission finishing after logout cannot start a stream with its earlier grant', async t => {
  let start, release;
  const started = new Promise(resolve => { start = resolve; });
  const held = new Promise(resolve => { release = resolve; }); t.after(() => release());
  const config = await backend(t, async (_req, res) => { start(); await held; respond(res); });
  const { host, origin } = await carrier(t, config, { recheckMs: 10000 });
  host.registerFallback(ordinary);
  host.register({ kind: 'prefix', path: '/metaontoos-platform/auth', handler: (_req, res) => { res.writeHead(200); res.end('{}'); } });
  const native = fetch(origin + '/', { headers: { Cookie: adminCookie } }); native.catch(() => {});
  const observed = await Promise.race([started.then(() => true), native.then(() => false)]);
  assert.equal(observed, true);
  assert.equal((await fetch(origin + '/metaontoos-platform/auth/logout', { method: 'POST', headers: { Cookie: adminCookie, Origin: origin, 'Content-Type': 'application/json' }, body: '{}' })).status, 200);
  release();
  assert.equal((await native).status, 401);
});

test('native fallback never gains the public website exemption before the website route is mounted', async t => {
  const config = await backend(t, (_req, res) => respond(res));
  const { host, origin } = await carrier(t, config);
  host.registerFallback(ordinary);
  assert.equal((await fetch(origin + '/website/login')).status, 401);
});

test('malformed administrator replies close native admission and duplicate session cookies cannot authenticate', async t => {
  const config = await backend(t, (_req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}'); });
  const { host, origin } = await carrier(t, config);
  host.registerFallback(ordinary);
  assert.equal((await fetch(origin + '/', { headers: { Cookie: adminCookie } })).status, 503);
  assert.equal((await fetch(origin + '/', { headers: { Cookie: 'metaontoos_session=one; metaontoos_session=two' } })).status, 401);
});

test('an unreadable private configuration cannot fall back to an open preview listener', async t => {
  const { host, origin } = await carrier(t, null, { loadConfig: async () => { throw new Error('fixture-unreadable-configuration'); } });
  host.registerFallback(ordinary); host.registerUpgrade({ path: '/api/remote.mux', handler: acceptsUpgrade });
  assert.equal((await fetch(origin + '/')).status, 503);
  assert.equal((await upgrade(t, origin, adminCookie)).status, 503);
});

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
let runtimeBase, RuntimeContext;
try {
  const runtimeRequire = createRequire(resolve(packageRoot, '.local/package.json'));
  const webserver = runtimeRequire.resolve(resolve(packageRoot, '.local/node_modules/@deepseek-ai/dsh-host-webserver'));
  const cordis = runtimeRequire.resolve(resolve(packageRoot, '.local/node_modules/@deepseek-ai/cordis'));
  runtimeBase = (await import(pathToFileURL(webserver).href)).default;
  RuntimeContext = (await import(pathToFileURL(cordis).href)).Context;
} catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

test('default plugin initializes the exact installed official runtime and keeps its service lifecycle', { skip: !runtimeBase }, async t => {
  assert.equal(impl.default.prototype instanceof runtimeBase, true);
  const config = await backend(t, (_req, res) => respond(res));
  const root = await mkdtemp(join(tmpdir(), 'metaontoos-official-webserver-'));
  const previous = process.env.METAONTOOS_ONTOLOGY_CONFIG;
  const file = join(root, 'fixture.json'); process.env.METAONTOOS_ONTOLOGY_CONFIG = file;
  t.after(async () => { if (previous === undefined) delete process.env.METAONTOOS_ONTOLOGY_CONFIG; else process.env.METAONTOOS_ONTOLOGY_CONFIG = previous; await rm(root, { recursive: true, force: true }); });
  await writeFile(file, JSON.stringify({ port: Number(new URL(config.origin).port), apiToken: 'fixture-private-transport-that-is-long-enough', workspaceId: 'fixture', operatorId: 'fixture', auth: {} }));
  assert.equal(readOntologyApiConfigSync(resolve(file, '../..')).authMode, 'account', 'the default account loader must settle before the first request, not through an async file read');
  const ctx = new RuntimeContext(); t.after(() => ctx.fiber.dispose());
  ctx.provide('connection', { requestRejection: () => undefined });
  await ctx.plugin(impl.default, { host: '127.0.0.1', port: 0 });
  const host = ctx.get('webServer');
  host.registerFallback(ordinary); host.registerUpgrade({ path: '/api/remote.mux', handler: acceptsUpgrade });
  const origin = `http://127.0.0.1:${host.port}`;
  assert.equal((await fetch(origin + '/', { headers: { Cookie: 'dsh_fixture=old-official' } })).status, 401);
  assert.equal((await fetch(origin + '/', { headers: { Cookie: adminCookie } })).status, 200);
  assert.equal((await upgrade(t, origin, adminCookie)).status, 101);
});

test('preview webserver keeps the official native admission instead of bypassing it', { skip: !runtimeBase }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'metaontoos-official-preview-'));
  const previous = process.env.METAONTOOS_ONTOLOGY_CONFIG;
  const file = join(root, 'fixture.json'); process.env.METAONTOOS_ONTOLOGY_CONFIG = file;
  t.after(async () => { if (previous === undefined) delete process.env.METAONTOOS_ONTOLOGY_CONFIG; else process.env.METAONTOOS_ONTOLOGY_CONFIG = previous; await rm(root, { recursive: true, force: true }); });
  // Without `auth` the workbench is a preview instance. It still runs on the official
  // DSH webserver, whose native routes require that server's own admission peer.
  await writeFile(file, JSON.stringify({ port: 3104, apiToken: 'fixture-private-transport-that-is-long-enough', workspaceId: 'fixture', operatorId: 'fixture' }));
  const ctx = new RuntimeContext(); t.after(() => ctx.fiber.dispose());
  ctx.provide('connection', { requestRejection: () => undefined });
  await ctx.plugin(impl.default, { host: '127.0.0.1', port: 0 });
  const host = ctx.get('webServer');
  await new Promise(resolve => setTimeout(resolve, 25));
  host.registerFallback(ordinary);
  const admission = host.authorize({ headers: {}, url: '/', method: 'GET' }, 'required');
  assert.deepEqual(admission, { kind: 'deny', status: 503 }, 'the preview carrier must ask the official webserver to admit native peers');
  assert.equal(host.authorize({ headers: {}, url: '/metaontoos-platform/shared-api/state', method: 'GET' }, 'required').kind, 'allow', 'preview must leave delegated business gateways to their own checks');
  assert.equal(host.authorize({ headers: {}, url: '/metaontoos-platform/config', method: 'GET' }, 'required').kind, 'allow', 'public business bootstrap config must reach its own no-secret handler');
  assert.equal(host.authorize({ headers: {}, url: '/metaontoos-platform/preview-entry', method: 'POST' }, 'required').kind, 'allow', 'preview entry must reach its own origin checks instead of native token admission');
  assert.deepEqual(host.authorize({ headers: {}, url: '/website/../api/settings/describe', method: 'GET' }, 'required'), { kind: 'deny', status: 503 }, 'delegated prefixes must not admit native routes through path traversal');
  const response = await fetch(`http://127.0.0.1:${host.port}/`);
  assert.equal(response.status, 503, 'preview mode must not self-admit native requests that the official webserver denied');
});

test('a deep workbench link serves the app shell while real asset and API requests still fail',async t=>{
  const seen=[];
  const config=await backend(t,(_req,res)=>respond(res));
  const {host,origin}=await carrier(t,config);
  host.register({kind:'prefix',path:'/workbench-api',handler:(_req,res)=>{res.writeHead(404);res.end('missing');}});
  host.registerFallback((req,res)=>{
    seen.push(req.url);
    if(/^(?:\/workbench)?\/assets\//.test(req.url)){res.writeHead(404);res.end('missing');return;}
    res.writeHead(200,{'Content-Type':'text/html'});res.end('<html>app shell</html>');
  });
  const deep=await fetch(origin+'/workbench/data/assets?tab=relations',{headers:{Cookie:adminCookie,Accept:'text/html'},redirect:'manual'});
  assert.equal(deep.status,200);assert.match(await deep.text(),/app shell/);
  assert.equal((await fetch(origin+'/workbench/assets/index-abc.js',{headers:{Cookie:adminCookie,Accept:'text/html'},redirect:'manual'})).status,404);
  assert.equal((await fetch(origin+'/workbench-api/status',{headers:{Cookie:adminCookie,Accept:'text/html'},redirect:'manual'})).status,404);
  assert.deepEqual(seen,['/?tab=relations','/workbench/assets/index-abc.js']);
  const bare=await fetch(origin+'/workbench/',{headers:{Cookie:adminCookie,Accept:'text/html'},redirect:'manual'});
  assert.equal(bare.status,303);assert.equal(bare.headers.get('location'),'/workbench');
});

test('an expired deep workbench link explains the expired session instead of a bare denial',async t=>{
  let nativeCalls=0;
  const config=await backend(t,(_req,res)=>respond(res,401));
  const {host,origin}=await carrier(t,config);
  host.registerFallback((_req,res)=>{nativeCalls++;ordinary(_req,res);});
  const deep=await fetch(origin+'/workbench/data/assets',{headers:{Cookie:adminCookie,Accept:'text/html'},redirect:'manual'});
  assert.equal(deep.status,303);assert.equal(deep.headers.get('location'),'/login?reason=session-expired');
  const api=await fetch(origin+'/workbench-api/status',{headers:{Cookie:adminCookie,Accept:'text/html'},redirect:'manual'});
  assert.equal(api.status,401);
  assert.equal(nativeCalls,0);
});
