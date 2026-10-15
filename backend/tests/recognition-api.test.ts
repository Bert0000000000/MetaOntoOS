import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import type {RecognitionAnalyzer} from '../src/recognition/service.ts';
import type {RecognitionTask,RecognitionAnalysisResult} from '../../frontend/packages/workbench/src/contracts/recognition.ts';
const config=await readConfig(),adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
const upload={entry:'upload',files:[{name:'设备.csv',base64:Buffer.from('设备,编码\n泵,A\n电机,B').toString('base64')}]};
const candidateResult=(task:RecognitionTask):RecognitionAnalysisResult=>({candidates:[{id:'object-candidate',kind:'object',definition:{id:'new-equipment',key:'equipment',name:'设备',parentId:'',identifier:'待确认的设备身份',description:'文件推断',lifecycle:['active'],semanticRefs:[],properties:[]},evidence:[{fileId:task.files[0].id,sha256:task.files[0].sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'设备\t编码',kind:'inference',explanation:'文件表头提示设备定义，需要业务确认。'}],rationale:'受控测试分析器结果',questions:['编码是否唯一？']}],questions:[],execution:{provider:'injected-test',model:'controlled-test',runId:randomUUID()}});

test('background start returns a durable running task before inference and finishes without an open start response',async()=>{
 const scope='test-recognition-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local);
 let release!:(value:RecognitionAnalysisResult)=>void,calls=0;const pending=new Promise<RecognitionAnalysisResult>(resolve=>release=resolve);
 const app=await createApp(local,{recognitionAnalyzer:async()=>{calls++;return pending;}}),server=app.getHttpAdapter().getInstance(),headers={authorization:'Bearer '+config.apiToken};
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
  if(task)release(candidateResult(task));await app.close();await shared.close();await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});await admin.end();
 }
});
test('real recognition API/DB persistence, forced RLS, original readback, selective atomic adoption and idempotency',async()=>{
  const scope='test-recognition-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local);
  const before=createHash('sha256').update(JSON.stringify(await admin`select snapshot from metaontoos_ontology.workspaces where id='local-ontology'`)).digest('hex');
  const app=await createApp(local,{recognitionAnalyzer:async task=>candidateResult(task)}),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
  const request=(method:string,path:string,payload?:any)=>server.inject({method:method as any,url:'/api/ontology/recognition'+path,payload,headers});
  const baseRepo=new OntologyRepository(local),repository=new RecognitionRepository(baseRepo);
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
    assert.equal((await request('POST',`/tasks/${task.id}/adopt`,{...input,selections:[{candidateId:'no'}]})).statusCode,409);
    assert.equal((await request('POST',`/tasks/${task.id}/adopt`,{...input,requestId:randomUUID()})).statusCode,409);
    assert.equal((await request('POST',`/tasks/${concurrent.id}/adopt`,{...input,requestId:randomUUID(),revision:concurrent.revision})).statusCode,409);assert.equal((await request('GET',`/tasks/${concurrent.id}`)).json().candidates.length,1);
    const foreign=new RecognitionRepository(new OntologyRepository({...local,workspaceId:'test-recognition-other-'+randomUUID()}));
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
  }finally{
    await app.close();await baseRepo.close();await shared.close();
    await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;for(const table of ['history','secrets'])await tx.unsafe(`delete from metaontoos_shared.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});
    assert.equal(createHash('sha256').update(JSON.stringify(await admin`select snapshot from metaontoos_ontology.workspaces where id='local-ontology'`)).digest('hex'),before);await admin.end();
  }
});
test('persist running before inference, cancellation wins late settlements, explicit missing analyzer and revoked read/write',async()=>{
  const scope='test-recognition-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local);
  let resolveInference!:(value:RecognitionAnalysisResult)=>void,entered!:(value:RecognitionTask)=>void;
  const started=new Promise<RecognitionTask>(resolve=>entered=resolve),pending=new Promise<RecognitionAnalysisResult>(resolve=>resolveInference=resolve);
  const analyzer:RecognitionAnalyzer=async(task,snapshot,signal)=>{assert.equal(snapshot.revision,0);assert.equal(signal.aborted,false);entered(task);return pending;};
  const app=await createApp(local,{recognitionAnalyzer:analyzer}),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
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
    const missing=await createApp(local);try{const result=await missing.getHttpAdapter().getInstance().inject({method:'POST',url:`/api/ontology/recognition/tasks/${initial.id}/analyze`,headers,payload:{revision:final.revision}});assert.equal(result.statusCode,503);assert.equal(result.json().code,'INFERENCE_UNAVAILABLE');}finally{await missing.close();}
    await command('role-save',{id:'deny',name:'拒绝写入',grants:[{resourceId:'ontology',actions:['write'],effect:'deny',recordScope:'all',hiddenFields:[]}]});await command('role-publish',{id:'deny'});await command('member-save',{id:config.operatorId,name:'测试操作员',kind:'human',email:'',roleIds:['administrator','deny']});
    assert.equal((await server.inject({method:'GET',url:'/api/%6fntology/recognition/tasks',headers})).statusCode,200);
    assert.equal((await request('/tasks',upload)).statusCode,403);
    const authorize=SharedRepository.prototype.authorize;let revoked=false;
    SharedRepository.prototype.authorize=async function(resource,action){await authorize.call(this,resource,action);if(resource==='ontology'&&!revoked){revoked=true;await command('role-save',{id:'deny',name:'拒绝读写',grants:[{resourceId:'ontology',actions:['read','write'],effect:'deny',recordScope:'all',hiddenFields:[]}]});await command('role-publish',{id:'deny'});}};
    try{assert.equal((await server.inject({method:'GET',url:`/api/%6fntology/recognition/tasks/${initial.id}`,headers})).statusCode,403);assert.equal(revoked,true);}finally{SharedRepository.prototype.authorize=authorize;}
    assert.equal((await server.inject({method:'GET',url:`/api/ontology/recognition/tasks/${initial.id}`,headers})).statusCode,403);
  }finally{
    await app.close();await shared.close();await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;for(const table of ['history','secrets'])await tx.unsafe(`delete from metaontoos_shared.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});await admin.end();
  }
});
