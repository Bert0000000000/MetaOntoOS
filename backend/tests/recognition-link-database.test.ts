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
import {RecognitionServiceImpl} from '../src/recognition/service.ts';
import {ParsedFileRegistrationRepository} from '../src/data/registration.ts';
import {createHttpRecognitionService} from '../../frontend/packages/workbench/src/services/http-recognition-service.ts';
import {zipSync,strToU8} from 'fflate';
import {memoryObjectStore} from './helpers/memory-object-store.ts';

test('registered five-row file links existing object through durable confirmation, authoritative scan, CAS and idempotent receipt',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw Error('Disposable-workspace mutation opt-in required');
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-recognition-link-'+randomUUID(),auth:undefined},scope=config.workspaceId;
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),objects=memoryObjectStore();let app=await createApp(config,{objectStore:objects.store});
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
  await app.close();app=await createApp(config,{objectStore:objects.store});server=app.getHttpAdapter().getInstance();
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
    const repo=new RecognitionRepository(guarded.forActor({principalId:actorId,createdAt:new Date().toISOString()}),objects.store);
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

for(const scenario of ['source-alias','dataset-alias','two-sheets'])test(`link receipt consumer regression: ${scenario}`,async()=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw Error('Disposable-workspace mutation opt-in required');
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-link-fix-'+randomUUID()},scope=config.workspaceId;
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 const ontology=new OntologyRepository(config),repo=new RecognitionRepository(ontology,memoryObjectStore().store),service=new RecognitionServiceImpl(repo);
 const sheets=scenario==='two-sheets'?['January','February']:['January'];
 const parts:Record<string,string>={'xl/workbook.xml':'<workbook xmlns:r="r"><sheets>'+sheets.map((s,i)=>`<sheet name="${s}" sheetId="${i+1}" r:id="r${i+1}"/>`).join('')+'</sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships>'+sheets.map((_,i)=>`<Relationship Id="r${i+1}" Target="worksheets/sheet${i+1}.xml"/>`).join('')+'</Relationships>'};
 sheets.forEach((s,i)=>parts[`xl/worksheets/sheet${i+1}.xml`]=`<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>id</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>${s}-001</t></is></c></row></sheetData></worksheet>`);
 const target={id:'orders',key:'orders',name:'Orders',parentId:'',identifier:'id',description:'',lifecycle:[],semanticRefs:[],properties:[{id:'id',key:'id',name:'ID',type:'string',origin:'source',required:true,description:''}]};
 try{
  let snapshot=await ontology.load();snapshot=await ontology.saveModel({...snapshot.model,working:{...snapshot.model.working,objects:[target]}},snapshot.revision);
  let task=await service.create({entry:'upload',files:[{name:'months.xlsx',base64:Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([name,xml])=>[name,strToU8(xml)])))).toString('base64')}]});
  const file=task.files[0];
  const candidates=sheets.map(sheet=>({id:'candidate-'+sheet,kind:'object' as const,definition:{...target,id:'proposed-'+sheet,key:'proposed_'+sheet,properties:[{...target.properties[0],id:'proposed-id'}]},evidence:[{fileId:file.id,sha256:file.sha256,location:{kind:'table' as const,sheet,rowStart:1,rowEnd:1,columnStart:1,columnEnd:1},quote:'id',kind:'inference' as const,explanation:'header'}],rationale:'review',questions:[]}));
  task=await service.submitCandidates(task.id,{revision:task.revision,result:{candidates,questions:[],execution:{provider:'test',model:'test',runId:randomUUID()}}});
  await new ParsedFileRegistrationRepository(ontology).register({requestId:randomUUID(),taskId:task.id,taskRevision:task.revision,modelRevision:snapshot.revision,files:[{fileId:file.id,sheets,includeDocument:false}]});
  task=await repo.get(task.id);snapshot=await ontology.load();
  if(scenario!=='two-sheets'){
   const alias:any=structuredClone((snapshot.model.sources as any[])[0]);alias.id='reviewed-source-alias';delete alias.provenance;delete alias.assetRef.taskId;delete alias.assetRef.fileId;delete alias.entities[0].assetRef.taskId;delete alias.entities[0].assetRef.fileId;
   if(scenario==='dataset-alias'){
    const legacy='legacy-'+randomUUID();await admin`insert into metaontoos_ontology.recognition_data_aliases(workspace_id,id,dataset_id) values(${scope},${legacy},${file.dataSetId!})`;
    alias.assetRef.dataSetId=legacy;alias.entities[0].assetRef.dataSetId=legacy;
   }
   snapshot=await ontology.saveModel({...snapshot.model,sources:[...(snapshot.model.sources as any[]),alias],working:{...snapshot.model.working,bindings:[{id:'reviewed-binding',key:'reviewed_binding',name:'Reviewed manual binding',objectId:target.id,sourceId:alias.id,sourceEntity:sheets[0],sourceKey:'id',mappings:[{propertyId:'id',sourceField:'id'}],extension:'keep'}]}},snapshot.revision);
  }
  const review={resultGeneration:task.runs.at(-1)!.id,edits:Object.fromEntries(candidates.map(c=>[c.id,c.definition])),selected:candidates.map(c=>c.id),decisions:Object.fromEntries(candidates.map(c=>[c.id,{mode:'link-existing' as const,targetObjectId:target.id,sources:[{fileId:file.id,sheet:c.evidence[0].location.sheet,sourceKey:'id',mappings:[{candidatePropertyId:'proposed-id',targetPropertyId:'id',sourceField:'id'}]}]}]))};
  if(scenario!=='two-sheets'){
   const validModel=structuredClone(snapshot.model);
   for(const mutate of [(alias:any)=>{alias.entities[0].assetRef.dataSetId='missing-dataset';},(alias:any)=>{alias.entities[0].assetRef.range.rowStart=3;}]){
    const model=structuredClone(validModel);mutate((model.sources as any[]).find(s=>s.id==='reviewed-source-alias'));snapshot=await ontology.saveModel(model,snapshot.revision);
    await assert.rejects(repo.saveDraft(task.id,{revision:task.revision,step:4,instructions:'',review,modelRevision:snapshot.revision,acknowledgeModelChange:true}),(e:any)=>e.status===422);
    assert.deepEqual(await ontology.load(),snapshot);snapshot=await ontology.saveModel(validModel,snapshot.revision);
   }
   await admin`update metaontoos_ontology.recognition_data_rows set values=${admin.json([''])} where workspace_id=${scope} and dataset_id=${file.dataSetId!} and sheet='January'`;
   await assert.rejects(repo.saveDraft(task.id,{revision:task.revision,step:4,instructions:'',review,modelRevision:snapshot.revision,acknowledgeModelChange:true}),(e:any)=>e.code==='LINK_IDENTITY_INVALID');
   await admin`update metaontoos_ontology.recognition_data_rows set values=${admin.json(['January-001'])} where workspace_id=${scope} and dataset_id=${file.dataSetId!} and sheet='January'`;
  }
  const original=structuredClone(task),before=structuredClone(snapshot);
  task=await repo.saveDraft(task.id,{revision:task.revision,step:4,instructions:'',review,modelRevision:snapshot.revision,acknowledgeModelChange:true});
  const result=await repo.adopt(task.id,task.workflow!.confirmation!);
  assert.deepEqual((await repo.get(task.id)).candidates,original.candidates);assert.deepEqual(result.snapshot.model.working.objects,[target]);
  if(scenario!=='two-sheets'){assert.deepEqual(result.snapshot,before);assert.deepEqual(result.adopted[0].bindingIds,['reviewed-binding']);}
  assert.deepEqual(await createHttpRecognitionService({fetch:async()=>Response.json(result)}).adopt(task.id,task.workflow!.confirmation!),result,'actual HTTP consumer accepts server-resolved alias receipt');
  for(const mutate of [(r:any)=>{r.adopted[0].sourceBindings[0].dataSetId='f'.repeat(64);},(r:any)=>{r.adopted[0].sourceBindings[0].bindings[0].sourceId='wrong-source';},(r:any)=>{r.adopted[0].sourceBindings[0].range.rowStart=9;}]){
   const wrong=structuredClone(result);mutate(wrong);await assert.rejects(createHttpRecognitionService({fetch:async()=>Response.json(wrong)}).adopt(task.id,task.workflow!.confirmation!),/不一致/);
  }
  const information=await ontology.localSources(target.id);
  assert.deepEqual([...new Set(information.objects[0].files.flatMap(f=>f.tableSheets??[]))].sort(),[...sheets].sort());
  assert.ok(information.objects[0].files.every(f=>f.bindingPolicy==='explicit-only'));
  assert.deepEqual(await ontology.bindAdoptedFiles(),result.snapshot);
  const missing=scenario==='two-sheets'?result.adopted[1].bindingIds![0]:'reviewed-binding';
  const changed=await ontology.saveModel({...result.snapshot.model,working:{...result.snapshot.model.working,bindings:result.snapshot.model.working.bindings.filter(b=>b.id!==missing)}},result.snapshot.revision);
  const after=await ontology.localSources(target.id);assert.deepEqual([...new Set(after.objects[0].files.flatMap(f=>f.tableSheets??[]))].sort(),[...sheets].sort());
  await assert.rejects(ontology.bindAdoptedFiles(),(e:any)=>e.code==='EXPLICIT_BINDING_REVIEW_REQUIRED');assert.deepEqual(await ontology.load(),changed);
 }finally{
  service.close();await ontology.close();
  try{await admin.begin(async tx=>{await tx`delete from metaontoos_data.asset_settings where workspace_id=${scope}`;for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;});}finally{await admin.end();}
 }
});
