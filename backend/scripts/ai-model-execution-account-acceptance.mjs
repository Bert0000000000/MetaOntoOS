import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

/** Real generated GoTrue accounts, owned HTTP fixture, no external provider spend. */
export async function verifyAiModelExecutionAccounts({page,readerPage,check,apiCall,admin,workspaceId,fixture,secrets,report}){
 const prefix='/metaontoos-platform/ai-api',credential='session-check-'+randomUUID(),secret='fixture-only-'+randomUUID();secrets.push(secret);
 const actor=(await apiCall('/metaontoos-platform/auth/session')).body.user.principalId;let model,logoutCall;
 async function control(payload={}){const response=await fetch(fixture.origin+'/__fixture/control',{method:'POST',headers:{Authorization:'Bearer '+fixture.token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(3000)});assert.equal(response.status,200);return response.json();}
 async function record(id){return (await admin`select actor_id,record from metaontoos_ai.model_calls where workspace_id=${workspaceId} and id=${id}`)[0];}
 async function waitRecord(id){for(let index=0;index<300;index++){const row=await record(id);if(row&&!['queued','running'].includes(row.record.status))return row;await delay(50);}throw Error('Real-account model call did not settle.');}
 async function start(){const response=await apiCall(prefix+'/resources/'+model.id+'/check','POST',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:model.revision}});assert.equal(response.status,200);return response.body;}
 await check('真实账号发起模型HTTP检查，调用作者与结果入库，只读人员不能执行或取消',async()=>{
  await control({expectedSecret:secret,mode:'success',reset:true});
  const state=(await apiCall('/metaontoos-platform/shared-api/state')).body.state;assert.equal((await apiCall('/metaontoos-platform/shared-api/commands','POST',{revision:state.revision,action:'credential-save',payload:{id:credential,name:'会话调用隔离引用',subjectIds:[actor,'acceptance-reader'],resourceIds:['ai'],secret}})).status,200);
  const created=await apiCall(prefix+'/resources','POST',{kind:'model',key:'session_execution_model',name:'真实会话模型检查',config:{description:'owned fixture only',mode:'internal',protocol:'openai-completions',modelId:'fixture-account-text',endpoint:fixture.origin+'/v1',credentialRef:credential,capabilities:['text'],contextLimit:8192,maxOutputTokens:512,parameters:{},taskTypes:['conversation'],timeoutMs:30000,retries:1,allowBackup:false,backup:null}});assert.equal(created.status,200);model=created.body;
  const completed=await waitRecord((await start()).id);assert.equal(completed.actor_id,actor);assert.equal(completed.record.actorId,actor);assert.equal(completed.record.status,'succeeded');assert.equal(completed.record.attempts.length,1);assert.equal(completed.record.output,'fixture inference OK');assert.equal(JSON.stringify(completed).includes(secret),false);
  const read=await apiCall(prefix+'/model-calls/'+completed.record.id,'GET',undefined,readerPage);assert.equal(read.status,200);assert.deepEqual(read.body,completed.record);
  assert.equal((await apiCall(prefix+'/resources/'+model.id+'/check','POST',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:model.revision}},readerPage)).status,403);
  assert.equal((await apiCall(prefix+'/model-calls/'+completed.record.id+'/cancel','POST',{},readerPage)).status,403);
  const requests=(await control()).requests;assert.equal(requests.length,1);assert.equal(requests[0].credentialMatched,true);report.aiModelAccountExecution={actorVerified:true,databaseReadback:true,readOnlyReadAllowed:true,readOnlyExecutionDenied:true,readOnlyCancelDenied:true,actualExternalProviderCalls:0};
 });
 return {
  async startLogoutCheck(){
   await control({reset:true,mode:'hold-busy'});logoutCall=await start();
   for(let index=0;index<150;index++){if((await control()).held){const row=await record(logoutCall.id);assert.equal(row.record.attempts.length,1);return;}await delay(40);}throw Error('Logout model check did not reach owned fixture.');
  },
  async finishLogoutCheck(){
   assert.equal((await record(logoutCall.id)).record.status,'running','Logout admission test must not pass from an earlier timeout.');
   await control({release:true,mode:'success'});const row=await waitRecord(logoutCall.id);assert.equal(row.record.status,'failed');assert.equal(row.record.errorCode,'UNAUTHORIZED');assert.equal(row.record.attempts.length,1);assert.equal((await control()).requests.length,1);assert.equal(row.actor_id,actor);assert.equal(JSON.stringify(row).includes(secret),false);
   // The browser remains logged out. Inspect the durable record through the scoped admin verifier only.
   report.aiModelLogoutAdmission={oldSessionRejected:true,nextProviderAttemptBlocked:true,attempts:1,persistedStatus:row.record.status,errorCode:row.record.errorCode,actorVerified:true};
  }
 };
}
