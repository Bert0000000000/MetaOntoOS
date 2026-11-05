import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import {KernelError,type Command,type RecognitionAdoptionExecutor} from '../src/ontology-kernel/contracts.ts';
import {semanticCommand} from '../src/ontology-kernel/controller.ts';
import {commandResult,prepareModelCommand} from '../../frontend/packages/workbench/src/services/model-contract-validation.ts';
import type {ModelCommandResult} from '../../frontend/packages/workbench/src/contracts/ontology-kernel.ts';

/**
 * Phase 3 Task 11: `adoptRecognitionCandidates` is a model-change command (model:write) that only
 * enqueues an internal outbox intent through an injected executor; it never publishes and has no
 * legacy PostgreSQL fallback. The executor owns the cross-store operationId deduplication.
 */
const actor={principalId:'alice'};
const payload={modelId:'m',taskId:'task-1',expectedModelRevision:3,candidates:[{candidateId:'c1',decision:'adopt' as const,mode:'create' as const},{candidateId:'c2',decision:'skip' as const}]};
const adoption=(operationId='adopt-1',override:any=payload):Command=>({workspaceId:'w',operationId,expectedRevision:3,kind:'adoptRecognitionCandidates',payload:override} as Command);
const requests:any[]=[];
const allow=async(request:any)=>{requests.push(request);return {revision:'7'};};
const executor=():RecognitionAdoptionExecutor&{calls:any[];receipts:Map<string,{receipt:{kind:'adoptRecognitionCandidates';entityId:string;revision:number}}>}=>{
 const calls:any[]=[],receipts=new Map();
 return {calls,receipts,adopt:async input=>{calls.push(input);const prior=receipts.get(input.operationId);if(prior)return prior;
  const result={receipt:{kind:'adoptRecognitionCandidates' as const,entityId:input.payload.taskId,revision:10}};receipts.set(input.operationId,result);return result;}};
};

test('adoption requires a configured executor and rejects without any legacy fallback',async()=>{
 const service=new OntologyKernelService({} as never,allow);
 assert.deepEqual(await service.execute(actor,adoption()),{state:'rejected',operationId:'adopt-1',code:'RECOGNITION_ADOPTION_UNAVAILABLE'});
});

test('adoption validates the closed decision set before calling the executor',async()=>{
 const fake=executor(),service=new OntologyKernelService({} as never,allow,fake);
 const invalid=[
  {...payload,candidates:[]},
  {...payload,candidates:[{candidateId:'c1',decision:'adopt'},{candidateId:'c1',decision:'skip'}]},
  {...payload,candidates:[{candidateId:'c1',decision:'keep'}]},
  {...payload,candidates:[{candidateId:'c1',decision:'skip',mode:'create'}]},
  {...payload,candidates:[{candidateId:'c1',decision:'adopt',mode:'merge'}]},
  {...payload,candidates:[{candidateId:'c1',decision:'adopt'}],extra:true},
  {...payload,expectedModelRevision:-1},
  {...payload,modelId:'x'.repeat(201)},
  {...payload,candidates:Array.from({length:201},(_,i)=>({candidateId:`c${i}`,decision:'skip'}))},
 ];
 for(const bad of invalid)assert.equal((await service.execute(actor,adoption(`bad-${Math.random()}`,bad))).state,'rejected',JSON.stringify(bad).slice(0,80));
 assert.equal(fake.calls.length,0,'invalid payloads never reach the executor');
});

test('adoption is a model:write command that returns the executor receipt and never publishes',async()=>{
 const fake=executor(),service=new OntologyKernelService({} as never,allow,fake),requestsBefore=requests.length;
 const result=await service.execute(actor,adoption());
 assert.deepEqual(result,{state:'committed',operationId:'adopt-1',receipt:{kind:'adoptRecognitionCandidates',entityId:'task-1',revision:10}});
 assert.deepEqual(fake.calls[0],{workspaceId:'w',principalId:'alice',operationId:'adopt-1',payload});
 assert.ok(requests.slice(requestsBefore).every(request=>request.action==='model:write'),'adoption needs model:write only');
 assert.equal(requests.slice(requestsBefore).some(request=>request.action==='model:publish'),false,'adoption never asks for publish authority');
});

test('replaying the same operationId returns the same receipt without a second intent',async()=>{
 const fake=executor(),service=new OntologyKernelService({} as never,allow,fake);
 const first=await service.execute(actor,adoption()),second=await service.execute(actor,adoption());
 assert.deepEqual(second,first);assert.equal(fake.calls.length,2,'the service forwards the operationId so the executor can dedupe');
 assert.equal(fake.receipts.size,1);
});

test('adoption propagates authorization failures instead of writing',async()=>{
 const fake=executor(),service=new OntologyKernelService({} as never,async()=>{throw new KernelError('FORBIDDEN','denied');},fake);
 assert.deepEqual(await service.execute(actor,adoption()),{state:'rejected',operationId:'adopt-1',code:'FORBIDDEN'});
 assert.equal(fake.calls.length,0);
});

test('the public command envelope accepts the adoption kind and validates its payload keys',()=>{
 const command={operationId:'adopt-op',expectedRevision:3,kind:'adoptRecognitionCandidates',payload};
 assert.deepEqual(semanticCommand(command),command);
 for(const bad of [
  {...command,payload:{...payload,extra:true}},
  {...command,payload:{...payload,candidates:[]}},
  {...command,payload:{...payload,candidates:'candidates'}},
  {...command,payload:{...payload,candidateIds:['c1']}},
  {...command,workspaceId:'w'},
 ])assert.throws(()=>semanticCommand(bad),{status:422});
});

test('the frontend contract preflight and receipt validation cover adoption',async()=>{
 assert.deepEqual(prepareModelCommand({operationId:'adopt-op',expectedRevision:3,kind:'adoptRecognitionCandidates',payload}),
  {operationId:'adopt-op',expectedRevision:3,kind:'adoptRecognitionCandidates',payload});
 assert.equal((await import('../../frontend/packages/workbench/src/services/model-contract-validation.ts')).adoptionCommand(payload),true);
 for(const bad of [{...payload,candidates:[]},{...payload,taskId:''},{...payload,candidates:[{candidateId:'c1',decision:'adopt',mode:'merge'}]},{...payload,extra:1}])
  assert.equal((await import('../../frontend/packages/workbench/src/services/model-contract-validation.ts')).adoptionCommand(bad),false);
 const command={operationId:'adopt-op',expectedRevision:3,kind:'adoptRecognitionCandidates',payload} as const;
 const committed:ModelCommandResult={state:'committed',operationId:'adopt-op',receipt:{kind:'adoptRecognitionCandidates',entityId:'task-1',revision:10}};
 assert.equal(commandResult(committed,'adopt-op',command as never),true,'adoption receipts report the task and an internal revision');
 assert.equal(commandResult({...committed,receipt:{kind:'adoptRecognitionCandidates',entityId:'task-2',revision:10}} as ModelCommandResult,'adopt-op',command as never),false);
 assert.equal(commandResult({...committed,receipt:{kind:'adoptRecognitionCandidates',entityId:'task-1',revision:0}} as ModelCommandResult,'adopt-op',command as never),false);
});

test('the platform kernel service maps adoption to model:write and injects the executor',async()=>{
 const seen:any[]=[],lease={workspaceId:'w',principalId:'alice',authorizationRevision:'7',assertUnexpired:()=>{},authorizer:async(request:any)=>{seen.push(request);return {revision:'7'};}};
 const store:any={initialize:async()=>{},transaction:async()=>{throw new Error('adoption must not open a kernel transaction');}};
 const authority:any={withLease:async(_evidence:any,run:any)=>run(lease),close:async()=>{}};
 const fake=executor(),api=new PlatformKernelService({ontologyKernel:{provider:'neo4j'}} as never,authority,()=>store,()=>null as never,fake);
 const result=await api.command({id:'a',principalId:'alice',email:'a@example.test',label:'a',createdAt:new Date().toISOString(),expiresAt:new Date().toISOString(),sessionAgeMinutes:0,sessionId:'s'} as never,
  {operationId:'adopt-1',expectedRevision:3,kind:'adoptRecognitionCandidates',payload});
 assert.equal(result.state,'committed');
 assert.deepEqual(fake.calls[0].payload,payload);
 assert.ok(seen.every(request=>request.action==='model:write'));
});

