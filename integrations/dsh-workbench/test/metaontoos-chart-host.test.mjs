import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createBindings} from '../src/recognition-native.mjs';
import {registerMetaOntoOSCharts} from '../src/metaontoos-chart-host.mjs';

const workspaceId='local-ontology';
const typeId='ot-mfg-0001',typeVersion='1.1',typeDigest='c'.repeat(64),typeRevision=7;
const jsonHeaders={'Content-Type':'application/json'};
const digestFor=value=>value.toString(16).padStart(64,'0');
const pad=value=>String(value).padStart(4,'0');
const typeProperties=[
 {id:'ot-mfg-0001-code',kind:'string',required:true,name:'编码'},
 {id:'ot-mfg-0001-name',kind:'string',required:false,name:'名称'},
 {id:'ot-mfg-0001-amount',kind:'number',required:false,name:'金额'},
 {id:'ot-mfg-0001-status',kind:'string',required:false,name:'状态'},
];
/** One ADR 0024 type model: objectTypes.length===1 and objectTypes[0].id===modelId. */
function typeDefinition(version=typeVersion){
 return {modelId:typeId,version,objectTypes:[{id:typeId,name:'设备',key:'device',properties:typeProperties}],
  relationTypes:[{id:'rel-mfg-line',from:typeId,to:'ot-line-0001',roles:[{id:'source',objectTypeIds:[typeId]},{id:'target',objectTypeIds:['ot-line-0001']}]}],
  sections:{source:{schemaVersion:2,working:{
   objects:[{id:typeId,name:'设备',key:'device',properties:typeProperties}],
   bindings:[{id:'binding-file-1',objectId:typeId,name:'文件来源',sourceId:'file-1',sourceEntity:'设备',sourceKey:'编码',mappings:[{propertyId:'ot-mfg-0001-code',sourceField:'编码'}],assetRef:{provider:'local-file'}}],
   relations:[],
  },sources:[{id:'file-1',name:'文件：devices.xlsx',mode:'file',status:'available'}]},snapshot:{revision:7,updatedAt:'2026-12-01T00:00:00.000Z'}}};
}
const typeRecords=()=>new Map([
 [typeId+'@'+typeVersion,{definition:typeDefinition(typeVersion),revision:typeRevision,status:'published',digest:typeDigest}],
 [typeId+'@1.0',{definition:typeDefinition('1.0'),revision:5,status:'published',digest:'d'.repeat(64)}],
 [typeId+'@0.9',{definition:typeDefinition('0.9'),revision:2,status:'draft',digest:'e'.repeat(64)}],
]);
/** A catalog that only carries object type versions: no workspace-wide library model exists. */
function defaultDirectoryItems(){
 const items=[];
 for(let index=0;index<610;index++){
  if(index===609)items.push({modelId:typeId,version:typeVersion,digest:typeDigest,revision:typeRevision,status:'published',active:true,objectTypeName:'设备'});
  else if(index===0)items.push({modelId:'ot-agr-0001',version:'1.0',digest:digestFor(1001),revision:1,status:'published',active:true,objectTypeName:'农田'});
  else if(index===1)items.push({modelId:'ot-agr-0001',version:'0.9',digest:digestFor(1002),revision:1,status:'published',active:false});
  else if(index%29===0)items.push({modelId:'ot-draft-'+pad(index),version:'0.1',digest:digestFor(index),revision:1,status:'draft',active:false,objectTypeName:'草稿'+index});
  else items.push({modelId:'ot-type-'+pad(index),version:'1.0',digest:digestFor(index),revision:1,status:'published',active:true,objectTypeName:'类型'+index});
 }
 return items;
}
/** The unique published+active types the directory scan must report (dedupe by modelId). */
function expectedActiveTypes(){
 const seen=new Set(),values=[];
 for(const item of defaultDirectoryItems()){
  if(item.status!=='published'||item.active!==true||seen.has(item.modelId))continue;
  seen.add(item.modelId);values.push({...item,name:item.objectTypeName??item.modelId});
 }
 return values;
}
const tableColumns=[
 {id:'objectId',name:'对象ID',type:'string'},
 {id:'revision',name:'修订',type:'number'},
 {id:'ot-mfg-0001-name',name:'名称',type:'string'},
 {id:'ot-mfg-0001-amount',name:'金额',type:'number'},
 {id:'ot-mfg-0001-status',name:'状态',type:'string'},
];
const tableRows=[
 ['dev-1','1','设备A','120','运行'],
 ['dev-2','1','设备B','300','运行'],
 ['dev-3','1','设备C','80','停机'],
 ['dev-4','1','设备D','500','运行'],
 ['dev-5','1','设备E','','停机'],
 ['dev-6','1','设备F','50','维护'],
];
function tablePayload({version=typeVersion,digest=version==='1.0'?'d'.repeat(64):typeDigest,rows=tableRows,total=rows.length}={}){
 return {model:{modelId:typeId,version,digest},dataRevision:'9',columns:tableColumns,rows:rows.map((values,index)=>({row:index+1,values})),total};
}
function objectsPayload({total=2,version=typeVersion,digest=version==='1.0'?'d'.repeat(64):typeDigest,page=1,pageSize=3}={}){
 return {items:[
  {objectId:'dev-1',revision:1,typeId,values:{'ot-mfg-0001-name':'设备A','ot-mfg-0001-amount':120,'ot-mfg-0001-status':'运行'},source:{kind:'file-asset',assetId:'a'.repeat(64),datasetId:'d'.repeat(64),row:2,batchId:'b'.repeat(32)}},
  {objectId:'dev-2',revision:1,typeId,values:{'ot-mfg-0001-name':'设备B','ot-mfg-0001-amount':300,'ot-mfg-0001-status':'运行'},source:null},
 ],model:{modelId:typeId,version,digest},dataRevision:'9',authorizationRevision:'8',pagination:{page,pageSize,total,totalPages:Math.max(1,Math.ceil(total/pageSize))}};
}
/** 1200 objects across 20 pages: the fallback reader may scan at most 1000 rows. */
function largeObjectsPayload(url){
 const total=1200,page=Number(url.searchParams.get('page')),pageSize=Number(url.searchParams.get('pageSize'));
 const start=(page-1)*pageSize,count=Math.max(0,Math.min(pageSize,total-start));
 const items=Array.from({length:count},(_,index)=>{
  const position=start+index;
  return {objectId:'obj-'+pad(position),revision:1,typeId,values:{'ot-mfg-0001-name':'实体'+position,'ot-mfg-0001-amount':String((position%100)+1),'ot-mfg-0001-status':position%2===0?'运行':'停机'},source:null};
 });
 return {items,model:{modelId:typeId,version:typeVersion,digest:typeDigest},dataRevision:'9',authorizationRevision:'8',pagination:{page,pageSize,total,totalPages:Math.ceil(total/pageSize)}};
}
/**
 * Fixture HTTP origin. The kernel directory is type-only by default (610 versions / 13 pages, the
 * target type on the last page); no request ever leaves 127.0.0.1.
 */
async function fixture(t,{directory,records,table,objects,activeRecord=null,directoryFailure=null,versionFailure=null,tableFailure=null,objectsFailure=null,directoryHook=null}={}){
 const requests={kernel:[],table:[],objects:[]};
 const items=directory?.items??(directory?.item?null:defaultDirectoryItems()),pageSize=directory?.pageSize??50;
 const total=directory?.total??items?.length??0;
 const totalPages=directory?.totalPages??Math.ceil(total/pageSize);
 const itemAt=directory?.item??((_page,index)=>items[index]);
 const recordMap=records??typeRecords();
 const tableFor=table??(url=>tablePayload({version:url.searchParams.get('version')??typeVersion}));
 const objectsFor=objects??(url=>objectsPayload({page:Number(url.searchParams.get('page')??1),pageSize:Number(url.searchParams.get('pageSize')??3)}));
 const failureFor=(failure,url)=>typeof failure==='function'?failure(url):failure;
 const server=createServer(async(req,res)=>{
  const send=(status,value)=>{try{res.writeHead(status,jsonHeaders);res.end(JSON.stringify(value));}catch{/* The client may have aborted. */}};
  try{
   const url=new URL(req.url,'http://fixture.invalid');
   if(req.method==='GET'&&url.pathname==='/api/ontology/kernel/models'){
    requests.kernel.push(req.url);
    if(directoryHook&&await directoryHook(req,res))return;
    if(directoryFailure){send(directoryFailure.status,directoryFailure.body??{});return;}
    const page=Number(url.searchParams.get('page')),size=Number(url.searchParams.get('pageSize'));
    const pageItems=Array.from({length:Math.max(0,Math.min(size,total-(page-1)*size))},(_,index)=>itemAt(page,(page-1)*size+index)).filter(Boolean);
    send(200,{engine:'neo4j',dataRevision:'9',authorizationRevision:'8',items:pageItems,pagination:{page,pageSize:size,total,totalPages}});return;
   }
   // ADR 0024 exact per-type active pointer: one request, never a directory walk.
   if(req.method==='GET'&&url.pathname==='/api/ontology/kernel/models/active'){
    requests.kernel.push(req.url);
    if(directoryHook&&await directoryHook(req,res))return;
    if(directoryFailure){send(directoryFailure.status,directoryFailure.body??{});return;}
    const requested=url.searchParams.get('typeId')??workspaceId;
    if(requested===workspaceId){
     const item=(directory?.items??[]).find(entry=>entry.modelId===workspaceId&&entry.status==='published'&&entry.active===true);
     const record=item?recordMap.get(workspaceId+'@'+item.version):undefined;
     if(record===undefined){send(404,{code:'MODEL_NOT_ACTIVE'});return;}
     send(200,record);return;
    }
    // A custom directory may expose other types; only the shared fixture's type id has a record.
    const record=requested===typeId?activeRecord??recordMap.get(requested+'@'+typeVersion):recordMap.get(requested+'@'+typeVersion);
    if(record===undefined){send(404,{code:'MODEL_NOT_ACTIVE'});return;}
    send(200,record);return;
   }
   const versionPath=/^\/api\/ontology\/kernel\/models\/([^/]+)\/versions\/([^/]+)$/.exec(url.pathname);
   if(req.method==='GET'&&versionPath){
    requests.kernel.push(req.url);
    if(versionFailure){send(versionFailure.status,versionFailure.body??{});return;}
    const record=recordMap.get(decodeURIComponent(versionPath[1])+'@'+decodeURIComponent(versionPath[2]));
    if(record===undefined){send(404,{code:'MODEL_NOT_FOUND'});return;}
    send(200,record);return;
   }
   if(req.method==='GET'&&url.pathname==='/api/data/semantic/table'){
    requests.table.push(req.url);
    const failure=failureFor(tableFailure,url);
    if(failure){send(failure.status,failure.body??{});return;}
    send(200,await tableFor(url));return;
   }
   if(req.method==='GET'&&url.pathname==='/api/data/semantic/objects'){
    requests.objects.push(req.url);
    const failure=failureFor(objectsFailure,url);
    if(failure){send(failure.status,failure.body??{});return;}
    send(200,await objectsFor(url));return;
   }
   send(404,{});
  }catch{send(500,{message:'fixture failed'});}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const config={origin:`http://127.0.0.1:${server.address().port}`,token:'fixture-service-token',authMode:'account',workspaceId},tools=new Map(),session={},agent={id:'session-a',session};
 const ctx={agents:{get:id=>id===agent.id?agent:undefined},sessions:{get:id=>id===agent.id?session:undefined},effect:run=>run(),tools:{register:tool=>{tools.set(tool.name,tool);return()=>tools.delete(tool.name);}}};
 const bindings=createBindings(ctx,config,{verify:async()=>({user:{id:'account-a',principalId:'person-a'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 registerMetaOntoOSCharts(ctx,{config,origin:'http://127.0.0.1:3103',bindings});
 return {config,ctx,tools,agent,bindings,requests,exec:(signal=new AbortController().signal)=>({agent,signal,callId:'call-1'})};
}
const bind=async fixture=>{await fixture.bindings.bind(fixture.agent.id,'metaontoos_session=secret-cookie');};

test('every registered tool is exposed and the object chart keeps the strict contract',async t=>{
 const f=await fixture(t);
 for(const name of ['metaontoos_ontology_chart','metaontoos_show_chart','metaontoos_ontology_path','metaontoos_object_instances','metaontoos_list_object_types','metaontoos_object_chart'])assert.ok(f.tools.has(name),name);
 const tool=f.tools.get('metaontoos_object_chart');
 assert.equal(tool.parameters.additionalProperties,false);
 assert.deepEqual(tool.parameters.required,['typeId','chart','mode']);
 assert.equal(tool.timeoutMs,30000);
 assert.equal(f.tools.get('metaontoos_list_object_types').parameters.additionalProperties,false);
});

test('list object types pages the catalog by totalPages, dedupes model ids and keeps published+active only',async t=>{
 const f=await fixture(t);await bind(f);
 const result=await f.tools.get('metaontoos_list_object_types').execute({},f.exec());
 const expected=expectedActiveTypes();
 assert.equal(result.directory.scannedPages,13);
 assert.equal(result.directory.totalPages,13);
 assert.equal(result.directory.versions,610);
 assert.equal(result.directory.complete,true);
 assert.equal(result.total,expected.length);
 assert.equal(result.types.length,200);
 assert.equal(result.truncated,true);
 assert.deepEqual(result.types[0],{typeId:'ot-agr-0001',typeVersion:'1.0',name:'农田',revision:1});
 assert.equal(result.types.filter(item=>item.typeId==='ot-agr-0001').length,1);
 assert.equal(result.types.some(item=>item.typeId.startsWith('ot-draft-')),false);
 assert.equal(result.types.some(item=>item.typeId===typeId),false);
 assert.equal(JSON.stringify(result).includes('请先发布模型'),false);
});

test('list object types filters by a case-insensitive typeId/name substring and reaches the last page',async t=>{
 const f=await fixture(t);await bind(f);
 const result=await f.tools.get('metaontoos_list_object_types').execute({query:'MFG'},f.exec());
 assert.equal(result.directory.scannedPages,13);
 assert.equal(result.truncated,false);
 assert.deepEqual(result.types,[{typeId,typeVersion,name:'设备',revision:typeRevision}]);
 const byName=await f.tools.get('metaontoos_list_object_types').execute({query:'设备'},f.exec());
 assert.deepEqual(byName.types.map(item=>item.typeId),[typeId]);
 await assert.rejects(f.tools.get('metaontoos_list_object_types').execute({query:''},f.exec()),error=>error.code==='INVALID_OBJECT_TYPE_QUERY');
 await assert.rejects(f.tools.get('metaontoos_list_object_types').execute({query:'x'.repeat(101)},f.exec()),error=>error.code==='INVALID_OBJECT_TYPE_QUERY');
 await assert.rejects(f.tools.get('metaontoos_list_object_types').execute({accountId:'x'},f.exec()));
});

test('a catalog larger than 40 pages is reported as truncated instead of pretending completeness',async t=>{
 const directory={total:2250,totalPages:45,item:(page,index)=>({modelId:'ot-bulk-'+pad(page)+'-'+pad(index),version:'1.0',digest:digestFor(page*100+index),revision:1,status:'published',active:true,objectTypeName:'批量'+page+'-'+index})};
 const f=await fixture(t,{directory});await bind(f);
 const result=await f.tools.get('metaontoos_list_object_types').execute({},f.exec());
 assert.equal(result.directory.scannedPages,40);
 assert.equal(result.directory.totalPages,45);
 assert.equal(result.directory.complete,false);
 assert.equal(result.truncated,true);
 assert.equal(result.total,2000);
 // An object chart names one exact type, so a large directory is irrelevant: the kernel pointer
 // answers "type missing" without walking the catalog.
 await assert.rejects(f.tools.get('metaontoos_object_chart').execute({typeId:'ot-missing',chart:'bar',mode:'group',groupBy:'x'},f.exec()),error=>error.code==='OBJECT_TYPE_NOT_FOUND');
});

test('object_instances resolves each object type by its own active published version',async t=>{
 const f=await fixture(t);await bind(f);
 const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:[typeId]},f.exec());
 assert.deepEqual(f.requests.objects,[`/api/data/semantic/objects?modelId=${typeId}&version=${typeVersion}&typeId=${typeId}&page=1&pageSize=3`]);
 assert.equal(f.requests.kernel.length,1,'one exact active pointer, not a 13-page directory walk');
 const object=result.objects[0];
 assert.equal(object.objectId,typeId);assert.equal(object.typeId,typeId);assert.equal(object.name,'设备');assert.equal(object.key,'device');
 assert.equal(object.typeVersion,typeVersion);assert.equal(object.digest,typeDigest);assert.equal(object.modelRevision,typeRevision);
 assert.equal(object.status,'available');assert.match(object.message,/数据中心语义对象契约/);
 assert.deepEqual(object.bindings,[{id:'binding-file-1',name:'文件来源',sourceId:'file-1',sourceName:'文件：devices.xlsx',sourceMode:'file',sourceEntity:'设备',mappings:1}]);
 assert.equal(object.data.totalRows,2);assert.equal(object.data.mode,'semantic-object');assert.equal(object.data.filesAvailable,true);
 assert.deepEqual(object.data.files,[{assetId:'a'.repeat(64),datasetId:'d'.repeat(64),row:2,batchId:'b'.repeat(32)}]);
 assert.deepEqual(result.provenance,{definition:'ontology-kernel:published-object-type',instances:'data-center:semantic-object-contract'});
 assert.equal(JSON.stringify(result).includes('请先发布模型'),false);
});

test('object_instances reports an unknown type explicitly instead of asking the user to publish a model',async t=>{
 const f=await fixture(t);await bind(f);
 const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:['ot-missing']},f.exec());
 const object=result.objects[0];
 assert.equal(object.status,'missing');assert.equal(object.data,null);assert.deepEqual(object.bindings,[]);
 assert.equal(object.message,'对象类型不存在或没有已发布版本。');
 assert.deepEqual(object.error,{code:'OBJECT_TYPE_NOT_FOUND',status:404});
 assert.equal(JSON.stringify(result).includes('请先发布模型'),false);
 assert.equal(f.requests.objects.length,0);
});

test('object_instances keeps every proven failure category for the semantic instance contract',async t=>{
 for(const [failure,want]of [
  [{status:503,body:{code:'PERSONAL_RUNTIME_UNAVAILABLE',message:'sensitive-debug-value'}},'PERSONAL_RUNTIME_UNAVAILABLE'],
  [{status:403,body:{code:'FORBIDDEN',message:'sensitive-debug-value'}},'OBJECT_DATA_BUSINESS_READ_REJECTED'],
  [{status:409,body:{code:'SEMANTIC_REVISION_CHANGED',message:'sensitive-debug-value'}},'SEMANTIC_REVISION_CHANGED'],
  [{status:500,body:{code:'sensitive-debug-value',message:'sensitive-debug-value'}},'OBJECT_DATA_UNAVAILABLE'],
 ])await t.test(want,async t=>{
  const f=await fixture(t,{objectsFailure:failure});await bind(f);
  const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:[typeId]},f.exec());
  const object=result.objects[0];
  assert.equal(object.status,'unavailable');assert.equal(object.data.totalRows,null);
  assert.equal(object.error.code,want);assert.equal(JSON.stringify(result).includes('sensitive-debug-value'),false);
 });
});

test('object_instances rejects a semantic page whose version is not the resolved type version',async t=>{
 const f=await fixture(t,{objects:url=>objectsPayload({version:'1.0',page:Number(url.searchParams.get('page')??1),pageSize:Number(url.searchParams.get('pageSize')??3)})});
 await bind(f);
 const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:[typeId]},f.exec());
 assert.equal(result.objects[0].status,'unavailable');
 assert.deepEqual(result.objects[0].error,{code:'OBJECT_DATA_MODEL_MISMATCH'});
});

test('object_chart (entities) reads the type version through the semantic table and ranks numeric entities',async t=>{
 const f=await fixture(t);await bind(f);
 const tool=f.tools.get('metaontoos_object_chart');
 const result=await tool.execute({typeId,chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-amount',limit:3},f.exec());
 assert.deepEqual(f.requests.table,[`/api/data/semantic/table?modelId=${typeId}&version=${typeVersion}&typeId=${typeId}&limit=1000&offset=0`]);
 assert.deepEqual(result.points,[
  {label:'设备D',value:500,target:{kind:'object-instance',objectId:'dev-4',typeId}},
  {label:'设备B',value:300,target:{kind:'object-instance',objectId:'dev-2',typeId}},
  {label:'设备A',value:120,target:{kind:'object-instance',objectId:'dev-1',typeId}},
 ]);
 assert.equal(result.source.kind,'object-type');
 assert.equal(result.source.typeId,typeId);assert.equal(result.source.typeVersion,typeVersion);
 assert.equal(result.source.digest,typeDigest);assert.equal(result.source.revision,typeRevision);
 assert.equal(result.source.totalRows,6);assert.equal(result.source.scannedRows,6);assert.equal(result.source.complete,true);
 assert.match(result.source.label,/对象类型 · 设备/);
 assert.match(result.title,/设备 · 按金额降序前3项/);
 assert.equal(result.unit,'');
 assert.deepEqual(tool.output.presentationMeta({},result),{metaontoosChart:result});
 assert.ok(tool.output.render({},result)[0].text.includes('设备D'));
});

test('object_chart (group) counts every scanned row and emits no navigation target',async t=>{
 const f=await fixture(t);await bind(f);
 const result=await f.tools.get('metaontoos_object_chart').execute({typeId,chart:'pie',mode:'group',groupBy:'ot-mfg-0001-status'},f.exec());
 assert.deepEqual(result.points,[{label:'运行',value:3},{label:'停机',value:2},{label:'维护',value:1}]);
 assert.equal(result.points.some(point=>Object.hasOwn(point,'target')),false);
 assert.equal(result.unit,'条');
 assert.match(result.title,/按状态分组计数/);
 assert.equal(result.source.complete,true);
});

test('object_chart honors an explicit published typeVersion and rejects a draft one',async t=>{
 const f=await fixture(t);await bind(f);
 const tool=f.tools.get('metaontoos_object_chart');
 const result=await tool.execute({typeId,typeVersion:'1.0',chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-amount',limit:2},f.exec());
 assert.equal(result.source.typeVersion,'1.0');assert.equal(result.source.revision,5);assert.equal(result.source.digest,'d'.repeat(64));
 assert.match(f.requests.table[0],/version=1\.0/);
 await assert.rejects(tool.execute({typeId,typeVersion:'0.9',chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-amount'},f.exec()),error=>error.code==='OBJECT_TYPE_NOT_FOUND'&&error.message==='对象类型不存在或没有已发布版本。');
});

test('object_chart falls back to bounded object paging and marks a capped scan as incomplete',async t=>{
 const f=await fixture(t,{tableFailure:{status:404,body:{message:'route not available'}},objects:largeObjectsPayload});await bind(f);
 const result=await f.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-amount',limit:5},f.exec());
 assert.equal(f.requests.table.length,1);
 assert.equal(f.requests.objects.length,20);
 assert.equal(result.source.complete,false);
 assert.equal(result.source.totalRows,1200);
 assert.equal(result.source.scannedRows,1000);
 assert.match(result.title,/样本：已扫描 1000\/1200 条/);
 assert.equal(result.points.length,5);
 assert.ok(result.points.every(point=>Number.isFinite(point.value)&&point.label.length>0));
 assert.equal(result.source.label.endsWith('（样本）'),true);
});

test('object_chart reports an empty type honestly with a valid empty chart',async t=>{
 const f=await fixture(t,{table:()=>tablePayload({rows:[],total:0})});await bind(f);
 const result=await f.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-amount'},f.exec());
 assert.deepEqual(result.points,[]);
 assert.equal(result.source.totalRows,0);assert.equal(result.source.scannedRows,0);assert.equal(result.source.complete,true);
 assert.match(result.title,/暂无可读取的实体数据/);
});

test('object_chart validates the property against the type definition before reading data',async t=>{
 const f=await fixture(t);await bind(f);
 const tool=f.tools.get('metaontoos_object_chart');
 await assert.rejects(tool.execute({typeId,chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-name'},f.exec()),error=>error.code==='OBJECT_CHART_PROPERTY_INVALID'&&/不是数值属性/.test(error.message));
 await assert.rejects(tool.execute({typeId,chart:'bar',mode:'group',groupBy:'ot-missing'},f.exec()),error=>error.code==='OBJECT_CHART_PROPERTY_INVALID'&&/不包含属性/.test(error.message));
 await assert.rejects(tool.execute({typeId,chart:'bar',mode:'entities'},f.exec()),error=>error.code==='INVALID_OBJECT_CHART');
 await assert.rejects(tool.execute({typeId,chart:'bar',mode:'group',groupBy:'ot-mfg-0001-status',propertyId:'ot-mfg-0001-amount'},f.exec()),error=>error.code==='INVALID_OBJECT_CHART');
 await assert.rejects(tool.execute({typeId,chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-amount',limit:31},f.exec()),error=>error.code==='INVALID_OBJECT_CHART');
 await assert.rejects(tool.execute({typeId,chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-amount',url:'https://evil.invalid'},f.exec()),error=>['INVALID_CHART','INVALID_OBJECT_CHART'].includes(error.code));
 assert.equal(f.requests.table.length,0);
});

test('object_chart maps a missing type, an unavailable pointer and an invalid active record separately',async t=>{
 const missing=await fixture(t);await bind(missing);
 await assert.rejects(missing.tools.get('metaontoos_object_chart').execute({typeId:'ot-missing',chart:'bar',mode:'group',groupBy:'x'},missing.exec()),error=>error.code==='OBJECT_TYPE_NOT_FOUND'&&error.message==='对象类型不存在或没有已发布版本。'&&!error.message.includes('请先发布模型'));
 const unavailable=await fixture(t,{directoryFailure:{status:503,body:{code:'PERSONAL_RUNTIME_UNAVAILABLE'}}});await bind(unavailable);
 await assert.rejects(unavailable.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'group',groupBy:'ot-mfg-0001-status'},unavailable.exec()),error=>error.code==='PERSONAL_RUNTIME_UNAVAILABLE');
 const invalid=await fixture(t,{activeRecord:{definition:{modelId:'other',version:typeVersion,objectTypes:[],relationTypes:[]},revision:typeRevision,status:'published',digest:typeDigest}});await bind(invalid);
 await assert.rejects(invalid.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'group',groupBy:'x'},invalid.exec()),error=>error.code==='MODEL_RESPONSE_INVALID');
});

test('object_chart keeps a business denial, an outage and a mid-scan interruption distinct',async t=>{
 const denied=await fixture(t,{directoryFailure:{status:403,body:{code:'FORBIDDEN',message:'sensitive-debug-value'}}});await bind(denied);
 await assert.rejects(denied.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'group',groupBy:'ot-mfg-0001-status'},denied.exec()),error=>error.code==='OBJECT_CHART_BUSINESS_READ_REJECTED'&&!error.message.includes('sensitive-debug-value'));
 assert.equal(denied.requests.table.length,0);
 const outage=await fixture(t,{directoryFailure:{status:503,body:{code:'PERSONAL_RUNTIME_UNAVAILABLE'}}});await bind(outage);
 await assert.rejects(outage.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'group',groupBy:'ot-mfg-0001-status'},outage.exec()),error=>error.code==='PERSONAL_RUNTIME_UNAVAILABLE'&&error.status===503);
 const bigRows=Array.from({length:1000},(_,index)=>['obj-'+pad(index),'1','实体'+index,String(index+1),'运行']);
 const interrupted=await fixture(t,{table:url=>url.searchParams.get('offset')==='0'?tablePayload({rows:bigRows,total:3000}):null,tableFailure:url=>url.searchParams.get('offset')==='0'?null:{status:500,body:{code:'SEMANTIC_UNCONFIGURED'}}});await bind(interrupted);
 await assert.rejects(interrupted.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-amount'},interrupted.exec()),error=>error.code==='OBJECT_DATA_INCOMPLETE'&&/中断/.test(error.message));
});

test('object_chart reports a table/model mismatch instead of charting another version',async t=>{
 const f=await fixture(t,{table:()=>tablePayload({version:'1.0'})});await bind(f);
 await assert.rejects(f.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'entities',propertyId:'ot-mfg-0001-amount'},f.exec()),error=>error.code==='MODEL_RESPONSE_INVALID');
});

test('legacy workspace tools point at the type-first tools instead of claiming nothing was published',async t=>{
 const f=await fixture(t);await bind(f);
 for(const [tool,args,code,extra]of [
  ['metaontoos_ontology_chart',{chart:'bar',metric:'properties'},'CHART_TYPE_FIRST_REQUIRED',/当前按对象类型读取/],
  ['metaontoos_ontology_path',{from:'设备',to:'产线'},'PATH_TYPE_FIRST_REQUIRED',/当前按对象类型读取/],
 ])await assert.rejects(f.tools.get(tool).execute(args,f.exec()),error=>{
  assert.equal(error.code,code);assert.match(error.message,extra);
  assert.equal(error.message.includes('请先发布模型'),false);
  return true;
 });
});

test('legacy ontology_chart can chart one object type definition without inventing a workspace model',async t=>{
 const f=await fixture(t);await bind(f);
 const result=await f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties',typeIds:[typeId]},f.exec());
 assert.equal(result.source.kind,'ontology-model');
 assert.equal(result.source.revision,typeRevision);
 assert.match(result.source.label,/对象类型 设备 v1\.1/);
 assert.deepEqual(result.points,[{label:'设备',value:4}]);
 assert.equal(result.points.some(point=>Object.hasOwn(point,'target')),false);
 const relations=await f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'relations',typeIds:[typeId]},f.exec());
 assert.deepEqual(relations.points,[{label:'设备',value:1}]);
 await assert.rejects(f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties',typeIds:[typeId,'ot-agr-0001']},f.exec()),error=>error.code==='CHART_MULTI_TYPE_UNSUPPORTED');
 await assert.rejects(f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties',typeIds:['ot-missing']},f.exec()),error=>error.code==='CHART_TYPE_NOT_FOUND');
});

const workspaceDigest='b'.repeat(64);
const workspaceRecord={definition:{modelId:workspaceId,version:'22',objectTypes:[],relationTypes:[],sections:{source:{working:{objects:[{id:'orders',name:'订单',properties:[{},{}]}],relations:[]}},snapshot:{revision:4,updatedAt:'2026-11-06T00:00:00.000Z'}}},revision:4,status:'published',digest:workspaceDigest};
const workspaceDirectory={items:[{modelId:workspaceId,version:'22',digest:workspaceDigest,revision:4,status:'published',active:true}]};
test('a workspace that still publishes a library model keeps the legacy chart and path behavior',async t=>{
 const f=await fixture(t,{directory:workspaceDirectory,records:new Map([[workspaceId+'@22',workspaceRecord]])});await bind(f);
 const chart=await f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties'},f.exec());
 assert.equal(chart.source.kind,'ontology-model');assert.equal(chart.source.revision,4);
 assert.equal(chart.source.label,'内核已发布模型 · 属性数量');
 assert.deepEqual(chart.points,[{label:'订单',value:2,target:{kind:'ontology-object',objectId:'orders'}}]);
 const pathRecord={...workspaceRecord,definition:{...workspaceRecord.definition,objectTypes:[{id:'orders',properties:[]},{id:'work-order',properties:[]}],sections:{source:{working:{
  objects:[{id:'orders',name:'订单',key:'order'},{id:'work-order',name:'工单',key:'workOrder'}],
  relations:[{id:'rel-work-order',name:'has_work_order',from:'orders',to:'work-order',cardinality:'0..n'}],
 },sources:[]}}}};
 const p=await fixture(t,{directory:workspaceDirectory,records:new Map([[workspaceId+'@22',pathRecord]])});await bind(p);
 const path=await p.tools.get('metaontoos_ontology_path').execute({from:'订单',to:'工单'},p.exec());
 assert.equal(path.source.revision,4);
 assert.deepEqual(path.nodes.map(node=>node.label),['订单','工单']);
 assert.deepEqual(path.edges.map(edge=>edge.label),['has_work_order']);
});

test('native chart tools require a live session binding before any request',async t=>{
 const f=await fixture(t);
 await assert.rejects(f.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'group',groupBy:'ot-mfg-0001-status'},f.exec()));
 assert.equal(f.requests.kernel.length,0);
 await bind(f);f.bindings.revoke();
 await assert.rejects(f.tools.get('metaontoos_list_object_types').execute({},f.exec()));
 assert.equal(f.requests.kernel.length,0);
 await assert.rejects(f.tools.get('metaontoos_show_chart').execute({chart:'bar',title:'测试',unit:'个',source:'用户提供',points:[{label:'a',value:1}]},f.exec()));
});

test('revocation during a type directory read cancels the request and returns no chart data',async t=>{
 let started,release;const wait=new Promise(resolve=>release=resolve),begun=new Promise(resolve=>started=resolve);let first=true;
 const f=await fixture(t,{directoryHook:async()=>{if(first){first=false;started();await wait;}return false;}});
 await bind(f);
 const pending=f.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'group',groupBy:'ot-mfg-0001-status'},f.exec());
 await begun;f.bindings.revoke();release();
 await assert.rejects(pending);
});

test('logs carry only stable codes, never the bound cookie or service token',async t=>{
 const logged=[];const original=console.error;console.error=(...args)=>logged.push(...args);
 t.after(()=>{console.error=original;});
 const f=await fixture(t,{directoryFailure:{status:403,body:{code:'PERSONAL_ACCOUNT_FORBIDDEN',message:'sensitive-debug-value'}}});await bind(f);
 await assert.rejects(f.tools.get('metaontoos_object_chart').execute({typeId,chart:'bar',mode:'group',groupBy:'ot-mfg-0001-status'},f.exec()),error=>error.code==='PERSONAL_ACCOUNT_FORBIDDEN');
 const text=JSON.stringify(logged);
 assert.equal(text.includes('secret-cookie'),false);
 assert.equal(text.includes('fixture-service-token'),false);
 assert.equal(text.includes('sensitive-debug-value'),false);
});

test('provided charts stay unverified and cannot smuggle a navigation target',async t=>{
 const f=await fixture(t);await bind(f);
 const tool=f.tools.get('metaontoos_show_chart'),args={chart:'pie',title:'用户统计',unit:'个',source:'用户粘贴的数据',points:[{label:'a',value:3}]};
 assert.equal((await tool.execute(args,f.exec())).source.kind,'provided');
 await assert.rejects(tool.execute({...args,points:[{label:'a',value:3,url:'https://evil.invalid'}]},f.exec()));
});
