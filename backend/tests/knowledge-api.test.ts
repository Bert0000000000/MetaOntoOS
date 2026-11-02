import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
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
  const command=async(action:string,payload:any)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  const hiddenRole='knowledge-hidden-'+randomUUID();
  await command('role-save',{id:hiddenRole,name:'隐藏正文',grants:[{resourceId:'knowledge',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['text']}]});
  await command('role-publish',{id:hiddenRole});
  await command('member-save',{id:config.operatorId,name:'工作台操作员',kind:'human',email:'',roleIds:['administrator',hiddenRole],delegateId:''});
  const masked=(await search('采购')).json();assert.equal(masked.items[0].text,null);assert.equal(masked.items[0].hidden,true);assert.equal(masked.items[0].title,'采购制度');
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
