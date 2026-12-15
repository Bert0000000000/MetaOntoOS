import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const api=await import('../src/ontology-kernel/controller.ts').catch(()=>({} as any));
const config={databaseUrl:'postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/postgres',apiToken:'fixture'.repeat(8),port:56654,workspaceId:'unit-semantic',operatorId:'owner',webOrigin:'http://127.0.0.1:56653'};
test('registered semantic routes require host auth and account mode; preview cannot use owner fallback',async()=>{
 const app=await createApp(config);try{const server=app.getHttpAdapter().getInstance();
  assert.equal((await server.inject({method:'GET',url:'/api/data/semantic/status'})).statusCode,401);
  const missing=await server.inject({method:'GET',url:'/api/data/semantic/status',headers:{authorization:'Bearer '+config.apiToken}});assert.equal(missing.statusCode,503);assert.equal(missing.json().code,'IDENTITY_UNAVAILABLE');
  const forged=await server.inject({method:'GET',url:'/api/data/semantic/status',headers:{authorization:'Bearer '+config.apiToken,'x-principal-id':'owner'}});assert.equal(forged.statusCode,422);
  for(const header of ['x-metaontoos-principal','x-metaontoos-workspace','x-metaontoos-role']){const forged=await server.inject({method:'GET',url:'/api/data/semantic/status',headers:{authorization:'Bearer '+config.apiToken,[header]:'owner'}});assert.equal(forged.statusCode,422);assert.equal(forged.json().code,'CALLER_IDENTITY_FORBIDDEN');}
 }finally{await app.close();}
});
test('optional Neo4j private config rejects malformed and unknown fields',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'semantic-config-')),path=join(dir,'config.json');const kernel={provider:'neo4j',origin:'http://127.0.0.1:17474',username:'neo4j',password:'fixture-secret',namespace:'unit'};
 for(const ontologyKernel of [{...kernel,provider:'other'},{...kernel,origin:'http://x.invalid/path'},{...kernel,password:''},{...kernel,namespace:''},{...kernel,extra:true}]){await writeFile(path,JSON.stringify({...config,ontologyKernel}));await assert.rejects(readConfig(path),/Private ontology kernel configuration invalid/);}
 await writeFile(path,JSON.stringify({...config,ontologyKernel:kernel}));assert.deepEqual((await readConfig(path)).ontologyKernel,kernel);
});
test('semantic protocol rejects identity headers, extra and duplicate parameters, malformed identifiers',()=>{
 assert.equal(typeof api.semanticRequest,'function');
 const req=(url:string,headers={})=>({url,headers});
 assert.deepEqual(api.semanticRequest(req('/api/data/semantic/objects?modelId=m&version=1'),'page'),{modelId:'m',version:'1',page:1,pageSize:20});
 for(const url of ['/api/data/semantic/objects?modelId=m&version=1&workspaceId=x','/api/data/semantic/objects?modelId=m&version=1&version=2','/api/data/semantic/objects?modelId=m&version=1&pageSize=51','/api/data/semantic/objects?modelId=m&version=1&dataRevision=01'])assert.throws(()=>api.semanticRequest(req(url),'page'),{status:422});
 assert.throws(()=>api.semanticRequest(req('/api/data/semantic/status',{'x-principal-id':'owner'}),'none'),{code:'CALLER_IDENTITY_FORBIDDEN'});
 for(const id of ['.','..','a/b','a\\b','%2F',' a','a\u0000','x'.repeat(129),'\ud800'])assert.throws(()=>api.publicSemanticId(id),{status:422});
 assert.equal(api.publicSemanticId('产品:甲'),'产品:甲');
 assert.equal(api.publicSemanticId('😀'.repeat(64)),'😀'.repeat(64));assert.throws(()=>api.publicSemanticId('😀'.repeat(128)),{status:422});
});
test('missing model version maps a null service read to the documented 404',async()=>{
 const {OntologyKernelController}=api.semanticControllers({model:async()=>null});
 const controller=new OntologyKernelController();
 await assert.rejects(()=>controller.model({url:'/api/ontology/kernel/models/m/versions/999',headers:{}},'m','999'),(error:any)=>error.status===404&&error.code==='MODEL_NOT_FOUND');
});
test('path queries name the missing required parameters instead of a generic envelope error',()=>{
 assert.equal(typeof api.semanticRequest,'function');
 // A-F-05: `GET /paths` documents modelId, version, from and to as required. The generic envelope
 // rejection said only that the request format was invalid, so a caller could not tell what to add.
 for(const [url,missing] of [
  ['/api/data/semantic/paths?modelId=m&version=1',['from','to']],
  ['/api/data/semantic/paths?modelId=m&version=1&from=a',['to']],
  ['/api/data/semantic/paths?from=a&to=b',['modelId','version']],
 ] as [string,string[]][]){
  assert.throws(()=>api.semanticRequest({url,headers:{}},'paths'),(error:any)=>{
   assert.equal(error.status,422);assert.equal(error.code,'INVALID_PATH_QUERY');
   for(const key of missing)assert.ok(error.message.includes(key),`${url} must name ${key}`);
   return true;
  });
 }
});
test('the semantic table route requires one type identity and a bounded row window',()=>{
 assert.equal(typeof api.semanticRequest,'function');
 const req=(url:string,headers={})=>({url,headers}),at='/api/data/semantic/table?';
 assert.deepEqual(api.semanticRequest(req(at+'modelId=m&version=1&typeId=t'),'table'),{modelId:'m',version:'1',typeId:'t',limit:1000,offset:0});
 assert.deepEqual(api.semanticRequest(req(at+'modelId=m&version=1&typeId=t&limit=10&offset=5&dataRevision=3'),'table'),{modelId:'m',version:'1',typeId:'t',limit:10,offset:5,dataRevision:'3'});
 for(const query of [
  'modelId=m&version=1',                                   // the type is mandatory
  'modelId=m&version=1&typeId=t&limit=0',
  'modelId=m&version=1&typeId=t&limit=1001',
  'modelId=m&version=1&typeId=t&offset=-1',
  'modelId=m&version=1&typeId=t&offset=1.5',
  'modelId=m&version=1&typeId=t&page=1',                   // a table is a bounded window, not a page
  'modelId=m&version=1&typeId=t&typeVersion=2',            // a type version is resolved by the host
  'modelId=m&version=1&typeId=t&search=x',
  'modelId=m&version=1&typeId=t&typeId=u',
  'modelId=m&version=1&typeId=t&dataRevision=01',
  'modelId=m&version=1&typeId=t&workspaceId=w',
 ])assert.throws(()=>api.semanticRequest(req(at+query),'table'),{status:422},query);
 assert.throws(()=>api.semanticRequest(req(at+'modelId=m&version=1&typeId=t',{'x-metaontoos-workspace':'w'}),'table'),{code:'CALLER_IDENTITY_FORBIDDEN'});
});
test('the semantic table route forwards the parsed window and keeps a bounded response a 413',async()=>{
 const {SemanticDataController}=api.semanticControllers({semanticTable:async(_identity:unknown,query:unknown)=>({query})});
 const controller=new SemanticDataController();
 assert.deepEqual(await controller.table({url:'/api/data/semantic/table?modelId=m&version=1&typeId=t&limit=5&offset=2',headers:{}}),{query:{modelId:'m',version:'1',typeId:'t',limit:5,offset:2}});
 // The route must not hide the projection budget: an oversized table stays the documented 413.
 const {DomainError}=await import('../src/ontology/domain.ts');
 const bounded=api.semanticControllers({semanticTable:async()=>{throw new DomainError('响应过大，请缩小读取范围。',413,'SEMANTIC_RESPONSE_TOO_LARGE');}});
 await assert.rejects(()=>new bounded.SemanticDataController().table({url:'/api/data/semantic/table?modelId=m&version=1&typeId=t',headers:{}}),(error:any)=>error.status===413&&error.code==='SEMANTIC_RESPONSE_TOO_LARGE');
});
test('absent object, relation and operation reads answer the documented 404 instead of a 200 null',async()=>{
 const service={object:async()=>null,relation:async()=>null,operation:async()=>null} as any;
 const {SemanticDataController,OntologyKernelController}=api.semanticControllers(service);
 const semantic=new SemanticDataController(),kernel=new OntologyKernelController();
 const cases=[
  [()=>semantic.object({url:'/api/data/semantic/objects/missing?revision=1',headers:{}},'missing'),'对象不存在。'],
  [()=>semantic.relation({url:'/api/data/semantic/relations/missing',headers:{}},'missing'),'关系不存在。'],
  [()=>kernel.operation({url:'/api/ontology/kernel/operations/missing',headers:{}},'missing'),'操作记录不存在。'],
 ] as [()=>Promise<unknown>,string][];
 for(const [run,message] of cases){
  await assert.rejects(run,(error:any)=>error.status===404&&error.code==='NOT_FOUND'&&error.message===message);
 }
});
test('revision conflicts keep an actionable 409 explanation instead of a service-unavailable message',async()=>{
 const {KernelError}=await import('../src/ontology-kernel/contracts.ts');
 for(const [code,message] of [['REVISION_CONFLICT','模型修订已变化，请重新读取。'],['SEMANTIC_REVISION_CHANGED','模型修订已变化，请重新读取。'],['AUTHORIZATION_CHANGED','访问授权已变化，请重新加载。']]){
  const service={status:async()=>{throw new KernelError(code,'internal detail',3);}} as any;
  const {SemanticDataController}=api.semanticControllers(service);
  await assert.rejects(()=>new SemanticDataController().status({url:'/api/data/semantic/status',headers:{}}),(error:any)=>error.status===409&&error.code===code&&error.message===message,code);
 }
});
test('public command envelope disallows caller scope and applies public identity/digest bounds',()=>{
 assert.equal(typeof api.semanticCommand,'function');
 const command={operationId:'save',expectedRevision:0,kind:'saveModel',payload:{modelId:'m',version:'1',objectTypes:[],relationTypes:[]}};
 assert.deepEqual(api.semanticCommand(command),command);
 for(const extra of [{workspaceId:'another'},{principalId:'admin'},{role:'admin'}])assert.throws(()=>api.semanticCommand({...command,...extra}),{status:422});
 assert.throws(()=>api.semanticCommand({...command,kind:{toString:'saveModel'}}),{status:422});
 assert.throws(()=>api.semanticCommand({...command,payload:{...command.payload,modelId:'x'.repeat(129)}}),{status:422});
 const executable={...command,payload:{...command.payload,sections:{source:{working:{actions:[{id:'a',execution:{provider:'platform-property-update',version:1}}],identityRules:[{id:'i',runtime:{kind:'exact-tuple',version:1}}]}}}}};
 assert.deepEqual(api.semanticCommand(executable),executable);
 assert.throws(()=>api.semanticCommand({...executable,payload:{...executable.payload,sections:{source:{working:{actions:[{id:'a',execution:{provider:'platform-property-update',version:'../bad'}}]}}}}}),{status:422});
 assert.throws(()=>api.semanticCommand({operationId:'o',expectedRevision:0,kind:'putObject',payload:{objectId:'o',typeId:'t',model:{modelId:'m',version:'1',digest:'bad'},values:{}}}),{status:422});
 const activate={operationId:'act',expectedRevision:2,kind:'activateModel',payload:{modelId:'m',version:'1'}};
 assert.deepEqual(api.semanticCommand(activate),activate);
 for(const bad of [{...activate,payload:{modelId:'m'}},{...activate,payload:{modelId:'m',version:'1',extra:true}},{...activate,payload:{modelId:'../m',version:'1'}}])assert.throws(()=>api.semanticCommand(bad),{status:422});
 const release={operationId:'release',expectedRevision:2,kind:'publishObjectRelease',payload:{modelId:'m',objectId:'thing',version:'1.1',source:{modelId:'m',version:'2',revision:1},release:{objectId:'thing',version:'1.1',snapshot:{objectId:'',nested:{version:'not-an-id'}}}}};
 assert.deepEqual(api.semanticCommand(release),release);
 assert.throws(()=>api.semanticCommand({...release,payload:{...release.payload,objectId:''}}),{status:422});
 assert.throws(()=>api.semanticCommand({...release,payload:{...release.payload,source:{...release.payload.source,modelId:'../m'}}}),{status:422});
});
test('the active model route accepts one exact object type identity and keeps the legacy workspace read',async()=>{
 const calls:string[]=[];
 const {OntologyKernelController}=api.semanticControllers({activeModel:async(_identity:unknown,typeId?:string)=>{calls.push(typeId??'(workspace)');return typeId?{definition:{modelId:typeId,version:'1.1',objectTypes:[{id:typeId,properties:[]}],relationTypes:[]},revision:2,status:'published',digest:'a'.repeat(64)}:null;}});
 const controller=new OntologyKernelController();
 assert.deepEqual(api.semanticRequest({url:'/api/ontology/kernel/models/active?typeId=ot-mfg-0001',headers:{}},'active'),{typeId:'ot-mfg-0001'});
 assert.deepEqual(api.semanticRequest({url:'/api/ontology/kernel/models/active',headers:{}},'active'),{});
 const record=await controller.activeModel({url:'/api/ontology/kernel/models/active?typeId=ot-mfg-0001',headers:{}});
 assert.equal(record.definition.modelId,'ot-mfg-0001');assert.equal(record.status,'published');
 assert.equal(await controller.activeModel({url:'/api/ontology/kernel/models/active',headers:{}}),null);
 assert.deepEqual(calls,['ot-mfg-0001','(workspace)']);
  for(const url of ['/api/ontology/kernel/models/active?modelId=x','/api/ontology/kernel/models/active?typeId=..','/api/ontology/kernel/models/active?typeId=a&typeId=b'])assert.throws(()=>api.semanticRequest({url,headers:{}},'active'),{status:422},url);
});

test('the active overview route returns the whole library only with no query parameters',async()=>{
 const overview={engine:'neo4j',dataRevision:'17',authorizationRevision:'auth',models:[{model:{modelId:'m',version:'1.1',digest:'a'.repeat(64)},revision:2,definition:{modelId:'m',version:'1.1',objectTypes:[{id:'m',properties:[]}],relationTypes:[]}}]};
 let calls=0;
 const {OntologyKernelController}=api.semanticControllers({activeModelOverview:async()=>{calls++;return overview;}});
 const controller=new OntologyKernelController();
 assert.deepEqual(await controller.activeModelOverview({url:'/api/ontology/kernel/models/active-overview',headers:{}}),overview);
 assert.equal(calls,1);
  for(const url of ['/api/ontology/kernel/models/active-overview?typeId=m','/api/ontology/kernel/models/active-overview?page=1'])assert.throws(()=>controller.activeModelOverview({url,headers:{}}),{status:422},url);
});

test('the model directory parses an optional exact modelId filter and rejects malformed ones',()=>{
 assert.deepEqual(api.semanticRequest({url:'/api/ontology/kernel/models?modelId=ot-mfg-0001&page=2&pageSize=20',headers:{}},'models'),{modelId:'ot-mfg-0001',page:2,pageSize:20});
 assert.deepEqual(api.semanticRequest({url:'/api/ontology/kernel/models?page=1',headers:{}},'models'),{page:1,pageSize:20});
 for(const url of ['/api/ontology/kernel/models?modelId=..','/api/ontology/kernel/models?modelId=','/api/ontology/kernel/models?modelId=a&modelId=b'])assert.throws(()=>api.semanticRequest({url,headers:{}},'models'),{status:422},url);
});
