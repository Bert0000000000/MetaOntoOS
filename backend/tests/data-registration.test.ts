import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {ParsedFileRegistrationRepository} from '../src/data/registration.ts';
import {sql} from 'drizzle-orm';
import {assertSharedAccess} from '../src/shared/domain.ts';
import type {SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {zipSync,strToU8} from 'fflate';
import {definitionFields,rowFields} from '../../frontend/packages/workbench/src/features/ontology/modeling-fields.ts';

test('parsed files register sources before adoption atomically, reuse facts and survive restart',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw Error('Disposable-workspace mutation opt-in required');
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-registration-'+randomUUID(),auth:undefined};
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config);
 const objectStore=memoryObjectStore().store;let app=await createApp(config,{objectStore}),server=app.getHttpAdapter().getInstance();
 const headers={authorization:'Bearer '+config.apiToken},scope=config.workspaceId;
 const request=(method:string,url:string,payload?:any)=>server.inject({method:method as any,url,payload,headers});
 const upload={files:[{name:'orders.csv',base64:Buffer.from('id,amount,status\n001,120000,unpaid\n002,80000,unpaid\n003,150000,paid\n004,100000,unpaid\n005,100001,unpaid').toString('base64')}]};
 try{
  await shared.load();let baseline=await ontology.load();
  baseline=await ontology.saveModel({...baseline.model,sources:[{id:'manual-source',name:'保留手工来源',status:'available',entities:[{id:'manual',fields:['id'],keyField:'id',records:[]}]}],working:{...baseline.model.working,objects:[{id:'existing-orders',name:'已有订单',key:'existing_orders',identifier:'订单号',parentId:'',description:'保留现有定义',lifecycle:['active'],semanticRefs:[],properties:[{id:'existing-id',name:'订单号',key:'order_id',type:'string',origin:'source',required:true,description:''},{id:'review-status',name:'复核状态',key:'review_status',type:'string',origin:'platform',required:false,description:''}]}],bindings:[{id:'manual-binding',name:'保留手工绑定',objectId:'existing-orders',sourceId:'manual-source',sourceEntity:'manual',sourceKey:'id',mappings:[{propertyId:'existing-id',sourceField:'id'}]}]}},baseline.revision);
  const check=await ontology.check({kind:'object',objectId:'existing-orders'});baseline=await ontology.command({type:'publish-object',objectId:'existing-orders',version:'1.0',scope:'test',changeNote:'保留历史发布',reviewToken:check.reviewToken},baseline.revision);
  const task=(await request('POST','/api/ontology/recognition/tasks',{entry:'upload',...upload})).json();
  const input={requestId:randomUUID(),taskId:task.id,taskRevision:task.revision,modelRevision:baseline.revision,files:[{fileId:task.files[0].id,sheets:['CSV'],includeDocument:false}]};
  let result:any;
  await t.test('register source without creating object or binding and replay before CAS',async()=>{
   await app.listen(0,'127.0.0.1');
   // Exercise the production host proxy against this isolated real DB/API, not a stub upstream.
   // @ts-ignore host module is plain JavaScript
   const {createDataApiHandler}=await import('../../integrations/dsh-workbench/src/data-api-host.mjs');
   let origin='';const host=createServer(createDataApiHandler({config:{origin:await app.getUrl(),token:config.apiToken},authorize:()=>undefined,origin:()=>origin}));host.listen(0,'127.0.0.1');await once(host,'listening');origin='http://127.0.0.1:'+(host.address() as {port:number}).port;
   try{const response=await fetch(origin+'/metaontoos-platform/data-api/registrations',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(input)});result=await response.json();assert.equal(response.status,200,JSON.stringify(result));}finally{host.closeAllConnections();await new Promise<void>((resolve,reject)=>host.close(error=>error?reject(error):resolve()));}
   assert.equal(result.registered[0].dataSetId,task.files[0].dataSetId);assert.equal(result.registered[0].entities[0].sheet,'CSV');assert.deepEqual(result.registered[0].entities[0].fields,['id','amount','status']);
   const saved=await ontology.load();assert.deepEqual(saved.model.working,baseline.model.working);assert.deepEqual(saved.model.releases,baseline.model.releases);
   const source=(saved.model.sources as any[]).find(s=>s.id===result.registered[0].sourceId);assert.ok(source);assert.deepEqual(source.entities[0].records,[]);assert.equal(source.entities[0].assetRef.dataSetId,task.files[0].dataSetId);
   const binding={objectId:'existing-orders',sourceId:source.id,sourceEntity:'CSV'};
   assert.ok(definitionFields('bindings',saved.model,binding).find(f=>f.key==='sourceId')!.choices!.some(choice=>choice.value===source.id));
   assert.ok(definitionFields('bindings',saved.model,binding).find(f=>f.key==='sourceEntity')!.choices!.some(choice=>choice.value==='CSV'));
   assert.deepEqual(rowFields('bindings',saved.model,binding)[0].fields.find(f=>f.key==='sourceField')!.choices!.map(c=>c.value),['id','amount','status']);
   assert.deepEqual((await request('POST','/api/data/registrations',input)).json(),result);
   assert.equal((await request('POST','/api/data/registrations',{...input,files:[]})).statusCode,422);
   assert.equal((await request('POST','/api/data/registrations',{...input,modelRevision:99})).statusCode,409);
  });
  await t.test('metadata changes, no-op registration and conversation provenance retain one dataset',async()=>{
   let snapshot=await ontology.load();const sources=structuredClone(snapshot.model.sources as any[]),registeredSource=sources.find(s=>s.id===result.registered[0].sourceId);registeredSource.name='人工来源名称';registeredSource.custom='preserve';registeredSource.entities[0].name='人工表名';registeredSource.entities[0].fields.push('manual');
   snapshot=await ontology.saveModel({...snapshot.model,sources},snapshot.revision);
   const latest=(await request('GET','/api/ontology/recognition/tasks/'+task.id)).json();
   const noop=await request('POST','/api/data/registrations',{...input,requestId:randomUUID(),taskRevision:latest.revision,modelRevision:snapshot.revision});assert.equal(noop.statusCode,200,noop.body);assert.equal(noop.json().modelRevision,snapshot.revision);
   const conversation=(await request('POST','/api/ontology/recognition/tasks',{entry:'conversation',...upload})).json();
   const linked=await request('POST','/api/data/registrations',{...input,requestId:randomUUID(),taskId:conversation.id,taskRevision:conversation.revision,modelRevision:snapshot.revision,files:[{fileId:conversation.files[0].id,sheets:['CSV'],includeDocument:false}]});assert.equal(linked.statusCode,200,linked.body);
   assert.equal(linked.json().registered[0].sourceId,result.registered[0].sourceId);
   const saved=await ontology.load(),source=(saved.model.sources as any[]).find(s=>s.id===result.registered[0].sourceId);assert.equal((saved.model.sources as any[]).length,2);assert.equal(source.name,'人工来源名称');assert.equal(source.entities[0].name,'人工表名');assert.ok(source.entities[0].fields.includes('manual'));
   assert.deepEqual(saved.model.working,baseline.model.working);assert.deepEqual(saved.model.releases,baseline.model.releases);
   const [counts]=await admin`select (select count(*)::int from metaontoos_ontology.recognition_data_sets where workspace_id=${scope}) as datasets,(select count(*)::int from metaontoos_ontology.recognition_data_rows where workspace_id=${scope}) as rows`;assert.deepEqual(counts,{datasets:1,rows:5});
   await app.close();app=await createApp(config,{objectStore});server=app.getHttpAdapter().getInstance();assert.deepEqual((await request('POST','/api/data/registrations',input)).json(),result);
   assert.equal((await request('GET','/api/data/assets')).json().summary.storedRows,5);
  });
  await t.test('strict identity, revisions, task scope and unavailable asset fail without writes',async()=>{
   const snapshot=await ontology.load(),latest=(await request('GET','/api/ontology/recognition/tasks/'+task.id)).json();
   const fresh={...input,requestId:randomUUID(),taskRevision:latest.revision,modelRevision:snapshot.revision};
   assert.equal((await request('POST','/api/data/registrations',{...fresh,workspaceId:scope})).statusCode,422);
   assert.equal((await request('POST','/api/data/registrations',{...fresh,taskId:randomUUID()})).statusCode,404);
   assert.equal((await request('POST','/api/data/registrations',{...fresh,taskRevision:0})).statusCode,409);
   assert.equal((await request('POST','/api/data/registrations',{...fresh,modelRevision:0})).statusCode,409);
   assert.equal((await request('POST','/api/data/registrations',{...fresh,files:[{...fresh.files[0],sheets:['foreign']}]})).statusCode,422);
   const asset=(await request('GET','/api/data/assets')).json().items[0];
   await request('PUT','/api/data/assets/'+asset.id,{revision:0,name:asset.name,description:'',status:'disabled'});
   assert.equal((await request('POST','/api/data/registrations',fresh)).json().code,'ASSET_DISABLED');
   assert.deepEqual(await ontology.load(),snapshot);
   assert.equal((await server.inject({method:'POST',url:'/api/data/registrations',payload:fresh})).statusCode,401);
  });
  await t.test('prepared ranges are independent canonical sources and failures cannot commit receipts or confirmations',async()=>{
   const raw=(await request('POST','/api/ontology/recognition/tasks',{entry:'conversation',...upload})).json();
   const preparedResponse=await request('POST',`/api/ontology/recognition/tasks/${raw.id}/prepare`,{revision:raw.revision,selections:[{fileId:raw.files[0].id,sheet:'CSV',headerRow:1,rowStart:3,rowEnd:4,columnStart:1,columnEnd:3}]});assert.equal(preparedResponse.statusCode,200,preparedResponse.body);const prepared=preparedResponse.json();
   const before=await ontology.load(),input={requestId:randomUUID(),taskId:prepared.id,taskRevision:prepared.revision,modelRevision:before.revision,files:[{fileId:prepared.files[0].id,sheets:['CSV'],includeDocument:false}]};
   const originalPayload=structuredClone(prepared);
   for(const mutate of [(v:any)=>{v.status='running';},(v:any)=>{v.files[0].sha256='f'.repeat(64);},(v:any)=>{v.files[0].dataSetId='f'.repeat(64);},(v:any)=>{v.files[0].tables[0].headerRow=2;},(v:any)=>{v.selections[0].rowStart=4;},(v:any)=>{v.files[0].tables[0].dataRowCount=1;}]){
    const bad=structuredClone(prepared);mutate(bad);await admin`update metaontoos_ontology.recognition_tasks set payload=${admin.json(bad)} where workspace_id=${scope} and id=${prepared.id}`;
    const response=await request('POST','/api/data/registrations',input);assert.ok([409,422].includes(response.statusCode),response.body);assert.deepEqual(await ontology.load(),before);
   }
   await admin`update metaontoos_ontology.recognition_tasks set payload=${admin.json({...originalPayload,workflow:{...originalPayload.workflow,step:4,confirmation:{requestId:'old-confirmation'}}})} where workspace_id=${scope} and id=${prepared.id}`;
   const readback=(await request('GET','/api/ontology/recognition/tasks/'+prepared.id)).json();assert.equal(readback.revision,input.taskRevision,JSON.stringify({readback,input}));assert.equal((await ontology.load()).revision,input.modelRevision);
   const results=await Promise.all([input,{...input,requestId:randomUUID()}].map(value=>request('POST','/api/data/registrations',value)));assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409],results.map(r=>r.body).join('\n'));
   const result=results.find(r=>r.statusCode===200)!.json(),after=await ontology.load(),source=(after.model.sources as any[]).find(s=>s.id===result.registered[0].sourceId);
   assert.notEqual(result.registered[0].dataSetId,task.files[0].dataSetId);assert.deepEqual(source.entities[0].assetRef.range,{sheet:'CSV',headerRow:1,rowStart:3,rowEnd:4,columnStart:1,columnEnd:3});
   assert.deepEqual(after.model.working,before.model.working);assert.deepEqual(after.model.releases,before.model.releases);assert.deepEqual((after.model.sources as any[]).find(s=>s.id===result.registered[0].sourceId).entities[0].records,[]);
   const latest=(await request('GET','/api/ontology/recognition/tasks/'+prepared.id)).json();assert.equal(latest.workflow.confirmation,undefined);assert.equal(latest.workflow.step,3);assert.equal(latest.registrations.length,1);assert.deepEqual(latest.candidates,[]);
  });
  await t.test('text registration has no fabricated table fields or ontology mutation',async()=>{
   const docx=zipSync({'[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>订单资料：金额与付款状态需要人工确认。</w:t></w:r></w:p></w:body></w:document>')});
   const doc=(await request('POST','/api/ontology/recognition/tasks',{entry:'upload',files:[{name:'reference.docx',base64:Buffer.from(docx).toString('base64')}]})).json(),before=await ontology.load();
   const response=await request('POST','/api/data/registrations',{requestId:randomUUID(),taskId:doc.id,taskRevision:doc.revision,modelRevision:before.revision,files:[{fileId:doc.files[0].id,sheets:[],includeDocument:true}]});assert.equal(response.statusCode,200,response.body);const result=response.json();
   assert.equal(result.modelRevision,before.revision);assert.equal(result.registered[0].sourceId,null);assert.deepEqual(result.registered[0].entities,[]);assert.equal(result.registered[0].assetIds.length,1);assert.deepEqual(await ontology.load(),before);
  });
  await t.test('revoked ontology/data permissions reject even prior receipt replay',async()=>{
   let state=(await shared.load()).state;
   const command=async(action:string,payload:any)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
   const roleId='registration-actor-'+randomUUID(),actorId='registration-user-'+randomUUID();
   const grants=(ontology:string[],data:string[],hiddenFields:string[]=[])=>[{resourceId:'ontology',actions:ontology,effect:'allow',recordScope:'all',hiddenFields:[]},{resourceId:'data',actions:data,effect:'allow',recordScope:'all',hiddenFields}];
   await command('role-save',{id:roleId,name:'登记测试权限',grants:grants(['read','write'],['read','write'])});await command('role-publish',{id:roleId});
   await command('member-save',{id:actorId,name:'登记测试账号',kind:'human',email:'registration@example.test',roleIds:[roleId],delegateId:''});
   const guarded=new OntologyRepository(config,async(tx,action,actor)=>{const [row]=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${scope} for share`) as unknown as {state:SharedState}[];assertSharedAccess(row!.state,actor.principalId??actor.operatorId,'ontology',action);});
   try{
    const registration=new ParsedFileRegistrationRepository(guarded.forActor({principalId:actorId,createdAt:new Date().toISOString()}));
    assert.deepEqual(await registration.register(input),result);
    for(const permissions of [grants(['read'],['read','write']),grants(['read','write'],['read']),grants(['read','write'],['read','write'],['amount'])]){
     await command('role-save',{id:roleId,name:'登记测试权限',grants:permissions});await command('role-publish',{id:roleId});
     await assert.rejects(registration.register(input),(error:any)=>error.status===403);
    }
   }finally{await guarded.close();}
  });
 }finally{
  await app.close();await ontology.close();await shared.close();
  await admin`delete from metaontoos_data.asset_settings where workspace_id=${scope}`;
  try{await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});}finally{await admin.end();}
 }
});
