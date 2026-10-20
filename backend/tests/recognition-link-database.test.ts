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
import {sql} from 'drizzle-orm';
import {assertSharedAccess} from '../src/shared/domain.ts';
import type {SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';

test('registered five-row file links existing object through durable confirmation, authoritative scan, CAS and idempotent receipt',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw Error('Disposable-workspace mutation opt-in required');
 const config={...await readConfig(),workspaceId:'test-recognition-link-'+randomUUID(),auth:undefined},scope=config.workspaceId;
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config);let app=await createApp(config);
 let server=app.getHttpAdapter().getInstance();const headers={authorization:'Bearer '+config.apiToken};
 const request=(method:string,url:string,payload?:any)=>server.inject({method:method as any,url,headers,payload});
 const ok=async(method:string,url:string,payload?:any)=>{const r=await request(method,url,payload);assert.equal(r.statusCode,200,r.body);return r.json();};
 const property=(id:string,type='string',origin='source')=>({id,key:id,name:id,type,origin,required:true,description:''});
 const target={id:'orders',key:'orders',name:'订单',parentId:'',description:'keep',identifier:'order-id',lifecycle:[],semanticRefs:[],properties:[property('order-id'),property('amount','number'),property('status'),property('review-status','string','platform')],extensions:{keep:'yes'}};
 const csv='id,amount,status\n001,120000.10,unpaid\n002,80000,unpaid\n003,150000,paid\n004,100000,unpaid\n005,100001,unpaid';
 try{
  await shared.load();let baseline=await ontology.load();baseline=await ontology.saveModel({...baseline.model,working:{...baseline.model.working,objects:[target]}},baseline.revision);
  let task=await ok('POST','/api/ontology/recognition/tasks',{entry:'conversation',files:[{name:'orders.csv',base64:Buffer.from(csv).toString('base64')}]});
  const file=task.files[0],candidate={id:'candidate',kind:'object',definition:{...target,id:'candidate-orders',properties:target.properties.slice(0,3).map(p=>({...p,id:'candidate-'+p.id}))},evidence:[{fileId:file.id,sha256:file.sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:3},quote:'id\tamount\tstatus',kind:'inference',explanation:'header'}],rationale:'review',questions:[]};
  task=await ok('POST',`/api/ontology/recognition/tasks/${task.id}/candidates`,{revision:task.revision,result:{candidates:[candidate],questions:[],execution:{provider:'test',model:'test',runId:randomUUID()}}});
  const decision={mode:'link-existing',targetObjectId:target.id,sources:[{fileId:file.id,sheet:'CSV',sourceKey:'id',mappings:target.properties.slice(0,3).map((p,i)=>({candidatePropertyId:'candidate-'+p.id,targetPropertyId:p.id,sourceField:['id','amount','status'][i]}))}]};
  const review={resultGeneration:task.runs.at(-1).id,edits:{candidate:candidate.definition},selected:['candidate'],decisions:{candidate:decision}};
  const draft=()=>({revision:task.revision,step:4,instructions:'',review,modelRevision:baseline.revision,acknowledgeModelChange:true});
  assert.equal((await request('POST',`/api/ontology/recognition/tasks/${task.id}/draft`,draft())).json().code,'SOURCE_REGISTRATION_REQUIRED');
  await ok('POST','/api/data/registrations',{requestId:randomUUID(),taskId:task.id,taskRevision:task.revision,modelRevision:baseline.revision,files:[{fileId:file.id,sheets:['CSV'],includeDocument:false}]});
  task=await ok('GET',`/api/ontology/recognition/tasks/${task.id}`);baseline=await ontology.load();
  await t.test('full persisted scan rejects bad fifth row and missing required values before confirmation or mutation',async()=>{
   const original=await admin`select values from metaontoos_ontology.recognition_data_rows where workspace_id=${scope} and dataset_id=${file.dataSetId} and original_row=6`;
   for(const values of [['005','invalid','unpaid'],['005','100001','']]){
    await admin`update metaontoos_ontology.recognition_data_rows set values=${admin.json(values)} where workspace_id=${scope} and dataset_id=${file.dataSetId} and original_row=6`;
    const r=await request('POST',`/api/ontology/recognition/tasks/${task.id}/draft`,draft());assert.equal(r.statusCode,422,r.body);
    assert.deepEqual(await ontology.load(),baseline);
   }
   await admin`update metaontoos_ontology.recognition_data_rows set values=${admin.json(original[0].values)} where workspace_id=${scope} and dataset_id=${file.dataSetId} and original_row=6`;
  });
  task=await ok('POST',`/api/ontology/recognition/tasks/${task.id}/draft`,draft());
  assert.deepEqual(task.workflow.review.decisions,{candidate:decision});assert.ok(task.workflow.confirmationPlan);
  const staleConfirmation=task.workflow.confirmation;
  baseline=await ontology.saveModel({...baseline.model,concurrentNote:'changed after confirmation'},baseline.revision);
  assert.equal((await request('POST',`/api/ontology/recognition/tasks/${task.id}/adopt`,staleConfirmation)).json().code,'REVISION_CONFLICT');
  task=await ok('POST',`/api/ontology/recognition/tasks/${task.id}/draft`,draft());
  const confirmation=task.workflow.confirmation;
  assert.equal((await request('POST',`/api/ontology/recognition/tasks/${task.id}/adopt`,{...confirmation,modelRevision:0})).statusCode,409);
  const [stored]=await admin`select metadata from metaontoos_ontology.recognition_data_sets where workspace_id=${scope} and id=${file.dataSetId}`;
  const altered=structuredClone(stored.metadata);altered.tables[0].columns[1].types={number:4,string:1};
  await admin`update metaontoos_ontology.recognition_data_sets set metadata=${admin.json(altered)} where workspace_id=${scope} and id=${file.dataSetId}`;
  assert.equal((await request('POST',`/api/ontology/recognition/tasks/${task.id}/adopt`,confirmation)).json().code,'REVIEW_CHANGED');
  await admin`update metaontoos_ontology.recognition_data_sets set metadata=${admin.json(stored.metadata)} where workspace_id=${scope} and id=${file.dataSetId}`;
  const originalTask=structuredClone(task),tampered=structuredClone(task);tampered.files[0].sha256='0'.repeat(64);
  await admin`update metaontoos_ontology.recognition_tasks set payload=${admin.json(tampered)} where workspace_id=${scope} and id=${task.id}`;
  assert.equal((await request('POST',`/api/ontology/recognition/tasks/${task.id}/adopt`,confirmation)).statusCode,422);
  await admin`update metaontoos_ontology.recognition_tasks set payload=${admin.json(originalTask)} where workspace_id=${scope} and id=${task.id}`;
  const result=await ok('POST',`/api/ontology/recognition/tasks/${task.id}/adopt`,confirmation);
  assert.deepEqual(result.snapshot.model.working.objects,[target]);assert.deepEqual(result.snapshot.model.releases,baseline.model.releases);
  assert.equal(result.adopted[0].mode,'link-existing');assert.equal(result.adopted[0].id,target.id);assert.equal(result.adopted[0].bindingIds.length,1);
  const read=await ontology.withBoundObjectReader({objectId:target.id,mode:'draft'},async reader=>{const rows:any[]=[];await reader.scan({maxRows:10},async batch=>{rows.push(...batch);});return rows;});
  assert.equal(read.length,5);assert.equal(read[0].rawValues.amount,'120000.10');assert.equal(read[0].values['review-status'],undefined);
  const [counts]=await admin`select (select count(*)::int from metaontoos_ontology.recognition_data_sets where workspace_id=${scope}) as datasets,(select count(*)::int from metaontoos_ontology.recognition_data_rows where workspace_id=${scope}) as rows`;
  assert.deepEqual(counts,{datasets:1,rows:5});
  await app.close();app=await createApp(config);server=app.getHttpAdapter().getInstance();
  assert.deepEqual(await ok('POST',`/api/ontology/recognition/tasks/${task.id}/adopt`,confirmation),result);
  const restored=await ok('GET',`/api/ontology/recognition/tasks/${task.id}`);assert.deepEqual(restored.candidates,originalTask.candidates);assert.deepEqual(restored.workflow.adoptedCandidateIds,['candidate']);
  assert.equal(result.localSources[0].files[0].bindingPolicy,'explicit-only');
  assert.deepEqual(await ontology.bindAdoptedFiles(),result.snapshot,'repair does not infer another binding for an explicit link');
  const withoutBinding=await ontology.saveModel({...result.snapshot.model,working:{...result.snapshot.model.working,bindings:[]}},result.snapshot.revision);
  await assert.rejects(ontology.bindAdoptedFiles(),(e:any)=>e.code==='EXPLICIT_BINDING_REVIEW_REQUIRED');
  assert.deepEqual(await ontology.load(),withoutBinding,'unsafe repair rolls back instead of inferring mappings');
  await t.test('live ontology/data access is enforced even for committed receipt replay',async()=>{
   let state=(await shared.load()).state;
   const command=async(action:string,payload:any)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
   const roleId='link-role-'+randomUUID(),actorId='link-actor-'+randomUUID();
   const grants=(onto:string[],data:string[],hidden:string[]=[])=>[{resourceId:'ontology',actions:onto,effect:'allow',recordScope:'all',hiddenFields:[]},{resourceId:'data',actions:data,effect:'allow',recordScope:'all',hiddenFields:hidden}].filter(g=>g.actions.length);
   await command('role-save',{id:roleId,name:'关联测试角色',grants:grants(['read','write'],['read'])});await command('role-publish',{id:roleId});
   await command('member-save',{id:actorId,name:'关联测试账号',kind:'human',email:'link@example.test',roleIds:[roleId],delegateId:''});
   const guarded=new OntologyRepository(config,async(tx,action,actor)=>{const [row]=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${scope} for share`) as unknown as {state:SharedState}[];assertSharedAccess(row.state,actor.principalId??actor.operatorId,'ontology',action);});
   try{
    const repo=new RecognitionRepository(guarded.forActor({principalId:actorId,createdAt:new Date().toISOString()}));
    assert.deepEqual(await repo.adopt(task.id,confirmation),result);
    for(const permissions of [grants(['read'],['read']),grants(['read','write'],[]),grants(['read','write'],['read'],['amount'])]){
     await command('role-save',{id:roleId,name:'关联测试角色',grants:permissions});await command('role-publish',{id:roleId});
     await assert.rejects(repo.adopt(task.id,confirmation),(e:any)=>e.status===403);
    }
   }finally{await guarded.close();}
  });
 }finally{
  await app.close();await ontology.close();await shared.close();
  assert.match(scope,/^test-recognition-link-[a-f0-9-]{36}$/);
  try{await admin.begin(async tx=>{
   await tx`delete from metaontoos_data.asset_settings where workspace_id=${scope}`;
   for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);
   await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
   for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[scope]);
   await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
  });}finally{await admin.end();}
 }
});
