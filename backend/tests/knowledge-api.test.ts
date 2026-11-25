import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {once} from 'node:events';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';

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
  const body={title:'采购制度',content:'采购审批流程。\n\n金额阈值与复核要求。',sourceKind:'manual'};
  const first=await call('POST','/api/knowledge/documents',body);assert.equal(first.statusCode,200,first.body);
  const corrupted=await call('POST','/api/knowledge/documents',{...body,title:'采购制度\ufffd',content:'采购审批流程。\ufffd'});
  assert.equal(corrupted.statusCode,422,corrupted.body);assert.equal(corrupted.json().code,'INVALID_ENCODING');
  const created=first.json();assert.equal(created.reused,false);assert.equal(created.document.chunkCount,2);
  const again=await call('POST','/api/knowledge/documents',body);assert.equal(again.json().reused,true);assert.equal(again.json().document.id,created.document.id,'identical content must not create a second document');
  const hits=await call('POST','/api/knowledge/search',{query:'审批'});assert.ok(hits.json().items.some((item:any)=>item.documentId===created.document.id),'ingested chunks must be searchable immediately');
  const list=await call('GET','/api/knowledge/documents?page=1&pageSize=10');assert.equal(list.statusCode,200,list.body);
  assert.equal(list.json().pagination.total,1);assert.equal(list.json().items[0].chunkCount,2);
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
  const purchase=(await call('POST','/api/knowledge/documents',{title:'采购制度',content:'采购审批流程。'})).json();
  const device=(await call('POST','/api/knowledge/documents',{title:'设备制度',content:'设备维护流程。'})).json();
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
   await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
  });}finally{await admin.end();}
 }
});
