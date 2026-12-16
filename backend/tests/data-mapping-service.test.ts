import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DataMappingService,preserveMappingOutcome} from '../src/data-mapping/service.ts';
import {mappingBody,mappingPage} from '../src/data-mapping/controller.ts';
import {SourceImportService} from '../src/ontology-kernel/source-import.ts';
import {KernelError} from '../src/ontology-kernel/contracts.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {mappingObjectId} from '../src/data-mapping/validation.ts';
const id='12345678-1234-4234-8234-123456789012';
test('post-Graph PG update and cleanup failures preserve committed or unknown',async()=>{
 for(const outcome of [{state:'committed',operationId:'mapping-'+id,receipt:{kind:'materializeObjects',entityId:id,revision:1}},{state:'unknown',operationId:'mapping-'+id,reconciliationRequired:true}] as const){
  assert.deepEqual(await preserveMappingOutcome(async remember=>{remember(outcome);throw new Error('PG UPDATE inside callback');}),outcome);
  assert.deepEqual(await preserveMappingOutcome(async remember=>{await(async()=>{remember(outcome);return outcome;})();throw new Error('PG cleanup');}),outcome);
 }
 await assert.rejects(preserveMappingOutcome(async()=>{throw new Error('before graph');}),/before graph/);
});
test('mapping guards reject caller values/scope, duplicate pagination and invalid revisions',()=>{
 for(const key of ['rows','values','principal','workspaceId'])assert.throws(()=>mappingBody({revision:0,[key]:[]},'action'));
 for(const revision of [-1,0.5,'0',undefined])assert.throws(()=>mappingBody({revision},'action'));
 for(const query of ['page=1&page=2','unknown=1','pageSize=51','page=0'])assert.throws(()=>mappingPage({url:'/mapping/runs?'+query,headers:{}}));
 assert.throws(()=>mappingPage({url:'/mapping/runs',headers:{'x-metaontoos-principal':'evil'}}));assert.deepEqual(mappingBody({revision:0},'action'),{revision:0});
});
test('denied mapping lease cannot initialize Graph',async()=>{
 let initialized=0;const service=new DataMappingService({ontologyKernel:{}} as any,{withLease:async()=>{throw new KernelError('FORBIDDEN','deny');},close:async()=>{}} as any,undefined,()=>({initialize:async()=>{initialized++;}} as any));
 await assert.rejects(service.context(undefined),{code:'FORBIDDEN'});assert.equal(initialized,0);
});
test('generic marker read cannot bypass original mapping batch authorization',async()=>{
 const result={state:'committed',operationId:'mapping-'+id,receipt:{kind:'materializeObjects',entityId:id,revision:1}};
 const store={transaction:async(_w:any,_write:any,fn:any)=>fn({getOperation:async()=>({principalId:'a',result,digest:'d'})})};
 const service=new OntologyKernelService(store,async()=>({revision:'1'}));
 await assert.rejects(service.readOperation({principalId:'a'},{workspaceId:'w',operationId:'mapping-'+id}),{code:'MAPPING_RECONCILE_REQUIRED'});
});
test('replay requires original fields; uncertain serialization barrier stays unknown',async()=>{
 const batch={id,actorId:'a',graphRevision:'1',planDigest:'p',inputDigest:'i',model:{modelId:'m',version:'1',digest:'d'},expected:[{objectId:'o',revision:0,fields:['secret']}],objects:[],digest:'batch'};
 const lease={workspaceId:'w',principalId:'a',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async(r:any)=>{if(r.field==='secret')throw new KernelError('FORBIDDEN','deny');return {revision:'1'};}};
 const engine=new SourceImportService({transaction:async()=>{throw new Error('unavailable');}});
 assert.equal((await engine.apply(lease,batch)).state,'rejected');
 assert.deepEqual(await engine.reconcile({...lease,authorizer:async()=>({revision:'1'})},batch),{state:'unknown',operationId:'mapping-'+id,reconciliationRequired:true});
});
test('apply/reconcile service retains Graph result when repository update or outer lease commit throws',async()=>{
 const input={plan:{datasetId:'d',sourceRunId:id,model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',identityColumnId:'c',fields:[]},source:{sourceId:id,datasetRevision:0,sourceRevision:0,rowCount:1,inputDigest:'i'},graphRevision:'1',summary:{totalRows:1,validRows:1,issueCount:0,createCount:1,updateCount:0},issues:[],expected:[{objectId:'o',revision:0,fields:['name']}],comparison:null,planDigest:'p'};
 const run={id,actor_id:'a',fingerprint:'f',revision:0,status:'ready',input,outcome:null,created_at:new Date(),updated_at:new Date()};
 const {canonicalDigest}=await import('../src/ontology-kernel/validation.ts');
 const committed={state:'committed' as const,operationId:'mapping-'+id,receipt:{kind:'materializeObjects' as const,entityId:id,revision:1 as const}};
 for(const failure of ['update','cleanup'])for(const mode of ['committed','unknown']){
  let reads=0,updates=0;const transaction={execute:async()=>{reads++;if(reads===1)return[];const read=reads-1;return read%3===1?[{source_id:id}]:read%3===2?[{id,payload:{}}]:[{id:'d',source_id:id,payload:{}}];}};
  const lease={transaction,workspaceId:'w',principalId:'a',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
  const authority={withLease:async(_identity:any,fn:any)=>{const result=await fn(lease);if(failure==='cleanup')throw new Error('cleanup');return result;},close:async()=>{}};
  const repository={get:async()=>run,update:async()=>{updates++;if(failure==='update')throw new Error('update');return run;}};
  const store={initialize:async()=>{},transaction:async(_w:any,_write:any,fn:any)=>{if(mode==='unknown')throw new Error('uncertain barrier');return fn({getOperation:async()=>({principalId:'a',digest:canonicalDigest({id,actorId:'a',input}),result:committed})});}};
  const service=new DataMappingService({ontologyKernel:{}} as any,authority as any,repository as any,()=>store);
  const result=mode==='committed'?await service.apply(undefined,id,0):await service.reconcile(undefined,id,0);
  assert.equal(result.state,mode);assert.equal(result.operationId,'mapping-'+id);assert.equal(updates,1);
 }
});
test('relation property columns convert per row; a failed value blocks its row without dropping other rows',async()=>{
 const datasetId='a'.repeat(64),sourceId=id,runId=id,targetType='material';
 const plan={datasetId,sourceRunId:runId,model:{modelId:'m',version:'1',digest:'b'.repeat(64)},typeId:'product',identityColumnId:'key',fields:[{propertyId:'name',columnId:'name',conversion:'string' as const}],relations:[{relationId:'bom',foreignKeyColumnId:'material',targetTypeId:targetType,targetIdentityColumnId:'materialKey',values:[{propertyId:'quantity',columnId:'quantity',conversion:'number' as const}]}]};
 const definition={objectTypes:[{id:'product',properties:[{id:'name',kind:'string',required:true}]}],relationTypes:[{id:'bom',roles:[{id:'from',objectTypeIds:['product'],min:1,max:1},{id:'to',objectTypeIds:[targetType],min:1,max:1}],properties:[{id:'quantity',kind:'number',required:true}]}]};
 const columns=[{id:'key',name:'编号'},{id:'name',name:'名称'},{id:'material',name:'物料'},{id:'materialKey',name:'物料编号'},{id:'quantity',name:'用量'}];
 for(const [column,bad,code] of [['quantity','bad','RELATION_VALUE_INVALID'],['quantity','','RELATION_REQUIRED_VALUE'],['missing','2.5','UNKNOWN_COLUMN']] as const){
  const casePlan=column==='quantity'?plan:{...plan,relations:[{...plan.relations[0],values:[{propertyId:'quantity',columnId:'missing',conversion:'number' as const}]}]};
  let inserted:any,step=0;
  const responses=[[],[],[{source_id:sourceId}],[{id:sourceId,payload:{status:'active'},revision:1}],[{id:datasetId,source_id:sourceId,payload:{mode:'copy',status:'active'},revision:1,current_run_id:runId}],[{dataset_id:datasetId,kind:'sync',status:'succeeded',complete:true,row_count:2,checkpoint:{columns},snapshot:{columns:[]}}],[{row:1,values:['P1','产品一','M1','M1','2.5']},{row:2,values:['P2','产品二','M2','M2',bad]}]];
  const lease={transaction:{execute:async()=>responses[step++]},workspaceId:'w',principalId:'a',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
  const targetIds=new Set([mappingObjectId(datasetId,targetType,'M1'),mappingObjectId(datasetId,targetType,'M2')]);
  const targets=[...targetIds].map(objectId=>({objectId,typeId:targetType,model:casePlan.model,revision:1,values:{}}));
  const store={initialize:async()=>{},transaction:async(_w:any,_write:any,fn:any)=>fn({getDataRevision:async()=>'1',getModel:async()=>({status:'published',digest:casePlan.model.digest,definition}),getActiveModel:async()=>casePlan.model,getObjects:async(ids:string[])=>targets.filter(target=>ids.includes(target.objectId))})};
  const repository={find:async()=>null,insert:async(_l:any,requestId:string,_f:string,data:any)=>{inserted=data;return{id:requestId,actor_id:'a',revision:0,status:'ready',input:data,outcome:null,created_at:new Date(),updated_at:new Date()}}};
  const service=new DataMappingService({ontologyKernel:{}} as any,{withLease:async(_i:any,fn:any)=>fn(lease),close:async()=>{}} as any,repository as any,()=>store as any);
  if(code==='UNKNOWN_COLUMN'){await assert.rejects(service.check(undefined,{requestId:id,plan:casePlan}),(error:any)=>error.code==='UNKNOWN_COLUMN');assert.equal(inserted,undefined,'an unknown value column cannot create a run');continue;}
  await service.check(undefined,{requestId:id,plan:casePlan});
  assert.deepEqual(inserted.relations.map((relation:any)=>relation.values),[{quantity:2.5}],'only the convertible row produces an edge');
  assert.deepEqual(inserted.issues.map((issue:any)=>[issue.row,issue.code]),[[2,code]]);
  assert.deepEqual(inserted.summary,{totalRows:2,validRows:1,issueCount:1,createCount:1,updateCount:0},'the failed row is counted once, not silently dropped');
 }
});
test('mapping HTTP routes require account mode and trusted host, reject identity headers and oversized bodies',async()=>{
 const {createApp}=await import('../src/app.ts');const config={databaseUrl:'postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/postgres',apiToken:'fixture'.repeat(8),port:56657,workspaceId:'unit-mapping',operatorId:'owner',webOrigin:'http://127.0.0.1:56656'};
 const app=await createApp(config);try{const server=app.getHttpAdapter().getInstance();
  for(const url of ['/api/data/semantic/mapping/context','/api/data/semantic/mapping/runs','/api/data/semantic/mapping/runs/'+id]){
   assert.equal((await server.inject({method:'GET',url})).statusCode,401);
   assert.equal((await server.inject({method:'GET',url,headers:{authorization:'Bearer '+config.apiToken}})).json().code,'IDENTITY_UNAVAILABLE');
   assert.equal((await server.inject({method:'GET',url,headers:{authorization:'Bearer '+config.apiToken,'x-metaontoos-workspace':'foreign'}})).json().code,'CALLER_IDENTITY_FORBIDDEN');
  }
  assert.equal((await server.inject({method:'POST',url:'/api/data/semantic/mapping/checks',headers:{authorization:'Bearer '+config.apiToken,'content-type':'application/json'},payload:JSON.stringify({data:'x'.repeat(65537)})})).statusCode,413);
 }finally{await app.close();}
});
test('real Fastify mapping pagination retains inherited headers and rejects forged scope',async()=>{
 const {default:fastify}=await import('fastify');const app=fastify();let inherited=false;
 app.get('/probe',(request,reply)=>{inherited=!Object.hasOwn(request,'headers')&&!!request.headers;try{return mappingPage(request as any);}catch(error){const e=error as {status?:number;message:string};return reply.code(e.status??500).send({error:e.message});}});
 try{const valid=await app.inject('/probe?page=2&pageSize=10');assert.equal(inherited,true);assert.equal(valid.statusCode,200);assert.deepEqual(valid.json(),{page:2,pageSize:10});
  for(const url of ['/probe?page=1&page=2','/probe?extra=x'])assert.equal((await app.inject(url)).statusCode,422);
  assert.equal((await app.inject({url:'/probe',headers:{'x-metaontoos-principal':'evil'}})).statusCode,422);
 }finally{await app.close();}
});
test('governance recheck qualifies same type by modelId while allowing versions of the same model',async()=>{
 const datasetId='a'.repeat(64),plan={datasetId,sourceRunId:id,model:{modelId:'target',version:'2',digest:'b'.repeat(64)},typeId:'thing',identityColumnId:'column-1',fields:[]};
 const attempt=async(previousModelId:string)=>{
  let statement=0;const responses=[[],[],[{source_id:id}],[{id,payload:{status:'active'},revision:0}],[{id:datasetId,source_id:id,payload:{mode:'copy',status:'active'},revision:0,current_run_id:id}],[{dataset_id:datasetId,kind:'sync',status:'succeeded',complete:true,row_count:1,checkpoint:{columns:[{id:'column-1',name:'Key'}]},snapshot:{columns:[]}}],[{row:1,values:['A']}]];
  const lease={transaction:{execute:async()=>responses[statement++]},workspaceId:'w',principalId:'a',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
  const repository={find:async()=>null,get:async()=>({id,input:{plan:{...plan,model:{...plan.model,modelId:previousModelId,version:'1'}},issues:[]}}),insert:async(_l:any,runId:string,_f:string,input:any)=>({id:runId,actor_id:'a',revision:0,status:'ready',input,outcome:null,created_at:new Date(),updated_at:new Date()})};
  const store={initialize:async()=>{},transaction:async(_w:any,_write:any,fn:any)=>fn({getDataRevision:async()=>'1',getModel:async()=>({status:'published',digest:plan.model.digest,definition:{objectTypes:[{id:'thing',properties:[]}]}}),getActiveModel:async()=>plan.model,getObjects:async()=>[]})};
  const service=new DataMappingService({ontologyKernel:{}} as any,{withLease:async(_i:any,fn:any)=>fn(lease),close:async()=>{}} as any,repository as any,()=>store);
  return service.check(undefined,{requestId:id,plan,previousRunId:id});
 };
 await assert.rejects(attempt('unrelated'),{code:'PREVIOUS_RUN_MISMATCH'});
  const same=await attempt('target');assert.equal(same.status,'ready');assert.equal(same.plan.model.version,'2');assert.deepEqual(same.comparison,{previousRunId:id,resolved:0,remaining:0,unmatched:0});
});

const sqlText=(query:any):string=>(query?.queryChunks??[]).map((chunk:any)=>typeof chunk==='string'?chunk:Array.isArray(chunk?.value)?chunk.value.join(''):'').join('');
const eventLease=(workspaceId:string,events:string[],extraExecute:(text:string)=>unknown[]|undefined=()=>undefined)=>{
  const transaction={execute:async(query:any)=>{
    const text=sqlText(query);
    if(text.includes('pg_advisory_xact_lock_shared')&&text.includes('application-assets-v1')){events.push('shared-publication-lock');return[];}
    const answer=extraExecute(text);
    if(answer!==undefined)return answer;
    events.push('unexpected-query');
    return[];
  }};
  return {transaction,workspaceId,principalId:'a',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
};
test('a mapping check takes the shared publication lock before locking the run or reading its snapshot',async()=>{
  const events:string[]=[];
  const lease=eventLease('workspace-a',events,text=>{
    if(text.includes(':mapping:')){events.push('run-lock');return[];}
    return undefined;
  });
  const repository={find:async()=>{events.push('repository.find');throw new Error('stop-after-lock');}};
  const service=new DataMappingService({ontologyKernel:{}} as any,{withLease:async(_identity:any,run:any)=>run(lease),close:async()=>{}} as any,repository as any,()=>({initialize:async()=>{}} as any));
  const plan={datasetId:'a'.repeat(64),sourceRunId:id,model:{modelId:'orders-model',version:'1.0',digest:'b'.repeat(64)},typeId:'orders',identityColumnId:'column-1',fields:[]};
  await assert.rejects(service.check(undefined,{requestId:id,plan}),/stop-after-lock/);
  assert.deepEqual(events,['shared-publication-lock','run-lock','repository.find']);
});
test('applying or reconciling a mapping run takes the shared publication lock before reading the run hint',async()=>{
  for(const action of ['apply','reconcile'] as const){
    const events:string[]=[];
    const lease=eventLease('workspace-a',events);
    const repository={get:async()=>{events.push('repository.get');throw new Error('stop-after-lock');}};
    const service=new DataMappingService({ontologyKernel:{}} as any,{withLease:async(_identity:any,run:any)=>run(lease),close:async()=>{}} as any,repository as any,()=>({initialize:async()=>{}} as any));
    await assert.rejects(service[action](undefined,id,0),/stop-after-lock/);
    assert.deepEqual(events,['shared-publication-lock','repository.get'],action);
  }
});
