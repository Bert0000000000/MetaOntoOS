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
