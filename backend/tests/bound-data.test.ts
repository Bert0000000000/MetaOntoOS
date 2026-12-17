import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {persistParsedData,parsedDataSetId} from '../src/data/file-store.ts';
import {sql} from 'drizzle-orm';
import {ensureFileBindings} from '../src/ontology/file-bindings.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {assertSharedAccess} from '../src/shared/domain.ts';
import type {SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';
import {objectPublicationState} from '../../frontend/packages/workbench/src/services/object-publication.ts';
import {createServer} from 'node:http';

/** Actual registered tool consuming production envelopes; only transport/session fixtures are substituted. */
async function summarizePreview(snapshot:unknown,semanticTotal:number,workspaceId:string){
  const {registerMetaOntoOSCharts}=await import(new URL('../../integrations/dsh-workbench/src/metaontoos-chart-host.mjs',import.meta.url).href);
  // The tool reads the kernel's active published model and the data-center semantic object contract;
  // the fake server serves those exact shapes and counts any legacy draft-preview call as a failure.
  const live=snapshot as {model:any;revision:number;updatedAt?:string};
  // ADR 0024: the chart host reads one published type model, never the legacy workspace model.
  // The instance summary then comes from the type-aware semantic object API.
  const typeId='orders';
  const objectType=live.model.working.objects.find((item:any)=>item.id===typeId);
  const definition={modelId:typeId,version:'1',objectTypes:[{id:typeId,name:objectType.name,key:objectType.key,properties:objectType.properties.map((property:any)=>({id:property.id,name:property.name,kind:property.type}))}],relationTypes:[],sections:{source:live.model,snapshot:{revision:live.revision,updatedAt:live.updatedAt??'2026-01-01T00:00:00Z'}}};
  const digest=createHash('sha256').update(JSON.stringify(definition)).digest('hex');
  const record={definition,revision:live.revision,status:'published',digest};
  const model={modelId:typeId,version:'1',digest};
  const semantic={items:semanticTotal>0?[{objectId:'instance-1',typeId:'orders',model,revision:1,values:{id:'001'}}]:[],model,dataRevision:'1',authorizationRevision:'auth',pagination:{page:1,pageSize:1,total:semanticTotal,totalPages:Math.max(1,Math.ceil(semanticTotal/1))}};
  let legacyPreviewCalls=0;
  const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(
    req.url?.startsWith('/api/ontology/kernel/models/')?record
    :req.url?.startsWith('/api/data/semantic/objects')?semantic
    :(legacyPreviewCalls++,'{}')));});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
   const tools=new Map<string,any>(),binding={cookie:'session=fixture',abort:new AbortController()};
   registerMetaOntoOSCharts({effect:(run:()=>unknown)=>run(),tools:{register:(tool:any)=>tools.set(tool.name,tool)}},{config:{origin:`http://127.0.0.1:${(server.address() as any).port}`,token:'fixture',workspaceId},origin:'http://127.0.0.1',bindings:{require:async()=>binding,valid:()=>true}});
   const value=await tools.get('metaontoos_object_instances').execute({objectIds:['orders']},{agent:{id:'fixture'},signal:new AbortController().signal});
   return {value,legacyPreviewCalls:()=>legacyPreviewCalls};
  }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}

test('manual bindings read five persisted rows in draft/local/releases with empty inline records',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-bound-'+randomUUID()},repo=new OntologyRepository(config);
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 try{
  await repo.load();
  const file=(await parseRecognitionFiles([{name:'orders.csv',base64:Buffer.from('id,amount,payment\n001,120000,未付款\n002,80000,未付款\n003,150000,已付款\n004,100000,未付款\n005,100001,未付款').toString('base64')}],{persistRows:true})).files[0];
  const id=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,file));
  const model=emptyModel();
  model.working.objects=[{id:'orders',name:'订单',key:'orders',parentId:'',identifier:'订单号',description:'',lifecycle:[],semanticRefs:[],properties:[
   ...['id','amount','payment'].map(key=>({id:key,key,name:key,type:key==='amount'?'number':'string',origin:'source',required:true,description:''})),
   {id:'review',key:'review_status',name:'复核状态',type:'string',origin:'platform',required:true,description:''}]}];
  const ref={provider:'local-file',taskId:'manual-task',fileId:file.id,dataSetId:parsedDataSetId(file.sha256),sha256:file.sha256,sheet:'CSV'};
  model.sources=[{id:'source',name:'订单文件',status:'available',assetRef:{...ref,sheet:''},entities:[{id:'CSV',fields:['id','amount','payment'],records:[],assetRef:ref}]}];
  model.working.bindings=[{id:'binding',name:'订单映射',objectId:'orders',sourceId:'source',sourceEntity:'CSV',sourceKey:'id',mappings:['id','amount','payment'].map(key=>({propertyId:key,sourceField:key}))}];
  let saved=await repo.saveModel(model,0);
  const draft=await repo.preview({objectId:'orders',mode:'draft'});
  assert.equal(draft.status,'available');
  assert.deepEqual(draft.sources[0].rows.map(row=>row.recordId),['001','002','003','004','005']);
  assert.equal(draft.sources[0].rows.reduce((sum,row)=>sum+Number(row.values.amount),0),550001);
  assert.deepEqual(draft.sources[0].missingFields,[]);
  await repo.withBoundObjectReader({objectId:'orders',mode:'draft'},async reader=>{
   const rows:any[]=[];const result=await reader.scan({batchSize:2,maxRows:100},async batch=>{rows.push(...batch);});
   assert.equal(result.complete,true);assert.equal(result.totalRows,5);assert.equal(rows[0].rawValues.amount,'120000');assert.equal(rows[0].values.id,'001');
   assert.equal(rows[0].provenance.dataSetId,id);
   await assert.rejects(reader.scan({maxRows:4},async()=>{}),/limit|上限/);
  });
  const local=await repo.preview({objectId:'orders',mode:'local'});
  assert.equal(local.localData!.files[0].dataSetId,id);
  assert.equal(local.localData!.files[0].tables[0].dataRowCount,5);
  const review=await repo.check({kind:'object',objectId:'orders'});
  saved=await repo.command({type:'publish-object',objectId:'orders',version:'1.0',scope:'test',changeNote:'pin manual source',reviewToken:review.reviewToken},saved.revision);
  const release=structuredClone(saved.model.releases.at(-1)!);
  assert.equal(release.localSource!.files[0].dataSetId,id);
  await t.test('manual publication immediately has no unpublished changes',()=>{
   assert.equal(objectPublicationState(saved.model,'orders').status,'published');
   assert.equal(objectPublicationState(saved.model,'orders').hasUnpublishedChanges,false);
   assert.deepEqual(saved.model.working,model.working);
   assert.deepEqual(saved.model.sources,model.sources);
  });
  const changed=structuredClone(saved.model);(changed.sources as any[])[0].entities[0].assetRef.sha256='b'.repeat(64);
  saved=await repo.saveModel(changed,saved.revision);
  assert.equal((await repo.preview({objectId:'orders',mode:'draft'})).status,'unavailable');
  assert.equal((await repo.preview({objectId:'orders',mode:'local'})).status,'unavailable');
  const fresh=new OntologyRepository(config);
  try{const published=await fresh.preview({objectId:'orders',version:'1.0'});assert.equal(published.status,'available');assert.deepEqual(published.sources,[]);assert.equal(published.localData!.files[0].tables[0].dataRowCount,5);}finally{await fresh.close();}
  assert.deepEqual((await repo.load()).model.releases.at(-1),release);
  const restore=async()=>{const next=structuredClone(saved.model);next.sources=[...structuredClone(model.sources as any[]),...(next.sources as any[]).filter(source=>!(model.sources as any[]).some(original=>original.id===source.id))];next.working=structuredClone(model.working);saved=await repo.saveModel(next,saved.revision);};
  await restore();
  await t.test('an unbound object cannot claim a complete zero-row scan',async()=>{
   const next=structuredClone(saved.model);next.working.bindings=[];saved=await repo.saveModel(next,saved.revision);
   await assert.rejects(repo.withBoundObjectReader({objectId:'orders',mode:'draft'},reader=>reader.scan({maxRows:10},async()=>{})),(error:any)=>error.code==='BOUND_OBJECT_UNBOUND');
  });
  await restore();
  await t.test('reader cannot escape its authorized transaction and scan exposes ambiguous business identities',async()=>{
   const escaped=await repo.withBoundObjectReader({objectId:'orders',mode:'draft'},async reader=>reader);
   await assert.rejects(escaped.readPage('binding',{offset:0,limit:1}),(error:any)=>error.code==='BOUND_READER_CLOSED');
   const duplicate=structuredClone(file);duplicate.sha256='e'.repeat(64);duplicate.tables[0].rows[2].values[0]='001';duplicate.tables[0].rows[3].values[0]='';
   const duplicateId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,duplicate));
   const next=structuredClone(saved.model);(next.sources as any[])[0].assetRef={...ref,dataSetId:duplicateId,sha256:duplicate.sha256,sheet:''};(next.sources as any[])[0].entities[0].assetRef={...ref,dataSetId:duplicateId,sha256:duplicate.sha256};saved=await repo.saveModel(next,saved.revision);
   await repo.withBoundObjectReader({objectId:'orders',mode:'draft'},async reader=>{const result=await reader.scan({maxRows:10},async()=>{});assert.deepEqual(result.duplicateRecordIds,['001']);assert.equal(result.missingIdentityRows,1);});
  });
  await restore();
  await t.test('hidden data fields and revocation gate all modes and internal scan while definitions remain readable',async()=>{
   const shared=new SharedRepository(config);
   const guarded=new OntologyRepository(config,async(tx,action,scope)=>{
    const [row]=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${scope.workspaceId} for share`) as unknown as {state:SharedState}[];
    assertSharedAccess(row.state,scope.principalId??scope.operatorId,'ontology',action);
   });
   try{
    let state=(await shared.load()).state;
    const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
    const grants=(hiddenFields:string[])=>[{resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]},{resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields}];
    await command('role-save',{id:'reader',name:'reader',grants:grants(['amount'])});await command('role-publish',{id:'reader'});
    await command('member-save',{id:'reader',name:'reader',kind:'human',email:'bound@example.test',roleIds:['reader'],delegateId:''});
    const actor=guarded.forActor({principalId:'reader',createdAt:new Date().toISOString()});
    // Frozen releases contain file receipts, so use a definitions-only workspace revision here.
    for(const mode of ['draft','local','published'] as const)await assert.rejects(actor.preview({objectId:'orders',mode}),(error:any)=>error.code==='DATA_FULL_READ_REQUIRED');
    await assert.rejects(actor.withBoundObjectReader({objectId:'orders',mode:'draft'},reader=>reader.scan({maxRows:10},async()=>{})),(error:any)=>error.code==='DATA_FULL_READ_REQUIRED');
    await command('role-save',{id:'reader',name:'reader',grants:grants([])});await command('role-publish',{id:'reader'});
    await actor.withBoundObjectReader({objectId:'orders',mode:'draft'},async reader=>{assert.equal((await reader.scan({maxRows:10},async()=>{})).totalRows,5);});
    await command('role-save',{id:'reader',name:'reader',grants:[grants([])[0]]});await command('role-publish',{id:'reader'});
    await assert.rejects(actor.withBoundObjectReader({objectId:'orders',mode:'draft'},reader=>reader.scan({maxRows:10},async()=>{})),(error:any)=>error.status===403);
   }finally{await guarded.close();await shared.close();}
  });
  await t.test('canonical alias duplicates do not multiply facts or overwrite manual mappings',async()=>{
   const duplicate=structuredClone(saved.model);duplicate.working.bindings.push({...structuredClone(duplicate.working.bindings[0]),id:'alias-binding',assetRef:{...ref,dataSetId:id}});
   saved=await repo.saveModel(duplicate,saved.revision);
   await repo.withBoundObjectReader({objectId:'orders',mode:'draft'},async reader=>{const rows:any[]=[];const result=await reader.scan({maxRows:5},async batch=>{rows.push(...batch);});assert.equal(result.totalRows,5);assert.equal(reader.sources.length,1);assert.equal(rows[0].provenance.bindingIds.length,2);});
   const information=await repo.localSources('orders');
   information.objects[0].files[0].tables=file.tables;
   const rebound=ensureFileBindings(saved.model,information.objects);
   assert.deepEqual(rebound.working.bindings[0],saved.model.working.bindings[0],'manual keys/mappings/provider stay user-owned during automatic adoption repair');
  });
  await restore();
  await t.test('distinct overlapping effective ranges preserve scopes and scan their proven coordinate union once',async()=>{
   const part=structuredClone(file);part.tables[0].rows=part.tables[0].rows.slice(0,4);part.tables[0].rowCount=4;
   const partId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,part,[{sheet:'CSV',headerRow:1,rowStart:2,rowEnd:4}]));
   assert.notEqual(partId,id);
   const overlap=structuredClone(saved.model);(overlap.sources as any[]).push({id:'partial',name:'部分范围',status:'available',entities:[{id:'CSV',fields:['id','amount','payment'],records:[],assetRef:{...ref,dataSetId:partId}}]});overlap.working.bindings.push({...structuredClone(overlap.working.bindings[0]),id:'partial-binding',sourceId:'partial'});
   (overlap.working.bindings[1].mappings as unknown[]).reverse();
   saved=await repo.saveModel(overlap,saved.revision);
   await repo.withBoundObjectReader({objectId:'orders',mode:'draft'},async reader=>{assert.equal(reader.sources.length,2);const rows:any[]=[];const result=await reader.scan({batchSize:2,maxRows:20},async batch=>{rows.push(...batch);});assert.equal(result.totalRows,5);assert.equal(rows.reduce((sum,row)=>sum+row.values.amount,0),550001);});
   const conflict=structuredClone(saved.model);(conflict.working.bindings[1].mappings as any[])[1].sourceField='id';saved=await repo.saveModel(conflict,saved.revision);
   await assert.rejects(repo.withBoundObjectReader({objectId:'orders',mode:'draft'},reader=>reader.scan({maxRows:20},async()=>{})),(error:any)=>error.code==='BOUND_OVERLAP_AMBIGUOUS');
  });
  await restore();
  await t.test('disabled assets, missing datasets, wrong SHA and sheet never report true empty',async()=>{
   await repo.withRecognitionTransaction(tx=>tx.execute(sql`insert into metaontoos_data.asset_settings(workspace_id,dataset_id,kind,sheet,name,description,status,revision,updated_by) values(${config.workspaceId},${id},'table','CSV','订单','','disabled',1,${config.operatorId})`));
   try{for(const mode of ['draft','local','published'] as const)await assert.rejects(repo.preview({objectId:'orders',mode}),(error:any)=>error.code==='ASSET_DISABLED');}
   finally{await admin`delete from metaontoos_data.asset_settings where workspace_id=${config.workspaceId}`;}
   for(const patch of [{dataSetId:'f'.repeat(64)},{sha256:'f'.repeat(64)},{sheet:'missing'},{rowEnd:3},{workspaceId:'foreign'}]){
    const invalid=structuredClone(saved.model);(invalid.sources as any[])[0].assetRef={...ref,...patch,sheet:patch.sheet??''};(invalid.sources as any[])[0].entities[0].assetRef={...ref,...patch};
    saved=await repo.saveModel(invalid,saved.revision);
    for(const mode of ['draft','local'] as const)assert.equal((await repo.preview({objectId:'orders',mode})).status,'unavailable',JSON.stringify(patch));
    await assert.rejects(repo.withBoundObjectReader({objectId:'orders',mode:'draft'},reader=>reader.scan({maxRows:20},async()=>{})),(error:any)=>error.code==='DATA_INCOMPLETE');
    await restore();
   }
  });
  await t.test('batched scan preserves exact decimals and non-first column coordinates beyond 100 rows',async()=>{
   const extended=structuredClone(file);extended.sha256='c'.repeat(64);const table=extended.tables[0];
   table.columnStart=2;table.columns=table.columns.map(column=>({...column,column:column.column+1}));
   table.rows=[{row:1,values:['ignored','id','amount','payment']},...Array.from({length:105},(_,index)=>({row:index+2,values:['ignore',String(index).padStart(3,'0'),index===0?'9007199254740993.01':'0.10','未付款']}))];table.rowCount=106;
   const extendedId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,extended));
   const next=structuredClone(saved.model);(next.sources as any[])[0].assetRef={...ref,dataSetId:extendedId,sha256:extended.sha256,sheet:''};(next.sources as any[])[0].entities[0].assetRef={...ref,dataSetId:extendedId,sha256:extended.sha256};saved=await repo.saveModel(next,saved.revision);
   await repo.withBoundObjectReader({objectId:'orders',mode:'draft'},async reader=>{const rows:any[]=[];const result=await reader.scan({maxRows:200,batchSize:37},async batch=>{rows.push(...batch);});assert.equal(result.totalRows,105);assert.equal(rows[0].rawValues.amount,'9007199254740993.01');assert.equal(rows[104].rawValues.amount,'0.10');assert.equal(rows[0].recordId,'000');});
   const review=await repo.check({kind:'object',objectId:'orders'});
   saved=await repo.command({type:'publish-object',objectId:'orders',version:'2.0',scope:'test',changeNote:'second pin',reviewToken:review.reviewToken,acknowledgeBreaking:true},saved.revision);
   assert.equal((await repo.preview({objectId:'orders',version:'2.0'})).localData!.files[0].tables[0].dataRowCount,105);
   assert.equal((await repo.preview({objectId:'orders',version:'1.0'})).localData!.files[0].tables[0].dataRowCount,5);
  });
  await restore();
  await t.test('true empty and saved sample remain distinct',async()=>{
   const empty=structuredClone(file);empty.sha256='d'.repeat(64);empty.tables[0].rows=empty.tables[0].rows.slice(0,1);empty.tables[0].rowCount=1;
   const emptyId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,empty));
   const next=structuredClone(saved.model);(next.sources as any[])[0].assetRef={...ref,dataSetId:emptyId,sha256:empty.sha256,sheet:''};(next.sources as any[])[0].entities[0].assetRef={...ref,dataSetId:emptyId,sha256:empty.sha256};saved=await repo.saveModel(next,saved.revision);
   for(const mode of ['draft','local'] as const)assert.equal((await repo.preview({objectId:'orders',mode})).status,'empty');
   await repo.withBoundObjectReader({objectId:'orders',mode:'draft'},async reader=>{assert.equal((await reader.scan({maxRows:5},async()=>{})).totalRows,0);});
   await admin`update metaontoos_ontology.recognition_data_sets set metadata=jsonb_set(metadata,'{tables,0,scope}','"saved-sample"') where workspace_id=${config.workspaceId} and id=${emptyId}`;
   await assert.rejects(repo.withBoundObjectReader({objectId:'orders',mode:'draft'},reader=>reader.scan({maxRows:5},async()=>{})),(error:any)=>error.code==='DATA_INCOMPLETE');
  });
  await restore();
  await t.test('empty rows cannot hide missing mapped columns, and malformed typed values do not become zero',async()=>{
   const broken=structuredClone(file);broken.sha256='1'.repeat(64);broken.tables[0].rows=broken.tables[0].rows.slice(0,1);broken.tables[0].rowCount=1;broken.tables[0].columns=broken.tables[0].columns.filter(column=>column.name!=='amount');
   const brokenId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,broken));
   const next=structuredClone(saved.model);(next.sources as any[])[0].assetRef={...ref,dataSetId:brokenId,sha256:broken.sha256,sheet:''};(next.sources as any[])[0].entities[0].assetRef={...ref,dataSetId:brokenId,sha256:broken.sha256};saved=await repo.saveModel(next,saved.revision);
   const preview=await repo.preview({objectId:'orders',mode:'draft'});assert.equal(preview.status,'missing-field');assert.deepEqual(preview.sources[0].missingFields,['amount']);
   await assert.rejects(repo.withBoundObjectReader({objectId:'orders',mode:'draft'},reader=>reader.scan({maxRows:5},async()=>{})),(error:any)=>error.code==='BOUND_FIELD_MISSING');
   await restore();
   const malformed=structuredClone(file);malformed.sha256='2'.repeat(64);malformed.tables[0].rows[1].values[1]='not-a-number';
   const malformedId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,malformed));
   const invalid=structuredClone(saved.model);(invalid.sources as any[])[0].assetRef={...ref,dataSetId:malformedId,sha256:malformed.sha256,sheet:''};(invalid.sources as any[])[0].entities[0].assetRef={...ref,dataSetId:malformedId,sha256:malformed.sha256};saved=await repo.saveModel(invalid,saved.revision);
   await assert.rejects(repo.withBoundObjectReader({objectId:'orders',mode:'draft'},reader=>reader.scan({maxRows:5},async()=>{})),(error:any)=>error.code==='BOUND_VALUE_INVALID');
  });
  await restore();
  await t.test('automatic publication preserves draft definitions while genuine dataset/range/mapping edits remain modified',async()=>{
   const next=structuredClone(saved.model);next.working.objects.push({...structuredClone(next.working.objects[0]),id:'automatic',key:'automatic'});
   const withBindings=ensureFileBindings(next,[{objectId:'automatic',files:[{...local.localData!.files[0],tables:file.tables}]}]);
   saved=await repo.saveModel(withBindings,saved.revision);
   const before=structuredClone(saved.model),check=await repo.check({kind:'object',objectId:'automatic'});
   saved=await repo.command({type:'publish-object',objectId:'automatic',version:'1.0',scope:'test',changeNote:'automatic pin',reviewToken:check.reviewToken},saved.revision);
   assert.equal(objectPublicationState(saved.model,'automatic').status,'published');
   assert.equal(objectPublicationState(saved.model,'automatic').hasUnpublishedChanges,false);
   assert.deepEqual(saved.model.working,before.working);assert.deepEqual(saved.model.sources,before.sources);
   assert.deepEqual(saved.model.releases.slice(0,-1),before.releases);
   for(const kind of ['dataset','range','mapping']){
    const edited=structuredClone(saved.model),binding=edited.working.bindings.find(binding=>binding.objectId==='automatic')!;
    if(kind==='mapping')(binding.mappings as any[])[0].sourceField='payment';
    else{const source=(edited.sources as any[]).find(source=>source.id===binding.sourceId),entity=source.entities.find((entity:any)=>entity.id===binding.sourceEntity);if(kind==='dataset')entity.assetRef.dataSetId='f'.repeat(64);else entity.assetRef.range={rowStart:3,rowEnd:4};}
    assert.equal(objectPublicationState(edited,'automatic').status,'modified',kind);
   }
  });
  await restore();
  await t.test('chart instance summaries come from the data-center semantic contract and never inflate legacy draft totals',async()=>{
   const partial=structuredClone(file);partial.tables[0].rows=partial.tables[0].rows.slice(0,4);partial.tables[0].rowCount=4;
   const partialId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,partial,[{sheet:'CSV',headerRow:1,rowStart:2,rowEnd:4}]));
   const next=structuredClone(saved.model),source=(next.sources as any[])[0];source.mode='file';source.assetRef={...ref,dataSetId:partialId,sheet:''};source.entities[0].assetRef={...ref,dataSetId:partialId};
   saved=await repo.saveModel(next,saved.revision);
   const positive=await summarizePreview(saved,3,config.workspaceId);
   assert.equal(positive.value.objects[0].data.totalRows,3,'the tool reports the semantic contract count');
   assert.equal(positive.value.provenance.instances,'data-center:semantic-object-contract');
   assert.equal(positive.legacyPreviewCalls(),0,'the tool never calls the legacy draft preview');
   const receiptFile={...local.localData!.files[0],taskId:'receipt-task',tableSheets:['CSV'],textBlockIds:[]};
   await repo.withRecognitionTransaction(async tx=>{
    await tx.execute(sql`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${config.workspaceId},'receipt-task',0,'{}')`);
    const result={adopted:[{kind:'object',id:'orders',candidateId:'fixture'}],localSources:[{objectId:'orders',files:[receiptFile]}],snapshot:{updatedAt:'2026-01-01T00:00:00Z'}};
    await tx.execute(sql`insert into metaontoos_ontology.recognition_adoptions(workspace_id,task_id,request_id,payload_hash,result) values(${config.workspaceId},'receipt-task','receipt','fixture',${JSON.stringify(result)}::jsonb)`);
   });
   const check=await repo.check({kind:'object',objectId:'orders'});
   saved=await repo.command({type:'publish-object',objectId:'orders',version:'3.0',scope:'test',changeNote:'partial source with retained evidence',reviewToken:check.reviewToken,acknowledgeBreaking:true},saved.revision);
   for(const mode of ['local','published'] as const){
    const preview=await repo.preview({objectId:'orders',mode,...(mode==='published'?{version:'3.0'}:{})});
    assert.deepEqual(preview.localData!.files.map(file=>file.tables[0].dataRowCount).sort(),[3,5]);
    const summary=await summarizePreview(saved,0,config.workspaceId);
    assert.equal(summary.value.objects[0].data.totalRows,0,'the semantic contract owns the instance count, not the legacy draft files');
    assert.equal(summary.value.objects[0].data.filesAvailable,false,'raw file evidence is explicitly unavailable in this contract');
    assert.equal(summary.legacyPreviewCalls(),0,mode);
    assert.equal(preview.localData!.boundDataComplete,false,mode);
    await repo.withBoundObjectReader({objectId:'orders',mode:mode==='local'?'draft':'published',version:mode==='published'?'3.0':undefined},async reader=>{assert.equal((await reader.scan({maxRows:10},async()=>{})).totalRows,3);});
   }
  });
 }finally{
  await repo.close();
  await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[config.workspaceId]);await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[config.workspaceId]);await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});
  await admin.end();
 }
});
