import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import {createRecognitionAnalyzer} from '../src/recognition/transport.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';

for(const identityCase of ['single','composite','unresolved'] as const)test('database upload, reviewed adoption and reload with '+identityCase+' identity',async()=>{
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const}},scope='test-engine-db-'+randomUUID(),local={...config,workspaceId:scope};
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local),ontology=new OntologyRepository(local);
 const stages:string[]=[],bridgeErrors:unknown[]=[];
 const bridge=createServer(async(req,res)=>{
  try{
   const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
   const body=JSON.parse(Buffer.concat(chunks).toString('utf8')),request=body.engineRequest;
   assert.deepEqual(body.task.files,[],'production bridge gets a bounded profile, never the persisted full rows');
   assert.equal(req.headers['x-metaontoos-account-match'],'fixture_owner');
   stages.push(request.stage);
   const sheet=request.payload.profile?.sheets?.[0]?.name;
   let result;
   if(request.stage==='concepts'){
    assert.ok(sheet);result={schemaVersion:2,name:'设备模型',classes:[{id:'equipment',name:'设备',description:'受控模型响应生成的待确认设备',properties:[{id:'code',name:'设备编号',dataType:'text'},{id:'location',name:'采集地点',dataType:'text'}],identity:identityCase==='single'?['code']:identityCase==='composite'?['code','location']:[],identityStatus:identityCase==='unresolved'?'unresolved':'proposed',identityReason:'设备编号是业务候选身份',labelProperty:'code',accepted:false,evidence:[{kind:'source',detail:'原始设备表头',sheet,columns:['设备编号','采集地']}]}],relationships:[],mappings:[],notes:[],semantics:{context:'台账',questions:[],definitions:[]}};
   }else if(request.stage==='mapping'){
    assert.ok(sheet);result={mappings:[{id:'equipment_mapping',classId:'equipment',sheet,bindings:{code:'设备编号',location:'采集地'},reason:'显式同义字段映射',accepted:false}]};
   }else result={repairs:[]};
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({result,execution:{provider:'fixture-provider',model:'fixture-model',runId:'db-fixture-'+stages.length}}));
  }catch(error){bridgeErrors.push(error);res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({code:'FIXTURE_FAILURE'}));}
 });
 bridge.listen(0,'127.0.0.1');await once(bridge,'listening');
 const analyzer=createRecognitionAnalyzer({origin:`http://127.0.0.1:${(bridge.address() as any).port}`,token:'x'.repeat(40)},{cookie:'metaontoos_session=fixture_owner',accountId:'fixture_owner'});
 assert.equal(analyzer.requiresEngineInput,true);
 const app=await createApp(local,{objectStore:memoryObjectStore().store,recognitionAnalyzer:analyzer}),server=app.getHttpAdapter().getInstance(),headers={authorization:'Bearer '+config.apiToken};
 const request=(method:string,path:string,payload?:any)=>server.inject({method:method as any,url:'/api/ontology/recognition'+path,headers,payload});
 try{
  await shared.load();const initial=await ontology.load();
  const csv=['设备编号,采集地',...Array.from({length:35},(_,i)=>`${String(i+1).padStart(4,'0')},地点${i+1}`)].join('\n');
  const uploaded=await request('POST','/tasks',{entry:'upload',files:[{name:'设备.csv',base64:Buffer.from(csv).toString('base64')}]});assert.equal(uploaded.statusCode,200,uploaded.body);
  let task=uploaded.json();assert.equal(task.files[0].tables[0].rows.length,20);assert.equal(task.files[0].tables[0].dataRowCount,35);
  const analyzed=await request('POST','/tasks/'+task.id+'/analyze',{revision:task.revision,instructions:'按设备编号识别；采集地对应采集地点属性。'});
  assert.equal(analyzed.statusCode,200,analyzed.body);task=analyzed.json();assert.deepEqual(bridgeErrors,[]);assert.equal(task.status,'ready',JSON.stringify(task.error));
  assert.deepEqual(stages.slice(0,2),['concepts','mapping']);assert.equal(task.candidates.length,1);
  const candidate=task.candidates[0],object=candidate.definition,location=object.properties.find((p:any)=>p.name==='采集地点');assert.ok(location);
  assert.equal(object.discovery.quality.fullDataRows,35,'Python diagnostics must see rows beyond the bounded 20-row preview');
  assert.equal(object.discovery.identityStatus,identityCase==='unresolved'?'unresolved':'proposed');assert.equal(object.discovery.accepted,false);
  assert.deepEqual(await ontology.load(),initial,'analysis must not adopt or publish');
  const review={resultGeneration:task.runs.at(-1).id,edits:{[candidate.id]:{...object,name:'人工核对设备'}},selected:[candidate.id]};
  const reviewed=await request('POST','/tasks/'+task.id+'/draft',{revision:task.revision,step:4,instructions:'人工核对完成',review,modelRevision:initial.revision});
  assert.equal(reviewed.statusCode,200,reviewed.body);task=reviewed.json();assert.ok(task.workflow.confirmation);
  assert.deepEqual(await ontology.load(),initial,'persisted human review must still require explicit adoption');
  const adopted=await request('POST','/tasks/'+task.id+'/adopt',task.workflow.confirmation);assert.equal(adopted.statusCode,200,adopted.body);
  const fresh=new OntologyRepository(local);
  try{
   const snapshot=await fresh.load(),reloaded=await new RecognitionRepository(fresh).get(task.id),saved=snapshot.model.working.objects.find(o=>o.id===object.id)!;
   assert.equal(saved.name,'人工核对设备');assert.equal((saved.discovery as any).quality.fullDataRows,35);assert.equal(reloaded.workflow!.status,'completed');assert.equal(snapshot.model.releases.length,0);
   const binding:any=snapshot.model.working.bindings.find(b=>b.objectId===object.id);
   if(identityCase==='single'){
    assert.ok(binding);
    assert.ok(binding.mappings.some((m:any)=>m.propertyId===location.id&&m.sourceField==='采集地'));
    assert.equal(binding.sourceKey,'设备编号');assert.equal(binding.assetRef.fileId,task.files[0].id);
   }else{
    assert.equal(binding,undefined,'unsupported identities must not create an invalid formal binding');
    assert.deepEqual((saved.discovery as any).identity,object.discovery.identity);
    assert.ok((saved.discovery as any).mappings[0].bindings.some((m:any)=>m.propertyId===location.id&&m.sourceField==='采集地'),'pending mapping proposals survive adoption');
   }
  }finally{await fresh.close();}
  // Phase 4 removed `POST /modeling/preview`; the same repository read stays available to the data layer.
  const previewRepo=new OntologyRepository(local);
  try{
   const preview=await previewRepo.preview({objectId:object.id,mode:'local',pagination:{page:2,pageSize:20,target:{taskId:task.id,fileId:task.files[0].id,sheet:'CSV'}}}) as any;
   const table=preview.localData.files[0].tables[0];
   assert.equal(table.pagination.totalRows,35);assert.ok(table.rows.some((r:any)=>r.row===36&&r.values[0]==='0035'&&r.values[1]==='地点35'),'record beyond upload preview remains retrievable from DB after adoption');
  }finally{await previewRepo.close();}
 }finally{
  await app.close();await ontology.close();await shared.close();await new Promise<void>((resolve,reject)=>bridge.close(error=>error?reject(error):resolve()));
  await admin.begin(async tx=>{
   for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','recognition_data_rows','recognition_data_aliases','recognition_data_sets','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);
   await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
   for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
  });await admin.end();
 }
});
