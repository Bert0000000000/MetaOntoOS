import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharedApiHandler} from '../src/shared-api-host.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';
async function instance(handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');return {server,url:`http://127.0.0.1:${server.address().port}`};}
test('shared proxy rejects anonymous, hostile origin, path abuse and never forwards caller identity',async t=>{
  let seen;const upstream=await instance(async(req,res)=>{seen={url:req.url,auth:req.headers.authorization,operator:req.headers['x-operator-id']};res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});t.after(()=>upstream.server.close());
  let origin,allowed=false;const host=await instance(createSharedApiHandler({config:{origin:upstream.url,token:'private-bound-operator'},authorize:()=>allowed?undefined:401,origin:()=>origin}));origin=host.url;t.after(()=>host.server.close());
  const prefix=origin+'/metaontoos-platform/shared-api';assert.equal((await fetch(prefix+'/state')).status,401);allowed=true;
  assert.equal((await fetch(prefix+'/commands',{method:'POST',headers:{Origin:'https://external.example','Content-Type':'application/json'},body:'{}'})).status,403);
  assert.equal(seen,undefined);assert.equal((await fetch(prefix+'/state?workspace=other')).status,400);
  assert.equal((await fetch(prefix+'/history?limit=5')).status,200);
  assert.equal(seen.url,'/api/shared/history?limit=5');
  assert.equal((await fetch(prefix+'/history?limit=0')).status,400);
  assert.equal((await fetch(prefix+'/history?limit=5&workspace=other')).status,400);
  assert.equal((await fetch(prefix+'/secrets')).status,404);
  assert.equal((await fetch(prefix+'/state',{headers:{Authorization:'Bearer spoof','X-Operator-Id':'spoof'}})).status,200);
  assert.deepEqual(seen,{url:'/api/shared/state',auth:'Bearer private-bound-operator',operator:undefined});
});

test('account shared proxy requires the backend business session despite official dsh admission', async t => {
  const upstream = await instance((req, res) => { res.writeHead(req.headers.cookie === 'metaontoos_session=fixture-session' ? 403 : 401, { 'Content-Type': 'application/json' }); res.end('{"message":"denied"}'); });
  t.after(() => upstream.server.close());
  const host = await instance(createSharedApiHandler({ config: { origin: upstream.url, token: 'fixture-transport', authMode: 'account' }, authorize: () => undefined, origin: 'unused' }));
  t.after(() => host.server.close());
  const url = host.url + '/metaontoos-platform/shared-api/state';
  assert.equal((await fetch(url, { headers: { Cookie: 'dsh_fixture=official; metaontoos_session=fixture-session' } })).status, 403);
  assert.equal((await fetch(url, { headers: { Cookie: 'dsh_fixture=official' } })).status, 401);
});

test('shared writes require the JSON media type rather than an arbitrary prefix before upstream transfer', async t => {
  let requests = 0, origin;
  const upstream = await instance((_req, res) => { requests++; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}'); }); t.after(() => upstream.server.close());
  const host = await instance(createSharedApiHandler({ config: { origin: upstream.url, token: 'fixture-transport', authMode: 'account' }, authorize: () => undefined, origin: () => origin })); origin = host.url; t.after(() => host.server.close());
  assert.equal((await fetch(origin + '/metaontoos-platform/shared-api/commands', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json-evil', Cookie: 'metaontoos_session=fixture-session' }, body: '{}' })).status, 415);
  assert.equal(requests, 0);
});
