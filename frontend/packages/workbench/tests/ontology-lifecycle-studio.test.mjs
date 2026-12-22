import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {modelComponentDriver,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {ModelWorkspaceSession} from '../src/features/ontology/kernel/workspace-state.ts';

const driver=modelComponentDriver();
const dir=items=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page:1,pageSize:50,total:items.length,totalPages:1}});
const makeDefinition=async(modelId,count)=>({modelId,version:'1',objectTypes:Array.from({length:count},(_,index)=>({id:`对象${index+1}`,name:`对象${index+1}`,properties:[]})),relationTypes:[]});
const collect=(tree,predicate,out=[])=>{
 if(Array.isArray(tree)){for(const item of tree)collect(item,predicate,out);return out;}
 if(!React.isValidElement(tree))return out;
 if(predicate(tree))out.push(tree);
 collect(tree.props.children,predicate,out);collect(tree.props.footer,predicate,out);
 return out;
};
const cards=view=>collect(view.tree,element=>typeof element.type==='function'&&element.type.name==='OntologyCard');
const expandDomains=view=>{
 const toggles=collect(view.tree,element=>element.props?.['data-ols']==='domain-toggle');
 for(const toggle of toggles)toggle.props.onClick();
 view.render();
};
const mountStudio=api=>{
 const view=driver.mount(driver.OntologyLifecycleStudio,{service:api,identityKey:'account-a'});
 return view;
};
const waitForToggles=async view=>{
 await view.waitFor(()=>collect(view.tree,element=>element.props?.['data-ols']==='domain-toggle').length>0,{label:'catalog domains rendered'});
 expandDomains(view);
};

test('lifecycle catalog reads one pinned active overview for real summaries without per-model N+1 reads',async t=>{
 const models=[
  {modelId:'equipment-ledger',name:'设备台账',objects:2},
  {modelId:'equipment-order',name:'设备工单',objects:1},
  {modelId:'equipment-spare',name:'设备备件',objects:3},
 ];
 const definitions=await Promise.all(models.map(model=>makeDefinition(model.modelId,model.objects)));
 const digests=await Promise.all(definitions.map(definition=>canonicalModelDigest(definition)));
 const items=models.map((model,index)=>({modelId:model.modelId,version:'1',digest:digests[index],revision:index+1,status:'published',active:true,objectTypeId:model.name,objectTypeName:model.name}));
 const overview={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:models.map((model,index)=>({model:{modelId:model.modelId,version:'1',digest:digests[index]},revision:index+1,definition:definitions[index]}))};
 const calls={models:0,overview:0,model:0};
 const api={
  models:async()=>{calls.models++;return dir(items);},
  activeModelOverview:async()=>{calls.overview++;return overview;},
  model:async()=>{calls.model++;throw Error('active rows must not be read individually');},
 };
 const view=mountStudio(api);
 try{
  await waitForToggles(view);
  await view.waitFor(()=>cards(view).length===3&&cards(view).every(card=>card.props.summary.loaded===true),{label:'active overview summaries loaded'});
  assert.deepEqual(calls,{models:1,overview:1,model:0});
  const summaries=Object.fromEntries(cards(view).map(card=>[card.props.summary.row.modelId,card.props.summary]));
  assert.deepEqual(Object.keys(summaries).sort(),models.map(model=>model.modelId).sort());
  for(const model of models){
   assert.equal(summaries[model.modelId].name,model.name);
   assert.equal(summaries[model.modelId].objectCount,model.objects);
   assert.equal(summaries[model.modelId].loaded,true);
   assert.equal(summaries[model.modelId].failed,undefined);
  }
  assert.match(dataText(view.tree),/共 3 个本体/);
 }finally{view.unmount();}
});

test('lifecycle catalog marks failed summaries unavailable instead of zero counts, and retries the overview',async t=>{
 const definitions=await Promise.all([makeDefinition('equipment-ledger',2),makeDefinition('equipment-order',1)]);
 const digests=await Promise.all(definitions.map(definition=>canonicalModelDigest(definition)));
 const items=[{modelId:'equipment-ledger',version:'1',digest:digests[0],revision:2,status:'published',active:true,objectTypeName:'设备台账'},{modelId:'equipment-order',version:'1',digest:digests[1],revision:1,status:'published',active:true,objectTypeName:'设备工单'}];
 const overview={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:items.map((item,index)=>({model:{modelId:item.modelId,version:'1',digest:item.digest},revision:item.revision,definition:definitions[index]}))};
 let fail=true;const calls={overview:0,model:0};
 const api={
  models:async()=>dir(items),
  activeModelOverview:async()=>{calls.overview++;if(fail)throw Object.assign(Error('网关繁忙'),{status:503});return overview;},
  model:async()=>{calls.model++;throw Error('overview failure must not trigger per-model fallback');},
 };
 const view=mountStudio(api);
 try{
  await waitForToggles(view);
  await view.waitFor(()=>cards(view).length===2&&cards(view).every(card=>card.props.summary.failed===true),{label:'unavailable summaries rendered'});
  for(const card of cards(view)){
   assert.equal(card.props.summary.loaded,false);
   assert.equal(card.props.summary.failed,true);
   assert.equal(card.props.summary.objectCount,0);
  }
  const notice=findDataElement(view.tree,element=>element.props?.['data-ols']==='details-notice');
  assert.ok(notice,'failed overview exposes a visible status notice');
  assert.match(dataText(notice),/对象结构与说明暂时没有读取到/);
  assert.equal(calls.model,0);
  const retry=findDataElement(notice,element=>element.type==='button'&&dataText(element)==='重试');
  assert.ok(retry,'notice provides a retry action');
  fail=false;retry.props.onClick();
  await view.waitFor(()=>cards(view).length===2&&cards(view).every(card=>card.props.summary.loaded===true),{label:'overview recovered after retry'});
  assert.equal(calls.overview,2);
  assert.equal(calls.model,0);
  assert.deepEqual(cards(view).map(card=>card.props.summary.objectCount).sort(),[1,2]);
  assert.equal(findDataElement(view.tree,element=>element.props?.['data-ols']==='details-notice'),null);
 }finally{view.unmount();}
});

test('lifecycle catalog reads the newest draft individually while published rows still use the overview',async t=>{
 const published=await makeDefinition('equipment-ledger',2);
 const draft={...await makeDefinition('equipment-ledger',3),version:'2'};
 const order=await makeDefinition('equipment-order',1);
 const [publishedDigest,draftDigest,orderDigest]=await Promise.all([canonicalModelDigest(published),canonicalModelDigest(draft),canonicalModelDigest(order)]);
 const items=[
  {modelId:'equipment-ledger',version:'1',digest:publishedDigest,revision:2,status:'published',active:true,objectTypeName:'设备台账'},
  {modelId:'equipment-ledger',version:'2',digest:draftDigest,revision:3,status:'draft',active:false,objectTypeName:'设备台账'},
  {modelId:'equipment-order',version:'1',digest:orderDigest,revision:1,status:'published',active:true,objectTypeName:'设备工单'},
 ];
 const overview={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:[
  {model:{modelId:'equipment-ledger',version:'1',digest:publishedDigest},revision:2,definition:published},
  {model:{modelId:'equipment-order',version:'1',digest:orderDigest},revision:1,definition:order},
 ]};
 const modelCalls=[];const calls={overview:0};
 const api={
  models:async()=>dir(items),
  activeModelOverview:async()=>{calls.overview++;return overview;},
  model:async(modelId,version)=>{modelCalls.push([modelId,version]);return{definition:draft,revision:3,status:'draft',digest:draftDigest};},
 };
 const view=mountStudio(api);
 try{
  await waitForToggles(view);
  await view.waitFor(()=>cards(view).length===2&&cards(view).every(card=>card.props.summary.loaded===true),{label:'draft and published summaries loaded'});
  assert.equal(calls.overview,1);
  assert.deepEqual(modelCalls,[['equipment-ledger','2']]);
  const summaries=Object.fromEntries(cards(view).map(card=>[card.props.summary.row.modelId,card.props.summary]));
  assert.equal(summaries['equipment-ledger'].version,'2');
  assert.equal(summaries['equipment-ledger'].status,'draft');
  assert.equal(summaries['equipment-ledger'].objectCount,3);
  assert.equal(summaries['equipment-order'].version,'1');
  assert.equal(summaries['equipment-order'].status,'published');
  assert.equal(summaries['equipment-order'].objectCount,1);
 }finally{view.unmount();}
});

test('lifecycle catalog keeps the sequential compatibility path for services without overview',async t=>{
 const definitions=await Promise.all([makeDefinition('equipment-ledger',2),makeDefinition('equipment-order',1)]);
 const digests=await Promise.all(definitions.map(definition=>canonicalModelDigest(definition)));
 const items=definitions.map((definition,index)=>({modelId:definition.modelId,version:'1',digest:digests[index],revision:index+1,status:'published',active:true,objectTypeName:index===0?'设备台账':'设备工单'}));
 const modelCalls=[];
 const api={
  models:async()=>dir(items),
  model:async(modelId,version)=>{modelCalls.push([modelId,version]);const index=definitions.findIndex(definition=>definition.modelId===modelId);return{definition:definitions[index],revision:index+1,status:'published',digest:digests[index]};},
 };
 const view=mountStudio(api);
 try{
  await waitForToggles(view);
  await view.waitFor(()=>cards(view).length===2&&cards(view).every(card=>card.props.summary.loaded===true),{label:'legacy summaries loaded'});
  assert.deepEqual(modelCalls.sort(),[['equipment-ledger','1'],['equipment-order','1']]);
  assert.deepEqual(cards(view).map(card=>card.props.summary.objectCount).sort(),[1,2]);
 }finally{view.unmount();}
});

test('lifecycle catalog stops fallback reads at the first 429 and recovers every unavailable summary through one retry',async t=>{
 const definitions=await Promise.all([makeDefinition('rate-ledger',2),makeDefinition('rate-order',1),makeDefinition('rate-spare',3)]);
 const names=['设备台账','设备工单','设备备件'];
 const items=definitions.map((definition,index)=>({modelId:definition.modelId,version:'1',digest:'0'.repeat(64),revision:index+1,status:'draft',active:false,objectTypeName:names[index]}));
 let limited=true;const calls={models:0,overview:0,model:0};
 const api={
  models:async()=>{calls.models++;return dir(items);},
  activeModelOverview:async()=>{calls.overview++;return {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:[]};},
  model:async(modelId,version)=>{
   calls.model++;
   if(limited)throw Object.assign(Error('请求过于频繁'),{status:429,code:'RATE_LIMITED'});
   const index=definitions.findIndex(definition=>definition.modelId===modelId);
   return {definition:definitions[index],revision:index+1,status:'draft',digest:items[index].digest};
  },
 };
 const view=mountStudio(api);
 try{
  await waitForToggles(view);
  await view.waitFor(()=>cards(view).length===3&&cards(view).every(card=>card.props.summary.failed===true),{label:'rate-limited summaries marked unavailable'});
  assert.equal(calls.model,1,'a 429 must stop the remaining per-model burst instead of issuing one request per row');
  assert.ok(cards(view).every(card=>card.props.summary.loaded===false&&card.props.summary.objectCount===0));
  const notice=findDataElement(view.tree,element=>element.props?.['data-ols']==='details-notice');
  assert.ok(notice,'rate-limited fallback exposes a visible status notice');
  assert.match(dataText(notice),/对象结构读取较频繁/);
  assert.match(dataText(notice),/还有 3 个本体的摘要尚未读取/);
  const retry=findDataElement(notice,element=>element.type==='button'&&dataText(element)==='重试');
  assert.ok(retry,'notice provides a retry action');
  limited=false;retry.props.onClick();
  await view.waitFor(()=>cards(view).length===3&&cards(view).every(card=>card.props.summary.loaded===true),{label:'retry recovered all summaries'});
  assert.equal(calls.model,4,'retry reads each unavailable summary once');
  assert.deepEqual(cards(view).map(card=>card.props.summary.objectCount).sort(),[1,2,3]);
  assert.equal(findDataElement(view.tree,element=>element.props?.['data-ols']==='details-notice'),null);
 }finally{view.unmount();}
});

test('lifecycle studio presents the domain tree, search, domain view and returns from a workspace',async t=>{
 const definitions=await Promise.all([{...await makeDefinition('equipment-ledger',2),version:'1.0'},{...await makeDefinition('equipment-order',1),version:'1.0'},{...await makeDefinition('finance-invoice',1),version:'1.0'}]);
 const digests=await Promise.all(definitions.map(definition=>canonicalModelDigest(definition)));
 const rows=[
  {modelId:'equipment-ledger',version:'1.0',digest:digests[0],revision:2,status:'published',active:true,objectTypeId:'对象1',objectTypeName:'设备台账'},
  {modelId:'equipment-order',version:'1.0',digest:digests[1],revision:1,status:'published',active:true,objectTypeId:'对象1',objectTypeName:'设备工单'},
  {modelId:'finance-invoice',version:'1.0',digest:digests[2],revision:1,status:'published',active:true,objectTypeId:'对象1',objectTypeName:'财务发票'},
 ];
 const overview={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:rows.map((row,index)=>({model:{modelId:row.modelId,version:row.version,digest:row.digest},revision:row.revision,definition:definitions[index]}))};
 const api={
  models:async()=>dir(rows),
  activeModelOverview:async()=>overview,
  model:async(modelId)=>{const index=rows.findIndex(row=>row.modelId===modelId);return{definition:definitions[index],revision:rows[index].revision,status:'published',digest:digests[index]};},
 };
 const view=mountStudio(api);
 const byData=name=>collect(view.tree,element=>element.props?.['data-ols']===name);
 const firstData=name=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
 try{
  await view.waitFor(()=>byData('ontology-chip').length===3&&byData('ontology-chip').every(chip=>dataText(chip).includes('对象类型')),{label:'collapsed domain chips loaded'});
  const root=firstData('tree-overview');
  assert.ok(root,'sidebar exposes the overview root');
  assert.match(dataText(root),/2 个领域 · 3 个本体/);
  assert.equal(byData('tree-domain').length,2);
  assert.equal(byData('tree-domain-toggle').length,2);
  assert.match(dataText(findDataElement(view.tree,element=>typeof element.props?.className==='string'&&element.props.className==='ols-tree-caption')),/业务领域容器/);
  assert.equal(byData('ontology-card').length,0,'domains start collapsed so every chip carries its version and summary');
  assert.equal(byData('domain-card').length,2);

  firstData('catalog-search').props.onChange({target:{value:'设备'}});
  view.render();
  const results=firstData('search-results');
  assert.ok(results,'typing in the catalog search renders results instead of domain cards');
  assert.match(dataText(results),/找到 2 个匹配/);
  assert.equal(collect(results,element=>typeof element.type==='function'&&element.type.name==='OntologyCard').length,2);
  assert.equal(byData('domain-card').length,0);
  firstData('catalog-search').props.onChange({target:{value:''}});
  view.render();
  assert.equal(byData('domain-card').length,2);

  const links=collect(view.tree,element=>typeof element.props?.className==='string'&&element.props.className.includes('ols-link-btn')&&dataText(element).includes('查看领域'));
  assert.equal(links.length,2);
  links[0].props.onClick();
  view.render();
  assert.ok(firstData('back-overview'),'domain view offers a way back to the overview');
  assert.equal(cards(view).length,2);
  assert.deepEqual(cards(view).map(card=>card.props.summary.row.modelId).sort(),['equipment-ledger','equipment-order']);
  firstData('back-overview').props.onClick();
  view.render();
  assert.equal(byData('ontology-chip').length,3);

  const chip=byData('ontology-chip').find(element=>element.props['data-model-id']==='equipment-ledger');
  assert.ok(chip,'ontology chip opens its own workspace');
  chip.props.onClick();
  await view.waitFor(()=>!!firstData('workspace')&&collect(view.tree,element=>typeof element.props?.['data-ols-tab']==='string').length===9,{label:'workspace opened from the ontology chip'});
  assert.match(dataText(firstData('workspace')),/equipment-ledger/);
  assert.match(dataText(firstData('workspace')),/版本 v1\.0/);
  assert.deepEqual(collect(view.tree,element=>typeof element.props?.['data-ols-tab']==='string').map(element=>element.props['data-ols-tab']),['overview','objects','interfaces','relations','actions','rules','semantics','bindings','versions']);
  firstData('back-catalog').props.onClick();
  view.render();
  await view.waitFor(()=>!firstData('workspace')&&!!firstData('catalog-search'),{label:'workspace returned to the catalog'});
  assert.equal(byData('ontology-chip').length,3);
 }finally{view.unmount();}
});

test('lifecycle workspace keeps role-based relations visible and marks endpoints outside the ontology',async t=>{
 const definition={modelId:'ot-mfg-0001',version:'1.1',objectTypes:[{id:'ot-mfg-0001',name:'制造·设备台账',properties:[]}],relationTypes:[{id:'reltype-in-mfg',name:'制造·领域归属',roles:[{id:'member',objectTypeIds:['ot-mfg-0001'],min:1,max:1},{id:'domain',objectTypeIds:['ot-anchor-mfg'],min:1,max:1}]}]};
 const digest=await canonicalModelDigest(definition);
 const row={modelId:'ot-mfg-0001',version:'1.1',digest,revision:2,status:'published',active:true,objectTypeId:'ot-mfg-0001',objectTypeName:'制造·设备台账'};
 const overview={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:[{model:{modelId:row.modelId,version:row.version,digest},revision:row.revision,definition}]};
 const api={models:async()=>dir([row]),activeModelOverview:async()=>overview,model:async()=>({definition,revision:row.revision,status:'published',digest})};
 const view=mountStudio(api);
 const firstData=name=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
 try{
  await view.waitFor(()=>{const chip=firstData('ontology-chip');return !!chip&&dataText(chip).includes('1 关系');},{label:'canonical relation counted on the catalog chip'});
  firstData('ontology-chip').props.onClick();
  await view.waitFor(()=>!!firstData('workspace'),{label:'workspace opened'});
  await view.waitFor(()=>!!collect(view.tree,element=>element.props?.['data-ols-tab']==='objects')[0],{label:'workspace tabs ready'});
  assert.match(dataText(firstData('workspace')),/本体外类型（ot-anchor-mfg）/);
  collect(view.tree,element=>element.props?.['data-ols-tab']==='objects')[0].props.onClick();
  view.render();
  const graphHost=()=>collect(view.tree,element=>typeof element.type==='function'&&element.type.name==='StructureGraph')[0];
  await view.waitFor(()=>!!graphHost(),{label:'structure graph opened in the objects tab'});
  const graph=driver.mount(graphHost().type,graphHost().props);
  try{
   const note=findDataElement(graph.tree,element=>element.props?.['data-ols']==='graph-external-note');
   assert.ok(note,'graph explains relations whose other endpoint is outside this ontology');
   assert.match(dataText(note),/另有 1 条关系指向本体外的对象类型/);
  }finally{graph.unmount();}
  const relationsTab=collect(view.tree,element=>element.props?.['data-ols-tab']==='relations')[0];
  assert.ok(relationsTab);
  relationsTab.props.onClick();
  view.render();
  const endpoint=collect(view.tree,element=>element.type==='select'&&element.props?.['aria-label']==='关系终点')[0];
  assert.ok(endpoint,'relation table shows its canonical target endpoint');
  assert.equal(endpoint.props.value,'ot-anchor-mfg');
   assert.ok(collect(endpoint,element=>element.type==='option').some(option=>dataText(option).includes('本体外类型（ot-anchor-mfg）')),'option labels the endpoint as outside this ontology');
 }finally{view.unmount();}
});

test('lifecycle studio stylesheet keeps the lifecycle header stacked and reserves graph space for names and external notes',()=>{
 const css=readFileSync(new URL('../src/features/ontology/kernel/ontology-lifecycle-studio.css',import.meta.url),'utf8');
 assert.match(css,/\.ols-lifecycle>header\{flex-direction:column;align-items:flex-start;gap:2px\}/);
 assert.match(css,/\.ols-graph-note\{position:absolute/);
});

test('ontology center mounts the kernel-authoritative lifecycle studio instead of the demo iframe facade',async()=>{
 const api={models:async()=>dir([])};
 const view=driver.mount(driver.OntologyCenterPage,{service:api,identityKey:'account-a'});
 try{
  const studio=collect(view.tree,element=>element.type===driver.OntologyLifecycleStudio);
  assert.equal(studio.length,1,'formal entry renders OntologyLifecycleStudio');
  assert.equal(collect(view.tree,element=>element.type?.name==='OntologyKernelStudio'||element.type==='iframe'||element.props?.['data-metaontoos-studio']==='true').length,0,'embedded demo must not be the formal authoring entry');
 }finally{view.unmount();}
});

/**
 * C-01 (lifecycle audit 2026-12-22): the version history used to read only the first server page
 * (20 records) and then hide `auto-*` internal copies, so those copies could push every real older
 * version out of view. These regressions mount the real lifecycle studio against a paged mock:
 *  - page 1 is filled with auto-* copies and the older published version lives on page 2;
 *  - a failure on a later page must surface as an error, never as a partial "complete" table;
 *  - exceeding the bounded reader must warn explicitly instead of silently truncating.
 */
const openVersionsTab=async view=>{
 const firstData=name=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
 await view.waitFor(()=>!!firstData('ontology-chip'),{label:'catalog rendered'});
 firstData('ontology-chip').props.onClick();
 await view.waitFor(()=>collect(view.tree,element=>element.props?.['data-ols-tab']==='versions').length===1,{label:'workspace opened'});
 collect(view.tree,element=>element.props?.['data-ols-tab']==='versions')[0].props.onClick();
 view.render();
};
const settledVersions=async view=>{
 const firstData=name=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
 await view.waitFor(()=>{
  const panel=findDataElement(view.tree,element=>element.props?.['data-ols-panel']==='versions');
  if(!panel)return false;
  if(collect(panel,element=>element.props?.['aria-busy']==='true').length>0)return false;
  return !!firstData('versions-summary')||!!firstData('versions-error')||collect(panel,element=>element.type==='table').length>0;
 },{label:'version history request settled'});
};

test('C-01 version history walks past auto-* copies on later pages so older versions stay visible and openable',async()=>{
 const modelId='ontology-history-paged';
 const v1={...await makeDefinition(modelId,1),version:'1.0'};
 const v09={...await makeDefinition(modelId,1),version:'0.9'};
 const v08={...await makeDefinition(modelId,1),version:'0.8'};
 const [d1,d09,d08]=await Promise.all([canonicalModelDigest(v1),canonicalModelDigest(v09),canonicalModelDigest(v08)]);
 const autoRows=Array.from({length:22},(_,index)=>({modelId,version:`auto-internal-${String(index+1).padStart(2,'0')}`,digest:'a'.repeat(64),revision:100-index,status:'draft',active:false}));
 const visibleRows=[
  {modelId,version:'1.0',digest:d1,revision:5,status:'published',active:true,objectTypeId:'对象1',objectTypeName:'设备台账'},
  {modelId,version:'0.9',digest:d09,revision:4,status:'published',active:false,objectTypeId:'对象1',objectTypeName:'设备台账'},
  {modelId,version:'0.8',digest:d08,revision:3,status:'draft',active:false,objectTypeId:'对象1',objectTypeName:'设备台账'},
 ];
 const allRows=[...autoRows,...visibleRows];
 const records=new Map([
  ['1.0',{definition:v1,digest:d1,revision:5,status:'published'}],
  ['0.9',{definition:v09,digest:d09,revision:4,status:'published'}],
  ['0.8',{definition:v08,digest:d08,revision:3,status:'draft'}],
 ]);
 const versionCalls=[];const reads=[];
 const api={
  models:async(query={})=>{
   if(!query.modelId)return dir([visibleRows[0]]);
   const page=query.page??1,pageSize=query.pageSize??20;
   versionCalls.push({modelId:query.modelId,page,pageSize});
   const start=(page-1)*pageSize;
   return {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:allRows.slice(start,start+pageSize),pagination:{page,pageSize,total:allRows.length,totalPages:Math.ceil(allRows.length/pageSize)}};
  },
  model:async(requestedModelId,version,revision)=>{
   reads.push({modelId:requestedModelId,version,revision});
   const record=records.get(version);
   if(!record)return null;
   return revision!==undefined&&record.revision!==revision?null:structuredClone(record);
  },
 };
 const view=mountStudio(api);
 const firstData=name=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
 try{
  await openVersionsTab(view);
  await settledVersions(view);
  assert.deepEqual(versionCalls.map(call=>call.page),[1,2],'version history must read every server page before filtering internal copies');
  assert.equal(versionCalls.every(call=>call.modelId===modelId),true);
  const summary=firstData('versions-summary');
  assert.ok(summary,'version history shows a count summary');
  assert.match(dataText(summary),/共 3 个版本/);
  assert.match(dataText(summary),/已隐藏 22 条系统内部副本/);
  const table=findDataElement(view.tree,element=>element.type==='table');
  assert.ok(table,'visible version table rendered');
  assert.match(dataText(table),/v1\.0/);
  const olderRow=collect(table,element=>element.type==='tr').find(row=>dataText(row).includes('v0.9'));
  assert.ok(olderRow,'older published version from the second page stays visible');
  const openButton=collect(olderRow,element=>element.type==='button')[0];
  assert.ok(openButton,'older version exposes its own open action');
  assert.equal(dataText(openButton),'查看此版本');
  assert.equal(openButton.props.disabled,false);
  openButton.props.onClick();
  await view.waitFor(()=>reads.some(read=>read.modelId===modelId&&read.version==='0.9'&&read.revision===4)&&(firstData('workspace')?dataText(firstData('workspace')).includes('版本 v0.9'):false),{label:'older version opens pinned at its listed revision'});
  assert.equal(reads.some(read=>read.version==='0.9'&&read.revision===undefined),false,'older version must open at its listed revision, not unpinned');
 }finally{view.unmount();}
});

test('C-01 version history reports a later-page failure instead of passing partial pages off as complete',async()=>{
 const modelId='ontology-history-fails';
 const current={...await makeDefinition(modelId,1),version:'1.0'};
 const currentDigest=await canonicalModelDigest(current);
 const catalogRow={modelId,version:'1.0',digest:currentDigest,revision:5,status:'published',active:true,objectTypeId:'对象1',objectTypeName:'设备台账'};
 const pageOne=[
  ...Array.from({length:19},(_,index)=>({modelId,version:`auto-internal-${String(index+1).padStart(2,'0')}`,digest:'a'.repeat(64),revision:100-index,status:'draft',active:false})),
  {modelId,version:'1.0',digest:currentDigest,revision:5,status:'published',active:true},
 ];
 const versionCalls=[];
 const api={
  models:async(query={})=>{
   if(!query.modelId)return dir([catalogRow]);
   const page=query.page??1,pageSize=query.pageSize??20;
   versionCalls.push(page);
   if(page===2)throw Object.assign(Error('网关繁忙'),{status:503});
   return {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:pageOne,pagination:{page,pageSize,total:24,totalPages:2}};
  },
  model:async()=>({definition:current,digest:currentDigest,revision:5,status:'published'}),
 };
 const view=mountStudio(api);
 const firstData=name=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
 try{
  await openVersionsTab(view);
  await settledVersions(view);
  assert.deepEqual(versionCalls,[1,2],'the reader must attempt page 2 before claiming the list is complete');
  const error=firstData('versions-error');
  assert.ok(error,'a failed page surfaces an explicit error');
  assert.match(dataText(error),/第 2 页/);
  assert.match(dataText(error),/网关繁忙/);
  assert.equal(findDataElement(view.tree,element=>element.type==='table'),null,'partial pages must not render as a complete version table');
  assert.equal(firstData('versions-summary'),null);
  const panel=findDataElement(view.tree,element=>element.props?.['data-ols-panel']==='versions');
  assert.doesNotMatch(dataText(panel),/还没有版本记录/,'a failed page read must not be described as an empty version history');
 }finally{view.unmount();}
});

test('C-01 version history stops at the bounded page limit and warns explicitly when more pages exist',async()=>{
 const modelId='ontology-history-huge';
 const current={...await makeDefinition(modelId,1),version:'1.0'};
 const currentDigest=await canonicalModelDigest(current);
 const catalogRow={modelId,version:'1.0',digest:currentDigest,revision:5,status:'published',active:true,objectTypeId:'对象1',objectTypeName:'设备台账'};
 const autoCopies=count=>Array.from({length:count},(_,index)=>({modelId,version:`auto-internal-${String(index+1).padStart(3,'0')}`,digest:'a'.repeat(64),revision:1000-index,status:'draft',active:false}));
 const versionCalls=[];
 const api={
  models:async(query={})=>{
   if(!query.modelId)return dir([catalogRow]);
   const page=query.page??1,pageSize=query.pageSize??20;
   versionCalls.push(page);
   const items=page===1?[{modelId,version:'1.0',digest:currentDigest,revision:5,status:'published',active:true},...autoCopies(19)]:autoCopies(pageSize);
   return {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page,pageSize,total:540,totalPages:27}};
  },
  model:async()=>({definition:current,digest:currentDigest,revision:5,status:'published'}),
 };
 const view=mountStudio(api);
 const firstData=name=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
 try{
  await openVersionsTab(view);
  await settledVersions(view);
  assert.deepEqual(versionCalls,Array.from({length:25},(_,index)=>index+1),'reader is bounded to 25 pages (500 records)');
  const warning=firstData('versions-truncated');
  assert.ok(warning,'truncation beyond the bound is reported explicitly');
  assert.match(dataText(warning),/超过单次读取上限/);
  assert.match(dataText(warning),/共 27 页/);
  assert.match(dataText(warning),/不完整/);
  assert.match(dataText(firstData('versions-summary')),/25\/27 页/);
  const table=findDataElement(view.tree,element=>element.type==='table');
  assert.ok(table,'the versions fetched within the bound stay visible');
  assert.match(dataText(table),/v1\.0/);
 }finally{view.unmount();}
});

const rollbackFixture=async()=>{
 const modelId='ontology-rollback-version';
 const v10={...await makeDefinition(modelId,1),version:'1.0'};
 const v09={...await makeDefinition(modelId,2),version:'0.9'};
 const [d10,d09]=await Promise.all([canonicalModelDigest(v10),canonicalModelDigest(v09)]);
 const records=new Map([
  ['1.0',{definition:v10,digest:d10,revision:5,status:'published'}],
  ['0.9',{definition:v09,digest:d09,revision:4,status:'published'}],
 ]);
 let activeVersion='1.0';
 const commands=[],reads=[];
 const row=version=>{const record=records.get(version);return {modelId,version,digest:record.digest,revision:record.revision,status:record.status,active:version===activeVersion,objectTypeId:'对象1',objectTypeName:'对象1'};};
 const api={
  models:async(query={})=>{
   if(!query.modelId)return dir([row(activeVersion)]);
   const page=query.page??1,pageSize=query.pageSize??20,items=['1.0','0.9'].map(row);
   return {engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:items.slice((page-1)*pageSize,page*pageSize),pagination:{page,pageSize,total:items.length,totalPages:Math.ceil(items.length/pageSize)}};
  },
  model:async(requestedModelId,version,revision)=>{
   reads.push({modelId:requestedModelId,version,revision});
   const record=records.get(version);
   if(!record||requestedModelId!==modelId)return null;
   return revision!==undefined&&record.revision!==revision?null:structuredClone(record);
  },
  command:async command=>{
   commands.push(structuredClone(command));
   if(command.kind!=='activateModel')return {state:'rejected',operationId:command.operationId,code:'UNSUPPORTED_TEST_COMMAND'};
   const target=records.get(command.payload.version);
   if(!target||target.status!=='published')return {state:'rejected',operationId:command.operationId,code:'MODEL_NOT_PUBLISHED'};
   if(command.expectedRevision!==records.get(activeVersion).revision)return {state:'conflict',operationId:command.operationId,code:'REVISION_CONFLICT'};
   activeVersion=command.payload.version;
   return {state:'committed',operationId:command.operationId,receipt:{kind:command.kind,entityId:command.payload.modelId,revision:target.revision}};
  },
 };
 return {modelId,records,commands,reads,api,active:()=>activeVersion};
};

test('lifecycle workspace defers catalog reads while hidden and refreshes once when returning to the catalog',async t=>{
 const fixture=await rollbackFixture();
 let catalogCalls=0;const readDirectory=fixture.api.models;
 fixture.api.models=async query=>{if(!query?.modelId)catalogCalls++;return readDirectory(query);};
 const view=mountStudio(fixture.api);
 t.after(()=>view.unmount());
 await openVersionsTab(view);
 await settledVersions(view);
 assert.equal(catalogCalls,1,'the catalog loads once on entry');
 const table=findDataElement(view.tree,element=>element.type==='table');
 const olderRow=collect(table,element=>element.type==='tr').find(row=>dataText(row).includes('v0.9'));
 assert.ok(olderRow,'older version is visible');
 const openButton=collect(olderRow,element=>element.type==='button')[0];
 assert.ok(openButton,'older version exposes its open action');
 openButton.props.onClick();
 await view.waitFor(()=>{
  const workspace=findDataElement(view.tree,element=>element.props?.['data-ols']==='workspace');
  return !!workspace&&dataText(workspace).includes('版本 v0.9');
 },{label:'older version opened in the workspace'});
 assert.equal(catalogCalls,1,'opening/refreshing inside the workspace must not reload the hidden directory');
 const back=findDataElement(view.tree,element=>element.props?.['data-ols']==='back-catalog');
 assert.ok(back,'workspace offers a return to the catalog');
 back.props.onClick();
 view.render();
 await view.waitFor(()=>catalogCalls===2&&findDataElement(view.tree,element=>element.props?.['data-ols']==='catalog-search')!==null,{label:'returning to the catalog reloads it once'});
});

test('C-02 workspace session switches the active publication by pointer move pinned to the active revision',async t=>{
 const fixture=await rollbackFixture();
 const session=new ModelWorkspaceSession(fixture.api);
 t.after(()=>session.dispose());
 await session.open({modelId:fixture.modelId,version:'1.0'});
 assert.equal(session.snapshot.editor?.saved?.status,'published');
 const ok=await session.activateVersion('0.9',5);
 assert.equal(ok,true,'activation completes after readback');
 assert.equal(fixture.commands.length,1);
 assert.equal(fixture.commands[0].kind,'activateModel');
 assert.equal(fixture.commands[0].expectedRevision,5,'pins the currently active record revision');
 assert.deepEqual(fixture.commands[0].payload,{modelId:fixture.modelId,version:'0.9'});
 assert.equal(fixture.active(),'0.9');
 assert.equal(fixture.records.get('0.9').revision,4,'published target revision stays immutable');
 assert.equal(session.snapshot.editor?.key.version,'0.9');
 assert.equal(session.snapshot.editor?.saved?.status,'published');
 assert.equal(session.snapshot.error,undefined);
});

test('C-02 lifecycle version history exposes rollback only for published non-active versions and refreshes after confirmation',async t=>{
 const fixture=await rollbackFixture();
 const view=mountStudio(fixture.api);
 t.after(()=>view.unmount());
 await openVersionsTab(view);
 await settledVersions(view);
 const activateButtons=()=>collect(view.tree,element=>element.props?.['data-ols']==='activate-version');
 const initial=activateButtons();
 assert.deepEqual(initial.map(button=>button.props['data-version']),['0.9'],'only the published non-active version offers activation');
 assert.equal(initial[0].props.disabled,false);
 assert.equal(fixture.commands.length,0,'opening history must not change the active publication');
 initial[0].props.onClick();
 view.render();
 assert.equal(fixture.commands.length,0,'clicking activation opens confirmation first');
 const confirm=findDataElement(view.tree,element=>element.props?.['data-ols']==='confirm-activate');
 assert.ok(confirm,'confirmation dialog renders the activation action');
 const form=collect(view.tree,element=>element.type==='form'&&collect(element,child=>child.props?.['data-ols']==='confirm-activate').length===1)[0];
 assert.ok(form,'activation action belongs to a submit form');
 form.props.onSubmit({preventDefault(){}});
 await view.waitFor(()=>fixture.commands.length===1&&!findDataElement(view.tree,element=>element.props?.['data-ols']==='confirm-activate'),{label:'activation submitted and dialog closed'});
 await view.waitFor(()=>{
  const buttons=activateButtons();
  return buttons.length===1&&buttons[0].props['data-version']==='1.0';
  },{label:'version history refreshed to the new active pointer'});
  assert.equal(fixture.active(),'0.9');
  assert.match(dataText(view.tree),/生效中 · 当前打开/,'the activated version remains visibly marked as active after the workspace switches to it');
  assert.equal(fixture.records.get('0.9').revision,4);
  assert.equal(fixture.commands[0].expectedRevision,5);
});

test('lifecycle tree marks domain containers and ontology concepts distinctly and collapses concept members',async t=>{
 const definitions=await Promise.all([{...await makeDefinition('equipment-ledger',2),version:'1'}]);
 const digests=await Promise.all(definitions.map(definition=>canonicalModelDigest(definition)));
 const rows=[{modelId:'equipment-ledger',version:'1',digest:digests[0],revision:2,status:'published',active:true,objectTypeName:'设备台账'}];
 const overview={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:rows.map((row,index)=>({model:{modelId:row.modelId,version:row.version,digest:row.digest},revision:row.revision,definition:definitions[index]}))};
 const api={
  models:async()=>dir(rows),
  activeModelOverview:async()=>overview,
  model:async()=>({definition:definitions[0],revision:2,status:'published',digest:digests[0]}),
 };
 const view=mountStudio(api);
 t.after(()=>view.unmount());
 const byDataName=name=>collect(view.tree,element=>element.props?.['data-ols']===name);
 await view.waitFor(()=>byDataName('ontology-chip').length===1,{label:'catalog loaded'});
 byDataName('ontology-chip')[0].props.onClick();
 await view.waitFor(()=>byDataName('workspace').length===1,{label:'workspace opened'});
 await view.waitFor(()=>byDataName('tree-members').length===1,{label:'active concept members loaded'});
 const domain=byDataName('tree-domain')[0];
 assert.match(dataText(domain),/设备运维/);
 assert.match(dataText(domain),/领域 = 本体容器/);
 assert.match(dataText(domain),/1 个本体概念/);
 const concept=byDataName('tree-concept')[0];
 assert.ok(concept,'ontology concept has its own tree container');
 assert.match(dataText(concept),/设备台账/);
 assert.match(dataText(concept),/本体概念/);
 assert.match(dataText(concept),/语义主体 · 共享资产/);
 assert.match(dataText(concept),/v1/);
 const conceptToggle=()=>collect(byDataName('tree-concept')[0],element=>element.props?.['data-ols']==='tree-ontology-toggle')[0];
 assert.equal(conceptToggle().props['aria-expanded'],true,'active concept starts expanded');
 conceptToggle().props.onClick();
 view.render();
 assert.equal(conceptToggle().props['aria-expanded'],false);
 assert.equal(byDataName('tree-members').length,0,'collapsed concept hides its member branch');
 conceptToggle().props.onClick();
 view.render();
 assert.equal(conceptToggle().props['aria-expanded'],true);
 assert.equal(byDataName('tree-members').length,1);
 assert.match(dataText(byDataName('tree-members')[0]),/对象类型/);
 assert.match(dataText(byDataName('tree-members')[0]),/本体共享资产/);
});
