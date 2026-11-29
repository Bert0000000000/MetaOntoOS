import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';

// Round 2 contract review HTTP boundary: A-F-01 (JSON requirement on ontology queries),
// A-F-04 (identity headers rejected on every caller boundary) and A-F-06 (history limit honoured).
test('ontology, data and shared boundaries enforce JSON, identity headers and history limits',async t=>{
 const scope=`test-round2-${randomUUID()}`,config={...await readConfig(),workspaceId:scope};
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const app=await createApp(config),server=app.getHttpAdapter().getInstance();
 const call=(method:'GET'|'POST',url:string,payload?:unknown,headers:Record<string,string>={})=>server.inject({method,url,payload:payload as never,headers:{authorization:`Bearer ${config.apiToken}`,...headers}});
 try{
  await t.test('object and measure queries require a JSON content type',async()=>{
   for(const [url,message] of [['/api/ontology/objects/query','对象查询请使用 JSON 请求。'],['/api/ontology/measures/query','度量查询请使用 JSON 请求。']]){
    const text=await call('POST',url,{}, {'content-type':'text/plain'});
    assert.equal(text.statusCode,415,`${url} text/plain`);assert.equal(text.json().code,'JSON_REQUIRED');assert.equal(text.json().message,message);
    // A JSON body (including a charset parameter) is accepted by this boundary and then judged by the envelope.
    const json=await call('POST',url,{}, {'content-type':'application/json; charset=utf-8'});
    assert.notEqual(json.statusCode,415,`${url} JSON`);
    assert.equal(json.json().code,'VALIDATION',`${url} JSON envelope`);
   }
  });
  await t.test('direct API responses carry framing and CSP headers on success and rejection',async()=>{
   const health=await call('GET','/health');
   assert.equal(health.statusCode,200,health.body);
   const denied=await call('GET','/api/data/assets',undefined,{authorization:'Bearer wrong'});
   assert.equal(denied.statusCode,401,denied.body);
   for(const response of [health,denied]){
    assert.equal(response.headers['x-frame-options'],'SAMEORIGIN');
    assert.match(String(response.headers['content-security-policy']),/frame-ancestors 'self'/);
    assert.equal(response.headers['strict-transport-security'],'max-age=31536000');
   }
  });
  await t.test('identity headers are rejected on data, shared and ontology reads',async()=>{
   // Bootstraps the workspace state, so the data read below resolves authorization instead of 503.
   assert.equal((await call('GET','/api/shared/state')).statusCode,200);
   for(const url of ['/api/data/assets','/api/shared/state']){
    assert.equal((await call('GET',url)).statusCode,200,`${url} baseline`);
    // The platform's own account-binding marker is accepted and ignored on every boundary: the
    // official frontend sets it and the personal-runtime broker forwards it on object queries.
    assert.equal((await call('GET',url,undefined,{'x-metaontoos-account-match':'208'})).statusCode,200,`${url} account match`);
    // Every header the caller may choose is refused, uniformly across data, shared and ontology.
    for(const header of ['x-account-match','x-metaontoos-workspace','x-principal-id']){
     const response=await call('GET',url,undefined,{[header]:'208'});
     assert.equal(response.statusCode,422,`${url} with ${header}: ${response.body}`);
     assert.equal(response.json().code,'CALLER_IDENTITY_FORBIDDEN',`${url} with ${header}`);
    }
   }
   // The ontology query boundary validates the platform's account-binding marker: a value that
   // does not match the verified session is refused instead of silently ignored, so a direct
   // 3104 request cannot claim another account.
   const query=await call('POST','/api/ontology/objects/query',{}, {'content-type':'application/json','x-metaontoos-account-match':'208'});
   assert.equal(query.statusCode,422,query.body);
   assert.equal(query.json().code,'CALLER_IDENTITY_FORBIDDEN');
   const claimed=await call('POST','/api/ontology/objects/query',{}, {'content-type':'application/json','x-account-match':'208'});
   assert.equal(claimed.statusCode,422);assert.equal(claimed.json().code,'CALLER_IDENTITY_FORBIDDEN');
  });
  await t.test('shared history honours its documented limit range',async()=>{
   const ok=await call('GET','/api/shared/history?limit=3');
   assert.equal(ok.statusCode,200,ok.body);
   assert.ok(Array.isArray(ok.json()));assert.ok(ok.json().length<=3);
   for(const limit of ['0','501','abc','1.5','-1']){
    const bad=await call('GET',`/api/shared/history?limit=${limit}`);
    assert.equal(bad.statusCode,422,`limit=${limit}`);assert.equal(bad.json().code,'INVALID_REQUEST',`limit=${limit}`);
    assert.match(bad.json().message,/历史记录条数无效/);
   }
   assert.equal((await call('GET','/api/shared/history?limit=500')).statusCode,200);
  });
 } finally{
  await app.close();
  const admin=postgres(adminConfig.databaseUrl,{max:1});
  try{await admin.begin(async tx=>{await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;for(const table of ['draft_history','model_history','objects','drafts'])await tx`delete from ${tx('metaontoos_ontology.'+table)} where workspace_id=${scope}`;await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});}finally{await admin.end();}
 }
});
