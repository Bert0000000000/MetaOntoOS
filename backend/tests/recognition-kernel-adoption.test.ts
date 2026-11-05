import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RecognitionKernelAdoption} from '../src/recognition/kernel-adoption.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {DomainError} from '../src/ontology/domain.ts';
import {KernelError,type Command} from '../src/ontology-kernel/contracts.ts';

/**
 * Phase 3 Task 14 unit coverage for the production adoption executor. It proves the split:
 * kernel authority decides MODEL_NOT_ACTIVE / REVISION_CONFLICT (read-only), the recognition side
 * writes through the internal outbox channel, and nothing writes the graph or publishes.
 */
const kernelConfig:any={databaseUrl:'postgresql://user:pass@127.0.0.1:56422/unused',apiToken:'token',port:1,workspaceId:'ws',operatorId:'op',ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:1',username:'u',password:'p',namespace:'ns'}};
const payload={modelId:'ws',taskId:'task-1',expectedModelRevision:22,candidates:[{candidateId:'c1',decision:'adopt' as const}]};
const active={modelId:'ws',version:'22',digest:'a'.repeat(64)};
const published={revision:22,status:'published'};
function fixture(state:{active?:any;record?:any;failure?:Error;flushFailure?:boolean}={active,record:published}){
  const writes:boolean[]=[],closed:boolean[]=[],flushes:number[]=[];
  const store={transaction:async(_workspace:string,write:boolean,run:(tx:any)=>Promise<any>)=>{writes.push(write);return run({getActiveModel:async()=>state.active??null,getModel:async()=>state.record??null});}};
  const recognition={calls:[] as any[],adoptForKernel:async(operationId:string,value:any)=>{recognition.calls.push([operationId,value]);if(state.failure)throw state.failure;return {taskId:'task-1',revision:7,adopted:[]};}};
  const ontology={close:async()=>{closed.push(true);},flushModelSync:async()=>{flushes.push(1);return state.flushFailure?{applied:0,superseded:0,failed:1}:{applied:1,superseded:0,failed:0};}};
  const executor=new RecognitionKernelAdoption(kernelConfig,{ontology:ontology as never,recognition:recognition as never,store});
  return {executor,recognition,writes,closed,flushes};
}

test('a valid adoption enqueues one outbox intent and reports the task receipt without graph writes',async()=>{
  const f=fixture(),result=await f.executor.adopt({workspaceId:'ws',principalId:'alice',operationId:'adopt-op',payload});
  assert.deepEqual(result,{receipt:{kind:'adoptRecognitionCandidates',entityId:'task-1',revision:7}});
  assert.deepEqual(f.recognition.calls,[['adopt-op',payload]]);
  assert.ok(f.writes.every(write=>write===false),'the executor only reads the graph');
  assert.deepEqual(f.flushes,[1],'the outbox intent is flushed before the command reports success');
  await f.executor.close();assert.deepEqual(f.closed,[true]);
});

test('a failed kernel mirror flush is reported as SEMANTIC_UNAVAILABLE instead of claiming a draft',async()=>{
  const f=fixture({active,record:published,flushFailure:true});
  await assert.rejects(f.executor.adopt({workspaceId:'ws',principalId:'alice',operationId:'adopt-op',payload}),{code:'SEMANTIC_UNAVAILABLE'});
  assert.deepEqual(f.recognition.calls,[['adopt-op',payload]],'the adoption intent was written before the failed mirror step');
  assert.deepEqual(f.flushes,[1]);
});

test('no active published model is MODEL_NOT_ACTIVE and never reaches recognition writes',async()=>{
  for(const state of [{active:undefined,record:published},{active,record:{revision:22,status:'draft'}},{active:{modelId:'other',version:'1',digest:active.digest},record:published}]){
    const f=fixture(state);
    await assert.rejects(f.executor.adopt({workspaceId:'ws',principalId:'alice',operationId:'op',payload}),{code:'MODEL_NOT_ACTIVE'});
    assert.equal(f.recognition.calls.length,0);
  }
});

test('a stale expectedModelRevision is REVISION_CONFLICT with the actual active revision',async()=>{
  const f=fixture({active,record:{revision:23,status:'published'}});
  await assert.rejects(f.executor.adopt({workspaceId:'ws',principalId:'alice',operationId:'op',payload}),error=>{
    assert.equal((error as KernelError).code,'REVISION_CONFLICT');assert.equal((error as KernelError).actualRevision,23);return true;
  });
  assert.equal(f.recognition.calls.length,0);
});

test('adoption failures are translated to stable command codes and other workspaces are refused',async()=>{
  const missing=fixture({active,record:published,failure:new DomainError('候选不存在。',404,'CANDIDATE_NOT_FOUND')});
  await assert.rejects(missing.executor.adopt({workspaceId:'ws',principalId:'alice',operationId:'op',payload}),{code:'CANDIDATE_NOT_FOUND'});
  const invalid=fixture({active,record:published,failure:new DomainError('内核采纳命令暂只支持创建模式。',422,'INVALID_CANDIDATE')});
  await assert.rejects(invalid.executor.adopt({workspaceId:'ws',principalId:'alice',operationId:'op',payload}),{code:'INVALID_CANDIDATE'});
  const foreign=fixture();
  await assert.rejects(foreign.executor.adopt({workspaceId:'other',principalId:'alice',operationId:'op',payload}),{code:'MODEL_NOT_ACTIVE'});
  assert.equal(foreign.recognition.calls.length,0);
  const unconfigured=fixture();
  const executor=new RecognitionKernelAdoption({...kernelConfig,ontologyKernel:undefined},{ontology:{close:async()=>{}} as never,recognition:unconfigured.recognition as never});
  await assert.rejects(executor.adopt({workspaceId:'ws',principalId:'alice',operationId:'op',payload}),{code:'MODEL_NOT_ACTIVE'});
});

test('the kernel command returns a committed receipt and asks only for model:write',async()=>{
  const f=fixture(),actions:string[]=[],service=new OntologyKernelService({} as never,async request=>{actions.push(request.action);return {revision:'7'};},f.executor);
  const command:Command={workspaceId:'ws',operationId:'adopt-op',expectedRevision:22,kind:'adoptRecognitionCandidates',payload};
  const result=await service.execute({principalId:'alice'},command);
  assert.deepEqual(result,{state:'committed',operationId:'adopt-op',receipt:{kind:'adoptRecognitionCandidates',entityId:'task-1',revision:7}});
  assert.deepEqual([...new Set(actions)],['model:write']);
  assert.equal(f.recognition.calls.length,1);
  // Replay forwards the same operationId; the recognition side owns the persistent dedupe.
  assert.deepEqual(await service.execute({principalId:'alice'},command),result);
  assert.deepEqual(f.recognition.calls.map(call=>call[0]),['adopt-op','adopt-op']);
});
