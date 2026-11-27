import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {once} from 'node:events';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {assetIdentity} from '../src/data/domain.ts';

async function ensureOntologyWorkspace(admin:ReturnType<typeof postgres>,scope:string,operatorId:string){
 await admin`insert into metaontoos_ontology.workspaces(id,operator_id,revision,snapshot) values(${scope},${operatorId},0,'{}') on conflict (id) do update set operator_id=excluded.operator_id`;
}
async function seedDataset(admin:ReturnType<typeof postgres>,scope:string,name:string,operatorId:string){
 const source=randomUUID(),id=randomBytes(32).toString('hex');
 await ensureOntologyWorkspace(admin,scope,operatorId);
 await admin`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${scope},${source}::uuid,${randomUUID()}::uuid,'knowledge-source-fixture',${admin.json({name})})`;
 await admin`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,revision,creation_request_id,creation_fingerprint,payload) values(${scope},${id},${source}::uuid,3,${randomUUID()}::uuid,'knowledge-source-fixture',${admin.json({name,status:'active'})})`;
 return id;
}
async function seedAsset(admin:ReturnType<typeof postgres>,scope:string,sheet:string,operatorId:string){
 const datasetId=randomBytes(32).toString('hex'),sha256=randomBytes(32).toString('hex');
 await ensureOntologyWorkspace(admin,scope,operatorId);
 await admin`insert into metaontoos_ontology.recognition_data_sets(workspace_id,id,sha256,metadata) values(${scope},${datasetId},${sha256},${admin.json({tables:[{sheet}],blocks:[]})})`;
 await admin`insert into metaontoos_data.asset_settings(workspace_id,dataset_id,kind,sheet,name,description,status,revision,updated_by) values(${scope},${datasetId},'table',${sheet},${'采购台账'},'', 'active',1,'knowledge-test')`;
 return assetIdentity(datasetId,'table',sheet);
}

test('knowledge search is reachable over HTTP, escapes LIKE and masks hidden or denied fields',async()=>{
 const config={...await readConfig(),workspaceId:`test-knowledge-${randomUUID()}`},scope=config.workspaceId;
 const app=await createApp(config),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
 const shared=new SharedRepository(config);
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const documentId=randomUUID(),chunkId=randomUUID();
 try{
  let state=(await shared.load()).state;
  await admin`insert into metaontoos_knowledge.documents(workspace_id,id,source_kind,source_ref,title) values(${scope},${documentId}::uuid,'manual','test','采购制度')`;
  await admin`insert into metaontoos_knowledge.chunks(workspace_id,id,document_id,ordinal,text,chunking_version) values(${scope},${chunkId}::uuid,${documentId}::uuid,0,'本制度规定采购审批流程与金额阈值。','v1')`;
  const search=(query:string)=>server.inject({method:'POST',url:'/api/knowledge/search',headers,payload:{query}});
  const hit=await search('采购');assert.equal(hit.statusCode,200,hit.body);
  assert.equal(hit.json().items.length,1);assert.equal(hit.json().items[0].title,'采购制度');assert.match(hit.json().items[0].text,/采购审批/);
  assert.deepEqual((await search('%')).json().items,[],'LIKE metacharacters match themselves');
  const unconfigured=await server.inject({method:'POST',url:'/api/knowledge/similar',headers,payload:{query:'采购'}});
  assert.equal(unconfigured.statusCode,422,unconfigured.body);assert.equal(unconfigured.json().code,'EMBEDDING_NOT_CONFIGURED');
  const combined=await server.inject({method:'POST',url:'/api/knowledge/combined',headers,payload:{query:'采购'}});
  assert.equal(combined.statusCode,200,combined.body);const combinedBody=combined.json();
  assert.deepEqual(combinedBody.lexical,{configured:true});assert.deepEqual(combinedBody.semantic.configured,false);assert.equal(combinedBody.semantic.reason,'EMBEDDING_NOT_CONFIGURED');
  assert.equal(combinedBody.items.length,1);assert.deepEqual(combinedBody.items[0].matchedBy,['lexical']);assert.equal(combinedBody.items[0].distance,null);
  const command=async(action:string,payload:any)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  const hiddenRole='knowledge-hidden-'+randomUUID();
  await command('role-save',{id:hiddenRole,name:'隐藏正文',grants:[{resourceId:'knowledge',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['text']}]});
  await command('role-publish',{id:hiddenRole});
  await command('member-save',{id:config.operatorId,name:'工作台操作员',kind:'human',email:'',roleIds:['administrator',hiddenRole],delegateId:''});
  const masked=(await search('采购')).json();assert.equal(masked.items[0].text,null);assert.equal(masked.items[0].hidden,true);assert.equal(masked.items[0].title,'采购制度');
  const combinedMasked=(await server.inject({method:'POST',url:'/api/knowledge/combined',headers,payload:{query:'采购'}})).json();
  assert.equal(combinedMasked.items[0].text,null);assert.equal(combinedMasked.items[0].hidden,true);assert.equal(combinedMasked.items[0].title,'采购制度');
  const denyRole='knowledge-deny-'+randomUUID();
  await command('role-save',{id:denyRole,name:'拒绝知识库',grants:[{resourceId:'knowledge',actions:['read'],effect:'deny',recordScope:'all',hiddenFields:[]}]});
  await command('role-publish',{id:denyRole});
  await command('member-save',{id:config.operatorId,name:'工作台操作员',kind:'human',email:'',roleIds:['administrator',hiddenRole,denyRole],delegateId:''});
  const denied=await search('采购');assert.equal(denied.statusCode,403,denied.body);assert.equal(denied.json().code,'FORBIDDEN');
 } finally {
  await app.close();await shared.close();
  try{await admin.begin(async tx=>{
   await tx`delete from metaontoos_knowledge.chunks where workspace_id=${scope}`;
   await tx`delete from metaontoos_knowledge.documents where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
  });}finally{await admin.end();}
 }
});
test('a document is chunked once, searchable immediately, listed and write-protected',async()=>{
 const config={...await readConfig(),workspaceId:`test-knowledge-ingest-${randomUUID()}`},scope=config.workspaceId;
 const shared=new SharedRepository(config);let state=(await shared.load()).state;
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const app=await createApp(config),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
 const call=(method:string,url:string,payload?:Record<string,unknown>)=>server.inject({method:method as any,url,headers,payload});
 try{
  const datasetA=await seedDataset(admin,scope,'采购数据集',config.operatorId),datasetB=await seedDataset(admin,scope,'设备数据集',config.operatorId),assetId=await seedAsset(admin,scope,'采购台账',config.operatorId);
  const source={kind:'dataset',id:datasetA} as const;
  const body={title:'采购制度',content:'采购审批流程。\n\n金额阈值与复核要求。',source};
  const first=await call('POST','/api/knowledge/documents',body);assert.equal(first.statusCode,200,first.body);
  const corrupted=await call('POST','/api/knowledge/documents',{...body,title:'采购制度\ufffd',content:'采购审批流程。\ufffd'});
  assert.equal(corrupted.statusCode,422,corrupted.body);assert.equal(corrupted.json().code,'INVALID_ENCODING');
  const created=first.json();assert.equal(created.reused,false);assert.equal(created.document.chunkCount,2);
  assert.equal(created.document.sourceKind,'dataset');assert.equal(created.document.sourceId,datasetA);assert.match(created.document.sourceDigest,/^[a-f0-9]{64}$/);
  const again=await call('POST','/api/knowledge/documents',body);assert.equal(again.json().reused,true);assert.equal(again.json().document.id,created.document.id,'identical content must not create a second document');
  const hits=await call('POST','/api/knowledge/search',{query:'审批'});assert.ok(hits.json().items.some((item:any)=>item.documentId===created.document.id),'ingested chunks must be searchable immediately');
  const list=await call('GET','/api/knowledge/documents?page=1&pageSize=10');assert.equal(list.statusCode,200,list.body);
  assert.equal(list.json().pagination.total,1);assert.equal(list.json().items[0].chunkCount,2);assert.equal(list.json().items[0].sourceKind,'dataset');assert.equal(list.json().items[0].sourceId,datasetA);assert.equal(list.json().items[0].sourceDigest,created.document.sourceDigest);
  const noSource=await call('POST','/api/knowledge/documents',{title:'手工入库',content:'没有数据中心来源。'});assert.equal(noSource.statusCode,422,noSource.body);assert.equal(noSource.json().code,'KNOWLEDGE_SOURCE_REQUIRED');
  const legacySource=await call('POST','/api/knowledge/documents',{title:'手工入库',content:'没有数据中心来源。',sourceKind:'manual'});assert.equal(legacySource.statusCode,422,legacySource.body);assert.equal(legacySource.json().code,'INVALID_DOCUMENT');
  for(const [reference,code] of [[{kind:'table',id:datasetA},'INVALID_KNOWLEDGE_SOURCE'],[{kind:'dataset',id:'f'.repeat(64)},'KNOWLEDGE_SOURCE_NOT_FOUND'],[{kind:'asset',id:assetIdentity('a'.repeat(64),'table','不存在')},'KNOWLEDGE_SOURCE_NOT_FOUND']] as const){
   const rejected=await call('POST','/api/knowledge/documents',{title:'非法来源',content:'来源校验。',source:reference});assert.equal(rejected.statusCode,422,rejected.body);assert.equal(rejected.json().code,code);
  }
  const conflict=await call('POST','/api/knowledge/documents',{...body,source:{kind:'dataset',id:datasetB}});assert.equal(conflict.statusCode,409,conflict.body);assert.equal(conflict.json().code,'KNOWLEDGE_SOURCE_CONFLICT');
  const assetIngest=await call('POST','/api/knowledge/documents',{title:'采购台账说明',content:'采购台账字段说明。',source:{kind:'asset',id:assetId}});assert.equal(assetIngest.statusCode,200,assetIngest.body);
  assert.equal(assetIngest.json().document.sourceKind,'asset');assert.equal(assetIngest.json().document.sourceId,assetId);assert.match(assetIngest.json().document.sourceDigest,/^[a-f0-9]{64}$/);
  const [stored]=await admin`select (select count(*)::int from metaontoos_knowledge.documents where workspace_id=${scope}) as documents,(select count(*)::int from metaontoos_data.integration_datasets where workspace_id=${scope}) as datasets,(select count(*)::int from metaontoos_data.asset_settings where workspace_id=${scope}) as assets,(select count(*)::int from metaontoos_ontology.recognition_data_sets where workspace_id=${scope}) as recognition`;
  assert.deepEqual(stored,{documents:2,datasets:2,assets:1,recognition:1},'knowledge ingest only writes knowledge tables and never mutates Data Center rows');
  const command=async(action:string,payload:any)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  const deniedRole='knowledge-write-deny-'+randomUUID();
  await command('role-save',{id:deniedRole,name:'禁止入库',grants:[{resourceId:'knowledge',actions:['write'],effect:'deny',recordScope:'all',hiddenFields:[]}]});
  await command('role-publish',{id:deniedRole});
  await command('member-save',{id:config.operatorId,name:'工作台操作员',kind:'human',email:'',roleIds:['administrator',deniedRole],delegateId:''});
  const denied=await call('POST','/api/knowledge/documents',{...body,title:'另一份',content:'另一段文本'});assert.equal(denied.statusCode,403,denied.body);
 }finally{
  await app.close();await shared.close();
  try{await admin.begin(async tx=>{
   await tx`delete from metaontoos_knowledge.citations where workspace_id=${scope}`;
   await tx`delete from metaontoos_knowledge.chunks where workspace_id=${scope}`;
   await tx`delete from metaontoos_knowledge.documents where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.asset_settings where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.integration_datasets where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.http_sources where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.recognition_data_sets where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
   await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
  });}finally{await admin.end();}
 }
});
test('configured embeddings are stored on ingest and power similarity search',async()=>{
 const provider=createServer(async(req,res)=>{const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));const vector=(value:string)=>value.includes('采购')?[1,0,0,0]:value.includes('设备')?[0,1,0,0]:[0,0,1,0];res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:body.input.map((value:string,index:number)=>({index,embedding:vector(value)}))}));});
 provider.listen(0,'127.0.0.1');await once(provider,'listening');const port=(provider.address() as any).port;
 const config={...await readConfig(),workspaceId:`test-knowledge-embed-${randomUUID()}`,embedding:{origin:`http://127.0.0.1:${port}`,apiKey:'test-key',model:'fake-4',dimension:4,metric:'cosine' as const}},scope=config.workspaceId;
 const shared=new SharedRepository(config);await shared.load();
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const app=await createApp(config),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
 const call=(method:string,url:string,payload?:Record<string,unknown>)=>server.inject({method:method as any,url,headers,payload});
 try{
  const datasetId=await seedDataset(admin,scope,'嵌入检索数据集',config.operatorId),source={kind:'dataset',id:datasetId} as const;
  const purchase=(await call('POST','/api/knowledge/documents',{title:'采购制度',content:'采购审批流程。',source})).json();
  const device=(await call('POST','/api/knowledge/documents',{title:'设备制度',content:'设备维护流程。',source})).json();
  assert.equal(purchase.document.chunkCount,1);assert.equal(device.document.chunkCount,1);
  const [stored]=await admin`select count(*)::int as n from metaontoos_knowledge.embeddings where workspace_id=${scope}`;
  assert.equal(stored.n,2,'each chunk receives one embedding');
  const similar=await call('POST','/api/knowledge/similar',{query:'采购'});assert.equal(similar.statusCode,200,similar.body);
  assert.equal(similar.json().items[0].documentId,purchase.document.id);assert.ok(similar.json().items[0].distance<0.01);
  assert.equal(similar.json().model,'fake-4');assert.equal(similar.json().dimension,4);assert.equal(similar.json().metric,'cosine');
  const combined=await call('POST','/api/knowledge/combined',{query:'采购'});assert.equal(combined.statusCode,200,combined.body);
  const combinedBody=combined.json();assert.equal(combinedBody.semantic.configured,true);assert.equal(combinedBody.semantic.model,'fake-4');
  const purchaseHit=combinedBody.items.find((item:any)=>item.documentId===purchase.document.id);
  assert.ok(purchaseHit);assert.ok(purchaseHit.matchedBy.includes('semantic'));assert.ok(purchaseHit.matchedBy.includes('lexical'));assert.ok(purchaseHit.distance<0.01);
  const other=await call('POST','/api/knowledge/similar',{query:'设备'});
  assert.equal(other.json().items[0].documentId,device.document.id);
  let state=(await shared.load()).state;
  const command=async(action:string,payload:any)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  const hiddenRole='knowledge-embed-hidden-'+randomUUID();
  await command('role-save',{id:hiddenRole,name:'隐藏正文',grants:[{resourceId:'knowledge',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['text']}]});
  await command('role-publish',{id:hiddenRole});
  await command('member-save',{id:config.operatorId,name:'工作台操作员',kind:'human',email:'',roleIds:['administrator',hiddenRole],delegateId:''});
  const masked=(await call('POST','/api/knowledge/similar',{query:'采购'})).json();
  assert.equal(masked.items[0].text,null);assert.equal(masked.items[0].hidden,true);assert.equal(masked.items[0].title,'采购制度');
 }finally{
  await app.close();await shared.close();provider.close();
  try{await admin.begin(async tx=>{
   for(const table of ['embeddings','citations','chunks','documents'])await tx.unsafe(`delete from metaontoos_knowledge.${table} where workspace_id=$1`,[scope]);
   await tx`delete from metaontoos_data.integration_datasets where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.http_sources where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
   await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
  });}finally{await admin.end();}
 }
});
