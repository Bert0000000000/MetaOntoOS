import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {semanticComponentDriver,dataButton,dataText,findDataElement} from './semantic-component-driver.mjs';

const model={modelId:'supply',version:'1',digest:'a'.repeat(64)};
const definition={modelId:'supply',version:'1',objectTypes:[{id:'device',properties:[
 {id:'name',kind:'string',required:true,name:'名称'},
 {id:'amount',kind:'number',required:false,name:'数量'},
 {id:'enabled',kind:'boolean',required:false,name:'启用'},
]}],relationTypes:[]};
const catalog={engine:'neo4j',dataRevision:'2',authorizationRevision:'auth',models:[{model,active:true,objectTypes:[{id:'device',propertyCount:3}],relationTypes:[]}]};
const kernel={model:async()=>({definition,revision:1,status:'published',digest:model.digest})};
const record={objectId:'d1',typeId:'device',model,revision:2,values:{name:'设备一',amount:2,enabled:true}};
const resultFor=(modelRef,typeId,input,revision,replayed=false)=>({state:'committed',operationId:input.operationId,receipt:{kind:'putObject',entityId:input.objectId,revision},model:modelRef,record:{objectId:input.objectId,typeId,model:modelRef,revision,values:input.values},replayed});
const result=(input,revision,replayed=false)=>resultFor(model,'device',input,revision,replayed);
const service=(overrides={})=>({
 write:async()=>{throw Error('write was not expected');},
 read:async()=>null,
 history:async()=>({objectId:'d1',typeId:'device',limit:20,truncated:false,revisions:[record,{...record,revision:1,values:{name:'旧设备'}}]}),
 remove:async()=>{throw Object.assign(Error('语义内核尚无删除命令，本轮不支持删除平台记录。'),{status:501,code:'PLATFORM_RECORD_DELETE_UNSUPPORTED'});},
 ...overrides,
});
const driver=semanticComponentDriver();
const change=(view,name,value)=>{const node=findDataElement(view.tree,e=>e.props.name===name);assert.ok(node,name);node.props.onChange({target:{value}});};
const submit=(view)=>findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='维护平台记录').props.onSubmit({preventDefault(){}});
const mount=(overrides={},props={})=>driver.mount(driver.PlatformRecordsPanel,{service:service(overrides),kernel,catalog,...props});
const flatten=(children)=>Array.isArray(children)?children.flat(Infinity):[children];
const typeOptions=(view)=>{
 const select=findDataElement(view.tree,e=>e.type==='select'&&e.props.name==='platform-record-type');
 assert.ok(select,'platform record type selector');
 return flatten(select.props.children).filter(child=>child&&child.type==='option').map(child=>({value:child.props.value,text:dataText(child)}));
};
const selectType=(view,value)=>{
 const select=findDataElement(view.tree,e=>e.type==='select'&&e.props.name==='platform-record-type');
 assert.ok(select,'platform record type selector');
 select.props.onChange({target:{value}});
};
const ref=(modelId,version,fill='a')=>({modelId,version,digest:fill.repeat(64)});
const property=(id,name,kind='string',required=false)=>({id,name,kind,required});
const objectType=(id,properties)=>({id,properties});
const definitionFor=(modelRef,objectTypes)=>({modelId:modelRef.modelId,version:modelRef.version,objectTypes,relationTypes:[]});
const catalogEntry=(modelRef,objectTypes,extra={})=>({model:modelRef,active:true,activeInModel:true,objectTypes:objectTypes.map(type=>({id:type.id,propertyCount:type.properties.length})),relationTypes:[],...extra});
const optionValue=(modelRef,typeId)=>JSON.stringify([modelRef.modelId,modelRef.version,typeId]);

test('create submits every declared field with revision 0 and shows the kernel receipt',async()=>{
 const calls=[];const view=mount({write:async(typeId,input)=>{calls.push({typeId,input});return result(input,1);}});await view.flush();
 const text=dataText(view.tree);
 assert.match(text,/平台记录/);assert.match(text,/当前类型 device · 所在模型 supply \/ 1/);assert.match(text,/名称/);assert.match(text,/必填/);
 change(view,'platform-record-object','d1');change(view,'platform-record-name','新设备');change(view,'platform-record-amount','2.5');change(view,'platform-record-enabled','true');await view.flush();
 submit(view);await view.flush();
 assert.equal(calls.length,1);assert.equal(calls[0].typeId,'device');
 assert.equal(calls[0].input.objectId,'d1');assert.equal(calls[0].input.expectedRevision,0);assert.match(calls[0].input.operationId,/^[A-Za-z0-9-]+$/);
 assert.deepEqual(calls[0].input.values,{name:'新设备',amount:2.5,enabled:true});
 assert.match(dataText(view.tree),/写入已提交/);assert.match(dataText(view.tree),/回执修订 1/);assert.match(dataText(view.tree),/新设备/);
 view.unmount();
});

test('lists every active catalog type, ignores inactive versions, and switches definition, fields and write target',async()=>{
 const mfgRef=ref('ot-mfg-0001','2.0','b'),retOld=ref('ot-ret-0002','1.0','c'),retRef=ref('ot-ret-0002','1.1','d'),oldRef=ref('ot-old-0003','1.0','e');
 const mfgType=objectType('ot-mfg-0001',[property('ot-mfg-0001-code','设备编码','string',true),property('ot-mfg-0001-count','数量','number')]);
 const retType=objectType('ot-ret-0002',[property('ot-ret-0002-title','标题','string',true)]);
 const oldType=objectType('ot-old-0003',[property('ot-old-0003-name','旧字段','string',true)]);
 const retOldDef=definitionFor(retOld,[objectType('ot-ret-0002',[property('retired-field','旧版本字段')])]);
 const records=new Map([
  [`${mfgRef.modelId}@${mfgRef.version}`,{modelRef:mfgRef,definition:definitionFor(mfgRef,[mfgType])}],
  [`${retRef.modelId}@${retRef.version}`,{modelRef:retRef,definition:definitionFor(retRef,[retType])}],
  [`${retOld.modelId}@${retOld.version}`,{modelRef:retOld,definition:retOldDef}],
  [`${oldRef.modelId}@${oldRef.version}`,{modelRef:oldRef,definition:definitionFor(oldRef,[oldType])}],
 ]);
 const reads=[],writes=[],serviceCalls=[];const multiCatalog={...catalog,models:[
  catalogEntry(retOld,[objectType('ot-ret-0002',[property('retired-field','旧版本字段')])],{active:false,activeInModel:false}),
  catalogEntry(oldRef,[oldType],{active:false,activeInModel:false}),
  catalogEntry(retRef,[retType]),
  catalogEntry(mfgRef,[mfgType]),
 ]};
 const multiKernel={model:async(modelId,version)=>{const key=`${modelId}@${version}`;reads.push(key);const found=records.get(key);assert.ok(found,`unexpected model read ${key}`);return{definition:found.definition,revision:1,status:'published',digest:found.modelRef.digest};}};
 const recordsService=service({
  read:async(typeId,objectId)=>{serviceCalls.push({op:'read',typeId,objectId});return null;},
  write:async(typeId,input)=>{writes.push({typeId,input});return resultFor(typeId==='ot-ret-0002'?retRef:mfgRef,typeId,input,1);},
 });
 const view=mount({}, {service:recordsService,catalog:multiCatalog,kernel:multiKernel});await view.flush();
 let options=typeOptions(view);
 assert.deepEqual(options.map(option=>option.value),[optionValue(mfgRef,'ot-mfg-0001'),optionValue(retRef,'ot-ret-0002')]);
 assert.deepEqual(options.map(option=>option.text),['ot-mfg-0001','ot-ret-0002']);
 assert.deepEqual(reads,['ot-mfg-0001@2.0'],'only the selected active model definition is loaded lazily');
 let text=dataText(view.tree);
 assert.match(text,/当前类型 ot-mfg-0001 · 所在模型 ot-mfg-0001 \/ 2\.0/);
 assert.match(text,/设备编码/);assert.match(text,/数量/);assert.equal(text.includes('标题'),false);assert.equal(text.includes('旧版本字段'),false);

 selectType(view,optionValue(retRef,'ot-ret-0002'));await view.flush();
 assert.deepEqual(reads,['ot-mfg-0001@2.0','ot-ret-0002@1.1']);
 text=dataText(view.tree);
 assert.match(text,/当前类型 ot-ret-0002 · 所在模型 ot-ret-0002 \/ 1\.1/);
 assert.match(text,/标题/);assert.equal(text.includes('设备编码'),false);assert.equal(text.includes('旧版本字段'),false);

 change(view,'platform-record-object','R-1');await view.flush();
 dataButton(view.tree,'读取记录').props.onClick();await view.flush();
 assert.deepEqual(serviceCalls,[{op:'read',typeId:'ot-ret-0002',objectId:'R-1'}]);
 change(view,'platform-record-ot-ret-0002-title','新标题');await view.flush();submit(view);await view.flush();
 assert.equal(writes.length,1);assert.equal(writes[0].typeId,'ot-ret-0002');assert.deepEqual(writes[0].input.values,{'ot-ret-0002-title':'新标题'});
 text=dataText(view.tree);
 assert.match(text,/写入已提交/);assert.match(text,/模型 ot-ret-0002 \/ 1\.1/);assert.match(text,/新标题/);
 assert.equal(text.includes('设备编码'),false);
 assert.ok(typeOptions(view).every(option=>!option.text.includes('ot-old-0003')));
 view.unmount();
});

test('legacy workspaceActive markers neither select nor hide active types',async()=>{
 const alphaRef=ref('alpha-model','9','b'),workspaceRef=ref('workspace-model','22','a');
 const alphaType=objectType('alpha-type',[property('alpha-field','Alpha 字段','string',true)]);
 const workspaceType=objectType('workspace-type',[property('workspace-field','Workspace 字段','string',true)]);
 const records=new Map([
  [`${alphaRef.modelId}@${alphaRef.version}`,{modelRef:alphaRef,definition:definitionFor(alphaRef,[alphaType])}],
  [`${workspaceRef.modelId}@${workspaceRef.version}`,{modelRef:workspaceRef,definition:definitionFor(workspaceRef,[workspaceType])}],
 ]);
 const calls=[];const markerKernel={model:async(modelId,version)=>{const key=`${modelId}@${version}`;calls.push(key);const found=records.get(key);assert.ok(found);return{definition:found.definition,revision:1,status:'published',digest:found.modelRef.digest};}};
 const markedCatalog={...catalog,models:[
  catalogEntry(alphaRef,[alphaType],{workspaceActive:false}),
  catalogEntry(workspaceRef,[workspaceType],{workspaceActive:true}),
 ]};
 const view=mount({}, {catalog:markedCatalog,kernel:markerKernel});await view.flush();
 const options=typeOptions(view);
 assert.equal(options.length,2);
 assert.ok(options.some(option=>option.text.includes('alpha-type')));
 assert.ok(options.some(option=>option.text.includes('workspace-type')));
 assert.equal(calls.length,1);
 const workspaceOption=options.find(option=>option.text.includes('workspace-type'));
 const current=findDataElement(view.tree,e=>e.type==='select'&&e.props.name==='platform-record-type').props.value;
 if(current!==workspaceOption.value){selectType(view,workspaceOption.value);await view.flush();}
 assert.ok(calls.includes('workspace-model@22'),'the old marker target is selectable like any other active type');
 assert.match(dataText(view.tree),/当前类型 workspace-type · 所在模型 workspace-model \/ 22/);
 assert.match(dataText(view.tree),/Workspace 字段/);
 view.unmount();
});

test('a legacy multi-type container exposes each declared type with its own fields and typeId but the container model definition',async()=>{
 const containerRef=ref('ot-mfg-0002','3.0','b');
 const primary=objectType('ot-mfg-0002',[property('primary-code','容器类型编码','string',true)]);
 const child=objectType('ot-mfg-0002-loc',[property('child-title','位置标题','string',true),property('child-rank','排序','number')]);
 const containerDef=definitionFor(containerRef,[primary,child]);
 const kernelCalls=[],reads=[],writes=[];
 const legacyKernel={model:async(modelId,version)=>{kernelCalls.push(`${modelId}@${version}`);return{definition:containerDef,revision:2,status:'published',digest:containerRef.digest};}};
 const legacyCatalog={...catalog,models:[catalogEntry(containerRef,[primary,child])]};
 const view=mount({}, {catalog:legacyCatalog,kernel:legacyKernel,service:service({
  write:async(typeId,input)=>{writes.push({typeId,input});return resultFor(containerRef,typeId,input,1);},
  read:async(typeId,objectId)=>{reads.push({typeId,objectId});return null;},
 })});await view.flush();
 const options=typeOptions(view);
 assert.deepEqual(options.map(option=>option.value).sort(),[optionValue(containerRef,'ot-mfg-0002'),optionValue(containerRef,'ot-mfg-0002-loc')].sort());
 assert.deepEqual(kernelCalls,['ot-mfg-0002@3.0']);
 assert.match(dataText(view.tree),/当前类型 ot-mfg-0002 · 所在模型 ot-mfg-0002 \/ 3\.0/);
 assert.match(dataText(view.tree),/容器类型编码/);

 selectType(view,optionValue(containerRef,'ot-mfg-0002-loc'));await view.flush();
 assert.deepEqual(kernelCalls,['ot-mfg-0002@3.0','ot-mfg-0002@3.0'],'the container model, not the secondary type id, is loaded');
 let text=dataText(view.tree);
 assert.match(text,/当前类型 ot-mfg-0002-loc · 所在模型 ot-mfg-0002 \/ 3\.0/);
 assert.match(text,/位置标题/);assert.match(text,/排序/);assert.equal(text.includes('容器类型编码'),false);

 change(view,'platform-record-object','loc-1');await view.flush();
 dataButton(view.tree,'读取记录').props.onClick();await view.flush();
 assert.deepEqual(reads,[{typeId:'ot-mfg-0002-loc',objectId:'loc-1'}]);
 change(view,'platform-record-child-title','一号仓');await view.flush();submit(view);await view.flush();
 assert.equal(writes.length,1);assert.equal(writes[0].typeId,'ot-mfg-0002-loc');assert.deepEqual(writes[0].input.values,{'child-title':'一号仓'});
 text=dataText(view.tree);
 assert.match(text,/写入已提交/);assert.match(text,/模型 ot-mfg-0002 \/ 3\.0/);
 view.unmount();
});

test('duplicate type ids across active models are flagged as ambiguous and never load or render a writable form',async()=>{
 const aRef=ref('model-a','1.0','b'),bRef=ref('model-b','2.0','c'),goodRef=ref('ot-ret-0009','1.0','d');
 const shared='ot-mfg-0009';
 const goodType=objectType('ot-ret-0009',[property('good-field','可用字段','string',true)]);
 const calls=[];
 const ambiguityKernel={model:async(modelId,version)=>{calls.push(`${modelId}@${version}`);return{definition:definitionFor(goodRef,[goodType]),revision:1,status:'published',digest:goodRef.digest};}};
 const ambiguousCatalog={...catalog,models:[
  catalogEntry(aRef,[objectType(shared,[property('a-field','A','string')])]),
  catalogEntry(bRef,[objectType(shared,[property('b-field','B','string')])]),
  catalogEntry(goodRef,[goodType]),
 ]};
 const view=mount({}, {catalog:ambiguousCatalog,kernel:ambiguityKernel});await view.flush();
 const options=typeOptions(view);
 assert.equal(options.length,3);
 assert.equal(options.filter(option=>option.text.includes('存在歧义')).length,2);
 assert.deepEqual(calls,[]);
 let text=dataText(view.tree);
 assert.match(text,/存在歧义/);assert.match(text,/写入目标不唯一/);
 assert.equal(Boolean(findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='维护平台记录')),false);

 selectType(view,optionValue(goodRef,'ot-ret-0009'));await view.flush();
 assert.deepEqual(calls,['ot-ret-0009@1.0']);
 text=dataText(view.tree);
 assert.match(text,/当前类型 ot-ret-0009 · 所在模型 ot-ret-0009 \/ 1\.0/);
 assert.ok(findDataElement(view.tree,e=>e.type==='form'&&e.props['aria-label']==='维护平台记录'));
 assert.equal(text.includes('写入目标不唯一'),false);
 view.unmount();
});

test('empty catalogs and definition failures are explicit states and keep the selector recoverable',async()=>{
 const empty=mount({}, {catalog:{...catalog,models:[]}});await empty.flush();
 assert.match(dataText(empty.tree),/当前没有可维护的已发布且生效的对象类型/);
 assert.equal(Boolean(findDataElement(empty.tree,e=>e.type==='select'&&e.props.name==='platform-record-type')),false);
 empty.unmount();

 const ghostRef=ref('ot-mfg-0010','1.0','b');
 const ghostCatalog={...catalog,models:[catalogEntry(ghostRef,[objectType('ot-mfg-0010-ghost',[property('ghost-field','幽灵字段')])])]};
 const mismatchKernel={model:async()=>({definition:definitionFor(ghostRef,[objectType('ot-mfg-0010',[property('real-field','真实字段')])]),revision:1,status:'published',digest:ghostRef.digest})};
 const mismatch=mount({}, {catalog:ghostCatalog,kernel:mismatchKernel});await mismatch.flush();
 let text=dataText(mismatch.tree);
 assert.match(text,/不在模型 ot-mfg-0010 \/ 1\.0 的已发布定义中/);
 assert.equal(Boolean(findDataElement(mismatch.tree,e=>e.type==='form'&&e.props['aria-label']==='维护平台记录')),false);
 assert.ok(findDataElement(mismatch.tree,e=>e.type==='select'&&e.props.name==='platform-record-type'));
 mismatch.unmount();

 const errorKernel={model:async()=>{throw Error('对象类型定义读取失败。');}};
 const failed=mount({}, {catalog:ghostCatalog,kernel:errorKernel});await failed.flush();
 text=dataText(failed.tree);
 assert.match(text,/对象类型定义读取失败。/);
 assert.equal(Boolean(findDataElement(failed.tree,e=>e.type==='form'&&e.props['aria-label']==='维护平台记录')),false);
 assert.ok(findDataElement(failed.tree,e=>e.type==='select'&&e.props.name==='platform-record-type'));
 failed.unmount();
});

test('reading an existing record prefills the form and update carries its current revision',async()=>{
 const calls=[],view=mount({read:async()=>record,write:async(typeId,input)=>{calls.push({typeId,input});return result(input,3);}});await view.flush();
 change(view,'platform-record-object','d1');await view.flush();dataButton(view.tree,'读取记录').props.onClick();await view.flush();
 assert.match(dataText(view.tree),/当前记录/);assert.match(dataText(view.tree),/修订 2/);
 change(view,'platform-record-name','设备二');await view.flush();submit(view);await view.flush();
 assert.equal(calls.length,1);assert.equal(calls[0].input.expectedRevision,2);assert.deepEqual(calls[0].input.values,{name:'设备二',amount:2,enabled:true});
 assert.match(dataText(view.tree),/回执修订 3/);view.unmount();
});

test('a revision conflict is shown explicitly and reloads through the read path',async()=>{
 let reads=0;const view=mount({read:async()=>{reads++;return record;},write:async()=>{throw Object.assign(Error('记录修订已变化，请重新读取后再提交。'),{status:409,code:'REVISION_CONFLICT'});}});await view.flush();
 change(view,'platform-record-object','d1');await view.flush();dataButton(view.tree,'读取记录').props.onClick();await view.flush();
 change(view,'platform-record-name','冲突值');await view.flush();submit(view);await view.flush();
 const text=dataText(view.tree);assert.match(text,/REVISION_CONFLICT/);assert.match(text,/其他写入已更新该记录/);assert.equal(text.includes('写入已提交'),false);
 assert.ok(dataButton(view.tree,'重新读取'));const before=reads;dataButton(view.tree,'重新读取').props.onClick();await view.flush();assert.equal(reads,before+1);
 view.unmount();
});

test('history renders every returned revision and keeps a failure state',async()=>{
 const view=mount({read:async()=>record});await view.flush();change(view,'platform-record-object','d1');await view.flush();dataButton(view.tree,'读取记录').props.onClick();await view.flush();
 dataButton(view.tree,'读取历史').props.onClick();await view.flush();
 const text=dataText(view.tree);assert.match(text,/历史修订/);assert.match(text,/修订 2/);assert.match(text,/修订 1/);assert.match(text,/旧设备/);assert.match(text,/设备一/);
 view.unmount();
 const failure=mount({read:async()=>record,history:async()=>{throw Object.assign(Error('历史修订不可读或已缺失。'),{status:503,code:'HISTORY_UNAVAILABLE'});}});await failure.flush();change(failure,'platform-record-object','d1');await failure.flush();dataButton(failure.tree,'读取记录').props.onClick();await failure.flush();dataButton(failure.tree,'读取历史').props.onClick();await failure.flush();
 assert.match(dataText(failure.tree),/HISTORY_UNAVAILABLE/);assert.equal(dataText(failure.tree).includes('修订 1'),false);failure.unmount();
});

test('delete stays visible, states the kernel gap and never renders a fake success',async()=>{
 const view=mount();await view.flush();change(view,'platform-record-object','d1');await view.flush();
 assert.match(dataText(view.tree),/内核暂不支持删除平台记录/);
 dataButton(view.tree,'尝试删除（将明确拒绝）').props.onClick();await view.flush();
 const text=dataText(view.tree);assert.match(text,/PLATFORM_RECORD_DELETE_UNSUPPORTED/);assert.match(text,/501/);assert.equal(text.includes('删除成功'),false);view.unmount();
});

test('permission denial and missing model definitions remain actionable error states',async()=>{
 const denied=mount({write:async()=>{throw Object.assign(Error('当前身份没有此操作的权限。'),{status:403,code:'FORBIDDEN'});}});await denied.flush();change(denied,'platform-record-object','d1');change(denied,'platform-record-name','x');await denied.flush();submit(denied);await denied.flush();
 const text=dataText(denied.tree);assert.match(text,/FORBIDDEN/);assert.match(text,/403/);assert.equal(text.includes('写入已提交'),false);denied.unmount();
 const unavailable=driver.mount(driver.PlatformRecordsPanel,{service:service(),catalog});await unavailable.flush();assert.match(dataText(unavailable.tree),/本体定义读取不可用/);assert.equal(Boolean(findDataElement(unavailable.tree,e=>e.type==='form'&&e.props['aria-label']==='维护平台记录')),false);unavailable.unmount();
});

test('the business-object work entry mounts platform record maintenance',async()=>{
 const page={items:[],model,dataRevision:'2',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:0,totalPages:1}};
 const semantic={status:async()=>({engine:'neo4j',state:'ready'}),catalog:async()=>catalog,objects:async()=>page,relations:async()=>page,object:async()=>null,relation:async()=>null,paths:async()=>({engine:'neo4j',model,dataRevision:'2',authorizationRevision:'auth',paths:[],truncated:false,limits:{maxDepth:3,limit:10}})};
 const records=service();
 const view=driver.mount(driver.DataCenterPage,{service:{},integration:{},semantic,records,kernel});await view.flush();
 dataButton(view.tree,'业务对象').props.onClick();await view.flush();
 const entry=findDataElement(view.tree,e=>e.type===driver.SemanticDataExplorer);
 assert.ok(entry,'business objects must mount the semantic explorer');assert.equal(entry.props.records,records);assert.equal(entry.props.kernel,kernel);
 view.unmount();
 const explorer=driver.mount(driver.SemanticDataExplorer,{service:semantic,records,kernel},{descendants:[driver.PlatformRecordsPanel]});await explorer.flush();
 assert.ok(findDataElement(explorer.tree,e=>e.props['data-testid']==='platform-records'));assert.match(dataText(explorer.tree),/平台记录/);
 explorer.unmount();
});

test('the panel uses a single-column narrow layout',()=>{
 const css=readFileSync(new URL('../src/features/data/semantic-data.css',import.meta.url),'utf8');
 assert.match(css,/@media\(max-width:760px\)\{[\s\S]*?\.moo-platform-record-grid\{grid-template-columns:minmax\(0,1fr\)\}/);
});

test('the large multi-type selector shows business names from the kernel directory while keeping type ids as values',async()=>{
 const mfgRef=ref('ot-mfg-0001','1.1','b'),retRef=ref('ot-ret-0002','1.1','c');
 const mfgType=objectType('ot-mfg-0001',[property('ot-mfg-0001-code','设备编码','string',true)]);
 const retType=objectType('ot-ret-0002',[property('ot-ret-0002-title','标题','string',true)]);
 const cat={...catalog,models:[catalogEntry(retRef,[retType]),catalogEntry(mfgRef,[mfgType])]};
 const records=new Map([[`${mfgRef.modelId}@${mfgRef.version}`,definitionFor(mfgRef,[mfgType])],[`${retRef.modelId}@${retRef.version}`,definitionFor(retRef,[retType])]]);
 const namedKernel={
  models:async query=>{assert.equal(query.page,1);return{engine:'neo4j',dataRevision:'rev-3',authorizationRevision:'auth',pagination:{page:1,pageSize:50,total:2,totalPages:1},items:[
   {modelId:mfgRef.modelId,version:mfgRef.version,digest:mfgRef.digest,revision:2,status:'published',active:true,objectTypeId:mfgRef.modelId,objectTypeName:'制造设备台账'},
   {modelId:mfgRef.modelId,version:'1.0',digest:mfgRef.digest,revision:1,status:'published',active:false,objectTypeId:mfgRef.modelId,objectTypeName:'制造设备台账'},
   {modelId:retRef.modelId,version:retRef.version,digest:retRef.digest,revision:2,status:'published',active:true,objectTypeId:retRef.modelId,objectTypeName:'验收工单'},
  ]};},
  model:async(modelId,version)=>({definition:records.get(`${modelId}@${version}`),revision:2,status:'published',digest:modelId===mfgRef.modelId?mfgRef.digest:retRef.digest}),
 };
 const view=mount({}, {catalog:cat,kernel:namedKernel});await view.flush();
 const options=typeOptions(view);
 assert.deepEqual(options.map(option=>option.value),[optionValue(mfgRef,'ot-mfg-0001'),optionValue(retRef,'ot-ret-0002')]);
 assert.deepEqual(options.map(option=>option.text),['制造设备台账（ot-mfg-0001）','验收工单（ot-ret-0002）']);
 selectType(view,optionValue(mfgRef,'ot-mfg-0001'));await view.flush();
 assert.match(dataText(view.tree),/当前类型 ot-mfg-0001 · 所在模型 ot-mfg-0001 \/ 1\.1/);
 assert.match(dataText(view.tree),/设备编码/);
 view.unmount();
});
