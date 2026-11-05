import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpOntologyServices } from '../src/services/http-ontology-service.ts';
import { createOntologySeed } from '../src/services/ontology-service.ts';
import { objectDraftSnapshot } from '../src/services/object-publication.ts';
const snapshot={schemaVersion:1,revision:4,updatedAt:'2026-10-15T00:00:00Z',source:'database',model:createOntologySeed()};

test('local preview accepts trusted parsed rows and rejects a different object, mode or broken file provenance',async()=>{
 const storage={table:'metaontoos_ontology.objects',objectKey:'equipment',status:'available',definitionRecords:1,businessRecords:null,columns:[],fields:[]};
 const file={taskId:'task',fileId:'file',name:'设备.csv',sha256:'a'.repeat(64),size:20,format:'csv',entry:'upload',adoptedAt:'2026-10-16T00:00:00Z',available:true,previewStatus:'saved',retrieval:'original-attachment',message:'由原文件重新解析',excerpts:[],tables:[{sheet:'CSV',headerRow:1,columnStart:1,rowCount:2,columnCount:1,sampledRows:2,sampleLimit:20,columns:[{column:1,name:'编码'}],rows:[{row:1,values:['编码']},{row:2,values:['A001']}]}]};
 const payload={revision:4,objectId:'o',mode:'local',modelVersion:null,status:'available',message:'已读取',sources:[],localData:{objectId:'o',objectName:'设备',propertyCount:0,origin:'file',files:[file],storage,omittedFiles:0}};
 const service=value=>createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(value))}).modeling;
 assert.deepEqual((await service(payload).preview({objectId:'o',mode:'local'})).localData.files[0].tables[0].rows[1].values,['A001']);
 for(const bad of [{...payload,objectId:'foreign'},{...payload,mode:'draft'},{...payload,localData:{...payload.localData,objectId:'foreign'}},{...payload,localData:{...payload.localData,files:[{...file,sha256:'invented'}]}},{...payload,localData:{...payload.localData,files:[{...file,tables:[{...file.tables[0],dataRowCount:-1}]}]}}])await assert.rejects(service(bad).preview({objectId:'o',mode:'local'}),/预览.*无效/);
});
test('local source reads bind the requested object and reject malformed or foreign source previews',async()=>{
  const storage={table:'metaontoos_ontology.objects',objectKey:'equipment',status:'available',definitionRecords:1,businessRecords:null,columns:[{name:'definition',type:'jsonb',nullable:false}],fields:[]};
  const payload={revision:4,objectId:'o/one',objects:[{objectId:'o/one',objectName:'设备',propertyCount:0,origin:'system',files:[],storage}]},calls=[];
  const service=createHttpOntologyServices({fetch:async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify(payload));}}).modeling;
  assert.deepEqual(await service.localSources('o/one'),payload);
  assert.equal(calls[0].url,'/metaontoos-platform/ontology-api/modeling/local-sources?objectId=o%2Fone');assert.equal(calls[0].init.method,'GET');assert.equal(calls[0].init.credentials,'same-origin');
  for(const bad of [{...payload,objectId:'another'}, {...payload,objects:[{...payload.objects[0],objectId:'foreign'}]}, {...payload,objects:[{...payload.objects[0],propertyCount:-1}]}, {...payload,objects:[{...payload.objects[0],origin:'file',files:[{name:'伪造副本'}]}]}]){
    await assert.rejects(createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(bad))}).modeling.localSources('o/one'),/本地来源.*无效/);
  }
});
test('modeling HTTP persists through the protected API, validates revision, readback and synchronizes dashboard',async()=>{
  const calls=[],updates=[];
  const services=createHttpOntologyServices({fetch:async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify(snapshot));},onSnapshot:s=>updates.push(s)});
  assert.equal(typeof services.modeling?.command,'function');
  const command={type:'delete-semantic',id:'draft-only'};
  assert.deepEqual(await services.modeling.command(command,3),snapshot);
  assert.equal(calls[0].url,'/metaontoos-platform/ontology-api/modeling/command');assert.deepEqual(JSON.parse(calls[0].init.body),{command,revision:3});assert.equal(calls[0].init.credentials,'same-origin');assert.equal(new Headers(calls[0].init.headers).has('authorization'),false);assert.equal(updates.length,1);
  await assert.rejects(services.modeling.command(command,-1),/修订/);
  const malformed=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({...snapshot,revision:3}))});
  await assert.rejects(malformed.modeling.command(command,3),/修订|读回/);
  const wrong=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(snapshot))});
  await assert.rejects(wrong.modeling.command({type:'save-semantic',id:'new-id',draft:{name:'未保存'}},3),/读回/);
});
test('modeling rejects malformed successful check/preview responses and preserves API errors',async()=>{
  const bad=createHttpOntologyServices({fetch:async()=>new Response('{}')});
  await assert.rejects(bad.modeling.check({kind:'model'}),/核对.*无效/);
  await assert.rejects(bad.modeling.preview({objectId:'o'}),/预览.*无效/);
  const conflict=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({message:'核对已过期',code:'REVIEW_STALE'}),{status:409})});
  await assert.rejects(conflict.modeling.command({type:'publish-model'},4),e=>e.status===409&&e.code==='REVIEW_STALE');
});
test('modeling check and preview carry only the documented target/request and retain source provenance',async()=>{
  const calls=[],target={kind:'object',objectId:'o'},request={objectId:'o',mode:'draft'};
  const review={target,revision:4,reviewToken:'a'.repeat(64),errors:[],warnings:[],impacts:[],diff:[],breaking:false,canPublish:true};
  const preview={revision:4,mode:'draft',modelVersion:null,objectId:'o',status:'unavailable',message:'未接入',sources:[{bindingId:'b',sourceId:'s',sourceName:'已存来源',sourceEntity:'e',example:true,adapter:'persisted-registered-source-copy',status:'unavailable',message:'不可用',missingFields:[],rows:[]}]};
  const service=createHttpOntologyServices({fetch:async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify(url.endsWith('/check')?review:preview));}}).modeling;
  assert.deepEqual(await service.check(target),review);assert.deepEqual(JSON.parse(calls[0].init.body),{target});
  assert.deepEqual(await service.preview(request),preview);assert.deepEqual(JSON.parse(calls[1].init.body),{request});
});

test('object check validates a nonempty owner and restoration version before accepting its review token',async()=>{
  for(const target of [{kind:'object',objectId:'partner'},{kind:'restore-object',objectId:'partner',version:'1.0'}]){
    const review={target,revision:4,reviewToken:'a'.repeat(64),errors:[],warnings:[],impacts:[],diff:[],breaking:false,canPublish:true};
    const services=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(review))});
    assert.deepEqual(await services.modeling.check(target),review);
  }
  for(const target of [{kind:'object',objectId:''},{kind:'object'},{kind:'restore-object',objectId:'partner',version:''}]){
    const review={target,revision:4,reviewToken:'a'.repeat(64),errors:[],warnings:[],impacts:[],diff:[],breaking:false,canPublish:true};
    await assert.rejects(createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(review))}).modeling.check(target),/核对.*无效/);
  }
});
test('check compares owner and restore version independently of JSON property order',async()=>{
  const target={kind:'restore-object',objectId:'partner',version:'1.0'};
  const review={target:{version:'1.0',objectId:'partner',kind:'restore-object'},revision:4,reviewToken:'a'.repeat(64),errors:[],warnings:[],impacts:[],diff:[],breaking:false,canPublish:true};
  const service=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(review))}).modeling;
  assert.deepEqual(await service.check(target),review);
  for(const different of [{kind:'restore-object',objectId:'resource',version:'1.0'},{kind:'restore-object',objectId:'partner',version:'2.0'}])await assert.rejects(service.check(different),/核对.*无效/);
});
test('publication readback cannot accept another object with the same version',async()=>{
  const model=createOntologySeed();
  model.releases=[{objectId:'resource',objectName:'资源',version:'1.0',publication:'formal',scope:'测试',note:'冻结',snapshot:objectDraftSnapshot(model,'resource')}];
  const services=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({...snapshot,model}))});
  const input={type:'publish-object',objectId:'partner',version:'1.0',scope:'测试',changeNote:'冻结',reviewToken:'a'.repeat(64)};
  await assert.rejects(services.modeling.command(input,3),/读回/);
  model.releases.push({objectId:'partner',objectName:'业务伙伴',version:'1.0',publication:'formal',scope:'测试',note:'冻结',snapshot:objectDraftSnapshot(model,'partner')});
  assert.equal((await services.modeling.command(input,3)).model.releases.length,2);
});

test('restoration readback checks all owned definitions while preserving unrelated object changes',async()=>{
  const model=createOntologySeed(),captured=objectDraftSnapshot(model,'partner');
  model.releases=[{objectId:'partner',version:'1.0',publication:'formal',snapshot:captured}];
  model.working.objects.find(object=>object.id==='resource').description='另一对象保持最新';
  const owner=model.working.objects.find(object=>object.id==='partner');owner.properties[0].name='尚未恢复';
  const service=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({...snapshot,model}))}).modeling;
  const command={type:'restore-object-release',objectId:'partner',version:'1.0',reviewToken:'a'.repeat(64)};
  await assert.rejects(service.command(command,3),/读回/);
  owner.properties=structuredClone(captured.objects[0].properties);
  const restored=await service.command(command,3);assert.equal(restored.model.working.objects.find(object=>object.id==='resource').description,'另一对象保持最新');
});
test('legacy aggregate or semantic history cannot become a successful publication readback',async()=>{
  const model=createOntologySeed(),semantic=model.semantics.items[0],fixed=semantic.versions[0];
  Object.assign(fixed.snapshot,{scope:'测试',changeNote:'旧历史'});
  model.releases=[{version:'1.0',publication:'formal',scope:'测试',note:'旧历史',snapshot:structuredClone(model.working)}];
  const service=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({...snapshot,model}))}).modeling;
  for(const command of [{type:'publish-model',version:'1.0',scope:'测试',changeNote:'旧历史'},{type:'publish-semantic',id:semantic.id,version:fixed.version,scope:'测试',changeNote:'旧历史'},{type:'restore-release',version:'1.0'}])await assert.rejects(service.command(command,3),/读回/);
});

test('legacy snapshots missing a definition collection are normalized before views iterate them',async()=>{
  const model=createOntologySeed();
  delete model.working.measures;
  const loaded=await createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({...snapshot,model}))}).ontology.load();
  assert.deepEqual(loaded.model.working.measures,[]);
});
