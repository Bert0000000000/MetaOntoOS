import test from 'node:test';
import assert from 'node:assert/strict';
import {modelComponentDriver,findDataElement,dataText,dataButton} from './model-workspace-component-driver.mjs';

/** Event-level component tests for the read-only version comparison panel and its release-page wiring. */

const driver=modelComponentDriver();

const directoryItem=(version,revision,status='published',digest=version==='1'?'a'.repeat(64):'b'.repeat(64),active=false)=>({modelId:'供应模型',version,digest,revision,status,active});
const items=[directoryItem('1',2,'published','a'.repeat(64),true),directoryItem('2',5,'draft','b'.repeat(64))];

const definitionFor=version=>({modelId:'供应模型',version,objectTypes:[{id:`对象${version}`,name:`对象${version}`,properties:[{id:'属性',kind:'string',required:true,name:'属性'}]}],relationTypes:[]});
const recordFor=(version,revision=1,definition=definitionFor(version),digest=version==='1'?'a'.repeat(64):'b'.repeat(64))=>({definition,revision,status:'published',digest});
const mountAt=props=>driver.mount(driver.ModelVersionCompare,{modelId:'供应模型',items,directoryBusy:false,disabled:false,loadVersion:async key=>recordFor(key.version),...props});
const select=(tree,name)=>findDataElement(tree,element=>element.type==='select'&&element.props.name===name);
const alertText=tree=>dataText(findDataElement(tree,element=>element.props.role==='alert'));

test('the compare panel defaults to newest vs previous version, reads both and renders both digests plus change groups',async()=>{
 const calls=[];
 const view=mountAt({loadVersion:async key=>{calls.push(key);return recordFor(key.version,key.version==='1'?2:5);}});
 try{
  assert.equal(select(view.tree,'version-compare-base').props.value,'1');
  assert.equal(select(view.tree,'version-compare-target').props.value,'2');
  assert.match(dataText(view.tree),/只读/);
  assert.match(dataText(view.tree),/不会修改模型/);

  dataButton(view.tree,'开始对比').props.onClick();
  await view.waitFor(tree=>/共 4 项差异/.test(dataText(tree)),{label:'diff rendered'});

  assert.deepEqual(calls,[{modelId:'供应模型',version:'1'},{modelId:'供应模型',version:'2'}],'both sides are read through the read-only loader');
  const text=dataText(view.tree);
  assert.match(text,/版本 1 · 修订 2 · 已发布/);
  assert.match(text,/版本 2 · 修订 5 · 草稿/);
  assert.match(text,new RegExp(`digest ${'a'.repeat(64)}`));
  assert.match(text,new RegExp(`digest ${'b'.repeat(64)}`));
  assert.match(text,/对象类型 新增 1 \/ 删除 1 \/ 修改 0/);
  assert.match(text,/属性 新增 1 \/ 删除 1 \/ 修改 0/);
  assert.match(text,/关系 新增 0 \/ 删除 0 \/ 修改 0/);
  for(const group of ['对象类型','属性','关系']){
   assert.ok(findDataElement(view.tree,element=>element.props['aria-label']===group),`${group} change group renders`);
  }
  assert.match(text,/删除（1）/);
  assert.match(text,/新增（1）/);
  assert.equal(dataButton(view.tree,'保存草稿'),null,'the panel exposes no save control');
  assert.equal(dataButton(view.tree,'发布版本'),null,'the panel exposes no publish control');
  assert.equal(dataButton(view.tree,'回滚'),null,'the panel exposes no rollback control');
 }finally{view.unmount();}
});

test('a 404 on either side is an explicit error and never renders an identical result',async()=>{
 const view=mountAt({loadVersion:async key=>{
  if(key.version==='2')throw Object.assign(Error('模型版本不存在。'),{status:404,code:'MODEL_NOT_FOUND'});
  return recordFor('1',2);
 }});
 try{
  dataButton(view.tree,'开始对比').props.onClick();
  await view.waitFor(tree=>/版本「2」不存在/.test(dataText(tree)),{label:'404 alert'});
  const text=alertText(view.tree);
  assert.match(text,/版本「2」不存在或已被移除/);
  assert.match(text,/404/);
  assert.match(text,/MODEL_NOT_FOUND/);
  assert.match(text,/刷新上方版本目录/);
  assert.doesNotMatch(dataText(view.tree),/没有差异|定义一致|共 \d+ 项差异/,'a failed read must not masquerade as a diff result');
  assert.equal(findDataElement(view.tree,element=>element.props['aria-label']==='对象类型'),null);
 }finally{view.unmount();}
});

test('service failures and null records are reported explicitly instead of looking empty',async()=>{
 const failing=mountAt({loadVersion:async key=>{
  if(key.version==='2')throw Object.assign(Error('模型服务暂不可用。'),{status:503,code:'SEMANTIC_UNAVAILABLE'});
  return recordFor('1',2);
 }});
 try{
  dataButton(failing.tree,'开始对比').props.onClick();
  await failing.waitFor(tree=>/版本「2」读取失败/.test(dataText(tree)),{label:'503 alert'});
  assert.match(alertText(failing.tree),/版本「2」读取失败：/);
  assert.match(alertText(failing.tree),/SEMANTIC_UNAVAILABLE/);
  assert.match(alertText(failing.tree),/未生成差异结论/);
 }finally{failing.unmount();}

 const empty=mountAt({loadVersion:async key=>key.version==='2'?null:recordFor('1',2)});
 try{
  dataButton(empty.tree,'开始对比').props.onClick();
  await empty.waitFor(tree=>/读取结果为空/.test(dataText(tree)),{label:'null record alert'});
  assert.match(alertText(empty.tree),/版本「2」的读取结果为空（空版本或接口返回 null）/);
  assert.doesNotMatch(dataText(empty.tree),/没有差异|定义一致/);
 }finally{empty.unmount();}
});

test('same-version selection, mismatched identity and different ontologies are rejected before showing a diff',async()=>{
 const view=mountAt({});
 try{
  select(view.tree,'version-compare-target').props.onChange({target:{value:'1'}});
  await view.flush();
  assert.equal(select(view.tree,'version-compare-target').props.value,'1');
  dataButton(view.tree,'开始对比').props.onClick();
  await view.waitFor(tree=>/基准版本与目标版本相同/.test(dataText(tree)),{label:'same version alert'});
  assert.equal(findDataElement(view.tree,element=>element.props['aria-label']==='对象类型'),null);
 }finally{view.unmount();}

 const mismatch=mountAt({loadVersion:async key=>recordFor(key.version,1,{...definitionFor('9'),modelId:'供应模型'})});
 try{
  dataButton(mismatch.tree,'开始对比').props.onClick();
  await mismatch.waitFor(tree=>/与所选版本不一致/.test(dataText(tree)),{label:'identity mismatch alert'});
  assert.match(alertText(mismatch.tree),/定义标识为「供应模型@9」/);
  assert.match(alertText(mismatch.tree),/已拒绝对比/);
  assert.equal(findDataElement(mismatch.tree,element=>element.props['aria-label']==='对象类型'),null);
 }finally{mismatch.unmount();}
});

test('swapping sides clears the previous diff and asks for a fresh comparison',async()=>{
 const view=mountAt({});
 try{
  dataButton(view.tree,'开始对比').props.onClick();
  await view.waitFor(tree=>/共 4 项差异/.test(dataText(tree)),{label:'initial diff'});
  assert.ok(findDataElement(view.tree,element=>element.props['aria-label']==='对象类型'));
  dataButton(view.tree,'交换方向').props.onClick();
  await view.flush();
  assert.equal(select(view.tree,'version-compare-base').props.value,'2');
  assert.equal(select(view.tree,'version-compare-target').props.value,'1');
  assert.equal(findDataElement(view.tree,element=>element.props['aria-label']==='对象类型'),null,'stale diff is cleared');
  assert.match(dataText(view.tree),/已交换对比方向，请重新开始对比/);
 }finally{view.unmount();}
});

test('fewer than two versions, empty pages and directory errors state why comparison is unavailable',()=>{
 const one=mountAt({items:[directoryItem('1',2)],loadVersion:async key=>recordFor(key.version)});
 try{
  assert.match(dataText(one.tree),/当前页只有 1 个可对比版本（版本 1）/);
  assert.match(dataText(one.tree),/至少需要两个版本才能对比/);
  assert.equal(dataButton(one.tree,'开始对比'),null,'no compare control without two versions');
 }finally{one.unmount();}

 const none=mountAt({items:[],loadVersion:async key=>recordFor(key.version)});
 try{
  assert.match(dataText(none.tree),/当前页没有本体「供应模型」的版本记录/);
  assert.equal(dataButton(none.tree,'开始对比'),null);
 }finally{none.unmount();}

 const errored=mountAt({items:[],directoryError:'目录读取失败。',loadVersion:async key=>recordFor(key.version)});
 try{
  assert.match(dataText(errored.tree),/版本目录读取失败：目录读取失败。/);
  assert.match(dataText(errored.tree),/请先在上方版本记录中刷新目录/);
  assert.equal(dataButton(errored.tree,'开始对比'),null);
 }finally{errored.unmount();}

 const loading=mountAt({items:[],directoryBusy:true,loadVersion:async key=>recordFor(key.version)});
 try{
  assert.match(dataText(loading.tree),/正在读取版本目录/);
 }finally{loading.unmount();}
});

test('identical typed cores with different digests are reported honestly, not as fully identical versions',async()=>{
 const sameCore=version=>({modelId:'供应模型',version,objectTypes:[{id:'产品',name:'产品',properties:[]}],relationTypes:[]});
 const view=mountAt({loadVersion:async key=>recordFor(key.version,1,sameCore(key.version),key.version==='1'?'d'.repeat(64):'f'.repeat(64))});
 try{
  dataButton(view.tree,'开始对比').props.onClick();
  await view.waitFor(tree=>/digest 不同/.test(dataText(tree)),{label:'honest digest notice'});
  const text=dataText(view.tree);
  assert.match(text,/对象类型、属性与关系没有差异/);
  assert.match(text,/差异可能位于本对比未覆盖的建模分区（动作、流程、绑定、规则等）/);
  assert.match(text,/不能据此认定两版本完全相同/);
  assert.doesNotMatch(text,/完全一致，未发现/);
 }finally{view.unmount();}

 const inconsistent=mountAt({loadVersion:async key=>recordFor(key.version,key.version==='1'?2:5,definitionFor(key.version),'e'.repeat(64))});
 try{
  dataButton(inconsistent.tree,'开始对比').props.onClick();
  await inconsistent.waitFor(tree=>/两版本 digest 相同但逐项比较存在差异/.test(dataText(tree)),{label:'digest integrity alert'});
  assert.match(alertText(inconsistent.tree),/读取结果可能不一致/);
 }finally{inconsistent.unmount();}
});

test('the release page mounts the compare panel scoped to this ontology and wires it to session.readVersion',async()=>{
 const session={snapshot:{editor:{key:{modelId:'供应模型',version:'2'}}},readVersion:async key=>recordFor(key.version)};
 const model={schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
 const directory={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items:[...items,{...directoryItem('9',1),modelId:'外部模型'}],pagination:{page:1,pageSize:20,total:3,totalPages:1}};
 const view=driver.mount(driver.ReleasesPage,{session,model,directory,directoryBusy:false,busy:false,identityLocked:true,history:'',onHistory(){},onReadHistory(){},copyVersion:'',onCopyVersionChange(){},onCopyVersion(){},onOpenDirectory(){},onPageDirectory(){},onRefreshDirectory(){}});
 try{
  const panel=findDataElement(view.tree,element=>element.type===driver.ModelVersionCompare);
  assert.ok(panel,'the release page renders the comparison panel');
  assert.equal(panel.props.modelId,'供应模型');
  assert.deepEqual(panel.props.items.map(item=>item.version),['1','2'],'only this ontology versions reach the panel');
  assert.equal(panel.props.disabled,false);
  const read=await panel.props.loadVersion({modelId:'供应模型',version:'2'});
  assert.equal(read.definition.version,'2');
  assert.equal(read.definition.modelId,'供应模型');
 }finally{view.unmount();}
});
