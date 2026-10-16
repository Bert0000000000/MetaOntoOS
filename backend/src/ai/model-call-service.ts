import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import type {ModelCall,ModelInferenceInput} from '../../../frontend/packages/workbench/src/contracts/model-calls.ts';
import {ModelCallRepository} from './model-call-repository.ts';
import {parseCallInput,activeCall} from './model-call-domain.ts';
import {invokeModel,prepareModelDestination,ProviderFailure,type ModelAttemptMetadata} from './model-transport.ts';
import type {ModelNetworkPolicy} from './model-network.ts';
import {DomainError} from '../ontology/domain.ts';
type Run={abort:AbortController;promise:Promise<void>};
export class ModelCallRuntime{
 readonly id=randomUUID();readonly runs=new Map<string,Run>();
 async close(){for(const run of this.runs.values())run.abort.abort();await Promise.allSettled([...this.runs.values()].map(r=>r.promise));}
}
export class ModelCallService{
 constructor(private repo:ModelCallRepository,private runtime:ModelCallRuntime,private policy?:ModelNetworkPolicy,private currentAdmission:()=>Promise<void>=async()=>{}){}
 async start(id:string,kind:'check'|'inference',raw:unknown):Promise<ModelCall>{
  await this.currentAdmission();const input=parseCallInput(raw,kind),created=await this.repo.createCall(id,kind,input,this.runtime.id);
  if(created.created){const abort=new AbortController();const promise=this.execute(created.record,created.operation!,abort).catch(async error=>{await this.repo.finish(created.record.id,this.runtime.id,'unknown','PERSISTENCE_OR_WORKER_UNKNOWN',error instanceof ProviderFailure?error:undefined).catch(()=>{});}).finally(()=>this.runtime.runs.delete(created.record.id));this.runtime.runs.set(created.record.id,{abort,promise});}
  return created.record;
 }
 get(id:string){return this.repo.getCall(id);}
 list(id:string,query:unknown){return this.repo.listCalls(id,query);}
 async cancel(id:string,raw:unknown){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length)throw new DomainError('取消请求不能携带覆盖字段。');
  const record=await this.repo.cancel(id);if(!activeCall(record.status))return record;
  this.runtime.runs.get(record.id)?.abort.abort();const deadline=Date.now()+2000;
  // Same-instance and remote-instance callers use the same durable owner acknowledgement.
  // No HTTP/network response is awaited under Shared or call-row locks.
  while(Date.now()<deadline){const progress=await this.repo.cancellationState(record.id);if(!progress||!activeCall(progress.status))return this.repo.getCall(record.id);if(Date.parse(progress.leaseUntil)<=Date.now())break;await delay(25);}
  return this.repo.expireCancellation(record.id);
 }
 private async execute(call:ModelCall,input:ModelInferenceInput,abort:AbortController){
  const stopped=new AbortController(),watch=(async()=>{try{while(!stopped.signal.aborted){await delay(100,undefined,{signal:stopped.signal});const state=await this.repo.cancellationState(call.id,this.runtime.id);if(state?.requested){abort.abort();return;}}}catch{if(!stopped.signal.aborted)abort.abort();}})();
  let observed:ModelAttemptMetadata|undefined;const capture=(metadata:ModelAttemptMetadata|undefined)=>{observed=metadata?{requestId:metadata.requestId,usage:metadata.usage}:undefined;};
  try{await this.executeAttempts(call,input,abort.signal,capture);await this.repo.acknowledgeCancellation(call.id,this.runtime.id);}
  catch{throw new ProviderFailure('PERSISTENCE_OR_WORKER_UNKNOWN',false,true,observed);}
  finally{stopped.abort();await watch;}
 }
 private async executeAttempts(call:ModelCall,input:ModelInferenceInput,signal:AbortSignal,capture:(metadata:ModelAttemptMetadata|undefined)=>void){
  let useBackup=false,retry=0;
  while(!signal.aborted){
   capture(undefined);
   try{
    await this.currentAdmission();const target=await this.repo.target(call.id,this.runtime.id,useBackup,input);if(!target)return;
    // Resolve approved origin and pin address before reading the credential or committing the final send authorization.
    const deadline=Date.now()+target.config.timeoutMs!,destination=await prepareModelDestination(target.config,this.policy,signal);
    await this.currentAdmission();const attempt=await this.repo.beginAttempt(call.id,this.runtime.id,target,input);if(!attempt)return;
    const result=await invokeModel(target.config,input.context,attempt.key,this.policy,signal,destination,deadline,metadata=>{capture(metadata);return this.repo.observeRequestId(call.id,this.runtime.id,attempt.number,metadata.requestId!);});capture(result);
    await this.repo.finish(call.id,this.runtime.id,'succeeded',null,result);return;
   }catch(error){
    const provider=error instanceof ProviderFailure?error:null,code=provider?.code??(error instanceof DomainError?error.code:'MODEL_EXECUTION_UNKNOWN');
    if(provider)capture(provider);
    // Only explicit rejection (429/503) permits retry or fallback. Timeout/connection ambiguity never replays.
    const targetPolicy=useBackup?call.attempts.at(-1)?.snapshot.config:null;
    const current=await this.repo.getCall(call.id).catch(()=>null);
    if(current&&!activeCall(current.status))return;
    const last=current?.attempts.at(-1),retries=useBackup?(last?.snapshot.config.retries??targetPolicy?.retries??0):call.snapshot.config.retries!;
    const canRetry=Boolean(provider?.retryable)&&retry<retries;
    const canBackup=Boolean(provider?.retryable)&&!canRetry&&!useBackup&&call.snapshot.config.allowBackup;
    if(canRetry||canBackup){await this.repo.finish(call.id,this.runtime.id,'failed',code,provider??undefined,false);if(canBackup){useBackup=true;retry=0;}else retry++;try{await delay(250,undefined,{signal});}catch{break;}continue;}
    await this.repo.finish(call.id,this.runtime.id,signal.aborted?'unknown':provider?.unknown||!provider&&!(error instanceof DomainError)?'unknown':'failed',signal.aborted&&code==='MODEL_CANCELLED'?'WORKER_INTERRUPTED_UNKNOWN':code,provider??undefined);return;
   }
  }
  await this.repo.finish(call.id,this.runtime.id,'unknown','WORKER_INTERRUPTED_UNKNOWN');
 }
}
