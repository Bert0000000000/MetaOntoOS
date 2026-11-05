import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';

test('four-step drafts survive a fresh repository and only explicit final commit writes ontology',async()=>{
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const}},scope='test-recognition-workflow-'+randomUUID(),local={...config,workspaceId:scope};
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local),ontology=new OntologyRepository(local);
 const app=await createApp(local,{objectStore:memoryObjectStore().store,recognitionAnalyzer:async task=>({candidates:[{id:'candidate-one',kind:'object',definition:{id:'workflow-object',key:'workflow_object',name:'设备',parentId:'',identifier:'编码',description:'待确认',lifecycle:[],semanticRefs:[],properties:[]},evidence:[{fileId:task.files[0].id,sha256:task.files[0].sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'设备\t编码',kind:'inference',explanation:'来自表头。'}],rationale:'文件建议',questions:[]}],questions:[],execution:{provider:'test',model:'test',runId:randomUUID()}})});
 const server=app.getHttpAdapter().getInstance(),headers={authorization:'Bearer '+config.apiToken};
 const request=(method:string,path:string,payload?:any)=>server.inject({method:method as any,url:'/api/ontology/recognition'+path,headers,payload});
 const save=async(task:any,input:any)=>{const response=await request('POST','/tasks/'+task.id+'/draft',{revision:task.revision,...input});assert.equal(response.statusCode,200,response.body);return response.json();};
 try{
  await shared.load();const initial=await ontology.load();
  let task=(await request('POST','/tasks',{entry:'upload',files:[{name:'devices.csv',base64:Buffer.from('设备,编码\n泵,A').toString('base64')}]})).json();
  assert.equal((await server.inject({method:'POST',url:'/api/ontology/recognition/tasks/'+task.id+'/draft',payload:{revision:0,step:2,instructions:''}})).statusCode,401);
  task=await save(task,{step:2,instructions:'识别设备及自身属性'});
  assert.equal(task.workflow.status,'draft');assert.equal(task.workflow.step,2);
  assert.deepEqual(await ontology.load(),initial,'parsing and draft progress never write ontology');
  const analyzed=await request('POST','/tasks/'+task.id+'/analyze',{revision:task.revision,instructions:task.workflow.instructions});assert.equal(analyzed.statusCode,200,analyzed.body);task=analyzed.json();
  assert.equal(task.workflow.step,3);assert.equal(task.workflow.status,'draft');
  const review={resultGeneration:task.runs.at(-1).id,edits:{'candidate-one':{...task.candidates[0].definition,name:''}},selected:['candidate-one']};
  task=await save(task,{step:3,instructions:'识别设备及自身属性',review});
  const freshRepo=new OntologyRepository(local);
  try{const restored=await new RecognitionRepository(freshRepo).get(task.id);assert.equal(restored.workflow!.review!.edits['candidate-one'].name,'');assert.deepEqual(restored.workflow!.review!.selected,['candidate-one']);}finally{await freshRepo.close();}
  assert.deepEqual(await ontology.load(),initial,'unfinished manual edits are durable drafts');
  assert.equal((await request('POST','/tasks/'+task.id+'/draft',{revision:task.revision-1,step:3,instructions:''})).statusCode,409);
  assert.equal((await request('POST','/tasks/'+task.id+'/draft',{revision:task.revision,step:3,instructions:'',principalId:'forged'})).statusCode,422);
  assert.equal((await request('POST','/tasks/'+task.id+'/draft',{revision:task.revision,step:3,instructions:'',review:{...review,resultGeneration:'old-generation'}})).statusCode,409);
  assert.equal((await request('POST','/tasks/'+task.id+'/draft',{revision:task.revision,step:4,instructions:'',review,modelRevision:initial.revision})).statusCode,422,'incomplete definitions cannot be confirmed');
  review.edits['candidate-one'].name='人工确认设备';
  task=await save(task,{step:4,instructions:'识别设备及自身属性',review,modelRevision:initial.revision});
  assert.equal(task.workflow.step,4);assert.equal(task.workflow.status,'draft');assert.ok(task.workflow.confirmation.requestId);
  assert.equal(task.workflow.confirmation.revision,task.revision);
  assert.deepEqual(await ontology.load(),initial,'human confirmation alone does not write ontology');
  const confirmed=task.workflow.confirmation;
  const changed=structuredClone(confirmed);changed.selections[0].definition.name='确认后被更改';
  assert.equal((await request('POST','/tasks/'+task.id+'/adopt',changed)).statusCode,409);
  assert.deepEqual(await ontology.load(),initial);
  const committed=await request('POST','/tasks/'+task.id+'/adopt',confirmed);assert.equal(committed.statusCode,200,committed.body);
  assert.deepEqual((await request('POST','/tasks/'+task.id+'/adopt',confirmed)).json(),committed.json());
  task=(await request('GET','/tasks/'+task.id)).json();assert.equal(task.workflow.status,'completed');assert.equal(task.workflow.step,4);assert.deepEqual(task.workflow.adoptedCandidateIds,['candidate-one']);
  const saved=await ontology.load();assert.equal(saved.revision,initial.revision+1);assert.equal(saved.model.working.objects[0].name,'人工确认设备');assert.equal(saved.model.releases.length,0);
  const summary=(await request('GET','/tasks')).json()[0];assert.equal(summary.workflow.status,'completed');assert.equal(summary.workflow.review,undefined);assert.equal(summary.workflow.confirmation,undefined);
  const stored=await admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${scope} and id=${task.id}`;assert.deepEqual(stored[0].payload,task);
 }finally{
  await app.close();await ontology.close();await shared.close();
  await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});await admin.end();
 }
});
