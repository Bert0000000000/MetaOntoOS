import test from 'node:test';
import assert from 'node:assert/strict';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';
import * as modelState from '../src/features/ontology/kernel/workspace-state.ts';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';

const definition={modelId:'供应模型',version:'1',objectTypes:[{id:'产品',properties:[]}],relationTypes:[]};
const saved=async(revision=1,status='draft',def=definition)=>({definition:structuredClone(def),revision,status,digest:await canonicalModelDigest(def)});
const directory={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[],pagination:{page:1,pageSize:20,total:0,totalPages:1}};
const makeService=async(overrides={})=>{let current=await saved();return{models:async()=>directory,model:async()=>current,checkModel:async()=>({model:{modelId:current.definition.modelId,version:current.definition.version,digest:current.digest},revision:current.revision,status:current.status,valid:true,issues:[]}),command:async command=>{current=await saved(command.expectedRevision+1,command.kind==='publishModel'?'published':'draft',command.kind==='saveModel'?command.payload:current.definition);return{state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:current.revision}};},operation:async()=>null,...overrides};};
const change=(session,edit)=>session.edit({...session.snapshot.editor.definition,...edit});
const open=async service=>{const session=new ModelWorkspaceSession(service);await session.open({modelId:'供应模型',version:'1'});return session;};

test('new drafts preserve structured edits and saving uses a fixed deep copy then exact receipt revision readback',async()=>{
 const calls=[],base=await makeService(),session=new ModelWorkspaceSession({...base,model:async(id,version,revision)=>{calls.push({id,version,revision});return base.model(id,version,revision);}});
 session.create();change(session,definition);assert.equal(session.dirty,true);await session.save();
 assert.equal(session.snapshot.editor.saved.revision,1);assert.equal(session.dirty,false);assert.deepEqual(calls.slice(0,2).map(c=>c.revision),[1,undefined]);assert.equal(session.snapshot.pending,undefined);
});

test('first save of a canonical type accepts the server-authored publication baseline while keeping the submitted content intact',async()=>{
 const payload={modelId:'supply',version:'2',objectTypes:[{id:'supply',name:'供应商',properties:[]}],relationTypes:[],sections:{source:{schemaVersion:2}}};
 const baseline={version:'1',revision:3,digest:'a'.repeat(64)};
 let stored,writes=0;
 const session=new ModelWorkspaceSession(await makeService({model:async()=>stored,command:async c=>{writes++;const definition={...structuredClone(c.payload),sections:{...structuredClone(c.payload.sections??{}),publishBase:baseline}};stored={definition,revision:1,status:'draft',digest:await canonicalModelDigest(definition)};return{state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:1}};}}));
 session.create();change(session,payload);await session.save();
 assert.equal(writes,1);assert.equal(session.snapshot.pending,undefined);assert.equal(session.snapshot.error,undefined);assert.equal(session.dirty,false);
 assert.equal(session.snapshot.editor.saved.digest,stored.digest);assert.deepEqual(session.snapshot.editor.saved.definition.sections.publishBase,baseline);assert.match(session.snapshot.notice,/提交已确认并读回修订 1/);
});

test('publication baseline acknowledgment never excuses changed content or malformed metadata',async()=>{
 const baseline={version:'1',revision:3,digest:'a'.repeat(64)};
 const cases=[
  {name:'changed user content',mutate:definition=>{definition.sections.publishBase=baseline;definition.objectTypes[0].name='已被替换';}},
  {name:'malformed baseline',mutate:definition=>{definition.sections.publishBase={...baseline,digest:'not-a-digest'};}},
 ];
 for(const item of cases){
  let stored;
  const session=new ModelWorkspaceSession(await makeService({model:async()=>stored,command:async c=>{const definition={...structuredClone(c.payload),sections:{...structuredClone(c.payload.sections??{})}};item.mutate(definition);stored={definition,revision:1,status:'draft',digest:await canonicalModelDigest(definition)};return{state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:1}};}}));
  session.create();change(session,{modelId:'supply',version:'2',objectTypes:[{id:'supply',name:'供应商',properties:[]}],relationTypes:[]});await session.save();
  assert.equal(session.snapshot.pending?.phase,'committed',item.name+' must stay locked for recovery');
  assert.match(session.snapshot.error,/摘要/,item.name+' must not be acknowledged');
  assert.equal(session.snapshot.editor.saved,undefined,item.name+' must not become a saved editor state');
  session.dispose();
 }
});

test('baseline acknowledgment does not relax the canonical single-object condition',async()=>{
 const payload={modelId:'supply',version:'2',objectTypes:[{id:'supply',properties:[]},{id:'other',properties:[]}],relationTypes:[]};
 const stored={...structuredClone(payload),sections:{publishBase:{version:'1',revision:3,digest:'a'.repeat(64)}}};
 assert.equal(await modelState.acknowledgedSaveDigest(payload,stored),await canonicalModelDigest(payload));
});

test('closing the workbench returns to the ontology list, but never discards dirty input',async()=>{
 const session=await open(await makeService());
 change(session,{objectTypes:[{id:'未保存',properties:[]}]});
 session.closeEditor();
 assert.ok(session.snapshot.editor,'dirty editor must stay open');
 assert.match(session.snapshot.notice,/未保存/);
 await session.save();
 session.closeEditor();
 assert.equal(session.snapshot.editor,undefined);
 assert.equal(session.snapshot.check,undefined);
});

test('checking binds saved definition revision and digest, changes invalidate validation, explicit publish changes to read only',async()=>{
 const session=await open(await makeService());await session.check();assert.equal(session.canPublish,true);change(session,{objectTypes:[{id:'产品',properties:[{id:'数量',kind:'number',required:true}]}]});assert.equal(session.snapshot.check,undefined);assert.equal(session.canPublish,false);
 await session.publish();assert.equal(session.snapshot.editor.saved.status,'draft');await session.save();await session.check();assert.equal(session.canPublish,true);await session.publish();assert.equal(session.snapshot.editor.saved.status,'published');assert.equal(session.readonly,true);const def=session.snapshot.editor.definition;change(session,{version:'tamper'});assert.deepEqual(session.snapshot.editor.definition,def);
});

test('published and specified historical definitions are immutable; copy creates a clean new version draft',async()=>{
 const session=await open(await makeService({model:async(_id,_v,r)=>saved(r??4,'published')}));assert.equal(session.readonly,true);session.copyVersion('2');assert.equal(session.snapshot.editor.definition.version,'2');assert.equal(session.snapshot.editor.saved,undefined);assert.equal(session.readonly,false);
 session.resolveNavigation('discard');await session.open({modelId:'供应模型',version:'1'},1);assert.equal(session.snapshot.navigation!==undefined,true);await session.resolveNavigation('discard');assert.equal(session.snapshot.editor.historical,true);assert.equal(session.readonly,true);
});

test('unsaved version switching requires an explicit keep or discard choice and does not silently clear input',async()=>{
 const session=await open(await makeService());change(session,{objectTypes:[{id:'编辑中',properties:[]}]});await session.open({modelId:'other',version:'2'});assert.equal(session.snapshot.editor.definition.objectTypes[0].id,'编辑中');assert.ok(session.snapshot.navigation);
 await session.resolveNavigation('keep');assert.equal(session.snapshot.navigation,undefined);assert.equal(session.snapshot.editor.definition.objectTypes[0].id,'编辑中');await session.open({modelId:'供应模型',version:'1'});await session.resolveNavigation('discard');assert.equal(session.snapshot.editor.definition.objectTypes[0].id,'产品');
});

test('oversized local forms fail before dispatch and remain editable; correcting input can save normally',async()=>{
 let writes=0;const base=await makeService(),session=await open({...base,command:async c=>{writes++;return base.command(c);}});
 change(session,{objectTypes:Array.from({length:9000},(_,i)=>({id:'type-'+i,name:'x'.repeat(600),properties:[]}))});await session.save();assert.equal(writes,0);assert.equal(session.snapshot.pending,undefined);assert.equal(session.readonly,false);assert.match(session.snapshot.error,/4 MiB/);assert.equal(session.snapshot.editor.definition.objectTypes.length,9000);
 change(session,{objectTypes:[{id:'产品',properties:[]}]});await session.save();assert.equal(writes,1);assert.equal(session.snapshot.editor.saved.revision,2);
});

test('non-string property kinds stay local and correctable without creating a pending command',async()=>{
 let writes=0;const base=await makeService(),session=await open({...base,command:async c=>{writes++;return base.command(c);}});
 change(session,{objectTypes:[{id:'产品',properties:[{id:'名称',kind:['string'],required:true}]}]});await session.save();assert.equal(writes,0);assert.equal(session.snapshot.pending,undefined);assert.equal(session.readonly,false);assert.match(session.snapshot.error,/属性/);assert.deepEqual(session.snapshot.editor.definition.objectTypes[0].properties[0].kind,['string']);
 change(session,{objectTypes:[{id:'产品',properties:[{id:'名称',kind:'string',required:true}]}]});await session.save();assert.equal(writes,1);assert.equal(session.snapshot.editor.saved.revision,2);assert.equal(session.snapshot.pending,undefined);
});

test('saved model identity stays fixed until an explicit copy-to-new-version action',async()=>{
 const session=await open(await makeService());change(session,{modelId:'other',version:'2'});assert.equal(session.snapshot.editor.definition.modelId,'供应模型');assert.equal(session.snapshot.editor.definition.version,'1');
});

test('matching reconciliation restores the exact committed draft and allows a new saved-revision check',async()=>{
 let pending,recordValue=await saved(),mismatch=true;const session=await open(await makeService({model:async()=>recordValue,command:async c=>{pending=c;return{state:'unknown',operationId:c.operationId,reconciliationRequired:true};},operation:async()=>({operationId:pending.operationId,principalId:'account',digest:'a'.repeat(64),result:{state:'committed',operationId:pending.operationId,receipt:{kind:'saveModel',entityId:'供应模型',revision:mismatch?3:2}}})}));
 change(session,{objectTypes:[{id:'供应商',properties:[]}]});await session.save();await session.reconcile();assert.equal(session.snapshot.pending.phase,'unknown');assert.match(session.snapshot.error,/回执/);mismatch=false;recordValue=await saved(2,'draft',pending.payload);await session.reconcile();assert.equal(session.snapshot.pending,undefined);assert.equal(session.dirty,false);assert.equal(session.snapshot.editor.saved.revision,2);assert.equal(session.snapshot.editor.definition.objectTypes[0].id,'供应商');
});

test('unknown freezes original command, blocks all writes and navigation, missing marker remains unresolved, valid reconciliation reads exact revision',async()=>{
 let release,marker=null,writes=0;const reads=[];const base=await makeService(),session=await open({...base,model:async(id,version,revision)=>{reads.push(revision);return saved(revision??1);},command:async()=>{writes++;return new Promise(resolve=>{release=resolve;});},operation:async()=>marker});
 change(session,{objectTypes:[{id:'产品',properties:[{id:'名称',kind:'string',required:true}]}]});const saving=session.save();const pending=session.snapshot.pending.command;change(session,{version:'not-allowed'});assert.equal(session.snapshot.editor.definition.version,'1');assert.notEqual(pending.payload,session.snapshot.editor.definition);
 release({state:'unknown',operationId:pending.operationId,reconciliationRequired:true});await saving;await session.open({modelId:'other',version:'2'});await session.save();await session.publish();assert.equal(writes,1);assert.equal(session.snapshot.pending.phase,'unknown');
 await session.reconcile();assert.equal(session.snapshot.pending.phase,'unknown');assert.match(session.snapshot.notice,/尚未确认/);
 marker={operationId:pending.operationId,principalId:'p',digest:'a'.repeat(64),result:{state:'committed',operationId:pending.operationId,receipt:{kind:'saveModel',entityId:'供应模型',revision:2}}};
 // A substituted readback is rejected even when the service is injected.
 await session.reconcile();assert.equal(session.snapshot.pending.phase,'committed');assert.match(session.snapshot.error,/摘要/);
});

test('committed readback failure retains receipt and only rereads it; never sends a second command',async()=>{
 let fail=true,writes=0,written;const base=await makeService(),reads=[],session=await open({...base,model:async(id,version,revision)=>{reads.push(revision);if(revision!==undefined&&fail)throw Error('read unavailable');return saved(revision??(written?2:1),'draft',written??definition);},command:async c=>{writes++;written=c.payload;return{state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:2}};}});
 await session.save();assert.equal(session.snapshot.pending.phase,'committed');assert.equal(session.snapshot.pending.receipt.revision,2);assert.match(session.snapshot.notice,/提交已确认/);await session.save();assert.equal(writes,1);fail=false;await session.readCommitted();assert.equal(session.snapshot.pending,undefined);assert.equal(writes,1);assert.deepEqual(reads,[undefined,2,2,undefined]);
});

test('receipt revision readback that has since advanced stays historical and requires current-version reread',async()=>{
 // Start at revision 3, receipt revision is 4, latest has advanced to 5.
 let latest=false,written;
 const service=await makeService({model:async(_id,_version,r)=>saved(r??(latest?5:3),'draft',written??definition),command:async c=>{written=c.payload;latest=true;return{state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:4}};}}),actual=await open(service);
 await actual.save();assert.equal(actual.snapshot.editor.saved.revision,4);assert.equal(actual.snapshot.editor.historical,true);assert.equal(actual.readonly,true);assert.match(actual.snapshot.notice,/当前版本已变化/);
});

test('regressed or substituted current readback keeps the confirmed receipt locked for recovery',async()=>{
 let written;const session=await open(await makeService({model:async(_id,_version,revision)=>saved(revision??1,'draft',written??definition),command:async c=>{written=c.payload;return{state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:2}};}}));
 await session.save();assert.ok(written);assert.equal(session.snapshot.pending?.phase,'committed');assert.equal(session.readonly,true);assert.match(session.snapshot.error,/当前本体/);
});

test('known conflict/rejection keeps all user input and unlocks editing with readable business errors',async()=>{
 for(const state of ['conflict','rejected']){const session=await open(await makeService({command:async c=>({state,operationId:c.operationId,code:'REVISION_CONFLICT',...(state==='conflict'?{actualRevision:8}:{})})}));change(session,{objectTypes:[{id:'供应商',properties:[]}]});await session.save();assert.equal(session.snapshot.pending,undefined);assert.equal(session.snapshot.editor.definition.objectTypes[0].id,'供应商');assert.match(session.snapshot.error,/修订|冲突/);assert.equal(session.dirty,true);}
});

test('the mixed-container guard surfaces an actionable Chinese message and keeps the draft editable',async()=>{
 const session=await open(await makeService({command:async c=>({state:'rejected',operationId:c.operationId,code:'TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES'})}));
 change(session,{objectTypes:[{id:'供应模型',properties:[]},{id:'附加类型',properties:[]}]});
 await session.save();
 assert.equal(session.snapshot.pending,undefined);
 assert.equal(session.dirty,true,'the rejected draft is preserved for correction or copying');
 assert.equal(session.snapshot.editor.definition.objectTypes.length,2);
 assert.match(session.snapshot.error,/同时包含多个对象类型/);
 assert.match(session.snapshot.error,/一个本体=一个对象类型/);
 assert.match(session.snapshot.error,/复制新版本|联系管理员修复旧混合版本/);
 assert.match(session.snapshot.error,/TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES/);
});

test('late reads and checks cannot overwrite a new selection or an edited definition, disposal aborts account work',async()=>{
 let releaseRead,releaseCheck;const signals=[],base=await makeService(),session=new ModelWorkspaceSession({...base,model:async(id,version,_r,signal)=>{signals.push(signal);return id==='slow'?new Promise(resolve=>{releaseRead=resolve;}):saved(1,'draft',{...definition,modelId:id,version});},checkModel:async()=>new Promise(resolve=>{releaseCheck=resolve;})});
 const old=session.open({modelId:'slow',version:'1'});await session.open({modelId:'供应模型',version:'1'});releaseRead(await saved(1,'draft',{...definition,modelId:'slow'}));await old;assert.equal(session.snapshot.editor.definition.modelId,'供应模型');assert.equal(signals[0].aborted,true);
 const checking=session.check();change(session,{objectTypes:[{id:'已修改',properties:[]}]});releaseCheck({model:{modelId:'供应模型',version:'1',digest:(await saved()).digest},revision:1,status:'draft',valid:true,issues:[]});await checking;assert.equal(session.snapshot.check,undefined);
 await session.open({modelId:'slow',version:'1'});const loading=session.resolveNavigation('discard');session.dispose();releaseRead(await saved());await loading;assert.equal(session.snapshot.editor,undefined);assert.ok(signals.at(-1).aborted);
});

test('account-scoped reload protection stays active without a mounted center and detaches on disposal',async()=>{
 assert.equal(typeof modelState.bindModelWorkspaceReloadProtection,'function');const listeners=new Map(),target={addEventListener:(type,listener)=>listeners.set(type,listener),removeEventListener:type=>listeners.delete(type)},session=await open(await makeService());
 const stop=modelState.bindModelWorkspaceReloadProtection(session,target);change(session,{objectTypes:[{id:'后台未保存输入',properties:[]}]});let prevented=false;listeners.get('beforeunload')({preventDefault(){prevented=true;},returnValue:undefined});assert.equal(prevented,true);session.dispose();prevented=false;listeners.get('beforeunload')({preventDefault(){prevented=true;}});assert.equal(prevented,false);stop();assert.equal(listeners.size,0);
});

test('account disposal clears frozen writes and ignores their late committed result',async()=>{
 let release;const session=await open(await makeService({command:c=>new Promise(resolve=>{release=()=>resolve({state:'committed',operationId:c.operationId,receipt:{kind:c.kind,entityId:c.payload.modelId,revision:2}});})}));const saving=session.save();assert.equal(session.snapshot.pending.phase,'sending');session.dispose();assert.equal(session.snapshot.pending,undefined);assert.equal(session.snapshot.editor,undefined);release();await saving;assert.equal(session.snapshot.pending,undefined);assert.equal(session.snapshot.editor,undefined);
});

test('creating a version keeps the ontology identity and copies the active ontology content',async()=>{
 const definition={modelId:'supply',version:'22',objectTypes:[{id:'product',properties:[]}],relationTypes:[]};
 const session=new ModelWorkspaceSession(await makeService({model:async()=>saved(23,'published',definition)}));
 assert.equal(await session.createVersion({modelId:'supply',version:'22'},'23'),true);
 assert.equal(session.snapshot.editor.key.modelId,'supply');
 assert.equal(session.snapshot.editor.key.version,'23');
 assert.equal(session.snapshot.editor.saved,undefined);
 assert.equal(session.snapshot.editor.definition.objectTypes.length,1);assert.equal(session.snapshot.editor.definition.objectTypes[0].id,'product');
});
