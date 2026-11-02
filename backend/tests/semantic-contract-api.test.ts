import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {semanticRequest} from '../src/ontology-kernel/controller.ts';

const digest='a'.repeat(64);
const command=(size:number)=>JSON.stringify({kind:'putObject',operationId:'op-'+randomUUID(),expectedRevision:0,payload:{objectId:'o',typeId:'t',model:{modelId:'m',version:'1',digest},values:{note:'x'.repeat(size)}}});

test('path queries are parsed strictly at the HTTP boundary',()=>{
 const parse=(url:string,headers:Record<string,string>={})=>semanticRequest({url,headers},'paths');
 assert.deepEqual(parse('/api/data/semantic/paths?modelId=m&version=1&from=a&to=b'),{modelId:'m',version:'1',from:'a',to:'b'});
 assert.deepEqual(parse('/api/data/semantic/paths?modelId=m&version=1&from=a&to=b&maxDepth=2&limit=5'),{modelId:'m',version:'1',from:'a',to:'b',maxDepth:2,limit:5});
 for(const url of ['/api/data/semantic/paths?modelId=m&version=1&from=a','/api/data/semantic/paths?modelId=m&version=1&from=a&to=b&depth=2','/api/data/semantic/paths?modelId=m&version=1&from=%&to=b','/api/data/semantic/paths?modelId=m&version=1&from=a&to=b&maxDepth=-1','/api/data/semantic/paths?modelId=m&version=1&from=a&to=b&limit=abc','/api/data/semantic/paths?modelId=m&version=1&from=a&to=b&to=c'])assert.throws(()=>parse(url),{status:422});
 assert.throws(()=>parse('/api/data/semantic/paths?modelId=m&version=1&from=a&to=b',{'x-workspace':'w'}),{status:422,code:'CALLER_IDENTITY_FORBIDDEN'});
});

test('semantic contract limits, version header and documented endpoints match the service',async()=>{
 const config={...await readConfig(),workspaceId:`test-semantic-${randomUUID()}`},scope=config.workspaceId;
 const shared=new SharedRepository(config);await shared.load();
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const app=await createApp(config),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`,'content-type':'application/json'};
 const call=(method:string,url:string,body?:string)=>server.inject({method:method as any,url,headers,payload:body});
 try{
  const status=await call('GET','/api/data/semantic/status');
  // The local test config has no account service, so the semantic guard stops with 503; the contract
  // behaviours that do not need a session (version header, limits, routing) are still observable.
  assert.equal(status.statusCode,503,status.body);assert.equal(status.headers['x-metaontoos-api-version'],'1');
  const paths=await call('GET','/api/data/semantic/paths?modelId=m&version=1&from=a&to=b');
  assert.equal(paths.statusCode,503,paths.body);assert.equal(paths.headers['x-metaontoos-api-version'],'1');
  assert.throws(()=>semanticRequest({url:'/api/data/semantic/objects',headers:{}},'page'),{status:422,code:'INVALID_REQUEST'});
  const accepted=await call('POST','/api/ontology/kernel/commands',command(200*1024));
  assert.notEqual(accepted.statusCode,413,'a 200 KB command must fit the documented 256 KB envelope');
  assert.equal(accepted.statusCode,503,accepted.body);
  const tooLarge=await call('POST','/api/ontology/kernel/commands',command(300*1024));
  assert.equal(tooLarge.statusCode,413,tooLarge.body);
  for(const url of ['/api/ontology/kernel/models','/api/ontology/kernel/models/m/versions/1','/api/ontology/kernel/operations/op-1']){
   const response=await call('GET',url);assert.notEqual(response.statusCode,404,`${url} must be routed`);
  }
 }finally{
  await app.close();await shared.close();
  const admin=postgres(adminConfig.databaseUrl,{max:1});
  try{await admin.begin(async tx=>{await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});}finally{await admin.end();}
 }
});

test('semantic routes are rate limited per caller with a Retry-After',async()=>{
 const config={...await readConfig(),workspaceId:`test-semantic-rate-${randomUUID()}`},scope=config.workspaceId;
 const shared=new SharedRepository(config);await shared.load();
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const app=await createApp(config),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
 try{
  let limited:any;
  for(let index=0;index<121;index++){
   const response=await server.inject({method:'GET',url:'/api/data/semantic/status',headers});
   if(response.statusCode===429){limited=response;break;}
  }
  assert.ok(limited,'the 121st request in the window must be limited');
  assert.equal(limited.json().code,'RATE_LIMITED');
  assert.ok(Number(limited.headers['retry-after'])>=1);
 }finally{
  await app.close();await shared.close();
  const admin=postgres(adminConfig.databaseUrl,{max:1});
  try{await admin.begin(async tx=>{await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});}finally{await admin.end();}
 }
});
