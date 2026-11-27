import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createBindings} from '../src/recognition-native.mjs';
import {registerMetaOntoOSCharts} from '../src/metaontoos-chart-host.mjs';

const workspaceId='local-ontology',modelVersion='22',modelDigest='a'.repeat(64);
const modelRecord=snapshot=>({definition:{modelId:workspaceId,version:modelVersion,objectTypes:[],relationTypes:[],sections:{source:snapshot.model,snapshot:{revision:snapshot.revision,updatedAt:'2026-11-06T00:00:00.000Z'}}},revision:snapshot.revision,status:'published',digest:modelDigest});
const modelDirectory=revision=>({engine:'neo4j',dataRevision:'3',authorizationRevision:'2',items:[{modelId:workspaceId,version:modelVersion,digest:modelDigest,revision,status:'published',active:true}],pagination:{page:1,pageSize:50,total:1,totalPages:1}});
/** One valid `GET /api/data/semantic/objects` page for the active fixture model. */
function semanticPage({total=2,model={modelId:workspaceId,version:modelVersion,digest:modelDigest},items=[]}={}){
 return {items,model,dataRevision:'3',authorizationRevision:'2',pagination:{page:1,pageSize:3,total,totalPages:Math.max(1,Math.ceil(total/3))}};
}
/** The kernel-backed tools read the active directory first and then the immutable published revision. */
async function fixture(t,handler,{snapshot=model,kernelFailure=null,kernelHook=null,directory=null,semantic=null,semanticFailure=null}={}){
 const kernelPaths=new Set(['/api/ontology/kernel/models?page=1&pageSize=50','/api/ontology/kernel/models/'+workspaceId+'/versions/'+modelVersion]);
 let kernelRequests=0;const semanticRequests=[];
 const server=createServer((req,res)=>{
  if(req.method==='GET'&&kernelPaths.has(req.url)){
   kernelRequests++;
   const payload=req.url.includes('/versions/')?modelRecord(snapshot):directory??modelDirectory(snapshot.revision);
   if(kernelFailure){res.writeHead(kernelFailure.status,{'Content-Type':'application/json'});res.end(JSON.stringify(kernelFailure.body??{}));return;}
   if(kernelHook){void kernelHook(req,res,payload).then(handled=>{if(!handled){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(payload));}});return;}
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(payload));return;
  }
  if(req.method==='GET'&&req.url.startsWith('/api/data/semantic/objects')){
   semanticRequests.push(req.url);
   if(semanticFailure){res.writeHead(semanticFailure.status,{'Content-Type':'application/json'});res.end(JSON.stringify(semanticFailure.body??{}));return;}
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(semantic??semanticPage()));return;
  }
  return handler(req,res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const config={origin:`http://127.0.0.1:${server.address().port}`,token:'fixture-service',authMode:'account',workspaceId},tools=new Map(),session={},agent={id:'session-a',session};
 const ctx={agents:{get:id=>id===agent.id?agent:undefined},sessions:{get:id=>id===agent.id?session:undefined},effect:run=>run(),tools:{register:tool=>{tools.set(tool.name,tool);return()=>tools.delete(tool.name);}}};
 const bindings=createBindings(ctx,config,{verify:async()=>({user:{id:'account-a',principalId:'person-a'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 registerMetaOntoOSCharts(ctx,{config,origin:'http://127.0.0.1:3103',bindings});
 return {config,ctx,tools,agent,bindings,kernelRequests:()=>kernelRequests,semanticRequests:()=>semanticRequests.slice(),exec:(signal=new AbortController().signal)=>({agent,signal,callId:'call-1'})};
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
test('runtime outage is reported as unavailable instead of a permission denial',async t=>{
 const f=await fixture(t,(_req,res)=>{res.writeHead(500);res.end();},{kernelFailure:{status:503,body:{code:'PERSONAL_RUNTIME_UNAVAILABLE'}}});
 await f.bindings.bind(f.agent.id,'session=account-a');
 await assert.rejects(f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties'},f.exec()),error=>error.code==='CHART_MODEL_UNAVAILABLE'&&/暂时不可用/.test(error.message)&&!/账号/.test(error.message));
 await assert.rejects(f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec()),error=>error.code==='PERSONAL_RUNTIME_UNAVAILABLE'&&/暂时不可用/.test(error.message)&&!/账号/.test(error.message));
});

test('objectIds restricts a chart to the objects the user asked about',async t=>{
 const filterModel={schemaVersion:1,revision:7,source:'database',model:{working:{objects:[{id:'orders',name:'订单',properties:[{},{}]},{id:'customers',name:'客户',properties:[{}]}],relations:[]}}};
 const f=await fixture(t,(_req,res)=>{res.writeHead(404);res.end();},{snapshot:filterModel});
 await f.bindings.bind(f.agent.id,'session=account-a');const tool=f.tools.get('metaontoos_ontology_chart');
 const result=await tool.execute({chart:'bar',metric:'properties',objectIds:['orders']},f.exec());
 assert.deepEqual(result.points.map(point=>point.label),['订单']);
 await assert.rejects(tool.execute({chart:'bar',metric:'properties',objectIds:['missing']},f.exec()),/请选择当前有权查看/);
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
test('chart host does not treat a workspaceActive:false entry as the platform current model',async t=>{
 const directory={...modelDirectory(4),items:[{modelId:workspaceId,version:modelVersion,digest:modelDigest,revision:4,status:'published',active:true,workspaceActive:false}]};
 const f=await fixture(t,(_req,res)=>{res.writeHead(500);res.end();},{directory});
 await f.bindings.bind(f.agent.id,'session=account-a');
 await assert.rejects(f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties'},f.exec()),error=>error.code==='CHART_MODEL_UNAVAILABLE');
 await assert.rejects(f.tools.get('metaontoos_ontology_path').execute({from:'订单',to:'工单'},f.exec()),error=>error.code==='PATH_MODEL_UNAVAILABLE');
});
test('kernel without an active published workspace model fails explicitly instead of rendering blank data',async t=>{
 const empty={...modelDirectory(4),items:[]};
 const f=await fixture(t,(_req,res)=>{res.writeHead(500);res.end();},{directory:empty});
 await f.bindings.bind(f.agent.id,'session=account-a');
 await assert.rejects(f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties'},f.exec()),error=>error.code==='CHART_MODEL_UNAVAILABLE'&&/active/.test(error.message));
 await assert.rejects(f.tools.get('metaontoos_ontology_path').execute({from:'订单',to:'工单'},f.exec()),error=>error.code==='PATH_MODEL_UNAVAILABLE');
 await assert.rejects(f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec()),error=>error.code==='OBJECT_DATA_UNAVAILABLE');
});

const instancesModel={schemaVersion:1,revision:6,source:'database',model:{working:{
 objects:[{id:'orders',name:'订单',key:'order',properties:[]},{id:'customers',name:'客户',key:'customer',properties:[]}],relations:[],
 bindings:[{id:'binding-file-1',objectId:'orders',name:'文件来源',sourceId:'file-1',sourceEntity:'订单',sourceKey:'订单号',mappings:[{propertyId:'p1',sourceField:'订单号'}],assetRef:{provider:'local-file',taskId:'t1',fileId:'f1',sha256:'a'.repeat(64),sheet:'订单'}}],
},sources:[{id:'file-1',name:'文件：orders.xlsx',mode:'file',status:'available',entities:[{id:'订单',name:'订单',fields:['订单号'],records:[]}]}]}};
test('object instance tool reads the data center semantic object contract for the active model version',async t=>{
 let legacy=0;const page=semanticPage({total:2,items:[{objectId:'row-1',revision:1,typeId:'orders',values:{p1:'A'},source:{kind:'file-asset',assetId:'a'.repeat(64),datasetId:'d'.repeat(64),row:2,batchId:'b'.repeat(32)}}]});
 const f=await fixture(t,(req,res)=>{if(req.method==='POST')legacy++;res.writeHead(404);res.end();},{snapshot:instancesModel,semantic:page});
 await f.bindings.bind(f.agent.id,'session=account-a');
 const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec());
 assert.equal(legacy,0,'legacy PG preview must never be called');
 assert.deepEqual(f.semanticRequests(),['/api/data/semantic/objects?modelId='+workspaceId+'&version='+modelVersion+'&typeId=orders&page=1&pageSize=3']);
 assert.equal(result.revision,6);
 assert.deepEqual(result.modelRef,{modelId:workspaceId,version:modelVersion,digest:modelDigest});
 assert.deepEqual(result.provenance,{definition:'ontology-kernel:active-published-model',instances:'data-center:semantic-object-contract'});
 const object=result.objects[0];
 assert.equal(object.objectId,'orders');assert.equal(object.name,'订单');assert.equal(object.key,'order');
 assert.equal(object.status,'available');assert.match(object.message,/数据中心语义对象契约/);
 assert.equal(object.bindings[0].sourceMode,'file');
 assert.equal(object.data.totalRows,2);assert.equal(object.data.mode,'semantic-object');assert.equal(object.data.filesAvailable,true);
 assert.deepEqual(object.data.files,[{assetId:'a'.repeat(64),datasetId:'d'.repeat(64),row:2,batchId:'b'.repeat(32)}]);
 assert.deepEqual(object.data.samples,[{objectId:'row-1',revision:1,typeId:'orders',values:{p1:'A'},source:{kind:'file-asset',assetId:'a'.repeat(64),datasetId:'d'.repeat(64),row:2,inputDigest:undefined,mappingRunId:undefined,batchId:'b'.repeat(32)}}]);
 assert.deepEqual(object.data.instances,{model:{modelId:workspaceId,version:modelVersion,digest:modelDigest},total:2,page:1,pageSize:3,totalPages:1,dataRevision:'3',authorizationRevision:'2',items:[{objectId:'row-1',revision:1,typeId:'orders',values:{p1:'A'},source:{kind:'file-asset',assetId:'a'.repeat(64),datasetId:'d'.repeat(64),row:2,inputDigest:undefined,mappingRunId:undefined,batchId:'b'.repeat(32)}}]});
 assert.equal(JSON.stringify(result).includes('modeling/preview'),false);
});
test('empty semantic page is affirmative and every requested object is read independently',async t=>{
 const f=await fixture(t,(_req,res)=>{res.writeHead(500);res.end();},{snapshot:instancesModel,semantic:semanticPage({total:0})});
 await f.bindings.bind(f.agent.id,'session=account-a');
 const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:['orders','customers']},f.exec());
 assert.equal(f.semanticRequests().length,2);
 for(const object of result.objects){
  assert.equal(object.status,'empty');assert.equal(object.data.totalRows,0);assert.equal(object.data.instances.total,0);assert.match(object.message,/没有可读实例/);
 }
});
test('semantic contract failures stay explicit and never fall back to the legacy preview',async t=>{
 for(const [status,code,want]of [
  [503,'PERSONAL_RUNTIME_UNAVAILABLE','PERSONAL_RUNTIME_UNAVAILABLE'],
  [401,'PERSONAL_ACCOUNT_UNAUTHORIZED','PERSONAL_ACCOUNT_UNAUTHORIZED'],
  [403,'PERSONAL_ACCOUNT_FORBIDDEN','PERSONAL_ACCOUNT_FORBIDDEN'],
  [403,'FORBIDDEN','OBJECT_DATA_BUSINESS_READ_REJECTED'],
  [404,'MODEL_NOT_FOUND','MODEL_NOT_FOUND'],
  [409,'SEMANTIC_REVISION_CHANGED','SEMANTIC_REVISION_CHANGED'],
  [503,'SEMANTIC_UNCONFIGURED','SEMANTIC_UNCONFIGURED'],
  [500,'sensitive-debug-value','OBJECT_DATA_UNAVAILABLE'],
 ])await t.test(code,async t=>{
  let legacy=0;const f=await fixture(t,(req,res)=>{if(req.method==='POST')legacy++;res.writeHead(404);res.end();},{snapshot:instancesModel,semanticFailure:{status,body:{code,message:'sensitive-debug-value'}}});
  await f.bindings.bind(f.agent.id,'session=account-a');
  const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec());
  const object=result.objects[0];
  assert.equal(object.status,'unavailable');assert.equal(object.data.totalRows,null);assert.deepEqual(object.error,{code:want,status});
  assert.equal(legacy,0,'legacy PG preview must never be called');
  assert.equal(JSON.stringify(result).includes('sensitive-debug-value'),false);
 });
});
test('semantic response must be a validated page bound to the active model version',async t=>{
 const mismatch=await fixture(t,(_req,res)=>{res.writeHead(404);res.end();},{snapshot:instancesModel,semantic:semanticPage({total:2,model:{modelId:workspaceId,version:modelVersion,digest:'b'.repeat(64)}})});
 await mismatch.bindings.bind(mismatch.agent.id,'session=account-a');
 let result=await mismatch.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},mismatch.exec());
 assert.deepEqual(result.objects[0].error,{code:'OBJECT_DATA_MODEL_MISMATCH'});assert.equal(result.objects[0].data.totalRows,null);
 const malformed=await fixture(t,(_req,res)=>{res.writeHead(404);res.end();},{snapshot:instancesModel,semantic:{items:[],model:{modelId:workspaceId,version:modelVersion,digest:modelDigest}}});
 await malformed.bindings.bind(malformed.agent.id,'session=account-a');
 result=await malformed.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},malformed.exec());
 assert.deepEqual(result.objects[0].error,{code:'OBJECT_DATA_RESPONSE_INVALID'});assert.equal(result.objects[0].data.totalRows,null);
});
test('an object absent from the active model is reported without an instance query',async t=>{
 const f=await fixture(t,(_req,res)=>{res.writeHead(404);res.end();},{snapshot:instancesModel});
 await f.bindings.bind(f.agent.id,'session=account-a');
 const result=await f.tools.get('metaontoos_object_instances').execute({objectIds:['roadmap']},f.exec());
 assert.equal(result.objects[0].status,'missing');assert.equal(result.objects[0].data,null);assert.deepEqual(result.objects[0].bindings,[]);
 assert.equal(f.semanticRequests().length,0);
});
test('object data definition denial keeps proven account/runtime categories and safe text',async t=>{
 const f=await fixture(t,(_req,res)=>{res.writeHead(500);res.end();},{kernelFailure:{status:403,body:{code:'PERSONAL_RUNTIME_UNAVAILABLE',message:'sensitive-debug-value'}}});
 await f.bindings.bind(f.agent.id,'session=account-a');
 await assert.rejects(f.tools.get('metaontoos_object_instances').execute({objectIds:['orders']},f.exec()),error=>error.code==='PERSONAL_RUNTIME_UNAVAILABLE'&&error.status===403&&!error.message.includes('sensitive-debug-value'));
});
