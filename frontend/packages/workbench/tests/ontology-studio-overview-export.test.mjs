import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {compileFunction} from 'node:vm';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {modelComponentDriver,dataText,findDataElement} from './model-workspace-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';
import {projectWorkbenchModel} from '../src/services/ontology-workbench-projection.ts';
import {normalizeOntologyModel} from '../src/services/modeling-helpers.ts';

/**
 * Regression coverage for the overview entry points, definition export and first-open guidance.
 * The export is an allowlisted canonical projection of the actual formal model: no instance facts,
 * source endpoints, credentials or execution payloads may leave the browser with it.
 */
const require=createRequire(import.meta.url);
const integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const bundle=integrationRequire('esbuild').buildSync({
 stdin:{
  contents:"export {OverviewDemoStats,StudioOnboardingHint,definitionExportState,ontologyDefinitionExport,ontologyDefinitionExportJson,serializeOntologyDefinition,ontologyDefinitionFilename,DEFINITION_EXPORT_FORMAT,DEFINITION_EXPORT_VERSION} from './features/ontology/kernel/OntologyStudioCollections.tsx';",
  resolveDir:fileURLToPath(new URL('../src',import.meta.url)),
  loader:'tsx',
 },
 bundle:true,write:false,format:'cjs',platform:'node',jsx:'transform',external:['react'],
});
const compiled={exports:{}};
compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(name=>name==='react'?React:require(name),compiled,compiled.exports);
const {
 OverviewDemoStats,StudioOnboardingHint,definitionExportState,ontologyDefinitionExport,ontologyDefinitionExportJson,
 serializeOntologyDefinition,ontologyDefinitionFilename,DEFINITION_EXPORT_FORMAT,DEFINITION_EXPORT_VERSION,
}=compiled.exports;

const driver=modelComponentDriver();
const STAMP='2026-12-22T00:00:00.000Z';
const collect=(tree,predicate,out=[])=>{
 if(Array.isArray(tree)){for(const item of tree)collect(item,predicate,out);return out;}
 if(!React.isValidElement(tree))return out;
 if(predicate(tree))out.push(tree);
 collect(tree.props.children,predicate,out);collect(tree.props.footer,predicate,out);
 return out;
};
const dir=items=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',items,pagination:{page:1,pageSize:50,total:items.length,totalPages:1}});
const prop=(id,name,key,type,extra={})=>({id,name,key,type,origin:'source',required:false,description:'',...extra});
const makeRichModel=()=>{
 const model=normalizeOntologyModel({
  schemaVersion:2,
  working:{
   objects:[
    {
     id:'obj-equipment',name:'设备',key:'equipment',parentId:'',description:'生产设备台账',identifier:'',lifecycle:['active','inactive'],semanticRefs:[],implements:['iface-coded'],
     properties:[
      prop('prop-name','设备编号','equipmentNo','string',{required:true,primaryKey:true,description:'设备业务身份',rawValues:['EQ-001-secret']}),
      prop('prop-level','设备等级','level','enum',{enumValues:['A','B'],semanticId:'semantic-availability',description:'等级口径'}),
     ],
     instances:[{id:'instance-secret'}],rawRows:[{value:'raw-row-secret'}],credentials:{token:'cred-secret'},
    },
    {
     id:'obj-workorder',name:'工单',key:'work_order',parentId:'',description:'维修工单',identifier:'',lifecycle:['active','inactive'],semanticRefs:[],
     properties:[prop('prop-status','状态','status','string')],
    },
   ],
   interfaces:[
    {id:'iface-coded',name:'编码对象',key:'coded',apiName:'coded',displayName:'编码对象',description:'共享编码契约',implementedBy:['obj-equipment'],properties:[prop('iface-prop-code','编码','code','string',{required:true,description:'业务编码'})],examples:[{code:'example-secret'}]},
    {id:'iface-audited',name:'可审计对象',key:'audited',description:'共享审计契约',properties:[prop('iface-prop-by','最后修改人','updatedBy','string')]},
   ],
   relations:[
    {
     id:'rel-has',name:'包含工单',key:'has_work_order',from:'obj-equipment',to:'obj-workorder',direction:'forward',cardinality:'1:n',condition:'',description:'设备与维修工单之间的连接',
     roleContract:{from:'obj-equipment',to:'obj-workorder',cardinality:'1:n',roles:[{id:'equipment',name:'设备',min:0,max:1,objectTypeIds:['obj-equipment']},{id:'orders',name:'工单',min:1,max:Number.MAX_SAFE_INTEGER,objectTypeIds:['obj-workorder'],maxRelationsPerObject:20}]},
     properties:[prop('rel-prop-priority','优先级','priority','number')],runtime:{sql:'select * from secret_table'},samples:[{x:'sample-secret'}],
    },
   ],
   actions:[
    {
     id:'act-update',name:'更新设备名称',key:'update_equipment_name',objectId:'obj-equipment',description:'修改设备业务名称',provider:'platform-property-update@1',providerId:'src-mes',
     goal:'让设备名称保持准确',precondition:'用户已授权且设备存在',expectedResult:'设备名称更新为新值',failureMeaning:'原名称保持不变',confirmation:'提交前由操作者核对旧值与新值',compensation:'使用记录的旧值恢复',
     parameters:[{id:'param-name',name:'设备名称',key:'name',type:'string',required:true,description:'新的设备名称',propertyId:'prop-name'}],
     execution:{endpoint:'https://private.invalid/execute',token:'execution-secret'},runs:[{id:'run-secret'}],
    },
   ],
   flows:[
    {id:'flow-maint',name:'维修工单流程',key:'maintenance_flow',description:'设备故障后的人工确认流程',goal:'规范维修',steps:[{id:'flow-step-1',name:'确认设备',kind:'task',actionId:'act-update',nextIds:['flow-step-2']},{id:'flow-step-2',name:'完成维修',kind:'end'}],instances:[{id:'flow-instance-secret'}]},
   ],
   bindings:[
    {
     id:'binding-mes',name:'MES 设备台账绑定',key:'mes_equipment',objectId:'obj-equipment',sourceId:'src-mes',sourceName:'MES 设备台账',sourceType:'MES',sourceEntity:'equipment_master',sourceKey:'equipment_id',revision:'draft',
     mappings:[{propertyId:'prop-name',property:'name',sourceField:'equipment_no',transform:'direct'}],endpoint:'https://private.invalid/mes',credentials:{password:'binding-password-secret'},sampleRows:[{v:'binding-row-secret'}],
    },
   ],
   rules:[
    {id:'rule-business',kind:'business',key:'fault_requires_workorder',apiName:'fault_requires_workorder',name:'故障停机必须创建维修工单',displayName:'故障停机必须创建维修工单',objectId:'obj-equipment',expression:"WHEN 设备.状态 = '故障' THEN 必须存在 未完成工单",propertyIds:['prop-level'],priority:50,description:'故障状态约束',exceptionHandling:'人工复核',semanticRefs:[{semanticId:'semantic-availability',version:'1.0.0'}],runtime:{script:'rule-secret'}},
   ],
   identityRules:[
    {id:'rule-identity',kind:'identity',key:'equipment_identity',apiName:'equipment_identity',name:'设备身份识别',displayName:'设备身份识别',objectId:'obj-equipment',keys:['prop-name'],matchPolicy:'exact',runtime:{kind:'exact-tuple',version:1},description:'以设备编号识别',semanticRefs:[]},
   ],
   valueRules:[
    {id:'rule-value',kind:'value',key:'level_authority',name:'设备等级以设备系统为准',objectId:'obj-equipment',propertyId:'prop-level',authoritativeSource:'设备系统',priority:50,description:'等级权威来源',semanticRefs:[]},
   ],
   functions:[
    {id:'fn-runtime',key:'calc_runtime',name:'计算累计运行时长',objectId:'obj-equipment',expression:"sum(运行记录.时长 WHERE 状态 = '运行')",returns:'number',executable:false,status:'defined',description:'派生运行指标',semanticRefs:[],runtime:{sandbox:'fn-secret'}},
   ],
   measures:[
    {id:'measure-total',name:'设备总数',key:'total_equipment',objectId:'obj-equipment',propertyId:'prop-name',aggregation:'count',description:'设备数量'},
   ],
   instances:[{id:'working-instance-secret'}],credentials:{token:'working-credential-secret'},runtime:{endpoint:'https://private.invalid/runtime'},sourceEndpoint:'https://private.invalid/source',
  },
  semantics:{items:[
   {
    id:'semantic-availability',deprecated:false,rawSamples:[{v:'semantic-item-secret'}],
    versions:[{version:'1.0.0',snapshot:{id:'semantic-availability',key:'equipment_availability',name:'设备可用率',kind:'metric',definition:'可用时间 / 计划运行时间',synonyms:['OEE'],linkedProperties:['prop-name'],ownerObjectId:'obj-equipment',status:'published',version:'1.0.0',settings:{format:'percent',secret:'settings-secret',dbPassword:'settings-password-secret',endpoint:'https://private.invalid/sem',instanceRows:[{id:'semantic-instance-secret'}],rawRows:[{id:'semantic-raw-secret'}]},mappings:[{id:'map-1',sourceId:'src-mes',sourceTerm:'availability',available:true}]}}],
    draft:{id:'semantic-availability',name:'设备可用率草稿',kind:'metric',definition:'可用时间 / 计划运行时间（草稿）',status:'draft',version:'1.1.0',settings:{unit:'%',password:'draft-password-secret',instances:[{id:'semantic-draft-record-secret'}],nested:{apiToken:'nested-token-secret'}}},
   },
  ]},
  releases:[{id:'release-secret',name:'历史发布',simulated:false}],
  meta:{name:'设备运维本体',domain:'设备运维',description:'总览导航与导出回归'},
 });
 for(let index=2;index<=7;index+=1){
  model.working.functions.push({id:`fn-extra-${index}`,key:`calc_extra_${index}`,name:`辅助计算 ${index}`,objectId:'obj-equipment',expression:`sum(指标${index})`,returns:'number',executable:false,status:'defined',description:'',semanticRefs:[]});
 }
 return model;
};
const FORBIDDEN_EXPORT_KEYS=new Set(['instances','instance','records','record','rows','row','examples','example','samples','sample','datasets','dataset','rawdata','raw','rawrows','facts','fact','source','sources','credentials','credential','secrets','secret','passwords','password','passwd','tokens','token','apikeys','apikey','accesskeys','accesskey','secretkeys','secretkey','privatekeys','privatekey','sessionids','sessionid','cookies','cookie','authorization','headers','header','connectionstring','dsn','endpoint','endpoints','runtime','runtimes','execution','executions','maintenancetarget','maintenancelocation']);
const assertNoRuntimeOrCredentialKeys=(value,path='export')=>{
 if(Array.isArray(value)){value.forEach((item,index)=>assertNoRuntimeOrCredentialKeys(item,`${path}[${index}]`));return;}
 if(!value||typeof value!=='object')return;
  for(const [key,child] of Object.entries(value)){
   const normalized=key.replace(/[^A-Za-z0-9]/g,'').toLowerCase();
   // Identity rules formally declare their tuple runtime ({kind,version}); this is model definition
   // metadata, not an execution payload. No other runtime-like key is allowed anywhere.
   const formalIdentityRuntime=key==='runtime'&&/^export\.definition\.identityRules\[\d+\]$/.test(path);
   if(!formalIdentityRuntime)assert.equal(FORBIDDEN_EXPORT_KEYS.has(normalized),false,`runtime/credential key leaked at ${path}.${key}`);
   assertNoRuntimeOrCredentialKeys(child,`${path}.${key}`);
  }
};
const reverseKeys=value=>{
 if(Array.isArray(value))return value.map(reverseKeys);
 if(!value||typeof value!=='object')return value;
 return Object.fromEntries(Object.keys(value).reverse().map(key=>[key,reverseKeys(value[key])]));
};

test('export state explicitly distinguishes published, saved draft, unsaved edits and an unpersisted draft',()=>{
 assert.deepEqual(definitionExportState(false,'published'),{kind:'published',label:'已发布'});
 assert.deepEqual(definitionExportState(false,'draft'),{kind:'working-draft',label:'工作草稿（已保存草稿）'});
 assert.deepEqual(definitionExportState(true,'published'),{kind:'working-draft',label:'工作草稿（含未保存修改）'});
 assert.equal(definitionExportState(true,'draft').kind,'working-draft');
 assert.deepEqual(definitionExportState(false,undefined),{kind:'working-draft',label:'工作草稿（尚未保存）'});
 const filenameState=definitionExportState(false,'published');
 assert.equal(filenameState.kind,'published');
});

test('definition export is canonical, typed, allowlisted and contains no facts, credentials or runtime payloads',()=>{
 const model=makeRichModel();
 const state=definitionExportState(true,'published');
 const document=ontologyDefinitionExport(model,{modelId:'equipment-ops',version:'1.2',state});
 assert.equal(document.format,DEFINITION_EXPORT_FORMAT);
 assert.equal(document.formatVersion,DEFINITION_EXPORT_VERSION);
 assert.deepEqual(document.model,{modelId:'equipment-ops',version:'1.2'});
 assert.equal(document.exportState,'working-draft');
 assert.equal(document.exportStateLabel,'工作草稿（含未保存修改）');
 assert.equal(document.definition.schemaVersion,2);
 assert.deepEqual(Object.keys(document.definition).sort(),['actions','bindings','flows','functions','identityRules','interfaces','measures','objects','relations','rules','schemaVersion','semantics','valueRules']);
 const equipment=document.definition.objects.find(item=>item.id==='obj-equipment');
 assert.equal(equipment.properties[0].key,'equipmentNo');
 assert.equal(equipment.properties[0].primaryKey,true);
 assert.equal(equipment.properties[0].required,true);
 assert.deepEqual(equipment.properties[1].enumValues,['A','B']);
 assert.equal(equipment.properties[1].semanticId,'semantic-availability');
 assert.equal('rawValues' in equipment.properties[0],false);
 for(const hidden of ['instances','rawRows','credentials'])assert.equal(hidden in equipment,false,`object ${hidden} must not be exported`);
 const iface=document.definition.interfaces.find(item=>item.id==='iface-coded');
 assert.deepEqual(iface.properties.map(item=>item.key),['code']);
 assert.equal('examples' in iface,false);
 const relation=document.definition.relations[0];
 assert.equal(relation.roleContract.roles[1].maxRelationsPerObject,20);
 assert.equal(relation.roleContract.roles[1].name,'工单');
 assert.deepEqual(relation.properties.map(item=>item.key),['priority']);
 for(const hidden of ['runtime','samples'])assert.equal(hidden in relation,false,`relation ${hidden} must not be exported`);
 const action=document.definition.actions[0];
 assert.equal(action.provider,'platform-property-update@1');
 assert.equal(action.providerId,'src-mes');
 assert.equal(action.precondition,'用户已授权且设备存在');
 assert.equal(action.expectedResult,'设备名称更新为新值');
 assert.equal(action.failureMeaning,'原名称保持不变');
 assert.equal(action.confirmation,'提交前由操作者核对旧值与新值');
 assert.equal(action.compensation,'使用记录的旧值恢复');
 assert.deepEqual(action.parameters,[{id:'param-name',name:'设备名称',key:'name',type:'string',required:true,description:'新的设备名称',propertyId:'prop-name'}]);
 for(const hidden of ['execution','runs'])assert.equal(hidden in action,false,`action ${hidden} must not be exported`);
 assert.deepEqual(document.definition.flows[0].steps.map(step=>step.id),['flow-step-1','flow-step-2']);
 assert.equal('instances' in document.definition.flows[0],false);
 const binding=document.definition.bindings[0];
 assert.equal(binding.sourceId,'src-mes');
 assert.equal(binding.sourceKey,'equipment_id');
 assert.deepEqual(binding.mappings,[{propertyId:'prop-name',property:'name',sourceField:'equipment_no',transform:'direct'}]);
 for(const hidden of ['endpoint','credentials','sampleRows'])assert.equal(hidden in binding,false,`binding ${hidden} must not be exported`);
 assert.deepEqual(document.definition.rules[0].semanticRefs,[{semanticId:'semantic-availability',version:'1.0.0'}]);
 assert.equal('runtime' in document.definition.rules[0],false);
 assert.deepEqual(document.definition.identityRules[0].runtime,{kind:'exact-tuple',version:1});
 assert.equal(document.definition.valueRules[0].authoritativeSource,'设备系统');
 assert.equal(document.definition.functions[0].executable,false);
 assert.equal('runtime' in document.definition.functions[0],false);
 assert.equal(document.definition.functions.length,7);
 assert.equal(document.definition.measures[0].aggregation,'count');
 const semantic=document.definition.semantics.items[0];
 assert.deepEqual(Object.keys(semantic).sort(),['deprecated','draft','id','versions']);
 assert.deepEqual(semantic.versions[0].snapshot.settings,{format:'percent'});
 assert.deepEqual(semantic.versions[0].snapshot.mappings,[{id:'map-1',sourceId:'src-mes',sourceTerm:'availability',available:true}]);
 assert.deepEqual(semantic.draft.settings,{unit:'%',nested:{}});
 const serialized=serializeOntologyDefinition(document);
 assert.equal(serialized.endsWith('\n'),true);
 assert.deepEqual(JSON.parse(serialized),document);
 assert.equal(ontologyDefinitionExportJson(model,{modelId:'equipment-ops',version:'1.2',state}),serialized);
 assert.equal(serializeOntologyDefinition(reverseKeys(document)),serialized,'canonical key order is stable');
 assertNoRuntimeOrCredentialKeys(JSON.parse(serialized));
 for(const secret of [
  'EQ-001-secret','instance-secret','raw-row-secret','cred-secret','working-instance-secret','working-credential-secret','https://private.invalid',
  'example-secret','sample-secret','secret_table','execution-secret','run-secret','flow-instance-secret','binding-password-secret','binding-row-secret',
  'rule-secret','fn-secret','settings-secret','settings-password-secret','semantic-instance-secret','semantic-raw-secret','draft-password-secret',
  'semantic-draft-record-secret','nested-token-secret','semantic-item-secret','release-secret',
 ])assert.equal(serialized.includes(secret),false,`sensitive value leaked: ${secret}`);
});

test('definition export filename is safe and descriptive for drafts and published definitions',()=>{
 assert.equal(ontologyDefinitionFilename('equipment-ops','1.2','published'),'equipment-ops-1.2-published.json');
 assert.equal(ontologyDefinitionFilename('equipment/ops','2 beta','working-draft'),'equipment-ops-2-beta-working-draft.json');
 assert.equal(ontologyDefinitionFilename('设备/运维','../','working-draft'),'ontology-unversioned-working-draft.json');
 assert.equal(ontologyDefinitionFilename('a..b','1','published'),'a.b-1-published.json');
});

test('overview statistics cards are native buttons that report their real destination',()=>{
 const calls=[];
 const counts={objects:3,interfaces:2,relations:1,actions:4,rules:5,functions:2,semantics:1,bindings:6};
 const tree=OverviewDemoStats({...counts,onSelect:key=>calls.push(key)});
 assert.equal(tree.type,'div');
 assert.equal(tree.props['data-ols'],'overview-stats');
 const cards=React.Children.toArray(tree.props.children);
 const expected=[['objects','对象类型',3],['interfaces','接口',2],['relations','关系类型',1],['actions','动作类型',4],['rules','规则与函数',7],['semantics','语义口径',1],['bindings','数据源绑定',6]];
 assert.equal(cards.length,7);
 cards.forEach((card,index)=>{
  const [key,label,value]=expected[index];
  assert.equal(card.type,'button');
  assert.equal(card.props.type,'button','native button type avoids form submission');
  assert.equal(card.props['data-ols-stat'],key);
  assert.equal(card.props['aria-label'],`查看${label}，共 ${value} 项`);
  assert.equal(typeof card.props.onClick,'function');
  assert.match(dataText(card),new RegExp(label));
 });
 cards.forEach(card=>card.props.onClick());
 assert.deepEqual(calls,expected.map(item=>item[0]));
 assert.doesNotThrow(()=>OverviewDemoStats({...counts}).props.children[0].props.onClick());
});

test('first-open guidance is contextual, non-destructive and offers no fake demo reset action',()=>{
 const catalog=StudioOnboardingHint({surface:'catalog'});
 const overview=StudioOnboardingHint({surface:'overview'});
 assert.equal(catalog.type,'aside');
 assert.equal(catalog.props.role,'note');
 assert.equal(catalog.props['data-ols'],'onboarding-hint');
 assert.equal(catalog.props['data-onboarding-surface'],'catalog');
 assert.equal(overview.props['data-onboarding-surface'],'overview');
 assert.match(dataText(catalog),/第一次打开/);
 assert.match(dataText(catalog),/新建一个本体/);
 assert.match(dataText(overview),/空白本体/);
 for(const hint of [catalog,overview]){
  assert.match(dataText(hint),/不会自动填充演示数据/);
  assert.match(dataText(hint),/不会重置已有草稿/);
  assert.equal(collect(hint,element=>element.type==='button').length,0);
 }
});

test('the real studio overview navigates tabs, selects interfaces and objects, exports the live draft and guides an empty model',async t=>{
 const model=makeRichModel();
 const modelId='ontology-export-ops',version='1.0';
 const definition=projectWorkbenchModel(model,{modelId,version},{revision:1,updatedAt:STAMP});
 const digest=await canonicalModelDigest(definition);
 // A published version is read-only in the real workspace; use a saved draft so this same Studio
 // instance can exercise the live "saved draft -> unsaved working copy" export transition.
 const row={modelId,version,digest,revision:1,status:'draft',active:false,objectTypeName:'设备'};
 const api={
  models:async()=>dir([row]),
  activeModelOverview:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:[]}),
  model:async()=>({definition,revision:1,status:'draft',digest}),
 };
 const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
 const originalCreate=Object.getOwnPropertyDescriptor(URL,'createObjectURL');
 const originalRevoke=Object.getOwnPropertyDescriptor(URL,'revokeObjectURL');
 const originalSetTimeout=globalThis.setTimeout;
 const blobs=[],urls=[],revoked=[],anchors=[],appended=[];
 const fakeDocument={
  createElement(tag){
   assert.equal(tag,'a');
   const anchor={href:'',download:'',style:{},removed:false,clicked:0,click(){this.clicked+=1;},remove(){this.removed=true;}};
   anchors.push(anchor);return anchor;
  },
  body:{appendChild(node){appended.push(node);return node;}},
 };
 Object.defineProperty(globalThis,'document',{value:fakeDocument,configurable:true,writable:true});
 Object.defineProperty(URL,'createObjectURL',{value:blob=>{blobs.push(blob);const url=`blob:test/${urls.length+1}`;urls.push(url);return url;},configurable:true,writable:true});
 Object.defineProperty(URL,'revokeObjectURL',{value:url=>{revoked.push(url);},configurable:true,writable:true});
 const restoreDownloadEnv=()=>{
  globalThis.setTimeout=originalSetTimeout;
  for(const [target,key,descriptor] of [[globalThis,'document',originalDocument],[URL,'createObjectURL',originalCreate],[URL,'revokeObjectURL',originalRevoke]]){
   if(descriptor)Object.defineProperty(target,key,descriptor);else delete target[key];
  }
 };
 const view=driver.mount(driver.OntologyLifecycleStudio,{service:api,identityKey:'account-a'});
 try{
  const workspaceChip=()=>findDataElement(view.tree,element=>element.props?.['data-ols']==='ontology-chip');
  await view.waitFor(()=>!!workspaceChip(),{label:'catalog rendered'});
  workspaceChip().props.onClick();
  const byData=name=>findDataElement(view.tree,element=>element.props?.['data-ols']===name);
  const tab=name=>findDataElement(view.tree,element=>element.props?.['data-ols-tab']===name);
  const activeTab=()=>collect(view.tree,element=>element.props?.role==='tab'&&element.props?.['aria-selected']===true).map(element=>element.props['data-ols-tab']);
  const stat=key=>findDataElement(view.tree,element=>element.props?.['data-ols-stat']===key);
  const asset=kind=>findDataElement(view.tree,element=>element.props?.['data-ols']==='overview-asset'&&element.props['data-asset-kind']===kind);
  const chips=kind=>collect(view.tree,element=>element.props?.['data-ols']==='overview-chip'&&element.props['data-asset-kind']===kind);
  const more=kind=>findDataElement(view.tree,element=>element.props?.['data-ols']==='overview-chip-more'&&element.props['data-asset-kind']===kind);
  const returnToOverview=()=>{tab('overview').props.onClick();view.render();assert.deepEqual(activeTab(),['overview']);};
  await view.waitFor(()=>!!byData('workspace')&&!!tab('overview'),{label:'workspace opened'});
  assert.deepEqual(activeTab(),['overview']);
  assert.equal(byData('onboarding-hint'),null,'a populated model must not show empty guidance');

  const exportButton=()=>byData('export-definition');
  const triggerExport=()=>{
   const scheduled=[];
   globalThis.setTimeout=((fn,delay)=>{scheduled.push({fn,delay});return 0;});
   try{exportButton().props.onClick();}finally{globalThis.setTimeout=originalSetTimeout;}
   return scheduled;
  };
  assert.ok(exportButton(),'export button is visible in the workspace hero');
  assert.equal(exportButton().props['data-export-state'],'working-draft');
  assert.match(exportButton().props['aria-label'],/工作草稿（已保存草稿）/);
  const firstReleaseTimers=triggerExport();
  assert.equal(blobs.length,1);
  assert.match(blobs[0].type,/^application\/json/);
  assert.equal(anchors[0].download,'ontology-export-ops-1.0-working-draft.json');
  assert.equal(anchors[0].href,'blob:test/1');
  assert.equal(anchors[0].clicked,1);
  assert.equal(anchors[0].removed,true);
  assert.deepEqual(appended,[anchors[0]]);
  assert.equal(revoked.length,0,'must not revoke the blob URL before the browser starts the download');
  assert.equal(firstReleaseTimers.length,1);
  assert.ok(firstReleaseTimers[0].delay>=1000,'gives Chromium time to hand the blob to the download manager');
  firstReleaseTimers[0].fn();
  assert.deepEqual(revoked,['blob:test/1']);
  const savedDownload=JSON.parse(await blobs[0].text());
  assert.equal(savedDownload.format,'metaontoos.ontology-definition');
  assert.equal(savedDownload.exportState,'working-draft');
  assert.equal(savedDownload.exportStateLabel,'工作草稿（已保存草稿）');
  assert.deepEqual(savedDownload.model,{modelId,version});
  assert.equal(savedDownload.definition.objects[0].properties[0].primaryKey,true);
  assert.equal(savedDownload.definition.actions[0].provider,'platform-property-update@1');
  assert.equal(JSON.stringify(savedDownload).includes('instance-secret'),false,'saved draft download excludes instance facts');

  const statTargets=[['objects','objects'],['interfaces','interfaces'],['relations','relations'],['actions','actions'],['rules','rules'],['semantics','semantics'],['bindings','bindings']];
  for(const [key,target] of statTargets){
   const card=stat(key);
   assert.ok(card,`overview statistics card ${key} exists`);
   card.props.onClick();view.render();
   assert.deepEqual(activeTab(),[target],`statistics card ${key} opens ${target}`);
   returnToOverview();
  }
  for(const kind of ['interfaces','relations','actions','rules','semantics','bindings']){
   asset(kind).props.onClick();view.render();
   assert.deepEqual(activeTab(),[kind],`shared asset label ${kind} opens its tab`);
   returnToOverview();
  }
  assert.equal(chips('interfaces').length,2);
  chips('interfaces')[1].props.onClick();view.render();
  assert.deepEqual(activeTab(),['interfaces']);
  assert.equal(findDataElement(view.tree,element=>element.props?.['aria-label']==='接口名称').props.value,'可审计对象','interface chip selects that exact interface');
  returnToOverview();
  for(const kind of ['relations','actions','semantics','bindings']){
   assert.equal(chips(kind).length,1,`${kind} chip count`);
   chips(kind)[0].props.onClick();view.render();
   assert.deepEqual(activeTab(),[kind],`chip ${kind} opens its tab`);
   returnToOverview();
  }
  assert.equal(chips('rules').length,8,'only eight rule/function chips are shown before the more entry');
  assert.equal(more('rules').props['data-ols'],'overview-chip-more');
  assert.equal(dataText(more('rules')),'+2');
  more('rules').props.onClick();view.render();
  assert.deepEqual(activeTab(),['rules'],'more entry opens the remaining rules and functions');
  returnToOverview();
  chips('rules')[0].props.onClick();view.render();
  assert.deepEqual(activeTab(),['rules']);
  returnToOverview();

  const members=collect(view.tree,element=>element.props?.['data-ols']==='overview-member');
  assert.deepEqual(members.map(member=>member.props['data-object-id']),['obj-equipment','obj-workorder']);
  members[1].props.onClick();view.render();
  assert.deepEqual(activeTab(),['objects']);
  assert.equal(findDataElement(view.tree,element=>element.props?.['aria-label']==='对象类型名称').props.value,'工单','member row selects the exact object');
  returnToOverview();

  members[0].props.onClick();view.render();
  findDataElement(view.tree,element=>element.props?.['aria-label']==='对象类型名称').props.onChange({target:{value:'设备（草稿）'}});
  view.render();
  assert.equal(exportButton().props['data-export-state'],'working-draft');
  assert.match(exportButton().props['aria-label'],/工作草稿（含未保存修改）/);
  const secondReleaseTimers=triggerExport();
  assert.equal(blobs.length,2);
  assert.equal(anchors[1].download,'ontology-export-ops-1.0-working-draft.json');
  assert.equal(anchors[1].removed,true);
  assert.deepEqual(revoked,['blob:test/1']);
  assert.equal(secondReleaseTimers.length,1);
  assert.ok(secondReleaseTimers[0].delay>=1000);
  secondReleaseTimers[0].fn();
  assert.deepEqual(revoked,['blob:test/1','blob:test/2']);
  const editedDownload=JSON.parse(await blobs[1].text());
  assert.equal(editedDownload.exportState,'working-draft');
  assert.equal(editedDownload.exportStateLabel,'工作草稿（含未保存修改）');
  assert.equal(editedDownload.definition.objects[0].name,'设备（草稿）','download contains the current draft edits, not the last saved build');
 }finally{view.unmount();restoreDownloadEnv();}
});

test('the real empty catalog shows first-open guidance attached to the empty state',async t=>{
 const emptyService={
  models:async()=>dir([]),
  activeModelOverview:async()=>({engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:[]}),
  model:async()=>null,
 };
 const view=driver.mount(driver.OntologyLifecycleStudio,{service:emptyService,identityKey:'account-a'});
 try{
  await view.waitFor(()=>!!findDataElement(view.tree,element=>element.props?.['data-ols']==='catalog-empty'),{label:'empty catalog rendered'});
  const hint=findDataElement(view.tree,element=>element.props?.['data-ols']==='onboarding-hint');
  assert.ok(hint,'first-open catalog shows guidance');
  assert.equal(hint.props['data-onboarding-surface'],'catalog');
  assert.match(dataText(hint),/第一次打开/);
  assert.match(dataText(hint),/不会重置已有草稿/);
  assert.equal(collect(hint,element=>element.type==='button').length,0,'catalog guidance does not invent demo data or reset actions');
  assert.ok(findDataElement(view.tree,element=>element.props?.['data-ols']==='catalog-empty'),'guidance is attached to the empty state, not a populated catalog');
 }finally{view.unmount();}
});
