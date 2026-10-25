import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DataMappingService,preserveMappingOutcome} from '../src/data-mapping/service.ts';
import {mappingBody,mappingPage} from '../src/data-mapping/controller.ts';
import {SourceImportService} from '../src/ontology-kernel/source-import.ts';
import {KernelError} from '../src/ontology-kernel/contracts.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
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
  let reads=0,updates=0;const transaction={execute:async()=>{reads++;return reads%3===1?[{source_id:id}]:reads%3===2?[{id,payload:{}}]:[{id:'d',source_id:id,payload:{}}];}};
  const lease={transaction,workspaceId:'w',principalId:'a',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
  const authority={withLease:async(_identity:any,fn:any)=>{const result=await fn(lease);if(failure==='cleanup')throw new Error('cleanup');return result;},close:async()=>{}};
  const repository={get:async()=>run,update:async()=>{updates++;if(failure==='update')throw new Error('update');return run;}};
  const store={initialize:async()=>{},transaction:async(_w:any,_write:any,fn:any)=>{if(mode==='unknown')throw new Error('uncertain barrier');return fn({getOperation:async()=>({principalId:'a',digest:canonicalDigest({id,actorId:'a',input}),result:committed})});}};
  const service=new DataMappingService({ontologyKernel:{}} as any,authority as any,repository as any,()=>store);
  const result=mode==='committed'?await service.apply(undefined,id,0):await service.reconcile(undefined,id,0);
  assert.equal(result.state,mode);assert.equal(result.operationId,'mapping-'+id);assert.equal(updates,1);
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
