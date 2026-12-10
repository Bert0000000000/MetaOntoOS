import test from 'node:test';
import assert from 'node:assert/strict';
import {chartObjectDetail,chartObjectEntityDetail,chartObjectEntityError,chartObjectInstanceError,chartObjectInstanceRecord,chartObjectInstanceSummary,chartObjectModelRef,chartObjectTypeDetail} from '../src/chart-object-detail.mjs';

const readAt='2026-10-17T03:00:00.000Z';
const snapshot=()=>({
 schemaVersion:1,revision:9,updatedAt:readAt,source:'database',
 model:{
  schemaVersion:2,
  working:{
   objects:[
    {id:'partner',name:'业务伙伴',key:'partner',parentId:'',description:'跨业务对象',identifier:'partner_id',lifecycle:['active','inactive'],example:'示例伙伴',semanticRefs:[{semanticId:'partner-semantic',version:'__draft__'}],properties:[
     {id:'property-name',name:'伙伴名称',key:'name',type:'string',origin:'source',required:true,description:'法定名称',example:'示例公司',semanticId:'partner-name',semanticIdVersion:'v1'},
     {id:'property-level',name:'等级',key:'level',type:'enum',origin:'platform',required:false,description:'',enumSemanticId:'level-enum',enumSemanticIdVersion:'v2'},
    ]},
    {id:'customer',name:'客户',key:'customer',parentId:'partner',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:[]},
   ],
   relations:[
    {id:'relation-own',name:'拥有客户',from:'partner',to:'customer',cardinality:'1..n',description:'伙伴拥有客户'},
    {id:'relation-self',name:'关联伙伴',from:'partner',to:'partner',cardinality:'0..n'},
   ],
   actions:[{id:'action-create',objectId:'partner',name:'创建伙伴',key:'create',goal:'建立伙伴档案'}],
   flows:[{id:'flow-onboard',objectId:'partner',name:'伙伴入驻',key:'onboard',description:'从资料到生效'}],
   bindings:[{id:'binding-crm',objectId:'partner',name:'CRM 映射',key:'crm',sourceId:'crm',sourceEntity:'accounts'}],
   rules:[{id:'rule-required',objectId:'partner',name:'名称必填',key:'required',condition:'name != null'}],
   identityRules:[{id:'identity-partner',objectId:'partner',name:'伙伴身份',key:'identity',matchPolicy:'按编码匹配'}],
   valueRules:[{id:'value-level',objectId:'partner',name:'等级取值',key:'level',propertyId:'property-level'}],
  },
  sources:[{id:'crm',name:'CRM 系统'}],
  semantics:{items:[
   {id:'partner-semantic',draft:{name:'业务伙伴'},versions:[]},
   {id:'partner-name',draft:null,versions:[{version:'v1',snapshot:{name:'伙伴名称'}}]},
   {id:'level-enum',draft:null,versions:[{version:'v2',snapshot:{name:'伙伴等级'}}]},
  ]},
  releases:[],
 },
});

test('object detail exposes authorized model facts for the drawer without inventing targets',()=>{
 const detail=chartObjectDetail(snapshot(),'partner');
 assert.ok(detail);
 assert.equal(detail.name,'业务伙伴');
 assert.equal(detail.key,'partner');
 assert.equal(detail.identifier,'partner_id');
 assert.deepEqual(detail.parentPath,['业务伙伴']);
 assert.deepEqual(detail.lifecycle,['active','inactive']);
 assert.deepEqual(detail.counts,{properties:2,relations:2,actions:1,flows:1,bindings:1});
 assert.deepEqual(detail.relations.map(value=>[value.name,value.direction,value.otherName]),[['拥有客户','outgoing','客户'],['关联伙伴','self','业务伙伴']]);
 assert.equal(detail.properties[0].type,'string');
 assert.equal(detail.properties[0].semantics[0].label,'伙伴名称 · 固定 v1');
 assert.equal(detail.properties[1].semantics[0].label,'伙伴等级 · 固定 v2');
 assert.equal(detail.semanticRefs[0].label,'业务伙伴 · 草稿（随本体发布）');
 assert.equal(detail.definitionGroups.find(group=>group.collection==='bindings').items[0].detail,'accounts · CRM 系统');
 assert.equal(detail.definitionGroups.find(group=>group.collection==='actions').items[0].detail,'建立伙伴档案');
 assert.equal(detail.definitionGroups.find(group=>group.collection==='identityRules').items[0].detail,'按编码匹配');
});

test('object detail rejects missing, malformed and non-persisted snapshots and survives parent cycles',()=>{
 assert.equal(chartObjectDetail(snapshot(),'missing'),null);
 assert.equal(chartObjectDetail(snapshot(),'../secret'),null);
 assert.equal(chartObjectDetail({...snapshot(),source:'seed'},'partner'),null);
 assert.equal(chartObjectDetail(null,'partner'),null);
 const cyclic=snapshot();
 cyclic.model.working.objects[0].parentId='customer';
 cyclic.model.working.objects[1].parentId='partner';
 assert.deepEqual(chartObjectDetail(cyclic,'partner').parentPath,['客户','业务伙伴']);
});

test('active model reference comes from the kernel snapshot and rejects unusable identities',()=>{
 const value=snapshot();
 assert.equal(chartObjectModelRef(value),null,'a plain ontology snapshot has no model reference');
 assert.deepEqual(chartObjectModelRef({...value,modelRef:{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)}}),{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)});
 assert.equal(chartObjectModelRef({...value,modelRef:{modelId:'../secret',version:'22',digest:'a'.repeat(64)}}),null);
 assert.equal(chartObjectModelRef({...value,modelRef:{modelId:'local-ontology',version:'',digest:''}}),null);
 assert.equal(chartObjectModelRef(null),null);
});

test('semantic object page summary counts only the returned page and never claims file rows',()=>{
 const page={items:[{objectId:'partner-1',typeId:'partner',revision:1,model:{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)},values:{}}],model:{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)},dataRevision:'11',authorizationRevision:'auth',pagination:{page:1,pageSize:1,total:37,totalPages:37}};
 const summary=chartObjectInstanceSummary(page);
 assert.equal(summary.available,true);assert.equal(summary.hasRows,true);assert.equal(summary.total,37);assert.equal(summary.rows,1);
 assert.equal(summary.page,1);assert.equal(summary.pageSize,1);assert.equal(summary.totalPages,37);
 assert.deepEqual(summary.model,{modelId:'local-ontology',version:'22',digest:'a'.repeat(64)});
 assert.equal(summary.dataRevision,'11');
 assert.equal(summary.modeLabel,'数据中心语义对象契约');
 assert.equal(summary.fileEvidence,'unavailable');
 assert.match(summary.fileEvidenceNote,/不提供文件行证据/);
 const empty={...page,items:[],pagination:{page:1,pageSize:1,total:0,totalPages:1}};
 assert.equal(chartObjectInstanceSummary(empty).hasRows,false);
 assert.equal(chartObjectInstanceSummary(empty).total,0);
 assert.equal(chartObjectInstanceSummary(null).available,false);
 assert.equal(chartObjectInstanceSummary({items:'no'}).available,false);
 assert.equal(chartObjectInstanceSummary({}).hasRows,false);
});

test('semantic object failures map to stable Chinese states without leaking backend text',()=>{
 assert.match(chartObjectInstanceError({code:'SEMANTIC_UNCONFIGURED'}),/尚未配置/);
 assert.match(chartObjectInstanceError({code:'PERSONAL_ACCOUNT_FORBIDDEN',status:403}),/没有读取该对象实例的权限/);
 assert.match(chartObjectInstanceError({code:'OBJECT_DATA_BUSINESS_READ_REJECTED'}),/权限/);
 assert.match(chartObjectInstanceError({code:'MODEL_NOT_FOUND'}),/本体版本已变化/);
 assert.match(chartObjectInstanceError({status:503}),/暂不可用/);
 assert.match(chartObjectInstanceError(null),/读取失败/);
});

const typeRecord=()=>({status:'published',revision:2,digest:'b'.repeat(64),definition:{modelId:'ot-mfg-0001',version:'1.1',objectTypes:[
 {id:'ot-mfg-0001',name:'设备台账',key:'equipment',properties:[
  {id:'ot-mfg-0001-code',name:'设备编码',key:'code',type:'string',required:true},
  {id:'ot-mfg-0001-amount',name:'金额',key:'amount',type:'number',required:false},
  {id:'bad\u0000id',name:'非法属性',key:'bad',type:'string',required:false},
 ]},
 {id:'other-type',name:'其他类型',properties:[]},
],relationTypes:[]}});
const entityRecord=()=>({objectId:'ot-mfg-0001-0001',typeId:'ot-mfg-0001',revision:3,model:{modelId:'ot-mfg-0001',version:'1.0',digest:'d'.repeat(64)},values:{
 'ot-mfg-0001-code':'EQ-001','ot-mfg-0001-amount':4515,'ot-mfg-0001-active':false,unsupported:{nested:true},'bad\u0001key':'x',
},source:{kind:'file-asset',assetId:'a'.repeat(64)+'.d',datasetId:'c'.repeat(64),row:96,inputDigest:'d'.repeat(64),mappingRunId:'123e4567-e89b-12d3-a456-426614174000',planDigest:'e'.repeat(64)}});

test('type-first detail accepts one published type model and never guesses its identity',()=>{
 const value=chartObjectTypeDetail(typeRecord(),'ot-mfg-0001');
 assert.ok(value);
 assert.equal(value.typeId,'ot-mfg-0001');assert.equal(value.name,'设备台账');assert.equal(value.version,'1.1');assert.equal(value.revision,2);
 assert.deepEqual(value.properties.map(property=>[property.id,property.name,property.type,property.required]),[
  ['ot-mfg-0001-code','设备编码','string',true],['ot-mfg-0001-amount','金额','number',false],
 ]);
 assert.equal(value.propertyCount,2,'unsafe property ids are dropped');
 assert.equal(chartObjectTypeDetail(typeRecord()).typeId,'ot-mfg-0001','the definition modelId is the type identity');
 assert.equal(chartObjectTypeDetail({...typeRecord(),status:'draft'}),null);
 assert.equal(chartObjectTypeDetail({...typeRecord(),revision:0}),null);
 assert.equal(chartObjectTypeDetail({...typeRecord(),digest:'not-a-digest'}),null);
 assert.equal(chartObjectTypeDetail(typeRecord(),'ot-other'),null);
 const orphan=typeRecord();orphan.definition.objectTypes[0].id='other-type';
 assert.equal(chartObjectTypeDetail(orphan),null,'a definition that does not declare its modelId is unusable');
 assert.equal(chartObjectTypeDetail(null),null);
});

test('entity record keeps primitive values and source evidence, and rejects a mismatched identity',()=>{
 const value=chartObjectInstanceRecord(entityRecord(),'ot-mfg-0001','ot-mfg-0001-0001');
 assert.ok(value);
 assert.deepEqual(value.values,{'ot-mfg-0001-code':'EQ-001','ot-mfg-0001-amount':4515,'ot-mfg-0001-active':false});
 assert.deepEqual(value.source,{kind:'file-asset',assetId:'a'.repeat(64)+'.d',datasetId:'c'.repeat(64),row:96,mappingRunId:'123e4567-e89b-12d3-a456-426614174000',batchId:''});
 assert.deepEqual(value.model,{modelId:'ot-mfg-0001',version:'1.0'});
 assert.equal(chartObjectInstanceRecord(entityRecord(),'ot-other'),null);
 assert.equal(chartObjectInstanceRecord(entityRecord(),'ot-mfg-0001','other-object'),null);
 assert.equal(chartObjectInstanceRecord({...entityRecord(),objectId:'../secret'},'ot-mfg-0001'),null);
 assert.equal(chartObjectInstanceRecord({...entityRecord(),values:'no'},'ot-mfg-0001'),null);
 assert.equal(chartObjectInstanceRecord(null),null);
});

test('entity drawer detail merges declared properties, unknown values and honest source gaps',()=>{
 const type=chartObjectTypeDetail(typeRecord(),'ot-mfg-0001'),object=chartObjectInstanceRecord(entityRecord(),'ot-mfg-0001','ot-mfg-0001-0001');
 const detail=chartObjectEntityDetail({type,object,totalRows:100,readAt},'ot-mfg-0001','ot-mfg-0001-0001');
 assert.ok(detail);
 assert.equal(detail.variant,'object-instance');assert.equal(detail.typeName,'设备台账');assert.equal(detail.typeVersion,'1.1');
 assert.equal(detail.entityId,'ot-mfg-0001-0001');assert.equal(detail.entityRevision,3);
 assert.equal(detail.totalRows,100);assert.equal(detail.readAt,readAt);
 assert.equal(detail.properties.find(property=>property.id==='ot-mfg-0001-code').value,'EQ-001');
 assert.equal(detail.properties.find(property=>property.id==='ot-mfg-0001-amount').value,4515);
 assert.equal(detail.properties.find(property=>property.id==='bad\u0000id'),undefined);
 assert.equal(detail.properties.find(property=>property.id==='unsupported'),undefined,'unsupported values are never coerced');
 assert.equal(detail.source.row,96);
 const missing=chartObjectEntityDetail({type,object:{...object,values:{},source:null}}, 'ot-mfg-0001','ot-mfg-0001-0001');
 assert.equal(missing.properties.find(property=>property.id==='ot-mfg-0001-code').value,undefined,'an absent value stays absent');
 assert.equal(missing.source,null);
 assert.equal(chartObjectEntityDetail({type,object},'ot-other','ot-mfg-0001-0001'),null);
 assert.equal(chartObjectEntityDetail({type,object},'ot-mfg-0001','other-object'),null);
 assert.equal(chartObjectEntityDetail({type:null,object}),null);
 assert.equal(chartObjectEntityDetail(null),null);
});

test('type-first detail failures map to stable Chinese states for auth, missing type, conflict and outage',()=>{
 assert.match(chartObjectEntityError({code:'CHART_TYPE_UNAVAILABLE',status:403}),/没有读取该对象类型或实体详情的权限/);
 assert.match(chartObjectEntityError({status:401}),/权限/);
 assert.match(chartObjectEntityError({code:'CHART_TYPE_UNAVAILABLE',status:404}),/没有可读取的已发布版本/);
 assert.match(chartObjectEntityError({code:'CHART_ENTITY_UNAVAILABLE',status:404}),/已不在当前可查看范围/);
 assert.match(chartObjectEntityError({status:409}),/已变化/);
 assert.match(chartObjectEntityError({status:503}),/暂不可用/);
 assert.match(chartObjectEntityError({code:'CHART_TYPE_INVALID'}),/响应无效/);
 assert.match(chartObjectEntityError(null),/读取失败/);
});
