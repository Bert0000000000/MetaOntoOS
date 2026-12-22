import test from 'node:test';
import assert from 'node:assert/strict';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';

/*
 * Regression coverage for the confirmed-commit readback recovery path (S14):
 * a save/publish/rollback command is accepted by the kernel, but the immediately following readback
 * fails (e.g. HTTP 429). The confirmed receipt must stay locked, the write command must never be
 * resent, and bounded automatic re-reads with a short backoff must recover the editor once the
 * exact revision + digest verify. If the budget is exhausted the explicit recovery state, its last
 * error and the manual retry path all remain available.
 */

const definition={modelId:'供应模型',version:'1',objectTypes:[{id:'产品',properties:[]}],relationTypes:[]};
const directory={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[],pagination:{page:1,pageSize:20,total:0,totalPages:1}};
const record=async(revision=1,status='draft',def=definition)=>({definition:structuredClone(def),revision,status,digest:await canonicalModelDigest(def)});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const until=async(predicate,label)=>{for(let i=0;i<5000;i++){if(predicate())return;await tick();}throw Error('timed out waiting for '+(label??'condition'));};
const deferredSleep=()=>{const waits=[];return {waits,sleep:ms=>new Promise(resolve=>{waits.push({ms,resolve});})};};
const editProducts=session=>session.edit({...session.snapshot.editor.definition,objectTypes:[{id:'供应商',properties:[]}]});
const recovering=session=>new Promise(resolve=>{const stop=session.subscribe(()=>{if(!session.snapshot.pending){stop();resolve();}});});

test('a confirmed save whose first readback fails recovers automatically on the next read without resending the command',async()=>{
 let stored=await record(1),commits=0,failPinned=1;
 const reads=[],deferred=deferredSleep();
 const session=new ModelWorkspaceSession({
  models:async()=>directory,
  model:async(_modelId,_version,revision)=>{
   reads.push(revision);
   if(revision===2&&failPinned>0){failPinned--;throw Error('read unavailable');}
   if(revision!==undefined&&revision!==stored.revision)return null;
   return structuredClone(stored);
  },
  checkModel:async()=>{throw Error('not used');},
  command:async command=>{
   commits++;
   stored=await record(command.expectedRevision+1,'draft',command.payload);
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:stored.revision}};
  },
  operation:async()=>null,
 },{sleep:deferred.sleep,readbackRetries:2,readbackRetryDelayMs:50,readbackRetryMaxDelayMs:200});
 await session.open({modelId:'供应模型',version:'1'});
 editProducts(session);
 assert.equal(session.dirty,true);
 assert.equal(await session.save(),false,'the first readback fails, so the immediate save result is not yet recovered');
 assert.equal(commits,1);
 assert.equal(session.snapshot.pending?.phase,'committed');
 assert.equal(session.snapshot.pending?.receipt?.revision,2);
 assert.equal(session.snapshot.busy,undefined);
 assert.match(session.snapshot.error,/read unavailable/);
 assert.match(session.snapshot.notice,/提交已确认/);
 assert.match(session.snapshot.notice,/读回待恢复/);
 assert.match(session.snapshot.notice,/自动重试（第 1\/2 次）/);
 assert.equal(session.readonly,true);
 assert.equal(session.protected,true);
 assert.equal(session.dirty,true,'the edited input stays the working draft until the readback is verified');
 assert.equal(session.snapshot.editor.saved.revision,1,'the last verified saved state is untouched while recovery is pending');
 assert.equal(deferred.waits.length,1);
 assert.equal(deferred.waits[0].ms,50);
 const settled=recovering(session);
 deferred.waits[0].resolve();
 await settled;
 assert.equal(commits,1,'automatic recovery must never resend the confirmed save command');
 assert.equal(session.snapshot.pending,undefined);
 assert.equal(session.snapshot.busy,undefined);
 assert.equal(session.snapshot.error,undefined);
 assert.equal(session.snapshot.editor.saved.revision,2);
 assert.equal(session.snapshot.editor.saved.status,'draft');
 assert.equal(session.snapshot.editor.saved.digest,stored.digest);
 assert.deepEqual(session.snapshot.editor.saved.definition,stored.definition);
 assert.equal(session.snapshot.editor.historical,false);
 assert.equal(session.snapshot.editor.key.modelId,'供应模型');
 assert.equal(session.snapshot.editor.key.version,'1');
 assert.equal(session.dirty,false,'the verified revision becomes the clean saved baseline');
 assert.equal(session.readonly,false);
 assert.equal(session.protected,false);
 assert.match(session.snapshot.notice,/提交已确认并读回修订 2/);
 assert.deepEqual(reads,[undefined,2,2,undefined],'open, failed pinned read, automatic pinned retry, latest-version verification');
 assert.equal(deferred.waits.length,1,'a successful recovery schedules no further retries');
 session.dispose();
});

test('a transient failure of the latest-version verification also recovers automatically and re-verifies both reads',async()=>{
 let stored=await record(1),commits=0,failLatest=1;
 const reads=[],deferred=deferredSleep();
 const session=new ModelWorkspaceSession({
  models:async()=>directory,
  model:async(_modelId,_version,revision)=>{
   reads.push(revision);
   if(revision===undefined&&commits>0&&failLatest>0){failLatest--;throw Error('read unavailable');}
   if(revision!==undefined&&revision!==stored.revision)return null;
   return structuredClone(stored);
  },
  checkModel:async()=>{throw Error('not used');},
  command:async command=>{
   commits++;
   stored=await record(command.expectedRevision+1,'draft',command.payload);
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:stored.revision}};
  },
  operation:async()=>null,
 },{sleep:deferred.sleep,readbackRetries:2,readbackRetryDelayMs:25});
 await session.open({modelId:'供应模型',version:'1'});
 editProducts(session);
 assert.equal(await session.save(),false);
 assert.equal(commits,1);
 assert.equal(session.snapshot.pending?.phase,'committed');
 assert.equal(session.snapshot.editor.saved.revision,1,'a failed latest read must not update the saved state even though the pinned revision verified');
 assert.match(session.snapshot.error,/read unavailable/);
 assert.equal(deferred.waits.length,1);
 assert.equal(deferred.waits[0].ms,25);
 const settled=recovering(session);
 deferred.waits[0].resolve();
 await settled;
 assert.equal(commits,1);
 assert.deepEqual(reads,[undefined,2,undefined,2,undefined],'each retry re-reads the pinned revision and the latest revision');
 assert.equal(session.snapshot.pending,undefined);
 assert.equal(session.snapshot.error,undefined);
 assert.equal(session.snapshot.editor.saved.revision,2);
 assert.equal(session.snapshot.editor.saved.digest,stored.digest);
 assert.equal(session.dirty,false);
 session.dispose();
});

test('persistent readback failure keeps the confirmed receipt locked with its error, spends only the bounded retry budget, and manual retry recovers without resubmitting',async()=>{
 let stored=await record(1),commits=0,broken=true,pinnedAttempts=0;
 const deferred=deferredSleep();
 const session=new ModelWorkspaceSession({
  models:async()=>directory,
  model:async(_modelId,_version,revision)=>{
   if(revision!==undefined){pinnedAttempts++;if(broken)throw Error('read unavailable');if(revision!==stored.revision)return null;}
   return structuredClone(stored);
  },
  checkModel:async()=>{throw Error('not used');},
  command:async command=>{
   commits++;
   stored=await record(command.expectedRevision+1,'draft',command.payload);
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:stored.revision}};
  },
  operation:async()=>null,
 },{sleep:deferred.sleep,readbackRetries:3,readbackRetryDelayMs:100,readbackRetryMaxDelayMs:300});
 await session.open({modelId:'供应模型',version:'1'});
 editProducts(session);
 assert.equal(await session.save(),false);
 assert.equal(commits,1);
 assert.equal(session.snapshot.pending?.phase,'committed');
 assert.equal(session.snapshot.pending?.receipt?.revision,2);
 assert.equal(session.snapshot.pending?.command.kind,'saveModel');
 assert.match(session.snapshot.error,/read unavailable/);
 assert.match(session.snapshot.notice,/读回待恢复/);
 assert.match(session.snapshot.notice,/自动重试（第 1\/3 次）/);
 assert.equal(pinnedAttempts,1);
 assert.equal(deferred.waits.length,1);
 assert.equal(deferred.waits[0].ms,100);
 assert.equal(session.readonly,true);
 assert.equal(session.protected,true);
 assert.equal(session.dirty,true);
 assert.equal(session.snapshot.editor.saved.revision,1,'a confirmed but unread commit must not overwrite the last verified saved state');
 // While recovery is pending the original command is frozen: repeated user actions cannot submit anything.
 assert.equal(await session.save(),false);
 assert.equal(await session.publish(),false);
 assert.equal(await session.check(),undefined);
 session.edit({...session.snapshot.editor.definition,objectTypes:[{id:'篡改',properties:[]}]});
 session.closeEditor();
 await session.open({modelId:'other',version:'2'});
 assert.equal(session.snapshot.editor.definition.objectTypes[0].id,'供应商','editing, closing and navigation stay blocked while recovery is pending');
 assert.equal(commits,1,'no user action may resend the confirmed write');
 // Retry #1 fails -> backoff doubles to 200ms.
 deferred.waits[0].resolve();
 await until(()=>deferred.waits.length===2,'first automatic retry scheduled');
 assert.equal(deferred.waits[1].ms,200);
 assert.equal(pinnedAttempts,2);
 assert.equal(session.snapshot.pending?.phase,'committed');
 assert.match(session.snapshot.error,/read unavailable/);
 assert.match(session.snapshot.notice,/读回待恢复/);
 assert.match(session.snapshot.notice,/自动重试（第 2\/3 次）/);
 // Retry #2 fails -> backoff is capped at 300ms.
 deferred.waits[1].resolve();
 await until(()=>deferred.waits.length===3,'second automatic retry scheduled');
 assert.equal(deferred.waits[2].ms,300);
 assert.equal(pinnedAttempts,3);
 assert.match(session.snapshot.notice,/读回待恢复/);
 assert.match(session.snapshot.notice,/自动重试（第 3\/3 次）/);
 // Retry #3 fails -> budget exhausted, explicit recovery state remains and the last error is kept.
 deferred.waits[2].resolve();
 await until(()=>!!session.snapshot.notice&&session.snapshot.notice.includes('不要重新提交')&&!session.snapshot.busy,'final recovery notice');
 await tick();
 await tick();
 assert.equal(deferred.waits.length,3,'automatic retries are bounded and never scheduled past the budget');
 assert.equal(pinnedAttempts,4,'one initial attempt plus exactly three automatic retries');
 assert.equal(commits,1);
 assert.equal(session.snapshot.pending?.phase,'committed');
 assert.equal(session.snapshot.pending?.receipt?.revision,2);
 assert.match(session.snapshot.error,/read unavailable/,'the last readback error is kept for diagnosis');
 assert.equal(session.snapshot.notice,'提交已确认，读回待恢复。请重新读取已提交修订，不要重新提交。');
 assert.equal(session.readonly,true);
 assert.equal(session.protected,true);
 assert.equal(session.dirty,true);
 assert.equal(session.snapshot.editor.saved.revision,1);
 // Manual retry after the budget is exhausted still works and still never resends the write.
 broken=false;
 assert.equal(await session.readCommitted(),true);
 assert.equal(commits,1);
 assert.equal(pinnedAttempts,5);
 assert.equal(deferred.waits.length,3,'a successful manual recovery schedules no new automatic retry');
 assert.equal(session.snapshot.pending,undefined);
 assert.equal(session.snapshot.busy,undefined);
 assert.equal(session.snapshot.error,undefined);
 assert.equal(session.snapshot.editor.saved.revision,2);
 assert.equal(session.snapshot.editor.saved.digest,stored.digest);
 assert.equal(session.dirty,false);
 assert.equal(session.readonly,false);
 assert.equal(session.protected,false);
 assert.match(session.snapshot.notice,/提交已确认并读回修订 2/);
 session.dispose();
});

test('manual readback during the backoff supersedes the scheduled automatic retry, and disposal cancels a waiting retry',async()=>{
 let stored=await record(1),commits=0,broken=true,reads=0;
 const deferred=deferredSleep();
 const session=new ModelWorkspaceSession({
  models:async()=>directory,
  model:async(_modelId,_version,revision)=>{
   reads++;
   if(revision!==undefined&&broken)throw Error('read unavailable');
   if(revision!==undefined&&revision!==stored.revision)return null;
   return structuredClone(stored);
  },
  checkModel:async()=>{throw Error('not used');},
  command:async command=>{
   commits++;
   stored=await record(command.expectedRevision+1,'draft',command.payload);
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:stored.revision}};
  },
  operation:async()=>null,
 },{sleep:deferred.sleep,readbackRetries:2,readbackRetryDelayMs:40,readbackRetryMaxDelayMs:160});
 await session.open({modelId:'供应模型',version:'1'});
 editProducts(session);
 await session.save();
 assert.equal(deferred.waits.length,1);
 assert.equal(session.snapshot.pending?.phase,'committed');
 broken=false;
 assert.equal(await session.readCommitted(),true,'manual recovery runs immediately instead of waiting for the backoff');
 assert.equal(session.snapshot.pending,undefined);
 assert.equal(session.snapshot.editor.saved.revision,2);
 assert.equal(commits,1);
 const afterManual=reads;
 deferred.waits[0].resolve();
 await tick();
 await tick();
 await tick();
 assert.equal(reads,afterManual,'the superseded automatic wake-up must not read again after manual recovery already succeeded');
 assert.equal(deferred.waits.length,1,'no further automatic retry is scheduled after success');
 assert.equal(commits,1);
 assert.equal(session.snapshot.pending,undefined);
 assert.equal(session.snapshot.editor.saved.revision,2);
 session.dispose();
 // A disposed session ignores a wake-up that resolves later even when recovery never succeeded.
 const second=deferredSleep();
 let stored2=await record(1),commits2=0,fail2=1;
 const doomed=new ModelWorkspaceSession({
  models:async()=>directory,
  model:async(_modelId,_version,revision)=>{
   if(revision!==undefined){if(fail2>0){fail2--;throw Error('read unavailable');}if(revision!==stored2.revision)return null;}
   return structuredClone(stored2);
  },
  checkModel:async()=>{throw Error('not used');},
  command:async command=>{
   commits2++;
   stored2=await record(command.expectedRevision+1,'draft',command.payload);
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:stored2.revision}};
  },
  operation:async()=>null,
 },{sleep:second.sleep,readbackRetries:2,readbackRetryDelayMs:40});
 await doomed.open({modelId:'供应模型',version:'1'});
 editProducts(doomed);
 await doomed.save();
 assert.equal(second.waits.length,1);
 doomed.dispose();
 second.waits[0].resolve();
 await tick();
 await tick();
 assert.equal(commits2,1);
 assert.equal(doomed.snapshot.pending,undefined);
 assert.equal(doomed.snapshot.editor,undefined);
});

test('readbackRetries 0 keeps the explicit recovery state with no automatic wake-up and manual retry still recovers',async()=>{
 let stored=await record(1),commits=0,broken=true;
 const waits=[];
 const session=new ModelWorkspaceSession({
  models:async()=>directory,
  model:async(_modelId,_version,revision)=>{
   if(revision!==undefined){if(broken)throw Error('read unavailable');if(revision!==stored.revision)return null;}
   return structuredClone(stored);
  },
  checkModel:async()=>{throw Error('not used');},
  command:async command=>{
   commits++;
   stored=await record(command.expectedRevision+1,'draft',command.payload);
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:stored.revision}};
  },
  operation:async()=>null,
 },{sleep:ms=>{waits.push(ms);return Promise.resolve();},readbackRetries:0,readbackRetryDelayMs:10});
 await session.open({modelId:'供应模型',version:'1'});
 editProducts(session);
 assert.equal(await session.save(),false);
 await tick();
 await tick();
 assert.equal(waits.length,0,'zero retries means no automatic wake-up is scheduled');
 assert.equal(commits,1);
 assert.equal(session.snapshot.pending?.phase,'committed');
 assert.match(session.snapshot.error,/read unavailable/);
 assert.equal(session.snapshot.notice,'提交已确认，读回待恢复。请重新读取已提交修订，不要重新提交。');
 assert.equal(session.readonly,true);
 broken=false;
 assert.equal(await session.readCommitted(),true);
 assert.equal(commits,1);
 assert.equal(session.snapshot.pending,undefined);
 assert.equal(session.snapshot.editor.saved.revision,2);
 assert.equal(session.dirty,false);
 session.dispose();
});

test('a confirmed publish whose readback fails keeps the draft read-only until auto recovery verifies the published revision without a second command',async()=>{
 let stored=await record(1,'draft',definition),commits=0,failPinned=1;
 const deferred=deferredSleep();
 const session=new ModelWorkspaceSession({
  models:async()=>directory,
  model:async(_modelId,_version,revision)=>{
   if(revision===2&&failPinned>0){failPinned--;throw Error('rate limited');}
   if(revision!==undefined&&revision!==stored.revision)return null;
   return structuredClone(stored);
  },
  checkModel:async()=>({model:{modelId:'供应模型',version:'1',digest:stored.digest},revision:stored.revision,status:stored.status,valid:true,issues:[]}),
  command:async command=>{
   commits++;
   if(command.kind!=='publishModel')throw Error('unexpected command '+command.kind);
   stored={...stored,revision:stored.revision+1,status:'published'};
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:stored.revision}};
  },
  operation:async()=>null,
 },{sleep:deferred.sleep,readbackRetries:2,readbackRetryDelayMs:30,readbackRetryMaxDelayMs:120});
 await session.open({modelId:'供应模型',version:'1'});
 await session.check();
 assert.equal(session.canPublish,true);
 assert.equal(await session.publish(),false,'the immediate publish result waits for readback');
 assert.equal(commits,1);
 assert.equal(session.snapshot.pending?.phase,'committed');
 assert.equal(session.snapshot.pending?.receipt?.kind,'publishModel');
 assert.equal(session.snapshot.pending?.receipt?.revision,2);
 assert.match(session.snapshot.error,/rate limited/);
 assert.match(session.snapshot.notice,/读回待恢复/);
 assert.equal(session.snapshot.editor.saved.status,'draft','the previous draft stays the last verified state while the published revision is pending');
 assert.equal(session.snapshot.editor.saved.revision,1);
 assert.equal(session.dirty,false,'no content changed, but the pending receipt still protects the session');
 assert.equal(session.protected,true);
 assert.equal(session.readonly,true);
 assert.equal(session.canPublish,false,'publishing cannot be triggered again while the confirmed publish awaits readback');
 assert.equal(await session.publish(),false);
 assert.equal(commits,1);
 assert.equal(deferred.waits.length,1);
 deferred.waits[0].resolve();
 await until(()=>!session.snapshot.pending,'publish recovery');
 assert.equal(commits,1);
 assert.equal(session.snapshot.error,undefined);
 assert.equal(session.snapshot.editor.saved.status,'published');
 assert.equal(session.snapshot.editor.saved.revision,2);
 assert.equal(session.snapshot.editor.saved.digest,stored.digest);
 assert.equal(session.snapshot.editor.saved.digest,await canonicalModelDigest(stored.definition));
 assert.equal(session.dirty,false);
 assert.equal(session.readonly,true,'published models remain immutable');
 assert.equal(session.protected,false);
 assert.match(session.snapshot.notice,/提交已确认并读回修订 2/);
 session.dispose();
});

test('a confirmed rollback whose readback fails keeps the old selection protected until auto recovery verifies the target published revision without a second command',async()=>{
 const modelId='供应模型';
 const v10={...definition,version:'1.0'};
 const v09={...definition,version:'0.9',objectTypes:[{id:'产品',properties:[{id:'名称',kind:'string',required:true}]}]};
 const d10=await canonicalModelDigest(v10),d09=await canonicalModelDigest(v09);
 const records=new Map([['1.0',{definition:v10,digest:d10,revision:5,status:'published'}],['0.9',{definition:v09,digest:d09,revision:4,status:'published'}]]);
 let activeVersion='1.0',commits=0,failPinned=1;
 const deferred=deferredSleep();
 const service={
  models:async()=>directory,
  model:async(requestedModelId,version,revision)=>{
   if(requestedModelId!==modelId)return null;
   const value=records.get(version);
   if(!value)return null;
   if(revision!==undefined){
    if(version==='0.9'&&failPinned>0){failPinned--;throw Error('read unavailable');}
    if(value.revision!==revision)return null;
   }
   return structuredClone(value);
  },
  checkModel:async()=>{throw Error('not used');},
  command:async command=>{
   commits++;
   if(command.kind!=='activateModel')throw Error('unexpected command '+command.kind);
   const target=records.get(command.payload.version);
   if(!target||target.status!=='published')return {state:'rejected',operationId:command.operationId,code:'MODEL_NOT_PUBLISHED'};
   if(command.expectedRevision!==records.get(activeVersion).revision)return {state:'conflict',operationId:command.operationId,code:'REVISION_CONFLICT'};
   activeVersion=command.payload.version;
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:target.revision}};
  },
  operation:async()=>null,
 };
 const session=new ModelWorkspaceSession(service,{sleep:deferred.sleep,readbackRetries:2,readbackRetryDelayMs:30});
 await session.open({modelId,version:'1.0'});
 assert.equal(session.snapshot.editor.saved.status,'published');
 assert.equal(session.dirty,false);
 assert.equal(await session.activateVersion('0.9',5),false,'the immediate rollback result waits for readback');
 assert.equal(commits,1);
 assert.equal(activeVersion,'0.9');
 assert.equal(session.snapshot.pending?.phase,'committed');
 assert.equal(session.snapshot.pending?.receipt?.kind,'activateModel');
 assert.equal(session.snapshot.pending?.receipt?.revision,4);
 assert.match(session.snapshot.error,/read unavailable/);
 assert.match(session.snapshot.notice,/读回待恢复/);
 assert.equal(session.snapshot.editor.key.version,'1.0','the previous selection stays visible until the target revision is verified');
 assert.equal(session.snapshot.editor.saved.revision,5);
 assert.equal(session.snapshot.editor.historical,false);
 assert.equal(session.readonly,true);
 assert.equal(session.protected,true);
 assert.equal(await session.activateVersion('0.9',5),false,'a second rollback cannot be sent while the first waits for readback');
 assert.equal(commits,1);
 assert.equal(deferred.waits.length,1);
 deferred.waits[0].resolve();
 await until(()=>!session.snapshot.pending,'rollback recovery');
 assert.equal(commits,1);
 assert.equal(session.snapshot.error,undefined);
 assert.equal(session.snapshot.editor.key.version,'0.9');
 assert.equal(session.snapshot.editor.saved.revision,4);
 assert.equal(session.snapshot.editor.saved.status,'published');
 assert.equal(session.snapshot.editor.saved.digest,d09);
 assert.equal(session.snapshot.editor.historical,false);
 assert.equal(session.dirty,false,'the recovered published snapshot is the clean baseline, not a false dirty draft');
 assert.equal(session.readonly,true);
 assert.equal(session.protected,false);
 assert.match(session.snapshot.notice,/提交已确认并读回修订 4/);
 session.dispose();
});

