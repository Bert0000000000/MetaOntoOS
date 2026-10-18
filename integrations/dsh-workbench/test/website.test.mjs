import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const impl = await import('../src/website-host.mjs').catch(() => ({}));
function response() { return { status: 0, headers: {}, body: '', writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } }; }
test('anonymous website serves only verified build assets and SPA routes', async () => {
  assert.equal(typeof impl.createWebsiteHandler, 'function', 'website carrier is missing');
  const root = await mkdtemp(join(tmpdir(), 'metaontoos-site-'));
  try {
    await mkdir(join(root,'assets')); await writeFile(join(root,'index.html'),'<h1>website</h1>'); await writeFile(join(root,'assets/app.js'),'void 0'); await writeFile(join(root,'private.txt'),'private');
    const handler = await impl.createWebsiteHandler({ root, authorize: () => 401 });
    for (const url of ['/','/login','/login/','/website/','/website/login','/website/ai-settings','/website/ai-settings/']) { const res=response(); await handler({method:'GET',url},res); assert.equal(res.status,200,url); assert.match(res.body.toString(),/website/); }
    const head=response();await handler({method:'HEAD',url:'/'},head);assert.equal(head.status,200);assert.equal(head.body,undefined);
    for (const url of ['/workbench','/login-other','/private.txt']) { const res=response();await handler({method:'GET',url},res);assert.equal(res.status,404); }
    for (const url of ['/website/private.txt','/website/../private.txt','/website/%2e%2e/private.txt','/website/not-a-page']) { const res=response(); await handler({method:'GET',url},res); assert.ok([400,404].includes(res.status)); }
    await writeFile(join(root,'assets/app.js'),'changed'); const changed=response(); await handler({method:'GET',url:'/website/assets/app.js'},changed); assert.equal(changed.status,409);
    const blocked = await impl.createWebsiteHandler({ root, authorize: () => 403 });const res=response(); await blocked({method:'GET',url:'/website/'},res);assert.equal(res.status,403);
  } finally { await rm(root,{recursive:true,force:true}); }
});
test('local preview entrance requires same-origin POST and explicit loopback preview mode', async () => {
  assert.equal(typeof impl.createPreviewEntryHandler, 'function', 'local preview bridge is missing');
  let grants=0;
  const handler = impl.createPreviewEntryHandler({ origin:'http://127.0.0.1:3101', config:{allowPreview:true,supabaseUrl:null}, platformInstance:true, authorize:()=>401, authenticatedUrl:url=>{grants++;return url+'?fixture';} });
  const req={method:'POST',headers:{origin:'http://127.0.0.1:3101'},socket:{localAddress:'127.0.0.1'}};
  const valid=response();await handler(req,valid);assert.equal(valid.status,303);assert.equal(valid.headers.Location,'http://127.0.0.1:3101/workbench#metaontoos-frontend-preview?fixture');assert.equal(grants,1);
  const get=response();await handler({...req,method:'GET'},get);assert.equal(get.status,405);
  const foreign=response();await handler({...req,headers:{origin:'http://outside.test'}},foreign);assert.equal(foreign.status,403);
  const remote=response();await handler({...req,socket:{localAddress:'192.0.2.1'}},remote);assert.equal(remote.status,403);
  const disabled=impl.createPreviewEntryHandler({origin:'http://127.0.0.1:3101',config:{allowPreview:false,supabaseUrl:'https://auth.example'},platformInstance:true,authorize:()=>401,authenticatedUrl:()=>{throw new Error('must not grant');}});
  const res=response();await disabled(req,res);assert.equal(res.status,409);
  assert.equal(grants,1);
});

test('account mode never grants the legacy preview entrance even if preview was requested', async () => {
  let grants = 0;
  const handler = impl.createPreviewEntryHandler({ origin: 'http://127.0.0.1:3103', config: { allowPreview: true, supabaseUrl: null, authMode: 'account' }, platformInstance: true, authorize: () => 401, authenticatedUrl: () => { grants++; return 'unused'; } });
  const res = response();
  await handler({ method: 'POST', headers: { origin: 'http://127.0.0.1:3103' }, socket: { localAddress: '127.0.0.1' } }, res);
  assert.equal(res.status, 409);
  assert.equal(grants, 0);
});
