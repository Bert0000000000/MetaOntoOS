import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {ObjectStore} from '../src/storage/object-store.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import type {RecognitionAnalyzer} from '../src/recognition/service.ts';
import type {RecognitionTask,RecognitionAnalysisResult} from '../../frontend/packages/workbench/src/contracts/recognition.ts';
// Originals live in an in-memory object store; the bytea column is gone, so a test that needs to
// replace or corrupt an original writes here instead of updating the row.
const memory=new Map<string,Uint8Array>();
const fakeStore=new ObjectStore({origin:'https://store.test',serviceKey:'k',bucket:'originals'},(async(url:any,init:any)=>{
  const key=String(url).split('/object/originals/')[1];
  if(init?.method==='POST'){memory.set(key,new Uint8Array(init.body as unknown as Uint8Array));return new Response('',{status:200});}
  const value=memory.get(key);return value?new Response(value as unknown as BodyInit,{status:200}):new Response('',{status:404});
}) as any);
const originalKey=(scope:string,base64:string)=>`${scope}/${createHash('sha256').update(Buffer.from(base64,'base64')).digest('hex')}`;

const config={...await readConfig(),legacyModeling:{mode:'writable' as const}},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
const upload={entry:'upload',files:[{name:'设备.csv',base64:Buffer.from('设备,编码\n泵,A\n电机,B').toString('base64')}]};
const candidateResult=(task:RecognitionTask):RecognitionAnalysisResult=>({candidates:[{id:'object-candidate',kind:'object',definition:{id:'new-equipment',key:'equipment',name:'设备',parentId:'',identifier:'待确认的设备身份',description:'文件推断',lifecycle:['active'],semanticRefs:[],properties:[]},evidence:[{fileId:task.files[0].id,sha256:task.files[0].sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'设备\t编码',kind:'inference',explanation:'文件表头提示设备定义，需要业务确认。'}],rationale:'受控测试分析器结果',questions:['编码是否唯一？']}],questions:[],execution:{provider:'injected-test',model:'controlled-test',runId:randomUUID()}});

test('parsed rows are stored once and published file previews read the same immutable database dataset',async()=>{
 const scope='test-recognition-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local),repo=new OntologyRepository(local,undefined,{objectStore:fakeStore});
 const app=await createApp(local,{objectStore:fakeStore,recognitionAnalyzer:async task=>candidateResult(task)}),server=app.getHttpAdapter().getInstance(),headers={authorization:'Bearer '+config.apiToken};
 const request=(method:string,path:string,payload?:any)=>server.inject({method:method as any,url:'/api/ontology/'+path,payload,headers});
 try{
  await shared.load();let task=(await request('POST','recognition/tasks',upload)).json<RecognitionTask>();
  assert.match(task.files[0].dataSetId!,/^[a-f0-9]{64}$/);
  const duplicate=(await request('POST','recognition/tasks',upload)).json<RecognitionTask>();assert.equal(duplicate.files[0].dataSetId,task.files[0].dataSetId);
  const [registry]=await admin`select count(*)::int as n,min(size)::int as size,min(storage_key) as key from metaontoos_storage.objects where workspace_id=${scope}`;
  assert.equal(registry.n,1,'the same bytes register one object row even after a duplicate upload');
  assert.equal(registry.size,Buffer.from(upload.files[0].base64,'base64').length);
  assert.match(registry.key,/^test-recognition-[a-f0-9-]+\/[a-f0-9]{64}$/);
  const equivalent=await request('POST',`recognition/tasks/${duplicate.id}/prepare`,{revision:duplicate.revision,selections:[{fileId:duplicate.files[0].id,sheet:'CSV',headerRow:1,rowStart:2,rowEnd:3,columnStart:1,columnEnd:2}]});assert.equal(equivalent.statusCode,200,equivalent.body);assert.equal(equivalent.json().files[0].dataSetId,task.files[0].dataSetId,'an explicit full range and implicit default resolve to the same stored rows');
  const [counts]=await admin`select (select count(*)::int from metaontoos_ontology.recognition_data_sets where workspace_id=${scope}) as datasets,(select count(*)::int from metaontoos_ontology.recognition_data_rows where workspace_id=${scope}) as rows`;
  assert.deepEqual(counts,{datasets:1,rows:2});
  task=(await request('POST',`recognition/tasks/${task.id}/analyze`,{revision:task.revision})).json();
  const adoption=await request('POST',`recognition/tasks/${task.id}/adopt`,{requestId:randomUUID(),revision:task.revision,modelRevision:0,selections:[{candidateId:'object-candidate'}]});assert.equal(adoption.statusCode,200,adoption.body);
  const review=await repo.check({kind:'object',objectId:'new-equipment'});
  let saved=await repo.command({type:'publish-object',objectId:'new-equipment',version:'1.0.0',scope:'测试',changeNote:'固定数据库数据集',reviewToken:review.reviewToken},1);
  const release=structuredClone(saved.model.releases.at(-1)!);assert.equal(release.localSource!.files[0].dataSetId,task.files[0].dataSetId);
  const previewRequest={objectId:'new-equipment',mode:'published',version:'1.0.0',pagination:{page:2,pageSize:1,target:{taskId:task.id,fileId:task.files[0].id,sheet:'CSV'}}};
  let preview=await request('POST','modeling/preview',{request:previewRequest});assert.equal(preview.statusCode,200,preview.body);
  assert.equal(preview.json().mode,'published');assert.equal(preview.json().modelVersion,'1.0.0');assert.deepEqual(preview.json().sources,[]);
  assert.equal(preview.json().localData.files[0].retrieval,'database');assert.deepEqual(preview.json().localData.files[0].tables[0].rows[1],{row:3,values:['电机','B']});
  // Subsequent source preparation and draft schema edits cannot redirect a published page.
  const latest=(await request('GET',`recognition/tasks/${task.id}`)).json();
  const prepared=await request('POST',`recognition/tasks/${task.id}/prepare`,{revision:latest.revision,selections:[{fileId:task.files[0].id,sheet:'CSV',headerRow:1,rowStart:2,rowEnd:2}]});assert.equal(prepared.statusCode,200,prepared.body);
  saved=await repo.command({type:'save-definition',collection:'objects',definition:{...saved.model.working.objects[0],name:'草稿改名'}},saved.revision);
  memory.delete(originalKey(scope,upload.files[0].base64));
  preview=await request('POST','modeling/preview',{request:previewRequest});assert.equal(preview.statusCode,200,preview.body);assert.equal(preview.json().localData.objectName,'设备');assert.deepEqual(preview.json().localData.files[0].tables[0].rows[1],{row:3,values:['电机','B']});
  assert.deepEqual((await repo.load()).model.releases.at(-1),release);
  assert.equal((await request('POST','modeling/preview',{request:{...previewRequest,version:'missing'}})).json().status,'unpublished');
  const manual=await repo.createDraft();let draft=manual;
  for(const step of [2,3,4])draft=await repo.saveDraft(draft.id,{revision:draft.revision,step,data:{...draft.data,name:'外部来源本体',key:'external_source'}});
  const completed=await repo.completeDraft(draft.id,draft.revision);let external=completed.snapshot;
  const unboundCheck=await repo.check({kind:'object',objectId:completed.objectId});
  external=await repo.command({type:'publish-object',objectId:completed.objectId,version:'0.1',scope:'测试',changeNote:'尚未绑定数据',reviewToken:unboundCheck.reviewToken},external.revision);
  assert.equal((await repo.preview({objectId:completed.objectId,mode:'published'})).status,'unbound','a formal object without file data or mappings must remain explicitly unbound');
  const existingSources=Array.isArray(external.model.sources)?external.model.sources as Record<string,unknown>[]:[];
  external=await repo.saveModel({...external.model,sources:[...existingSources,{id:'source',name:'外部来源',status:'available',entities:[{id:'entity',keyField:'id',fields:['id'],records:[{id:'persisted-row'}]}]}]},external.revision);
  external=await repo.command({type:'save-definition',collection:'bindings',definition:{id:'binding',name:'映射',objectId:completed.objectId,sourceId:'source',sourceEntity:'entity',sourceKey:'id',mappings:[]}},external.revision);
  const externalCheck=await repo.check({kind:'object',objectId:completed.objectId});
  await repo.command({type:'publish-object',objectId:completed.objectId,version:'1.0',scope:'测试',changeNote:'保留外部来源',reviewToken:externalCheck.reviewToken,acknowledgeBreaking:true},external.revision);
  assert.equal((await repo.preview({objectId:completed.objectId,mode:'published'})).sources[0].rows[0].recordId,'persisted-row','system-created ontologies retain their published external mappings');
  // Historical versions remain repairable after their object leaves the current draft.
  memory.set(originalKey(scope,upload.files[0].base64),new Uint8Array(Buffer.from(upload.files[0].base64,'base64')));
  const latestModel=await repo.load();await repo.command({type:'delete-definition',collection:'objects',id:'new-equipment'},latestModel.revision);
  await admin`delete from metaontoos_ontology.recognition_data_sets where workspace_id=${scope} and id=${task.files[0].dataSetId!}`;
  assert.equal((await repo.materializeLocalData()).importedDataSets,1);
  const historical=await repo.preview(previewRequest as any);assert.equal(historical.status,'available');assert.equal(historical.localData!.objectName,'设备');assert.deepEqual(historical.localData!.files[0].tables[0].rows[1],{row:3,values:['电机','B']});
  const runtime=postgres(local.databaseUrl,{max:1,onnotice:()=>{}});
  try{await runtime.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${'foreign-'+randomUUID()},true),set_config('metaontoos.operator_id',${local.operatorId},true)`;assert.equal((await tx`select * from metaontoos_ontology.recognition_data_rows where dataset_id=${task.files[0].dataSetId!}`).length,0);});}finally{await runtime.end();}
 }finally{
  await app.close();await shared.close();await repo.close();await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;await tx.unsafe('delete from metaontoos_storage.objects where workspace_id=$1',[scope]);for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});await admin.end();
 }
});

test('background start returns a durable running task before inference and finishes without an open start response',async()=>{
 const scope='test-recognition-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local);
 let release!:(value:RecognitionAnalysisResult)=>void,calls=0;const pending=new Promise<RecognitionAnalysisResult>(resolve=>release=resolve);
 const app=await createApp(local,{objectStore:fakeStore,recognitionAnalyzer:async()=>{calls++;return pending;}}),server=app.getHttpAdapter().getInstance(),headers={authorization:'Bearer '+config.apiToken};
 const request=(method:string,path:string,payload?:any)=>server.inject({method:method as any,url:'/api/ontology/recognition'+path,payload,headers});
 let task:RecognitionTask|undefined;
 try{
  await shared.load();task=(await request('POST','/tasks',upload)).json<RecognitionTask>();
  let timer:ReturnType<typeof setTimeout>|undefined;
  const response=await Promise.race([request('POST','/tasks/'+task.id+'/start',{revision:task.revision}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('start must not wait for inference')),600);})]).finally(()=>clearTimeout(timer));
  assert.equal(response.statusCode,200);const running=response.json<RecognitionTask>();assert.equal(running.status,'running');assert.equal(running.runs.length,1);assert.equal(calls,1);
  assert.equal((await request('GET','/tasks/'+task.id)).json().status,'running');
  assert.equal((await request('POST','/tasks/'+task.id+'/start',{revision:running.revision})).statusCode,409);
  await admin`update metaontoos_ontology.recognition_tasks set payload=jsonb_set(payload,'{runs,0,startedAt}',to_jsonb(${new Date(Date.now()-180000).toISOString()}::text)) where workspace_id=${scope} and id=${task.id}`;
  assert.equal((await request('GET','/tasks/'+task.id)).json().status,'running','a valid multi-sheet run must not expire at the former two-minute lease');
  release(candidateResult(running));let finished:RecognitionTask=running;
  for(let i=0;i<30&&finished.status==='running';i++){await new Promise(resolve=>setTimeout(resolve,20));finished=(await request('GET','/tasks/'+task.id)).json();}
  assert.equal(finished.status,'ready');assert.equal(finished.candidates.length,1);assert.equal(finished.workflow?.step,3);assert.equal(calls,1);
  assert.equal((await server.inject({method:'POST',url:'/api/ontology/recognition/tasks/'+task.id+'/start',payload:{revision:finished.revision}})).statusCode,401);
 }finally{
  if(task)release(candidateResult(task));await app.close();await shared.close();await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;await tx.unsafe('delete from metaontoos_storage.objects where workspace_id=$1',[scope]);for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});await admin.end();
 }
});
test('real recognition API/DB persistence, forced RLS, original readback, selective atomic adoption and idempotency',async()=>{
  const scope='test-recognition-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local);
  const before=createHash('sha256').update(JSON.stringify(await admin`select snapshot from metaontoos_ontology.workspaces where id='local-ontology'`)).digest('hex');
  const app=await createApp(local,{objectStore:fakeStore,recognitionAnalyzer:async task=>candidateResult(task)}),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
  const request=(method:string,path:string,payload?:any)=>server.inject({method:method as any,url:'/api/ontology/recognition'+path,payload,headers});
  const baseRepo=new OntologyRepository(local,undefined,{objectStore:fakeStore}),repository=new RecognitionRepository(baseRepo,fakeStore);
  try{
    assert.equal((await server.inject({method:'POST',url:'/api/ontology/recognition/tasks',payload:upload})).statusCode,401);
    await shared.load();
    const created=await request('POST','/tasks',upload);assert.equal(created.statusCode,200,created.body);let task=created.json<RecognitionTask>();
    assert.equal(task.status,'parsed');assert.equal(task.revision,0);assert.equal(JSON.stringify(task).includes(upload.files[0].base64),false);
    const originals=await repository.originals(task.id);assert.deepEqual(originals[0].bytes,Buffer.from(upload.files[0].base64,'base64'));
    assert.equal((await request('GET','/tasks/'+task.id)).json().files[0].sha256,task.files[0].sha256);assert.equal((await repository.get(task.id)).id,task.id);
    assert.equal((await request('POST','/tasks',{...upload,principalId:'administrator'})).statusCode,422);
    assert.equal((await request('POST',`/tasks/${task.id}/prepare`,{revision:task.revision,selections:[{fileId:task.files[0].id,sheet:'CSV',headerRow:1,rowStart:2,rowEnd:3}]})).statusCode,200);
    task=(await request('GET','/tasks/'+task.id)).json();
    const prepared=task;
    const analyzed=await request('POST',`/tasks/${task.id}/analyze`,{revision:task.revision});assert.equal(analyzed.statusCode,200,analyzed.body);task=analyzed.json();assert.equal(task.status,'ready');assert.equal(task.runs[0].provenance,'server-analyzer');
    const bad=structuredClone(candidateResult(task));bad.candidates[0].evidence[0].quote='invented';assert.equal((await request('POST',`/tasks/${task.id}/candidates`,{revision:task.revision,result:bad})).statusCode,422);
    assert.equal((await request('POST',`/tasks/${task.id}/adopt`,{requestId:'bad',revision:task.revision,modelRevision:0,selections:[{candidateId:'object-candidate',definition:{...task.candidates[0].definition,parentId:'missing'}}]})).statusCode,422);
    assert.equal((await baseRepo.load()).revision,0);
    const input={requestId:randomUUID(),revision:task.revision,modelRevision:0,selections:[{candidateId:'object-candidate'}]};
    const concurrentCreated=(await request('POST','/tasks',upload)).json<RecognitionTask>();
    const concurrent=(await request('POST',`/tasks/${concurrentCreated.id}/analyze`,{revision:concurrentCreated.revision})).json<RecognitionTask>();assert.equal(concurrent.status,'ready');
    const adopted=await request('POST',`/tasks/${task.id}/adopt`,input);assert.equal(adopted.statusCode,200,adopted.body);assert.equal(adopted.json().snapshot.model.working.objects[0].id,'new-equipment');
    assert.deepEqual((await request('POST',`/tasks/${task.id}/adopt`,input)).json(),adopted.json());
    const sourceRead=await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources/new-equipment',headers});
    assert.equal(sourceRead.statusCode,200,sourceRead.body);
    const localSources=sourceRead.json();assert.equal(localSources.objectId,'new-equipment');assert.equal(localSources.revision,1);
    assert.equal(localSources.objects.length,1);assert.equal(localSources.objects[0].origin,'file');
    assert.equal(localSources.objects[0].storage.table,'metaontoos_ontology.objects');assert.equal(localSources.objects[0].storage.objectKey,'equipment');
    assert.equal(localSources.objects[0].storage.definitionRecords,1);assert.equal(localSources.objects[0].storage.businessRecords,null);
    assert.ok(localSources.objects[0].storage.columns.some((column:any)=>column.name==='definition'&&column.type==='jsonb'));
    const originalSource=localSources.objects[0].files[0];assert.equal(originalSource.name,'设备.csv');assert.equal(originalSource.sha256,task.files[0].sha256);
    assert.equal(originalSource.tables[0].rowCount,3);assert.deepEqual(originalSource.tables[0].rows[1],{row:2,values:['泵','A']});
    assert.equal(localSources.objects[0].propertyCount,0);
    const adoptedSnapshot=adopted.json().snapshot;
    assert.equal(adoptedSnapshot.model.working.bindings.length,1,'file adoption binds the object to its stored sheet');
    assert.equal(adoptedSnapshot.model.working.bindings[0].assetRef.provider,'local-file');
    assert.equal(adoptedSnapshot.model.working.bindings[0].sourceEntity,'CSV');
    assert.equal(adoptedSnapshot.model.sources[0].mode,'file');
    assert.deepEqual(adoptedSnapshot.model.sources[0].entities[0].records,[],'binding metadata must not copy stored rows into the model');
    const localPreview=await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'local'}}});
    assert.equal(localPreview.statusCode,200,localPreview.body);
    assert.equal(localPreview.json().mode,'local');assert.equal(localPreview.json().status,'available');assert.deepEqual(localPreview.json().sources,[]);
    assert.deepEqual(localPreview.json().localData.files[0].tables[0].rows[1],{row:2,values:['泵','A']});
    assert.equal(localPreview.json().localData.files[0].retrieval,'database');
    const pagination={page:2,pageSize:1,target:{taskId:task.id,fileId:task.files[0].id,sheet:'CSV'}};
    const paged=await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'local',pagination}}});
    assert.equal(paged.statusCode,200,paged.body);assert.deepEqual(paged.json().localData.files[0].tables[0].rows[1],{row:3,values:['电机','B']});
    assert.deepEqual(paged.json().localData.files[0].tables[0].pagination,{page:2,pageSize:1,totalRows:2,totalPages:2,scope:'original'});
    assert.equal((await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'local',pagination:{...pagination,target:{...pagination.target,fileId:'foreign'}}}}})).statusCode,404);
    assert.equal((await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'published'}}})).json().status,'unpublished','local file preview must not turn an unpublished ontology into a formal query');
    const manual=await baseRepo.createDraft();let savedManual=manual;
    for(const step of [2,3,4])savedManual=await baseRepo.saveDraft(manual.id,{revision:savedManual.revision,step,data:{...savedManual.data,name:'手工本体',key:'manual_source'}});
    const manualObject=await baseRepo.completeDraft(manual.id,savedManual.revision);
    const manualRead=(await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources/'+manualObject.objectId,headers})).json();
    assert.equal(manualRead.objects[0].origin,'system');assert.deepEqual(manualRead.objects[0].files,[]);
    const manualPreview=(await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:manualObject.objectId,mode:'local'}}})).json();
    assert.equal(manualPreview.status,'empty');assert.equal(manualPreview.localData.origin,'system');assert.deepEqual(manualPreview.localData.files,[]);assert.equal(manualPreview.localData.storage.businessRecords,null);
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources/new-equipment'})).statusCode,401);
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources/absent',headers})).statusCode,404);
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources',headers})).json().objects.length,2);
    assert.equal((await request('POST',`/tasks/${task.id}/adopt`,{...input,selections:[{candidateId:'no'}]})).statusCode,409);
    assert.equal((await request('POST',`/tasks/${task.id}/adopt`,{...input,requestId:randomUUID()})).statusCode,409);
    assert.equal((await request('POST',`/tasks/${concurrent.id}/adopt`,{...input,requestId:randomUUID(),revision:concurrent.revision})).statusCode,409);assert.equal((await request('GET',`/tasks/${concurrent.id}`)).json().candidates.length,1);
    const restarted=await repository.begin(task.id,(await repository.get(task.id)).revision);
    await repository.settle(task.id,restarted.runId,undefined,{code:'INFERENCE_UNAVAILABLE',message:'后续分析失败'},(await baseRepo.load()).model);
    const afterRestart=(await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources/new-equipment',headers})).json();
    assert.equal(afterRestart.objects[0].files[0].sha256,task.files[0].sha256,'a later failed analysis cannot erase an adopted ontology source');
    const latestTask=await repository.get(task.id);
    assert.equal((await request('POST',`/tasks/${task.id}/prepare`,{revision:latestTask.revision,selections:[{fileId:task.files[0].id,sheet:'CSV',headerRow:2,rowStart:3,rowEnd:3}]})).statusCode,200);
    const frozenSource=(await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources/new-equipment',headers})).json();
    assert.equal(frozenSource.objects[0].files[0].tables[0].headerRow,1,'the new receipt freezes the original parsed table even after the task is prepared differently');
    const [receipt]=await admin`select result from metaontoos_ontology.recognition_adoptions where workspace_id=${scope} and task_id=${task.id}`;
    const budgetLimitedReceipt=structuredClone(receipt.result);
    for(const source of budgetLimitedReceipt.localSources)for(const file of source.files){delete file.tableSheets;delete file.textBlockIds;file.tables=[];file.excerpts=[];file.previewStatus='unavailable';}
    await admin`update metaontoos_ontology.recognition_adoptions set result=${admin.json(budgetLimitedReceipt)} where workspace_id=${scope} and task_id=${task.id}`;
    const budgetLimitedPreview=await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'local'}}});
    assert.equal(budgetLimitedPreview.statusCode,200,budgetLimitedPreview.body);assert.equal(budgetLimitedPreview.json().status,'available','old receipts whose frozen sample budget was exhausted must recover trusted source associations');
    assert.equal(budgetLimitedPreview.json().localData.files[0].retrieval,'database');assert.deepEqual(budgetLimitedPreview.json().localData.files[0].tables[0].rows[1],{row:2,values:['泵','A']});
    await admin`update metaontoos_ontology.recognition_adoptions set result=result-'localSources' where workspace_id=${scope} and task_id=${task.id}`;
    const legacySources=(await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources/new-equipment',headers})).json();
    assert.equal(legacySources.objects[0].origin,'file');assert.equal(legacySources.objects[0].files[0].sha256,task.files[0].sha256,'existing file-created ontologies recover source identity from their completed run');
    assert.deepEqual(legacySources.objects[0].files[0].tables,[],'legacy receipts without an immutable parsed snapshot must not present the task current preview as adoption history');
    assert.equal(legacySources.objects[0].files[0].previewStatus,'unavailable');
    const beforePreview=await repository.get(task.id),legacyPreview=await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'local'}}});
    assert.equal(legacyPreview.statusCode,200,legacyPreview.body);assert.equal(legacyPreview.json().localData.files[0].retrieval,'database');
    assert.equal(legacyPreview.json().localData.files[0].tables[0].headerRow,1,'reparse the immutable original, never reuse the task newly selected header');
    assert.deepEqual(legacyPreview.json().localData.files[0].tables[0].rows[1],{row:2,values:['泵','A']});
    assert.deepEqual(await repository.get(task.id),beforePreview,'local previews must not rewrite recognition drafts or run AI');
    memory.set(originalKey(scope,upload.files[0].base64),new Uint8Array(Buffer.from('设备,编码\n伪造,OTHER')));
    const corruptPreview=(await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'local'}}})).json();
    assert.equal(corruptPreview.status,'available');assert.deepEqual(corruptPreview.localData.files[0].tables[0].rows[1],{row:2,values:['泵','A']});assert.equal(JSON.stringify(corruptPreview).includes('OTHER'),false,'unverified original bytes must never become preview data');
    memory.set(originalKey(scope,upload.files[0].base64),new Uint8Array(Buffer.from(upload.files[0].base64,'base64')));
    assert.equal((await server.inject({method:'POST',url:'/api/ontology/modeling/preview',payload:{request:{objectId:'new-equipment',mode:'local'}}})).statusCode,401);
    assert.equal((await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'not-an-object',mode:'local'}}})).statusCode,404);
    const beforeSpecial=await baseRepo.load();
    await baseRepo.command({type:'save-definition',collection:'objects',definition:{...beforeSpecial.model.working.objects[0],id:'o/one.设备',key:'special_source',name:'特殊标识本体'}},beforeSpecial.revision);
    const specialRead=await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources?objectId='+encodeURIComponent('o/one.设备'),headers});
    assert.equal(specialRead.statusCode,200);assert.equal(specialRead.json().objectId,'o/one.设备');assert.equal(specialRead.json().objects.length,1);assert.equal(specialRead.json().objects[0].storage.objectKey,'special_source');
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources?objectId=one&objectId=two',headers})).statusCode,422);
    const foreign=new RecognitionRepository(new OntologyRepository({...local,workspaceId:'test-recognition-other-'+randomUUID()},undefined,{objectStore:fakeStore}),fakeStore);
    try{await assert.rejects(foreign.get(task.id),(e:any)=>e.status===404);}finally{await foreign.ontology.close();}
    const flags=await admin`select relname,relrowsecurity,relforcerowsecurity from pg_class where relnamespace='metaontoos_ontology'::regnamespace and relname in ('recognition_tasks','recognition_attachments','recognition_adoptions')`;assert.equal(flags.length,3);assert.ok(flags.every(row=>row.relrowsecurity&&row.relforcerowsecurity));
    const runtime=postgres(local.databaseUrl,{max:1,onnotice:()=>{}});
    const scoped=<T>(workspace:string,action:(tx:postgres.TransactionSql)=>Promise<T>)=>runtime.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${workspace},true),set_config('metaontoos.operator_id',${local.operatorId},true)`;return action(tx);});
    try{
      assert.equal((await scoped(scope,tx=>tx`select id from metaontoos_ontology.recognition_attachments where task_id=${task.id}`)).length,1);
      assert.equal((await scoped('test-wrong-'+randomUUID(),tx=>tx`select id from metaontoos_ontology.recognition_attachments where task_id=${task.id}`)).length,0);
      await assert.rejects(scoped(scope,tx=>tx`update metaontoos_ontology.recognition_attachments set sha256=${'0'.repeat(64)} where task_id=${task.id}`),(e:any)=>e.code==='42501');
      await assert.rejects(scoped(scope,tx=>tx`delete from metaontoos_ontology.recognition_adoptions where task_id=${task.id}`),(e:any)=>e.code==='42501');
      await assert.rejects(scoped('test-wrong-'+randomUUID(),tx=>tx`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${scope},${randomUUID()},0,'{}'::jsonb)`),(e:any)=>e.code==='42501');
    }finally{await runtime.end();}
    assert.equal((await request('POST','/tasks',{...upload,files:[{name:'huge.csv',base64:Buffer.alloc(8*1024*1024+1).toString('base64')}]})).statusCode,413);
    assert.ok(prepared.selections.length);
    // Gate after the first committed read: the real workspace lock is released,
    // allowing a concurrent mutation before final authorization completes.
    const previewPrototype=OntologyRepository.prototype as any,transaction=previewPrototype.transaction;
    let betweenPreviewReads:undefined|(()=>Promise<void>),gatedReads=0;
    previewPrototype.transaction=async function(this:OntologyRepository,fn:any,action:any){
      const result=await transaction.call(this,fn,action);
      if(result?.localData?.objectId==='new-equipment'&&betweenPreviewReads){const mutation=betweenPreviewReads;betweenPreviewReads=undefined;gatedReads++;await mutation();}
      return result;
    };
    let previewRoleState=(await shared.load()).state;
    const previewRoleCommand=async(action:string,payload:any)=>{previewRoleState=(await shared.command({action,payload,revision:previewRoleState.revision})).state;};
    try{
      betweenPreviewReads=async()=>{const current=await baseRepo.load();await baseRepo.command({type:'save-definition',collection:'objects',definition:{...current.model.working.objects.find(object=>object.id==='new-equipment')!,description:'并发更新定义'}},current.revision);};
      const stale=await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'local',pagination}}});
      assert.equal(stale.statusCode,409,stale.body);assert.equal(stale.json().code,'PREVIEW_STALE');assert.equal(stale.json().localData,undefined);assert.equal(stale.body.includes('泵'),false);
      betweenPreviewReads=async()=>{
        await previewRoleCommand('role-save',{id:'preview-denied',name:'撤销预览读取',grants:[{resourceId:'ontology',actions:['read'],effect:'deny',recordScope:'all',hiddenFields:[]}]});
        await previewRoleCommand('role-publish',{id:'preview-denied'});
        await previewRoleCommand('member-save',{id:config.operatorId,name:'测试操作员',kind:'human',email:'',roleIds:['administrator','preview-denied']});
      };
      const revoked=await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'local',pagination}}});
      assert.equal(revoked.statusCode,403,revoked.body);assert.equal(revoked.json().localData,undefined);assert.equal(revoked.body.includes('泵'),false);assert.equal(gatedReads,2);
    }finally{
      previewPrototype.transaction=transaction;
      await previewRoleCommand('member-save',{id:config.operatorId,name:'测试操作员',kind:'human',email:'',roleIds:['administrator']});
    }
    let sourceState=(await shared.load()).state;
    for(const [action,payload] of [['role-save',{id:'source-read-only',name:'本体只读',grants:[{resourceId:'ontology',actions:['write'],effect:'deny',recordScope:'all',hiddenFields:[]}]}],['role-publish',{id:'source-read-only'}],['member-save',{id:config.operatorId,name:'只读操作员',kind:'human',email:'',roleIds:['administrator','source-read-only']}] ] as const)sourceState=(await shared.command({action,payload,revision:sourceState.revision})).state;
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources',headers})).statusCode,200,'ontology readers can view local table information without write permission');
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources/new-equipment',headers})).statusCode,200);
    assert.equal((await server.inject({method:'POST',url:'/api/ontology/modeling/preview',headers,payload:{request:{objectId:'new-equipment',mode:'local'}}})).statusCode,200,'local preview requires read permission only');
    assert.equal((await request('POST','/tasks',upload)).statusCode,403);
  }finally{
    await app.close();await baseRepo.close();await shared.close();
    await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;await tx.unsafe(`delete from metaontoos_storage.objects where workspace_id=$1`,[scope]);for(const table of ['history','secrets'])await tx.unsafe(`delete from metaontoos_shared.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});
    assert.equal(createHash('sha256').update(JSON.stringify(await admin`select snapshot from metaontoos_ontology.workspaces where id='local-ontology'`)).digest('hex'),before);await admin.end();
  }
});
test('persist running before inference, cancellation wins late settlements, explicit missing analyzer and revoked read/write',async()=>{
  const scope='test-recognition-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local);
  let resolveInference!:(value:RecognitionAnalysisResult)=>void,entered!:(value:RecognitionTask)=>void;
  const started=new Promise<RecognitionTask>(resolve=>entered=resolve),pending=new Promise<RecognitionAnalysisResult>(resolve=>resolveInference=resolve);
  const analyzer:RecognitionAnalyzer=async(task,snapshot,signal)=>{assert.equal(snapshot.revision,0);assert.equal(signal.aborted,false);entered(task);return pending;};
  const app=await createApp(local,{objectStore:fakeStore,recognitionAnalyzer:analyzer}),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
  const request=(path:string,payload:any)=>server.inject({method:'POST',url:'/api/ontology/recognition'+path,payload,headers});
  try{
    let state=(await shared.load()).state;const command=async(action:string,payload:any)=>{state=(await shared.command({action,payload,revision:state.revision})).state;};
    const initial=(await request('/tasks',upload)).json<RecognitionTask>(),running=request(`/tasks/${initial.id}/analyze`,{revision:initial.revision});
    const analyzedTask=await started;const reading=await server.inject({method:'GET',url:`/api/ontology/recognition/tasks/${initial.id}`,headers});assert.equal(reading.json().status,'running');
    const cancelled=await request(`/tasks/${initial.id}/cancel`,{revision:reading.json().revision});assert.equal(cancelled.statusCode,200);
    let cancelDeadline:ReturnType<typeof setTimeout>|undefined;
    try{const response=await Promise.race([running,new Promise<never>((_resolve,reject)=>{cancelDeadline=setTimeout(()=>reject(new Error('Cancellation must finish the HTTP analysis without waiting for a provider that ignores AbortSignal')),600);})]);assert.equal(response.json().status,'cancelled');}
    finally{if(cancelDeadline)clearTimeout(cancelDeadline);resolveInference(candidateResult(analyzedTask));await running;}
    const final=(await server.inject({method:'GET',url:`/api/ontology/recognition/tasks/${initial.id}`,headers})).json();assert.equal(final.candidates.length,0);assert.equal(final.files[0].status,'parsed');
    const missing=await createApp(local,{objectStore:fakeStore});try{const result=await missing.getHttpAdapter().getInstance().inject({method:'POST',url:`/api/ontology/recognition/tasks/${initial.id}/analyze`,headers,payload:{revision:final.revision}});assert.equal(result.statusCode,503);assert.equal(result.json().code,'INFERENCE_UNAVAILABLE');}finally{await missing.close();}
    await command('role-save',{id:'deny',name:'拒绝写入',grants:[{resourceId:'ontology',actions:['write'],effect:'deny',recordScope:'all',hiddenFields:[]}]});await command('role-publish',{id:'deny'});await command('member-save',{id:config.operatorId,name:'测试操作员',kind:'human',email:'',roleIds:['administrator','deny']});
    assert.equal((await server.inject({method:'GET',url:'/api/%6fntology/recognition/tasks',headers})).statusCode,200);
    assert.equal((await request('/tasks',upload)).statusCode,403);
    const authorize=SharedRepository.prototype.authorize;let revoked=false;
    SharedRepository.prototype.authorize=async function(resource,action){await authorize.call(this,resource,action);if(resource==='ontology'&&!revoked){revoked=true;await command('role-save',{id:'deny',name:'拒绝读写',grants:[{resourceId:'ontology',actions:['read','write'],effect:'deny',recordScope:'all',hiddenFields:[]}]});await command('role-publish',{id:'deny'});}};
    try{assert.equal((await server.inject({method:'GET',url:`/api/%6fntology/recognition/tasks/${initial.id}`,headers})).statusCode,403);assert.equal(revoked,true);}finally{SharedRepository.prototype.authorize=authorize;}
    assert.equal((await server.inject({method:'GET',url:`/api/ontology/recognition/tasks/${initial.id}`,headers})).statusCode,403);
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/modeling/local-sources',headers})).statusCode,403);
  }finally{
    await app.close();await shared.close();await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;await tx.unsafe(`delete from metaontoos_storage.objects where workspace_id=$1`,[scope]);for(const table of ['history','secrets'])await tx.unsafe(`delete from metaontoos_shared.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});await admin.end();
  }
});
