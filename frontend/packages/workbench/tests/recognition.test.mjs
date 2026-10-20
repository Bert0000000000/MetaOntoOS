import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpRecognitionService} from '../src/services/http-recognition-service.ts';
import {mergeReview,adoptionRequest,reviewIssues,validateUpload,safeTaskId,recognitionRanges,recognitionRangeError} from '../src/features/ontology/recognition/review-state.ts';
import {createOntologySeed} from '../src/services/ontology-service.ts';
import * as reviewState from '../src/features/ontology/recognition/review-state.ts';
const snapshot={schemaVersion:1,revision:2,source:'database',updatedAt:'2026-10-15T00:00:00Z',model:createOntologySeed()};
const candidate={id:'one',kind:'object',definition:{...snapshot.model.working.objects[0],id:'new-object',key:'new_key'},evidence:[],rationale:'test',questions:[]};
const task={id:'task-one',revision:3,entry:'upload',createdAt:snapshot.updatedAt,updatedAt:snapshot.updatedAt,status:'ready',targetModelRevision:2,files:[],selections:[],runs:[{id:'initial-result',status:'succeeded',startedAt:snapshot.updatedAt,finishedAt:snapshot.updatedAt,targetModelRevision:2,provenance:'server-analyzer'}],questions:[],candidates:[candidate]};

test('explicit link intent survives server and dirty-buffer recovery and cannot silently become create',()=>{
 const decision={mode:'link-existing',targetObjectId:snapshot.model.working.objects[0].id,sources:[]};
 const saved={...task,workflow:{status:'draft',step:3,instructions:'',adoptedCandidateIds:[],review:{resultGeneration:'initial-result',edits:{one:candidate.definition},selected:['one'],decisions:{one:decision}}}};
 const restored=mergeReview(undefined,saved,snapshot.model);assert.deepEqual(restored.decisions,{one:decision});
 const input=adoptionRequest(restored,saved,2,false,()=> 'link-request');assert.deepEqual(input.selections,[{candidateId:'one',...decision}]);
 const local={version:2,taskId:task.id,revision:3,generation:'initial-result',dirty:true,step:3,instructions:'',ranges:[],review:restored};
 assert.deepEqual(reviewState.restoreRecognitionLocalDraft(task,local).review.decisions,{one:decision});
 assert.equal(reviewState.restoreRecognitionLocalDraft(task,{...local,review:{...restored,decisions:{one:{...decision,workspaceId:'injected'}}}}),undefined);
 const next=mergeReview(restored,{...task,runs:[{...task.runs[0],id:'new-run'}]});assert.deepEqual(next.decisions,{});
});
test('HTTP reads explicit link confirmation and verifies target and binding receipt',async()=>{
 const target=snapshot.model.working.objects[0],source={fileId:'file',sheet:'CSV',sourceKey:'id',mappings:[{candidatePropertyId:'candidate-id',targetPropertyId:target.properties[0].id,sourceField:'id'}]};
 const selection={candidateId:'one',mode:'link-existing',targetObjectId:target.id,sources:[source]};
 const input={requestId:'link-request',revision:3,modelRevision:2,selections:[selection]};
 const confirmed={...task,workflow:{status:'draft',step:4,instructions:'',adoptedCandidateIds:[],confirmation:input}};
 assert.deepEqual((await createHttpRecognitionService({fetch:async()=>Response.json(confirmed)}).get(task.id)).workflow.confirmation,input);
 const snapshotWithBinding=structuredClone(snapshot);snapshotWithBinding.model.sources.push({id:'file-source',name:'file',status:'available',provenance:[{taskId:task.id,fileId:'file'}],entities:[{id:'CSV',fields:['id'],records:[]}]});snapshotWithBinding.model.working.bindings.push({id:'link-binding',key:'file_link',objectId:target.id,name:'file',sourceId:'file-source',sourceEntity:'CSV',sourceKey:'id',mappings:[{propertyId:target.properties[0].id,sourceField:'id'}],assetRef:{provider:'local-file',fileId:'file'}});
 const receipt={requestId:input.requestId,taskId:task.id,candidateIds:['one'],snapshot:snapshotWithBinding,adopted:[{candidateId:'one',kind:'object',mode:'link-existing',id:target.id,bindingIds:['link-binding']}]};
 assert.deepEqual((await createHttpRecognitionService({fetch:async()=>Response.json(receipt)}).adopt(task.id,input)).adopted,receipt.adopted);
 const wrongSource=structuredClone(receipt);wrongSource.snapshot.model.sources.find(s=>s.id==='file-source').provenance[0].fileId='other-file';await assert.rejects(createHttpRecognitionService({fetch:async()=>Response.json(wrongSource)}).adopt(task.id,input),/不一致/);
 for(const patch of [{mode:'create'},{id:'wrong'},{bindingIds:['absent']}]){
  await assert.rejects(createHttpRecognitionService({fetch:async()=>Response.json({...receipt,adopted:[{...receipt.adopted[0],...patch}]})}).adopt(task.id,input),/不一致/);
 }
});

test('browser analysis starts a persisted background job rather than holding its inference response',async()=>{
 const urls=[];const service=createHttpRecognitionService({fetch:async(url,options)=>{urls.push([url,options.method]);return new Response(JSON.stringify({...task,status:'running'}),{headers:{'Content-Type':'application/json'}});}});
 assert.equal((await service.analyze('task-one',{revision:3})).status,'running');
 assert.deepEqual(urls,[['/metaontoos-platform/ontology-api/recognition/tasks/task-one/start','POST']]);
});

test('server draft restores review after browser storage is lost and ignores a different result generation',()=>{
 const saved={...task,workflow:{status:'draft',step:3,instructions:'提取设备',adoptedCandidateIds:[],review:{resultGeneration:'initial-result',edits:{one:{...candidate.definition,name:'服务端草稿'}},selected:['one']}}};
 const restored=mergeReview(undefined,saved,snapshot.model);assert.equal(restored.edits.one.name,'服务端草稿');assert.deepEqual(restored.selected,['one']);
 const next=mergeReview(undefined,{...saved,runs:[{...task.runs[0],id:'new-result'}]},snapshot.model);assert.equal(next.edits.one.name,candidate.definition.name);assert.deepEqual(next.selected,[]);
 const completed=mergeReview(undefined,{...saved,workflow:{...saved.workflow,status:'completed',adoptedCandidateIds:['one']}},snapshot.model);assert.deepEqual(completed.selected,[]);assert.deepEqual(completed.adopted,['one']);
});

test('unsynchronized recovery buffer retains edits and phase inputs but never crosses result generations',()=>{
 const local={version:2,taskId:task.id,revision:task.revision,generation:'initial-result',dirty:true,step:3,instructions:'尚未同步的要求',ranges:[],review:{...mergeReview(undefined,task),edits:{one:{...candidate.definition,name:'保存前刷新'}},selected:['one']}};
 assert.equal(typeof reviewState.restoreRecognitionLocalDraft,'function');
 assert.equal(reviewState.restoreRecognitionLocalDraft(task,local).review.edits.one.name,'保存前刷新');
 assert.equal(reviewState.restoreRecognitionLocalDraft({...task,revision:task.revision+1},local).instructions,'尚未同步的要求');
 assert.equal(reviewState.restoreRecognitionLocalDraft(task,{...local,dirty:false}),undefined);
 assert.equal(reviewState.restoreRecognitionLocalDraft({...task,runs:[{...task.runs[0],id:'new-generation'}]},local),undefined);
 assert.equal(reviewState.restoreRecognitionLocalDraft({...task,workflow:{status:'completed'}},local),undefined);
 assert.equal(reviewState.restoreRecognitionLocalDraft(task,{...local,step:4}),undefined,'local data cannot manufacture human confirmation');
});
test('upgrade recovers an existing legacy review only when no durable review exists',()=>{
 const legacy={...mergeReview(undefined,task),edits:{one:{...candidate.definition,name:'升级前的人工编辑'}},selected:['one']};
 const restored=reviewState.restoreRecognitionLocalDraft(task,legacy);
 assert.equal(restored.review.edits.one.name,'升级前的人工编辑');assert.equal(restored.step,3);assert.equal(restored.dirty,true);
 assert.equal(reviewState.restoreRecognitionLocalDraft({...task,workflow:{review:{resultGeneration:'initial-result',edits:{one:candidate.definition},selected:[]}}},legacy),undefined);
 assert.equal(reviewState.restoreRecognitionLocalDraft({...task,runs:[{...task.runs[0],id:'new-generation'}]},legacy),undefined);
 assert.equal(reviewState.restoreRecognitionLocalDraft(task,{...legacy,resultGeneration:undefined}),undefined);
});
test('selected source columns project exactly one value under each original header',()=>{
 assert.equal(typeof reviewState.previewRowValues,'function');
 const columns=[{column:2,name:'数量'},{column:3,name:'备注'}];
 assert.deepEqual(reviewState.previewRowValues({columns},{values:['','3','b']}),['3','b']);
 assert.deepEqual(reviewState.previewRowValues({columns},{values:['','0']}),['0','']);
});
const successfulTask=(id='run-one',candidates=task.candidates)=>({...task,candidates,runs:[{id,status:'succeeded',result:{candidates,questions:[],execution:{provider:'p',model:'m',runId:id}}}]});
test('new successful generation with reused candidate IDs discards old edits, selection and retry',()=>{
 const first=successfulTask();const old=mergeReview(undefined,first);old.edits.one.name='旧人工修改';old.selected=['one'];old.pending=adoptionRequest(old,first,2,false,()=> 'old-request');
 const newer=successfulTask('run-two',[{...candidate,definition:{...candidate.definition,name:'新来源定义'},rationale:'新来源依据'}]);
 const restored=mergeReview(JSON.parse(JSON.stringify(old)),newer);
 assert.equal(restored.edits.one.name,'新来源定义');assert.deepEqual(restored.selected,[]);assert.equal(restored.pending,undefined);
 const legacy={...old};delete legacy.resultGeneration;assert.equal(mergeReview(legacy,newer).edits.one.name,'新来源定义');
 const identical=mergeReview(old,successfulTask('run-identical'));assert.equal(identical.edits.one.name,candidate.definition.name);assert.deepEqual(identical.selected,[]);assert.equal(identical.pending,undefined);
 assert.equal(mergeReview(old,{...first,runs:[]}).edits.one.name,candidate.definition.name,'a task without confirmed result generation cannot reuse edits');
});
test('same result keeps edits through model refresh, partial adoption and failed retries',()=>{
 const first=successfulTask();const state=mergeReview(undefined,first);state.edits.one.name='保留修改';state.selected=['one'];state.pending=adoptionRequest(state,first,2,false,()=> 'retry');
 for(const next of [{...first,revision:4,targetModelRevision:9},{...first,status:'running',runs:[...first.runs,{id:'retry',status:'running'}]},{...first,status:'failed',runs:[...first.runs,{id:'retry',status:'failed'}]}]){
  const restored=mergeReview(state,next);assert.equal(restored.edits.one.name,'保留修改');assert.deepEqual(restored.selected,['one']);assert.deepEqual(restored.pending,state.pending);
 }
 const model=structuredClone(snapshot.model);model.working.objects.push(candidate.definition);
 const adopted=mergeReview(state,{...first,revision:5,targetModelRevision:3},model);assert.equal(adopted.edits.one.name,'保留修改');assert.deepEqual(adopted.selected,[]);assert.deepEqual(adopted.adopted,['one']);
});
test('HTTP uses verified same origin and exact cancellation revision; invalid and failed responses reject',async()=>{
 const calls=[];const service=createHttpRecognitionService({fetch:async(url,init)=>{calls.push({url,init});return Response.json(task);}});
 await service.cancel(task.id,3);assert.equal(calls[0].url,'/metaontoos-platform/ontology-api/recognition/tasks/task-one/cancel');assert.equal(calls[0].init.credentials,'same-origin');assert.deepEqual(JSON.parse(calls[0].init.body),{revision:3});
 await assert.rejects(createHttpRecognitionService({fetch:async()=>Response.json({id:'bad'})}).get('bad'),e=>e.retryable===false&&/无效/.test(e.message));
 await assert.rejects(service.get('another-task'),e=>e.retryable===false&&/不一致/.test(e.message));
 await assert.rejects(createHttpRecognitionService({fetch:async()=>Response.json({code:'MODEL_CHANGED',message:'模型已变更'},{status:409})}).get('a'),e=>e.status===409&&e.code==='MODEL_CHANGED');
 await assert.rejects(service.get('../arbitrary'),/标识/);
});
test('HTTP rejects an adoption receipt that does not match its request or model readback',async()=>{
 const input={requestId:'request',revision:3,modelRevision:2,selections:[{candidateId:'one'}]};
 const service=createHttpRecognitionService({fetch:async()=>Response.json({requestId:'other',taskId:task.id,candidateIds:['one'],adopted:[{candidateId:'one',kind:'object',id:'missing'}],snapshot})});
 await assert.rejects(service.adopt(task.id,input),/无效|不一致/);
});
test('malformed nested preview and evidence are rejected before rendering',async()=>{
 for(const invalid of [
  {...task,files:[{id:'file',name:'x.csv',status:'parsed',availableSheets:[],blocks:[],warnings:[],tables:[{sheet:'CSV',rows:null,columns:[]}]}]},
  {...task,candidates:[{...candidate,evidence:[{location:null}]}]},
  {...task,candidates:[{...candidate,definition:{...candidate.definition,properties:[{name:5}]}}]},
 ])await assert.rejects(createHttpRecognitionService({fetch:async()=>Response.json(invalid)}).get(task.id),/无效/);
});
test('adoption readback must contain the edited definition, not only an id',async()=>{
 const input={requestId:'request',revision:3,modelRevision:2,selections:[{candidateId:'one',definition:{...snapshot.model.working.objects[0],name:'编辑后的名称'}}]};
 const service=createHttpRecognitionService({fetch:async()=>Response.json({requestId:'request',taskId:task.id,candidateIds:['one'],adopted:[{candidateId:'one',kind:'object',id:input.selections[0].definition.id}],snapshot})});
 await assert.rejects(service.adopt(task.id,input),/读回不一致/);
});
test('refresh retains edited definitions, selection and identical uncertain retry IDs',()=>{
 let state=mergeReview(undefined,task);state.edits.one.name='人工设备';state.selected=['one'];
 const first=adoptionRequest(state,task,2,false,()=> 'request-1');state.pending=first;
 state=mergeReview(state,{...task,revision:4});assert.equal(state.edits.one.name,'人工设备');assert.deepEqual(state.selected,['one']);
 assert.deepEqual(adoptionRequest(state,task,2,false,()=> 'request-2'),first);
 state.edits.one.name='变更后';assert.equal(adoptionRequest(state,task,2,false,()=> 'request-2').requestId,'request-2');
 assert.equal(adoptionRequest(state,task,2,true,()=> 'request-3').acknowledgeModelChange,true);
});
test('partial adoption removes adopted selection and conflicts/references reject unresolved choices',()=>{
 const state=mergeReview(undefined,task);state.selected=['one'];let model=structuredClone(snapshot.model);model.working.objects.push(candidate.definition);
 const next=mergeReview(state,task,model);assert.deepEqual(next.selected,[]);assert.deepEqual(next.adopted,['one']);
 model=structuredClone(snapshot.model);state.edits.one.key=model.working.objects[0].key;assert.match(reviewIssues(state,task,model).join(' '),/编码/);
 state.edits.one.key='new_key';const relation={id:'rel',kind:'relation',definition:{id:'r',name:'关系',key:'r',from:'new-object',to:'missing'},evidence:[],questions:[],rationale:'t'};
 const both={...task,candidates:[candidate,relation]},review=mergeReview(undefined,both);review.selected=['rel'];assert.match(reviewIssues(review,both,model).join(' '),/端点/);
});
test('upload limits checked before reading bytes and unsafe navigation rejected',()=>{
 assert.throws(()=>validateUpload([{name:'x.exe',size:1}]),/支持/);assert.throws(()=>validateUpload([{name:'x.csv',size:8388609}]),/8 MiB/);
 assert.throws(()=>validateUpload(Array.from({length:4},()=>({name:'x.csv',size:5000000}))),/16 MiB/);assert.equal(safeTaskId('#ontology-recognition=task-one'),'task-one');assert.equal(safeTaskId('#ontology-recognition=..%2Fbad'),undefined);
});

const parsedFile={id:'file-one',name:'设备.csv',sha256:'a'.repeat(64),size:64,format:'csv',parser:'csv',status:'parsed',warnings:[],availableSheets:[{sheet:'CSV',firstRow:1,lastRow:3,columns:2}],tables:[{sheet:'CSV',headerRow:1,columnStart:1,rowCount:3,columnCount:2,sampledRows:3,sampleLimit:20,rows:[{row:1,values:['编码','名称']},{row:2,values:['D1','设备']},{row:3,values:['D2','泵']}],columns:[{column:1,name:'编码',nonEmpty:2,distinct:2,types:{string:2}},{column:2,name:'名称',nonEmpty:2,distinct:2,types:{string:2}}]}],blocks:[{id:'block-one',label:'第一段',text:'设备说明'}]};
const evidence={fileId:parsedFile.id,sha256:parsedFile.sha256,quote:'D1',kind:'direct',explanation:'来源原文',location:{kind:'table',sheet:'CSV',rowStart:2,rowEnd:2,columnStart:1,columnEnd:1}};
const parsedTask={...task,files:[parsedFile],selections:[{fileId:parsedFile.id,sheet:'CSV',headerRow:1,rowStart:2,rowEnd:3,columnStart:1,columnEnd:2}],candidates:[{...candidate,evidence:[evidence]}]};
const taskService=value=>createHttpRecognitionService({fetch:async()=>Response.json(value)});

test('default data range begins after header and saved source selection is retained',()=>{
 const initial={...parsedTask,selections:[]};assert.equal(recognitionRanges(initial)[0].rowStart,2);
 const saved={...parsedTask,selections:[{...parsedTask.selections[0],rowStart:3}]};assert.deepEqual(recognitionRanges(saved),saved.selections);assert.equal(recognitionRangeError(recognitionRanges(saved)),'');
 const headerOnly=structuredClone(initial);headerOnly.files[0].availableSheets[0].lastRow=1;
 assert.match(recognitionRangeError(recognitionRanges(headerOnly)),/表头之后没有有效数据行/);
 assert.match(recognitionRangeError([{...parsedTask.selections[0],rowStart:1}]),/数据起始行须在表头之后/);
 assert.match(recognitionRangeError([{...parsedTask.selections[0],rowStart:4}]),/有效数据行/);
});

test('saved optional column endpoints use the matching source sheet defaults without replacing explicit coordinates',()=>{
 const saved={...parsedTask,files:[{...parsedFile,availableSheets:[{sheet:'Other',firstRow:1,lastRow:3,columns:7},{sheet:'CSV',firstRow:1,lastRow:3,columns:3}]}]};
 const selection={fileId:parsedFile.id,sheet:'CSV',headerRow:1,rowStart:2,rowEnd:3,columnStart:2};
 saved.selections=[selection];
 const effective=recognitionRanges(saved);
 assert.deepEqual(effective,[{...selection,columnEnd:3}]);
 assert.equal(recognitionRangeError(effective),'');
 assert.equal(Object.hasOwn(selection,'columnEnd'),false,'normalization must not mutate persisted input');
 for(const [input,expected] of [
  [{columnEnd:2},{columnStart:1,columnEnd:2}],
  [{},{columnStart:1,columnEnd:3}],
  [{columnStart:2,columnEnd:2},{columnStart:2,columnEnd:2}],
 ]){
  const base={fileId:parsedFile.id,sheet:'CSV',headerRow:1,rowStart:2,rowEnd:3};
  const ranges=recognitionRanges({...saved,selections:[{...base,...input}]});
  assert.deepEqual(ranges,[{...base,...expected}]);assert.equal(recognitionRangeError(ranges),'');
 }
});

test('valid full task and bounded source coordinates remain usable',async()=>{
 assert.deepEqual(await taskService(parsedTask).get(task.id),parsedTask);
 const summary={...parsedTask,candidates:[],files:[{...parsedFile,tables:[],blocks:[]}]};
 assert.deepEqual(await createHttpRecognitionService({fetch:async()=>Response.json([summary])}).list(),[summary]);
 const textTask=structuredClone(parsedTask);textTask.candidates[0].evidence[0]={...evidence,quote:'设备',location:{kind:'text',blockId:'block-one',start:0,end:2}};
 assert.deepEqual(await taskService(textTask).get(task.id),textTask);
 const withRun={...parsedTask,runs:[{id:'run-one',startedAt:task.createdAt,finishedAt:task.updatedAt,targetModelRevision:2,provenance:'server-analyzer',status:'succeeded',result:{candidates:parsedTask.candidates,questions:[],execution:{provider:'configured',model:'model',runId:'model-run'}}}]};
 assert.deepEqual(await taskService(withRun).get(task.id),withRun);
 const runSummary={...summary,runs:withRun.runs.map(({result,...run})=>run)};
 assert.deepEqual(await createHttpRecognitionService({fetch:async()=>Response.json([runSummary])}).list(),[runSummary]);
});

const invalidNestedCases=[
 ['null selection',t=>{t.selections=[null];}],
 ['missing selection file',t=>{t.selections[0].fileId='missing';}],
 ['selection header is zero',t=>{t.selections[0].headerRow=0;}],
 ['selection range reversed',t=>{t.selections[0].rowEnd=1;}],
 ['selection exceeds source columns',t=>{t.selections[0].columnEnd=3;}],
 ['task error is not text',t=>{t.error={code:'FAILED',message:{text:'bad'}};}],
 ['file error is not text',t=>{t.files[0].error={code:'FAILED',message:[]};}],
 ['column nonEmpty missing',t=>{delete t.files[0].tables[0].columns[0].nonEmpty;}],
 ['column distinct is negative',t=>{t.files[0].tables[0].columns[0].distinct=-1;}],
 ['column distinct exceeds nonEmpty',t=>{t.files[0].tables[0].columns[0].distinct=3;}],
 ['column statistic is not integer',t=>{t.files[0].tables[0].columns[0].types.string=1.5;}],
 ['table columnStart missing',t=>{delete t.files[0].tables[0].columnStart;}],
 ['table sampledRows mismatches rows',t=>{t.files[0].tables[0].sampledRows=2;}],
 ['preview row beyond source',t=>{t.files[0].tables[0].rows[2].row=4;}],
 ['sheet range reversed',t=>{t.files[0].availableSheets[0].lastRow=0;}],
 ['evidence row is fractional',t=>{t.candidates[0].evidence[0].location.rowStart=1.5;}],
 ['evidence row beyond source',t=>{t.candidates[0].evidence[0].location.rowEnd=4;}],
 ['evidence column is zero',t=>{t.candidates[0].evidence[0].location.columnStart=0;}],
 ['evidence sheet missing',t=>{delete t.candidates[0].evidence[0].location.sheet;}],
 ['evidence file mismatch',t=>{t.candidates[0].evidence[0].fileId='missing';}],
 ['evidence hash mismatch',t=>{t.candidates[0].evidence[0].sha256='b'.repeat(64);}],
 ['text evidence has negative start',t=>{t.candidates[0].evidence[0].location={kind:'text',blockId:'block-one',start:-1,end:2};}],
 ['text evidence exceeds block',t=>{t.candidates[0].evidence[0].location={kind:'text',blockId:'block-one',start:0,end:99};}],
 ['text block label is object',t=>{t.files[0].blocks[0].label={};}],
 ['candidate property name is not text',t=>{t.candidates[0].definition.properties[0].name={};}],
 ['run result has malformed question',t=>{t.runs=[{id:'run',startedAt:task.createdAt,targetModelRevision:2,provenance:'server-analyzer',status:'succeeded',result:{candidates:[],questions:[{}],execution:{provider:'p',model:'m',runId:'r'}}}];}],
 ['run error is not text',t=>{t.runs=[{id:'run',startedAt:task.createdAt,targetModelRevision:2,provenance:'server-analyzer',status:'failed',error:{code:'FAILED',message:{}}}];}],
];
for(const [name,mutate] of invalidNestedCases)test('invalid response rejects '+name,async()=>{const invalid=structuredClone(parsedTask);mutate(invalid);await assert.rejects(taskService(invalid).get(task.id),/无效/);});

function adoptionFixture(){const one=structuredClone(snapshot.model.working.objects[0]);one.id='receipt-one';one.key='receipt_one';const two={...structuredClone(one),id:'receipt-two',key:'receipt_two',name:'第二项'};const saved=structuredClone(snapshot);saved.model.working.objects.push(one,two);return {input:{requestId:'receipt',revision:3,modelRevision:1,selections:[{candidateId:'one',definition:one},{candidateId:'two',definition:two}]},receipt:{requestId:'receipt',taskId:task.id,candidateIds:['one','two'],adopted:[{candidateId:'one',kind:'object',id:one.id},{candidateId:'two',kind:'object',id:two.id}],snapshot:saved}};}
test('complete one-to-one edited adoption readback is accepted',async()=>{const {input,receipt}=adoptionFixture();assert.deepEqual(await taskService(receipt).adopt(task.id,input),receipt);});

test('draft save uses the authorized task endpoint and rejects malformed progress before rendering',async()=>{
 const saved={...parsedTask,workflow:{status:'draft',step:3,instructions:'设备',ranges:[],adoptedCandidateIds:[],review:{resultGeneration:'initial-result',edits:{one:structuredClone(parsedTask.candidates[0].definition)},selected:['one']}}};
 let sent;const service=createHttpRecognitionService({fetch:async(url,options)=>{sent={url,options};return Response.json(saved);}});
 const input={revision:3,step:3,instructions:'设备',review:saved.workflow.review};
 assert.deepEqual(await service.saveDraft(task.id,input),saved);assert.ok(sent.url.endsWith('/task-one/draft'));assert.deepEqual(JSON.parse(sent.options.body),input);
 for(const change of [w=>{w.step=0;},w=>{w.status='ready';},w=>{w.instructions={};},w=>{w.review.selected=['missing'];},w=>{w.review.edits.one.name={};},w=>{w.confirmation={requestId:1};}]){
  const invalid=structuredClone(saved);change(invalid.workflow);await assert.rejects(taskService(invalid).get(task.id),/无效/);
 }
});
for(const [name,mutate] of [
 ['duplicate adopted candidate masks missing selected definition',(r)=>{r.adopted[1]=structuredClone(r.adopted[0]);r.snapshot.model.working.objects.pop();}],
 ['missing adopted candidate',(r)=>{r.adopted.pop();}],
 ['mispaired definition ids',(r)=>{[r.adopted[0].id,r.adopted[1].id]=[r.adopted[1].id,r.adopted[0].id];}],
 ['wrong receipt kind',(r)=>{r.adopted[0].kind='semantic';r.snapshot.model.semantics.items.push({id:r.adopted[0].id,versions:[],draft:structuredClone(r.snapshot.model.working.objects.at(-2))});}],
 ['null adopted entry',(r)=>{r.adopted[0]=null;}],
 ['wrong candidate id set',(r)=>{r.adopted[1].candidateId='other';}],
 ['duplicate candidateIds',(r)=>{r.candidateIds=['one','one'];}],
])test('adoption rejects '+name,async()=>{const {input,receipt}=adoptionFixture();mutate(receipt);await assert.rejects(taskService(receipt).adopt(task.id,input),/无效|不一致/);});
