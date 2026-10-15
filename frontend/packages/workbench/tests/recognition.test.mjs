import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpRecognitionService} from '../src/services/http-recognition-service.ts';
import {mergeReview,adoptionRequest,reviewIssues,validateUpload,safeTaskId} from '../src/features/ontology/recognition/review-state.ts';
import {createOntologySeed} from '../src/services/ontology-service.ts';
const snapshot={schemaVersion:1,revision:2,source:'database',updatedAt:'2026-10-15T00:00:00Z',model:createOntologySeed()};
const candidate={id:'one',kind:'object',definition:{...snapshot.model.working.objects[0],id:'new-object',key:'new_key'},evidence:[],rationale:'test',questions:[]};
const task={id:'task-one',revision:3,entry:'upload',createdAt:snapshot.updatedAt,updatedAt:snapshot.updatedAt,status:'ready',targetModelRevision:2,files:[],selections:[],runs:[],questions:[],candidates:[candidate]};
test('HTTP uses verified same origin and exact cancellation revision; invalid and failed responses reject',async()=>{
 const calls=[];const service=createHttpRecognitionService({fetch:async(url,init)=>{calls.push({url,init});return Response.json(task);}});
 await service.cancel(task.id,3);assert.equal(calls[0].url,'/metaontoos-platform/ontology-api/recognition/tasks/task-one/cancel');assert.equal(calls[0].init.credentials,'same-origin');assert.deepEqual(JSON.parse(calls[0].init.body),{revision:3});
 await assert.rejects(createHttpRecognitionService({fetch:async()=>Response.json({id:'bad'})}).get('bad'),/无效/);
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
