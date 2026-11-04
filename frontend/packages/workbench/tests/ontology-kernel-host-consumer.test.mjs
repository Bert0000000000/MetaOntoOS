import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHttpOntologyKernelService} from '../src/services/http-ontology-kernel-service.ts';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {createSemanticApiHandler} from '../../../../integrations/dsh-workbench/src/semantic-api-host.mjs';

async function listen(t,handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});return `http://127.0.0.1:${server.address().port}`;}

test('production model client uses the actual account host for draft save/check/publish, pinned history and same-operation reconciliation',async t=>{
 const definition={modelId:'供应模型',version:'v 1',objectTypes:[{id:'产品',properties:[{id:'名称',kind:'string',required:true}]},{id:'物料',properties:[]}],relationTypes:[{id:'组成',roles:[{id:'from',objectTypeIds:['产品'],min:1,max:1},{id:'to',objectTypeIds:['物料'],min:0,max:1}],properties:[{id:'单台用量',kind:'number',required:true,name:'用量'}]}]},digest=await canonicalModelDigest(definition);
 const seen=[],history=new Map(),operations=new Map();let current=null,loseReceipt=false;
 const upstream=await listen(t,async(req,res)=>{
  let body='';for await(const part of req)body+=part;seen.push({url:req.url,headers:req.headers,body});
  const url=new URL(req.url,'http://fixture');let value;
  if(url.pathname.endsWith('/commands')){
   const c=JSON.parse(body);assert.deepEqual(Object.keys(c).sort(),['expectedRevision','kind','operationId','payload']);assert.equal(c.expectedRevision,current?.revision??0);
   current={definition,digest,revision:c.expectedRevision+1,status:c.kind==='saveModel'?'draft':'published'};history.set(current.revision,current);
   value={state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:definition.modelId,revision:current.revision}};operations.set(c.operationId,{operationId:c.operationId,principalId:'account',digest:'a'.repeat(64),result:value});
   if(loseReceipt){res.destroy();return;}
  }else if(url.pathname.endsWith('/check'))value={model:{modelId:definition.modelId,version:definition.version,digest},revision:JSON.parse(body).expectedRevision,status:current.status,valid:true,issues:[]};
  else if(url.pathname.endsWith('/models'))value={engine:'neo4j',dataRevision:String(current?.revision??0),authorizationRevision:'auth',items:current?[{modelId:definition.modelId,version:definition.version,digest,revision:current.revision,status:current.status,active:current.status==='published'}]:[],pagination:{page:1,pageSize:20,total:current?1:0,totalPages:1}};
  else if(url.pathname.includes('/operations/'))value=operations.get(decodeURIComponent(url.pathname.split('/').at(-1)))??null;
  else value=url.searchParams.has('revision')?history.get(Number(url.searchParams.get('revision')))??null:current;
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(value));
 });
 let origin;origin=await listen(t,createSemanticApiHandler({config:{origin:upstream,token:'synthetic-host-token',authMode:'account'},authorize:()=>undefined,origin:()=>origin}));
 const service=createHttpOntologyKernelService({fetch:(path,options)=>fetch(origin+path,{...options,headers:{...options.headers,Origin:origin,Cookie:'dsh=private; metaontoos_session=current'}})});
 assert.equal((await service.models({})).pagination.total,0);
 const save={kind:'saveModel',operationId:'save-one',expectedRevision:0,payload:definition};assert.equal((await service.command(save)).operationId,save.operationId);assert.equal((await service.model(definition.modelId,definition.version,1)).digest,digest);assert.equal((await service.checkModel(definition.modelId,definition.version,1)).valid,true);
 loseReceipt=true;const publish={kind:'publishModel',operationId:'publish-one',expectedRevision:1,payload:{modelId:definition.modelId,version:definition.version}};assert.equal((await service.command(publish)).state,'unknown');assert.equal((await service.operation(publish.operationId)).result.receipt.revision,2);
 assert.equal((await service.model(definition.modelId,definition.version,2)).status,'published');assert.equal((await service.model(definition.modelId,definition.version,1)).status,'draft');assert.equal((await service.models({})).items[0].active,true);
 assert.equal(seen.filter(r=>r.url.endsWith('/commands')).length,2);assert.ok(seen.every(r=>r.headers.authorization==='Bearer synthetic-host-token'&&r.headers.cookie==='metaontoos_session=current'&&r.headers['x-workspace-id']===undefined));assert.ok(seen.some(r=>r.url.endsWith('/versions/v%201?revision=1')));
});
