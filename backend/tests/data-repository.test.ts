import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {zipSync,strToU8} from 'fflate';
import {readConfig} from '../src/config.ts';
import {DataRepository} from '../src/data/repository.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import {RecognitionServiceImpl} from '../src/recognition/service.ts';
import {createApp} from '../src/app.ts';
import {sql} from 'drizzle-orm';
import {assertSharedAccess} from '../src/shared/domain.ts';
import {previewStoredData} from '../src/data/file-store.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';
import type {SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';

test('data layer uses persisted facts once with real paging, settings CAS, authorization and RLS',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
 const source=await readConfig(),scope='test-data-'+randomUUID(),otherScope='test-data-'+randomUUID();
 const config={...source,workspaceId:scope,auth:undefined},otherConfig={...config,workspaceId:otherScope};
 const adminConfig=JSON.parse(await readFile(process.env.METAONTOOS_DATA_TEST_ADMIN_CONFIG??new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),legacyOntology=new OntologyRepository({...config,legacyModeling:{mode:'writable'}}),data=new DataRepository(config),otherData=new DataRepository(otherConfig),otherShared=new SharedRepository(otherConfig),otherOntology=new OntologyRepository(otherConfig);
 const recognition=new RecognitionServiceImpl(new RecognitionRepository(ontology,memoryObjectStore().store));
 let app:Awaited<ReturnType<typeof createApp>>|undefined;
 try{
  await shared.load();await ontology.load();await otherShared.load();await otherOntology.load();
  const bytes=Buffer.from('物料,成本,库存\n'+Array.from({length:25},(_,i)=>`A${i+1},${100+i},${i}`).join('\n'));
  const input={name:'物料.csv',base64:bytes.toString('base64')};
  const task=await recognition.create({entry:'upload',files:[input]});
  await recognition.create({entry:'conversation',files:[input]});
  await recognition.create({entry:'upload',files:[{name:'空表.csv',base64:Buffer.from('编号,名称\n').toString('base64')}]});
  const docx=zipSync({'[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>设备维护说明</w:t></w:r></w:p><w:p><w:r><w:t>每月核对设备台账。</w:t></w:r></w:p></w:body></w:document>')});
  const docTask=await recognition.create({entry:'upload',files:[{name:'维护说明.docx',base64:Buffer.from(docx).toString('base64')}]});
  let catalog=await data.list({});
  const asset=catalog.items.find(a=>a.rowCount===25)!,empty=catalog.items.find(a=>a.kind==='table'&&a.rowCount===0)!,document=catalog.items.find(a=>a.kind==='document')!;
  assert.ok(asset&&empty&&document,'unadopted spreadsheets and text must be discoverable');
  const frozenCounts=await admin`select count(*)::int as count from metaontoos_ontology.recognition_data_rows where workspace_id=${scope}`;
  await t.test('both upload paths register one canonical asset without ontology adoption or duplicate rows',async()=>{
   assert.equal(catalog.items.length,3);assert.equal(catalog.summary.datasets,3);assert.equal(catalog.summary.storedRows,25);
   assert.equal((await ontology.load()).model.working.objects.length,0);
   const detail=await data.get(asset.id);assert.equal(detail.sources.length,2);assert.ok(detail.sources.every(s=>s.originalAvailable));
   assert.deepEqual(new Set(detail.sources.map(s=>s.entry)),new Set(['upload','conversation']));
   assert.equal(detail.consumers.length,0);
   assert.equal((await data.list({pageSize:1,page:2})).items.length,1);
   await assert.rejects(data.list({page:99}),e=>(e as any).status===422);
   assert.equal((await otherData.list({})).items.length,0);
   await assert.rejects(otherData.get(asset.id),e=>(e as any).status===404);
  });
  await t.test('rows use stored coordinates, exact final page, empty table and document blocks',async()=>{
   const first=await data.rows(asset.id,{page:1,pageSize:20}),last=await data.rows(asset.id,{page:2,pageSize:20});
   assert.deepEqual(first.rows[0],{row:2,values:['A1','100','0']});
   assert.equal(first.rows.length,20);assert.equal(last.rows.length,5);assert.deepEqual(last.rows.at(-1),{row:26,values:['A25','124','24']});
   assert.equal(last.pagination.total,25);assert.equal(last.pagination.totalPages,2);
   const searched=await data.rows(asset.id,{page:1,pageSize:20,search:'A25'});
   assert.deepEqual(searched.rows.map(row=>row.row),[26]);assert.equal(searched.pagination.total,1);assert.equal(searched.pagination.totalPages,1);
   assert.deepEqual((await data.rows(asset.id,{search:'%'})).rows,[],'LIKE metacharacters match themselves, not every row');
   assert.equal((await data.rows(asset.id,{search:'A25'})).pagination.total,1,'the page total describes the filtered set');
   await assert.rejects(data.rows(asset.id,{page:3,pageSize:20}),e=>(e as any).status===422);
   assert.deepEqual((await data.rows(empty.id,{})).rows,[]);
   assert.equal((await data.rows(empty.id,{})).pagination.totalPages,1);
   const text=await data.rows(document.id,{});assert.ok(text.rows.some(r=>r.values.some(v=>v.includes('每月核对设备台账'))));
   assert.equal(text.columns.length,2);
  });
  await t.test('query filters, sorts and aggregates over the whole asset and reports non-numeric values',async()=>{
   const filtered=await data.query(asset.id,{filters:[{columnId:'column-1',op:'eq',value:'A25'}]});
   assert.equal(filtered.pagination.total,1);assert.deepEqual(filtered.rows[0]?.values,['A25','124','24']);
   const sorted=await data.query(asset.id,{sort:{columnId:'column-2',direction:'desc'},page:1,pageSize:5});
   assert.equal(sorted.pagination.total,25);assert.equal(sorted.rows[0]?.values[1],'124');
   const sum=await data.query(asset.id,{aggregate:{kind:'sum',columnId:'column-2'}});
   assert.equal(sum.aggregate?.value,2800);assert.equal(sum.aggregate?.invalidRows,0);
   const counted=await data.query(asset.id,{filters:[{columnId:'column-1',op:'contains',value:'A1'}],aggregate:{kind:'count'}});
   assert.equal(counted.pagination.total,11);assert.equal(counted.aggregate?.value,11);
   const text=await data.query(document.id,{aggregate:{kind:'count'}});assert.ok((text.aggregate?.value??0)>=2);
   await assert.rejects(data.query(document.id,{aggregate:{kind:'sum',columnId:'column-1'}}),e=>(e as any).code==='UNSUPPORTED_QUERY');
  });
  await t.test('asset settings persist across repository instances with one CAS winner and disabled reads',async()=>{
   const results=await Promise.allSettled(['物料台账甲','物料台账乙'].map(name=>data.save(asset.id,{revision:0,name,description:'只修改资产配置',status:'active'})));
   assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
   assert.equal((results.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.status,409);
   const fresh=new DataRepository(config);
   try{
    const saved=await fresh.get(asset.id);assert.equal(saved.asset.revision,1);assert.equal(saved.asset.description,'只修改资产配置');
    const disabled=await fresh.save(asset.id,{revision:1,name:saved.asset.name,description:'停用',status:'disabled'});assert.equal(disabled.asset.revision,2);
    await assert.rejects(data.rows(asset.id,{}),e=>(e as any).code==='ASSET_DISABLED');
    await fresh.save(asset.id,{revision:2,name:asset.name,description:'恢复',status:'active'});
    assert.equal((await data.rows(asset.id,{})).pagination.total,25);
   }finally{await fresh.close();}
   assert.deepEqual(await admin`select count(*)::int as count from metaontoos_ontology.recognition_data_rows where workspace_id=${scope}`,frozenCounts);
  });
  await t.test('restricted actor cannot read hidden columns or mutate metadata and revocation is live',async()=>{
   let state=(await shared.load()).state;
   const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
   await command('role-save',{id:'data-reader',name:'数据读取',grants:[{resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['成本']}]});
   await command('role-publish',{id:'data-reader'});
   await command('member-save',{id:'reader',name:'Reader',kind:'human',email:'reader@example.test',roleIds:['data-reader'],delegateId:''});
   const reader=data.forActor({principalId:'reader',createdAt:new Date().toISOString()});
   const detail=await reader.get(asset.id);assert.equal(detail.canEdit,false);assert.equal(detail.hiddenColumnCount,1);assert.equal(detail.consumersRestricted,true);
   assert.deepEqual(detail.columns.map(c=>c.name),['物料','库存']);
   assert.deepEqual((await reader.rows(asset.id,{pageSize:1})).rows[0]!.values,['A1','0']);
   assert.equal((await reader.query(asset.id,{filters:[{columnId:'column-1',op:'eq',value:'A1'}]})).pagination.total,1);
   await assert.rejects(reader.query(asset.id,{filters:[{columnId:'column-2',op:'eq',value:'100'}]}),e=>(e as any).code==='DATA_FIELD_FORBIDDEN');
   await assert.rejects(reader.query(asset.id,{aggregate:{kind:'sum',columnId:'column-2'}}),e=>(e as any).code==='DATA_FIELD_FORBIDDEN');
   await assert.rejects(reader.save(asset.id,{revision:3,name:'越权',description:'',status:'active'}),e=>(e as any).status===403);
   await command('role-save',{id:'data-reader',name:'受限读取与写入',grants:[{resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['成本']},{resourceId:'data',actions:['write'],effect:'allow',recordScope:'all',hiddenFields:[]}]});
   await command('role-publish',{id:'data-reader'});
   assert.equal((await reader.get(asset.id)).canEdit,false);
   await assert.rejects(reader.save(asset.id,{revision:3,name:'受限读取不得编辑',description:'',status:'active'}),e=>(e as any).status===403);
   await command('member-status',{id:'reader',status:'disabled'});
   await assert.rejects(reader.list({}),e=>(e as any).status===403);
  });
  await t.test('HTTP routes require transport auth and reject injected identity and invalid pagination',async()=>{
   app=await createApp(config);const server=app.getHttpAdapter().getInstance(),headers={authorization:'Bearer '+config.apiToken};
   assert.equal((await server.inject({method:'GET',url:'/api/data/assets'})).statusCode,401);
   let response=await server.inject({method:'GET',url:'/api/data/assets',headers});assert.equal(response.statusCode,200,response.body);assert.equal(response.json().summary.storedRows,25);
   for(const suffix of ['?workspaceId=other','?page=0','?page=1&page=2','?pageSize=51'])assert.equal((await server.inject({method:'GET',url:'/api/data/assets'+suffix,headers})).statusCode,422);
   response=await server.inject({method:'GET',url:'/api/data/assets/'+asset.id+'/rows?page=2&pageSize=20',headers});assert.equal(response.statusCode,200,response.body);assert.equal(response.json().rows.length,5);
   assert.equal((await server.inject({method:'PUT',url:'/api/data/assets/'+asset.id,headers,payload:{revision:3,name:'越权',description:'',status:'active',workspaceId:otherScope}})).statusCode,422);
   assert.equal((await server.inject({method:'GET',url:'/api/data/assets',headers:{...headers,'x-workspace-id':otherScope}})).statusCode,422);
  });
  await t.test('ontology and recognition DTOs cannot bypass data field restrictions or data-write permission',async()=>{
   let state=(await shared.load()).state;
   const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
   await command('role-save',{id:'legacy-reader',name:'本体与受限数据',grants:[{resourceId:'ontology',actions:['read','write'],effect:'allow',recordScope:'all',hiddenFields:[]},{resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['成本']}]});
   await command('role-publish',{id:'legacy-reader'});
   await command('member-save',{id:'legacy-reader',name:'Legacy',kind:'human',email:'legacy@example.test',roleIds:['legacy-reader'],delegateId:''});
   const guarded=new OntologyRepository(config,async(tx,action,actor)=>{
    const [row]=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${scope} for share`) as unknown as {state:SharedState}[];
    assertSharedAccess(row!.state,actor.principalId??actor.operatorId,'ontology',action);
   });
   try{
    const actor=guarded.forActor({principalId:'legacy-reader',createdAt:new Date().toISOString()});
    assert.equal((await actor.load()).model.working.objects.length,0,'pure definitions remain readable');
    await assert.rejects(new RecognitionRepository(actor).get(task.id),e=>(e as any).status===403);
    await assert.rejects(actor.localSources(),e=>(e as any).status===403);
    await assert.rejects(actor.preview({mode:'local',objectId:'unknown'}),e=>(e as any).status===403);
    const snapshot=await ontology.load();
    await legacyOntology.saveModel({...snapshot.model,sources:[{id:'legacy-source',name:'受限来源',status:'available',entities:[{id:'records',keyField:'id',fields:['id','成本'],records:[{id:'A1',成本:'999'}]}]}]},snapshot.revision);
    await assert.rejects(actor.load(),e=>(e as any).status===403,'inline records cannot leak through a model response');
    await command('role-save',{id:'legacy-reader',name:'本体与只读数据',grants:[{resourceId:'ontology',actions:['read','write'],effect:'allow',recordScope:'all',hiddenFields:[]},{resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}]});
    await command('role-publish',{id:'legacy-reader'});
    assert.equal((await new RecognitionRepository(actor).get(task.id)).id,task.id);
    await assert.rejects(new RecognitionServiceImpl(new RecognitionRepository(actor,memoryObjectStore().store)).create({entry:'upload',files:[input]}),e=>(e as any).status===403,'ontology write cannot grant data ingestion');
   }finally{await guarded.close();}
  });
  await t.test('disabling a document also blocks persisted excerpts in ontology preview',async()=>{
   const file=docTask.files[0]!;
   const information:any={revision:0,objectId:'doc',objects:[{objectId:'doc',objectName:'维护说明',propertyCount:0,origin:'file',storage:{table:'',objectKey:'doc',status:'available',definitionRecords:1,businessRecords:null,columns:[],fields:[]},files:[{...file,taskId:docTask.id,fileId:file.id,entry:'upload',adoptedAt:docTask.createdAt,available:true,previewStatus:'saved',textBlockIds:file.blocks.map(b=>b.id),tableSheets:[],tableSelections:[],tables:[],excerpts:file.blocks}]}]};
   const before=await ontology.withRecognitionTransaction(tx=>previewStoredData(tx,scope,information),'read');assert.equal(before.status,'available');
   const current=await data.get(document.id);
   await data.save(document.id,{revision:current.asset.revision,name:current.asset.name,description:'测试停用',status:'disabled'});
   await assert.rejects(ontology.withRecognitionTransaction(tx=>previewStoredData(tx,scope,information),'read'),e=>(e as any).code==='ASSET_DISABLED');
   await data.save(document.id,{revision:current.asset.revision+1,name:current.asset.name,description:'',status:'active'});
  });
  await t.test('disabled table or document cannot start mixed or text analysis through the legacy transport',async()=>{
   const mixed=await recognition.create({entry:'upload',files:[input,{name:'维护说明.docx',base64:Buffer.from(docx).toString('base64')}]});
   const repository=new RecognitionRepository(ontology);
   for(const item of [asset,document]){
    const current=await data.get(item.id);
    await data.save(item.id,{revision:current.asset.revision,name:current.asset.name,description:'启动检查',status:'disabled'});
    await assert.rejects(repository.begin(mixed.id,mixed.revision),e=>(e as any).code==='ASSET_DISABLED');
    if(item.kind==='document')await assert.rejects(repository.begin(docTask.id,docTask.revision),e=>(e as any).code==='ASSET_DISABLED');
    assert.equal((await repository.get(mixed.id)).runs.length,0,'rejected analysis must not persist an active run');
    await data.save(item.id,{revision:current.asset.revision+1,name:current.asset.name,description:'',status:'active'});
   }
  });
  await t.test('favorites and explicit version links persist per account and filter the catalog',async()=>{
   await data.get(asset.id);
   assert.equal((await data.list({recent:true})).items.some(item=>item.id===asset.id),true);
   const current=await data.get(asset.id);
   await data.save(asset.id,{revision:current.asset.revision,name:current.asset.name,description:'',status:'active',category:'测试分组'});
   assert.equal((await data.list({})).categories.includes('测试分组'),true);
   assert.equal((await data.list({mine:true})).items.some(item=>item.id===asset.id),true);
   await data.favorite(asset.id,true);
   assert.equal((await data.list({favorite:true})).items.some(item=>item.id===asset.id),true);
   assert.equal((await data.list({})).items.find(item=>item.id===asset.id)?.favorite,true);
   await data.favorite(asset.id,false);
   assert.equal((await data.list({favorite:true})).items.length,0);
   assert.equal((await data.list({})).items.find(item=>item.id===asset.id)?.favorite,false);
   await admin`insert into metaontoos_data.asset_versions(workspace_id,asset_id,previous_asset_id,created_by) values(${scope},${empty.id},${asset.id},'db-test')`;
   const chain=await data.versions(empty.id);
   assert.deepEqual(chain.items.map(item=>item.assetId),[asset.id,empty.id]);
   assert.equal(chain.items[0]!.current,false);assert.equal(chain.items[1]!.current,true);
   assert.equal((await data.list({})).items.some(item=>item.id===asset.id),false);
   assert.equal((await data.list({history:'current'})).items.some(item=>item.id===asset.id),false);
   assert.equal((await data.list({history:'all'})).items.some(item=>item.id===asset.id),true);
  });
 }finally{
  await app?.close();await Promise.all([shared.close(),ontology.close(),legacyOntology.close(),data.close(),otherData.close(),otherShared.close(),otherOntology.close()]);
  try{await admin.begin(async tx=>{
   for(const table of ['metaontoos_data.asset_views','metaontoos_data.asset_versions','metaontoos_data.asset_favorites','metaontoos_data.asset_settings','metaontoos_ontology.recognition_instance_links','metaontoos_ontology.recognition_object_instances','metaontoos_ontology.recognition_index_builds','metaontoos_ontology.recognition_adoptions','metaontoos_ontology.recognition_attachments','metaontoos_ontology.recognition_tasks','metaontoos_ontology.recognition_data_aliases','metaontoos_ontology.recognition_data_rows','metaontoos_ontology.recognition_data_sets','metaontoos_ontology.draft_history','metaontoos_ontology.model_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.history','metaontoos_shared.secrets'])await tx`delete from ${tx(table)} where workspace_id in (${scope},${otherScope})`;
   await tx`delete from metaontoos_ontology.workspaces where id in (${scope},${otherScope})`;
   await tx`delete from metaontoos_shared.workspaces where id in (${scope},${otherScope})`;
  });}finally{await admin.end();}
 }
});
