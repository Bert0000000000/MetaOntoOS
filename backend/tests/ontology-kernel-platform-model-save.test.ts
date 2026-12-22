import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.ts';
import {COMMAND_BODY_LIMIT,MODEL_SAVE_BODY_LIMIT,semanticCommand,semanticControllers} from '../src/ontology-kernel/controller.ts';
import {initialSharedState} from '../src/shared/domain.ts';
import {platformAuthorizer} from '../src/ontology-kernel/platform-authority.ts';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
// Host-token only; every request stops at the identity gate, so no database or Neo4j is touched.
const config={databaseUrl:'postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/postgres',apiToken:'fixture'.repeat(8),port:56654,workspaceId:'unit-semantic',operatorId:'owner',webOrigin:'http://127.0.0.1:56653'};
// ASCII filler keeps JSON.stringify byte-identical to Buffer.byteLength, so exact envelope sizes hold.
const modelEnvelope=(filler:number)=>JSON.stringify({operationId:'model-save-op',expectedRevision:28,kind:'saveModel',payload:{modelId:'m',version:'1',definition:{filler:'x'.repeat(filler)}}});
const modelBytes=(total:number)=>modelEnvelope(total-modelEnvelope(0).length);
const putEnvelope=(note:number)=>JSON.stringify({operationId:'put-op',expectedRevision:0,kind:'putObject',payload:{objectId:'o',typeId:'t',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},values:{note:'x'.repeat(note)}}});
const putBytes=(total:number)=>putEnvelope(total-putEnvelope(0).length);
const ISSUE_MODEL_BYTES=294360;
test('a 294,360 B saveModel fits the management envelope while every other kernel command keeps 256 KiB',()=>{
 const model=modelBytes(ISSUE_MODEL_BYTES);
 assert.equal(Buffer.byteLength(model,'utf8'),ISSUE_MODEL_BYTES,'issue #97 payload size');
 assert.equal(semanticCommand(JSON.parse(model)).kind,'saveModel','a 41-object model is a valid saveModel envelope');
 assert.equal(MODEL_SAVE_BODY_LIMIT,4*1024*1024);
 assert.equal(COMMAND_BODY_LIMIT,256*1024);
 assert.equal(semanticCommand(JSON.parse(modelBytes(MODEL_SAVE_BODY_LIMIT))).kind,'saveModel','the ceiling itself is accepted');
 for(const oversized of [modelBytes(MODEL_SAVE_BODY_LIMIT+1),putBytes(300*1024),putBytes(COMMAND_BODY_LIMIT+1)])
  assert.throws(()=>semanticCommand(JSON.parse(oversized)),{status:413,code:'REQUEST_TOO_LARGE'},'oversized envelopes answer 413, not 422');
 assert.equal(semanticCommand(JSON.parse(putBytes(200*1024))).kind,'putObject','putObject keeps the documented 200 KB headroom');
 assert.equal(semanticCommand(JSON.parse(putBytes(COMMAND_BODY_LIMIT))).kind,'putObject','exactly 256 KiB is still allowed');
});
test('an oversized envelope is refused before the kernel service is called',async()=>{
 let calls=0;
 const {OntologyKernelController}=semanticControllers({command:async()=>{calls++;return {state:'accepted'};}} as never);
 const controller=new OntologyKernelController(),request={url:'/api/ontology/kernel/commands',headers:{}};
 await assert.rejects(async()=>controller.command(request,JSON.parse(putBytes(300*1024))),{status:413,code:'REQUEST_TOO_LARGE'});
 await assert.rejects(async()=>controller.command(request,JSON.parse(modelBytes(MODEL_SAVE_BODY_LIMIT+1))),{status:413,code:'REQUEST_TOO_LARGE'});
 assert.equal(calls,0,'a refused envelope never reaches the kernel writer');
 assert.equal((await controller.command(request,JSON.parse(modelBytes(ISSUE_MODEL_BYTES))) as {state:string}).state,'accepted');
 assert.equal(calls,1);
});
test('the commands route carries a 294 KB saveModel but still refuses >4 MiB and non-saveModel over 256 KiB',async()=>{
 const app=await createApp(config);try{
  const server=app.getHttpAdapter().getInstance();
  const post=(payload:string)=>server.inject({method:'POST',url:'/api/ontology/kernel/commands',headers:{authorization:'Bearer '+config.apiToken,'content-type':'application/json'},payload});
  const model=await post(modelBytes(ISSUE_MODEL_BYTES));
  assert.notEqual(model.statusCode,413,'a 294 KB saveModel must not hit the transport limit');
  assert.equal(model.statusCode,503,'the host-token-only fixture stops at the identity gate');
  assert.equal(model.json().code,'IDENTITY_UNAVAILABLE');
  const huge=await post(modelBytes(MODEL_SAVE_BODY_LIMIT+1));
  assert.equal(huge.statusCode,413);
  assert.match(String(huge.headers['content-type']),/application\/json/,'a 413 body is JSON');
  assert.ok(huge.json());
  const put=await post(putBytes(300*1024));
  assert.equal(put.statusCode,413);
  assert.deepEqual(put.json(),{message:'语义命令超出允许大小。',code:'REQUEST_TOO_LARGE'});
 }finally{await app.close();}
});

test('a draft carrying a numeric discovery schema version is a valid saveModel envelope',()=>{
 // File-adopted candidate types embed `discovery.version` as a number. The public-id walk used to
 // reject it, so the adoption draft could be written but never saved as a user version.
 const payload={modelId:'ot-adopted',version:'1.1',objectTypes:[{id:'ot-adopted',properties:[]}],relationTypes:[],sections:{source:{schemaVersion:2,working:{objects:[{id:'ot-adopted',discovery:{version:1,label:'x'}}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]}}};
 const command=semanticCommand({operationId:'adopt-save',expectedRevision:0,kind:'saveModel',payload});
 assert.equal(command.kind,'saveModel');
  assert.equal((command.payload as {version?:string}).version,'1.1');
});
test('active overview and catalog consume batched active pointers instead of reading each model separately',async()=>{
  const identity={id:'a',principalId:'alice',email:'a@example.test',label:'a',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:0,sessionId:'s'};
  const first={definition:{modelId:'m',version:'1',objectTypes:[{id:'thing',properties:[{id:'name',kind:'string',required:false}]}],relationTypes:[]},digest:'a'.repeat(64),revision:2,status:'published'};
  const other={definition:{modelId:'other',version:'1',objectTypes:[{id:'other',properties:[]}],relationTypes:[]},digest:'b'.repeat(64),revision:1,status:'published'};
  const state=initialSharedState('alice');
  const lease={workspaceId:'w',principalId:'alice',authorizationRevision:'0',assertUnexpired:()=>{},authorizer:platformAuthorizer(state,'w',identity,()=>{})};
  let batches=0,singles=0;
  const tx={getDataRevision:async()=>'1',listPublishedModels:async()=>[first,other],listActiveModels:async()=>{batches++;return [{modelId:'m',version:'1',digest:first.digest},{modelId:'other',version:'1',digest:other.digest}];},getActiveModel:async()=>{singles++;throw new Error('per-model active pointer read is not allowed');},listEntityIds:async()=>({ids:[],total:0})};
  const store={initialize:async()=>{},transaction:async(_w:any,_write:any,run:any)=>run(tx)};
  const authority={withLease:async(_identity:any,run:any)=>run(lease),close:async()=>{}};
  const api=new PlatformKernelService({...config,ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:7474',username:'u',password:'p',namespace:'ns'},workspaceId:'w'},authority,()=>store);
  const overview=await api.activeModelOverview(identity);
  assert.deepEqual(overview.models.map((item:any)=>item.model.modelId),['m','other']);
  assert.equal(batches,1);
  const catalog=await api.catalog(identity);
  assert.deepEqual(catalog.models.map((item:any)=>[item.model.modelId,item.active]),[['m',true],['other',true]]);
  assert.equal(batches,2);assert.equal(singles,0);
});
test('model directory pages consume batched active pointers instead of reading each model separately',async()=>{
  const identity={id:'a',principalId:'alice',email:'a@example.test',label:'a',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:0,sessionId:'s'};
  const first={definition:{modelId:'m',version:'1',objectTypes:[{id:'thing',properties:[]}],relationTypes:[]},digest:'a'.repeat(64),revision:2,status:'published'};
  const other={definition:{modelId:'other',version:'1',objectTypes:[{id:'other',properties:[]}],relationTypes:[]},digest:'b'.repeat(64),revision:1,status:'draft'};
  const state=initialSharedState('alice');
  const lease={workspaceId:'w',principalId:'alice',authorizationRevision:'0',assertUnexpired:()=>{},authorizer:platformAuthorizer(state,'w',identity,()=>{})};
  let batches=0,singles=0;
  const tx={getDataRevision:async()=>'1',listModels:async()=>({items:[first,other],total:2}),listActiveModels:async()=>{batches++;return [{modelId:'m',version:'1',digest:first.digest}];},getActiveModel:async()=>{singles++;throw new Error('per-model active pointer read is not allowed');}};
  const store={initialize:async()=>{},transaction:async(_w:any,_write:any,run:any)=>run(tx)};
  const authority={withLease:async(_identity:any,run:any)=>run(lease),close:async()=>{}};
  const api=new PlatformKernelService({...config,ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:7474',username:'u',password:'p',namespace:'ns'},workspaceId:'w'},authority,()=>store);
  const directory=await api.models(identity,{page:1,pageSize:50});
  assert.deepEqual(directory.items.map((item:any)=>[item.modelId,item.active]),[['m',true],['other',false]]);
  assert.equal(batches,1);assert.equal(singles,0);
});
