import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createBindings} from '../src/recognition-native.mjs';
import {registerMetaOntoOSCharts} from '../src/metaontoos-chart-host.mjs';

const workspaceId='local-ontology',modelVersion='22',modelDigest='a'.repeat(64);
const modelRecord=snapshot=>({definition:{modelId:workspaceId,version:modelVersion,objectTypes:[],relationTypes:[],sections:{source:snapshot.model,snapshot:{revision:snapshot.revision,updatedAt:'2026-11-06T00:00:00.000Z'}}},revision:snapshot.revision,status:'published',digest:modelDigest});
const modelDirectory=revision=>({engine:'neo4j',dataRevision:'3',authorizationRevision:'2',items:[{modelId:workspaceId,version:modelVersion,digest:modelDigest,revision,status:'published',active:true}],pagination:{page:1,pageSize:50,total:1,totalPages:1}});
/** The kernel-backed tools read the active directory first and then the immutable published revision. */
async function fixture(t,handler,{snapshot=model,kernelFailure=null,kernelHook=null,directory=null}={}){
 const kernelPaths=new Set(['/api/ontology/kernel/models?page=1&pageSize=50','/api/ontology/kernel/models/'+workspaceId+'/versions/'+modelVersion]);
 let kernelRequests=0;
 const server=createServer((req,res)=>{
  if(req.method==='GET'&&kernelPaths.has(req.url)){
   kernelRequests++;
   const payload=req.url.includes('/versions/')?modelRecord(snapshot):directory??modelDirectory(snapshot.revision);
   if(kernelFailure){res.writeHead(kernelFailure.status,{'Content-Type':'application/json'});res.end(JSON.stringify(kernelFailure.body??{}));return;}
   if(kernelHook){void kernelHook(req,res,payload).then(handled=>{if(!handled){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(payload));}});return;}
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(payload));return;
  }
  return handler(req,res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const config={origin:`http://127.0.0.1:${server.address().port}`,token:'fixture-service',authMode:'account',workspaceId},tools=new Map(),session={},agent={id:'session-a',session};
 const ctx={agents:{get:id=>id===agent.id?agent:undefined},sessions:{get:id=>id===agent.id?session:undefined},effect:run=>run(),tools:{register:tool=>{tools.set(tool.name,tool);return()=>tools.delete(tool.name);}}};
 const bindings=createBindings(ctx,config,{verify:async()=>({user:{id:'account-a',principalId:'person-a'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 registerMetaOntoOSCharts(ctx,{config,origin:'http://127.0.0.1:3103',bindings});
 return {config,ctx,tools,agent,bindings,kernelRequests:()=>kernelRequests,exec:(signal=new AbortController().signal)=>({agent,signal,callId:'call-1'})};
}
const model={schemaVersion:1,revision:4,source:'database',model:{working:{objects:[{id:'orders',name:'订单',properties:[{},{}]}],relations:[]}}};
const pathModel={schemaVersion:1,revision:5,source:'database',model:{working:{
 objects:[{id:'orders',name:'订单',key:'order'},{id:'work-order',name:'工单',key:'workOrder'}],
 relations:[{id:'rel-work-order',name:'has_work_order',from:'orders',to:'work-order',cardinality:'0..n'}],
}}};
test('native chart tool uses session binding and the kernel active published model, preserving replay metadata',async t=>{
 const f=await fixture(t,(_req,res)=>{res.writeHead(500);res.end();});
 await f.bindings.bind(f.agent.id,'session=account-a');const tool=f.tools.get('metaontoos_ontology_chart');
 const result=await tool.execute({chart:'bar',metric:'properties'},f.exec());
 // Directory then immutable published revision; no legacy /api/ontology/model read is made.
 assert.equal(f.kernelRequests(),2);
 assert.equal(result.source.revision,4);
 assert.equal(result.source.label,'内核已发布模型 · 属性数量');
 assert.match(result.source.label,/内核已发布模型/);
 assert.deepEqual(result.points,[{label:'订单',value:2,target:{kind:'ontology-object',objectId:'orders'}}]);
 assert.deepEqual(tool.output.presentationMeta({},result),{metaontoosChart:result});assert.ok(tool.output.render({},result)[0].text.includes('订单'));
 await assert.rejects(tool.execute({chart:'bar',metric:'properties',accountId:'someone'},f.exec()));assert.equal(f.kernelRequests(),2);
});
test('missing/revoked binding cannot query or emit provided charts',async t=>{
 let requests=0;const f=await fixture(t,(_req,res)=>{requests++;res.writeHead(500);res.end();});
 const tool=f.tools.get('metaontoos_ontology_chart'),args={chart:'bar',metric:'properties'};
 await assert.rejects(tool.execute(args,f.exec()));assert.equal(requests,0);
 await f.bindings.bind(f.agent.id,'session=account-a');f.bindings.revoke();await assert.rejects(tool.execute(args,f.exec()));assert.equal(requests,0);
 await assert.rejects(f.tools.get('metaontoos_show_chart').execute({chart:'bar',title:'测试',unit:'个',source:'用户提供',points:[{label:'a',value:1}]},f.exec()));
});
test('revocation during the kernel model read cancels the request and never returns chart data',async t=>{
 let requestStarted,finish;const started=new Promise(resolve=>requestStarted=resolve),gate=new Promise(resolve=>finish=resolve);let first=true;
 const f=await fixture(t,(_req,res)=>{res.writeHead(500);res.end();},{kernelHook:async(_req,res,payload)=>{
  if(first){first=false;requestStarted();await gate;}
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(payload));return true;
 }});
 await f.bindings.bind(f.agent.id,'session=account-a');const pending=f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties'},f.exec());
 await started;f.bindings.revoke();finish();await assert.rejects(pending);
});
test('business denial returns an error and source claims cannot escape the provided-data tool',async t=>{
 const f=await fixture(t,(_req,res)=>{res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({message:'sensitive-debug-value'}));},{kernelFailure:{status:403,body:{message:'sensitive-debug-value'}}});
 await f.bindings.bind(f.agent.id,'session=account-a');await assert.rejects(f.tools.get('metaontoos_ontology_chart').execute({chart:'pie',metric:'relations'},f.exec()),error=>!error.message.includes('sensitive-debug-value'));
 const tool=f.tools.get('metaontoos_show_chart'),args={chart:'pie',title:'用户统计',unit:'个',source:'用户粘贴的数据',points:[{label:'a',value:3}]};
 assert.equal((await tool.execute(args,f.exec())).source.kind,'provided');await assert.rejects(tool.execute({...args,points:[{label:'a',value:3,url:'https://evil.invalid'}]},f.exec()));
});
test('native ontology path tool reads the authorized kernel model and preserves path replay metadata',async t=>{
 const f=await fixture(t,(_req,res)=>{res.writeHead(404);res.end();},{snapshot:pathModel});
 await f.bindings.bind(f.agent.id,'session=account-a');const tool=f.tools.get('metaontoos_ontology_path');
 const result=await tool.execute({from:'订单',to:'工单'},f.exec());
 assert.equal(f.kernelRequests(),2);
 assert.equal(result.source.revision,5);
 assert.deepEqual(result.nodes.map(node=>node.label),['订单','工单']);
 assert.deepEqual(result.edges.map(edge=>edge.label),['has_work_order']);
 assert.deepEqual(tool.output.presentationMeta({},result),{metaontoosPath:result});
 assert.ok(tool.output.render({},result)[0].text.includes('has_work_order'));
 await assert.rejects(tool.execute({from:'订单',to:'工单',url:'https://evil.invalid'},f.exec()));assert.equal(f.kernelRequests(),2);
});
test('kernel without an active published workspace model fails explicitly instead of rendering blank data',async t=>{
 const empty={...modelDirectory(4),items:[]};
 const f=await fixture(t,(_req,res)=>{res.writeHead(500);res.end();},{directory:empty});
 await f.bindings.bind(f.agent.id,'session=account-a');
 await assert.rejects(f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties'},f.exec()),error=>error.code==='CHART_MODEL_UNAVAILABLE'&&/active/.test(error.message));
 await assert.rejects(f.tools.get('metaontoos_ontology_path').execute({from:'订单',to:'工单'},f.exec()),error=>error.code==='PATH_MODEL_UNAVAILABLE');
 await assert.rejects(f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec()),error=>error.code==='OBJECT_DATA_UNAVAILABLE');
});
test('object data tool reports file bindings and actual stored row totals',async t=>{
 const summaryModel={schemaVersion:1,revision:6,source:'database',model:{working:{
  objects:[{id:'orders',name:'订单',key:'order',properties:[]}],relations:[],bindings:[{id:'binding-file-1',objectId:'orders',name:'文件来源',sourceId:'file-1',sourceEntity:'订单',sourceKey:'订单号',mappings:[{propertyId:'p1',sourceField:'订单号'}],assetRef:{provider:'local-file',taskId:'t1',fileId:'f1',sha256:'a'.repeat(64),sheet:'订单'}}],
 },sources:[{id:'file-1',name:'文件：orders.xlsx',mode:'file',status:'available',entities:[{id:'订单',name:'订单',fields:['订单号'],records:[]}]}]}};
 let previews=0;const f=await fixture(t,async(req,res)=>{
  if(req.method==='POST'&&req.url==='/api/ontology/modeling/preview'){previews++;for await(const _chunk of req){}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({revision:6,mode:'local',modelVersion:null,objectId:'orders',status:'available',message:'只读来源副本，按来源并列展示。',sources:[],localData:{objectId:'orders',objectName:'订单',propertyCount:0,origin:'file',omittedFiles:0,storage:{table:'metaontoos_ontology.objects',objectKey:'order',status:'available',definitionRecords:1,businessRecords:null,columns:[],fields:[]},files:[{taskId:'t1',fileId:'f1',name:'orders.xlsx',sha256:'a'.repeat(64),size:1,format:'xlsx',entry:'upload',adoptedAt:'2026-10-18T01:00:00.000Z',available:true,previewStatus:'saved',retrieval:'database',message:'读取已入库文件数据。',tables:[{sheet:'订单',headerRow:1,columnStart:1,rowCount:3,dataRowCount:2,columnCount:1,sampledRows:1,sampleLimit:2,columns:[{column:1,name:'订单号',nonEmpty:2,distinct:2,types:{}},],rows:[],pagination:{page:1,pageSize:1,totalRows:2,totalPages:2,scope:'original'}}],excerpts:[]}]}}));return;}
  if(req.method==='POST'){for await(const _chunk of req){}}
  res.writeHead(404);res.end();
 },{snapshot:summaryModel});
 await f.bindings.bind(f.agent.id,'session=account-a');const tool=f.tools.get('metaontoos_object_instances');
 const result=await tool.execute({objectIds:['orders']},f.exec());
 assert.equal(previews,1);
 assert.equal(result.revision,6);
 assert.deepEqual(result.provenance,{definition:'ontology-kernel:active-published-model',instances:'data-center:read-only-preview'});
 assert.equal(result.objects[0].name,'订单');
 assert.equal(result.objects[0].data.totalRows,2);
 assert.equal(result.objects[0].bindings[0].sourceMode,'file');
 assert.equal(tool.output.render({},result)[0].text.includes('orders.xlsx'),true);
});

test('object data counts require complete evidence and distinguish unknown from truly empty',async t=>{
 const file={name:'orders.xlsx',available:true,previewStatus:'saved',retrieval:'database',tables:[{sheet:'订单',dataRowCount:5,rows:[],pagination:{page:1,pageSize:1,totalRows:5,totalPages:5,scope:'original'}}]};
 const preview={status:'available',sources:[],localData:{storage:{status:'available'},omittedFiles:0,files:[file]}};
 const cases=[
  ['complete persisted count',preview,5],
  ['bound range union is not proven',{...preview,localData:{...preview.localData,boundDataComplete:false}},null],
  ['empty persisted sheet',{...preview,status:'empty',localData:{...preview.localData,files:[{...file,tables:[{sheet:'订单',dataRowCount:0,rows:[],pagination:{page:1,pageSize:1,totalRows:0,totalPages:1,scope:'original'}}]}]}},0],
  ['file-less preview lacks affirmative empty evidence',{...preview,status:'empty',localData:{...preview.localData,files:[]}},null],
  ['unavailable response',{status:'unavailable',message:'来源暂不可用。'},null],
  ['unbound response',{status:'unbound',sources:[]},null],
  ['partial source denial',{...preview,sources:[{status:'unavailable'}]},null],
  ['partial missing fields',{...preview,sources:[{status:'missing-field'}]},null],
  ['available source without a complete count',{...preview,sources:[{bindingId:'other-binding',sourceId:'inline',sourceEntity:'订单',status:'available',rows:[{recordId:'001',values:{}}]}]},null],
  ['omitted files',{...preview,localData:{...preview.localData,omittedFiles:1}},null],
  ['omitted bound sheet',{...preview,localData:{...preview.localData,files:[{...file,tableSheets:['订单','订单明细']}]}},null],
  ['missing source evidence',{...preview,sources:undefined},null],
  ['safe total overflow',{...preview,localData:{...preview.localData,files:[{...file,tables:[{sheet:'订单',dataRowCount:Number.MAX_SAFE_INTEGER},{sheet:'订单明细',dataRowCount:1}]}]}},null],
  ['missing storage evidence',{...preview,localData:{omittedFiles:0,files:[file]}},null],
  ['unavailable file',{...preview,localData:{...preview.localData,files:[file,{name:'unreadable.xlsx',previewStatus:'unavailable',tables:[]}]}},null],
  ['sample page is not a total',{...preview,localData:{...preview.localData,files:[{...file,tables:[{sheet:'订单',dataRowCount:5,pagination:{totalRows:1,scope:'saved-sample'},rows:[{}]}]}]}},null],
  ['sample length is not a total',{...preview,localData:{...preview.localData,files:[{...file,tables:[{sheet:'订单',rows:[{},{}]}]}]}},null],
  ['text source lacks a row count',{...preview,localData:{...preview.localData,files:[{...file,tables:[],excerpts:[{text:'订单记录'}]}]}},null],
  ['negative total',{...preview,localData:{...preview.localData,files:[{...file,tables:[{sheet:'订单',pagination:{totalRows:-1,scope:'original'}}]}]}},null],
  ['complete count without pagination',{...preview,localData:{...preview.localData,files:[{...file,tables:[{sheet:'订单',dataRowCount:5,rows:[{row:1,values:['订单号']},{row:2,values:['001']}]}]}]}},5],
  ['complete multiple sheet counts',{...preview,localData:{...preview.localData,files:[{...file,tables:[{sheet:'订单',dataRowCount:5},{sheet:'订单明细',dataRowCount:2}]}]}},7],
  ['malformed response',null,null],
 ];
 for(const [name,data,totalRows]of cases)await t.test(name,async t=>{
  const f=await fixture(t,async(req,res)=>{for await(const _chunk of req){}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(data));});await f.bindings.bind(f.agent.id,'session=account-a');
  const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec());assert.equal(result.objects[0].data.totalRows,totalRows);
 });
});

test('object data preview keeps safe failure categories without exposing backend messages',async t=>{
 for(const [httpStatus,code,want]of [[503,'PERSONAL_RUNTIME_UNAVAILABLE','PERSONAL_RUNTIME_UNAVAILABLE'],[401,'PERSONAL_ACCOUNT_UNAUTHORIZED','PERSONAL_ACCOUNT_UNAUTHORIZED'],[403,'PERSONAL_ACCOUNT_FORBIDDEN','PERSONAL_ACCOUNT_FORBIDDEN'],[403,'FORBIDDEN','OBJECT_DATA_BUSINESS_READ_REJECTED'],[500,'sensitive-debug-value','OBJECT_DATA_UNAVAILABLE']])await t.test(code,async t=>{
  const f=await fixture(t,async(req,res)=>{for await(const _chunk of req){}res.writeHead(httpStatus,{'Content-Type':'application/json'});res.end(JSON.stringify({code,message:'sensitive-debug-value'}));});await f.bindings.bind(f.agent.id,'session=account-a');
  const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec());const object=result.objects[0];assert.equal(object.status,'unavailable');assert.equal(object.data.totalRows,null);assert.deepEqual(object.error,{code:want,status:httpStatus});assert.equal(JSON.stringify(result).includes('sensitive-debug-value'),false);
 });
});

test('object data definition denial keeps proven account/runtime categories and safe text',async t=>{
 const f=await fixture(t,(_req,res)=>{res.writeHead(500);res.end();},{kernelFailure:{status:403,body:{code:'PERSONAL_RUNTIME_UNAVAILABLE',message:'sensitive-debug-value'}}});
 await f.bindings.bind(f.agent.id,'session=account-a');
 await assert.rejects(f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec()),error=>error.code==='PERSONAL_RUNTIME_UNAVAILABLE'&&error.status===403&&!error.message.includes('sensitive-debug-value'));
});
test('object data instance source is labelled as data center read-only preview',async t=>{
 const f=await fixture(t,async(req,res)=>{for await(const _chunk of req){}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({status:'empty',sources:[],localData:{storage:{status:'available'},omittedFiles:0,files:[]}}));});
 await f.bindings.bind(f.agent.id,'session=account-a');
 const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec());
 assert.equal(JSON.stringify(result).includes('data-center:read-only-preview'),true);
 assert.equal(result.objects[0].data.totalRows,null);
});

test('object data total requires coverage of every current binding, including file-less and mixed sources',async t=>{
 const reference={provider:'local-file',taskId:'t1',fileId:'f1',dataSetId:'dataset-1',sha256:'a'.repeat(64),sheet:'订单'};
 const fileBinding={id:'binding-file',objectId:'orders',name:'文件来源',sourceId:'file-1',sourceEntity:'订单',sourceKey:'订单号',mappings:[{propertyId:'p1',sourceField:'订单号'}],assetRef:reference};
 const fileSource={id:'file-1',name:'文件：orders.xlsx',mode:'file',status:'available',entities:[{id:'订单',name:'订单',fields:['订单号'],records:[],assetRef:reference}],assetRef:{...reference,sheet:''}};
 const inlineBinding={...fileBinding,id:'binding-inline',sourceId:'inline-1',assetRef:undefined};
 const inlineSource={id:'inline-1',name:'登记订单',mode:'inline',status:'available',entities:[{id:'订单',name:'订单',fields:['订单号'],records:[{'订单号':'001'},{'订单号':'002'}]}]};
 const storage={table:'metaontoos_ontology.objects',objectKey:'order',status:'available',definitionRecords:1,businessRecords:null,columns:[],fields:[]};
 const fileless={revision:4,mode:'local',modelVersion:null,objectId:'orders',status:'empty',message:'本体字段已入库，尚无文件数据行。',sources:[],localData:{objectId:'orders',objectName:'订单',propertyCount:0,origin:'unknown',storage,files:[],omittedFiles:0}};
 const file={...reference,name:'orders.xlsx',available:true,previewStatus:'saved',retrieval:'database',tableSheets:['订单'],tables:[{sheet:'订单',dataRowCount:0,rows:[],pagination:{page:1,pageSize:1,totalRows:0,totalPages:1,scope:'original'}}]};
 const emptyFile={...fileless,localData:{...fileless.localData,origin:'file',files:[file]}};
 const fiveRows={...emptyFile,status:'available',localData:{...emptyFile.localData,files:[{...file,tables:[{sheet:'订单',dataRowCount:5,rows:[],pagination:{page:1,pageSize:1,totalRows:5,totalPages:5,scope:'original'}}]}]}};
 const cases=[
  ['inline records absent from local file preview',[inlineBinding],[inlineSource],fileless,null],
  ['unresolved file binding absent from local file preview',[fileBinding],[fileSource],fileless,null],
  ['mixed file and inline bindings',[fileBinding,inlineBinding],[fileSource,inlineSource],fiveRows,null],
  ['unresolved second file binding',[fileBinding,{...fileBinding,id:'missing-binding',sourceId:'missing-file',assetRef:{...reference,taskId:'t2',fileId:'f2',dataSetId:'dataset-2'}}],[fileSource,{...fileSource,id:'missing-file'}],fiveRows,null],
  ['available non-file preview source lacks a full count',[fileBinding,inlineBinding],[fileSource,inlineSource],{...fiveRows,sources:[{bindingId:'binding-inline',sourceId:'inline-1',sourceEntity:'订单',status:'available',rows:[{recordId:'001',values:{p1:'001'}}]}]},null],
  ['matching complete persisted empty sheet',[fileBinding],[fileSource],emptyFile,0],
  ['matching complete persisted populated sheet',[fileBinding],[fileSource],fiveRows,5],
  ['same sheet with different file identity',[{...fileBinding,assetRef:{...reference,taskId:'t2',fileId:'f2',dataSetId:'dataset-2'}}],[fileSource],fiveRows,null],
  ['same file with different checksum',[{...fileBinding,assetRef:{...reference,sha256:'b'.repeat(64)}}],[fileSource],fiveRows,null],
  ['same upload but different dataset scope',[{...fileBinding,assetRef:{...reference,dataSetId:'different-range'}}],[fileSource],fiveRows,null],
  ['canonical dataset shared by upload aliases',[{...fileBinding,assetRef:{...reference,taskId:'old-task',fileId:'old-file'}}],[fileSource],emptyFile,0],
  ['disabled registered source',[fileBinding],[{...fileSource,status:'unavailable'}],fiveRows,null],
  ['file reference without checksum',[{...fileBinding,assetRef:{...reference,sha256:undefined}}],[fileSource],fiveRows,null],
  ['file reference from bound entity',[{...fileBinding,assetRef:undefined}],[fileSource],emptyFile,0],
 ];
 for(const [name,bindings,sources,preview,total]of cases)await t.test(name,async t=>{
  const snapshot={...model,model:{...model.model,working:{...model.model.working,bindings},sources}};
  const f=await fixture(t,async(req,res)=>{if(req.method==='POST'){let raw='';for await(const part of req)raw+=part;assert.deepEqual(JSON.parse(raw),{request:{objectId:'orders',mode:'local',pagination:{page:1,pageSize:1}}});}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(preview));},{snapshot});
  await f.bindings.bind(f.agent.id,'session=account-a');
  const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec());assert.equal(result.objects[0].data.totalRows,total);assert.equal(result.objects[0].bindings.length,bindings.length);
 });
});
