import React,{useState} from 'react';
import type {OntologyModel,OntologyObject,OntologySemanticItem} from '../../../contracts/ontology.ts';
import {
 RULE_KINDS,RULE_META,SEMANTIC_KINDS,
 bindingsOfModel,bindingName,functionName,functionsOfModel,propertyName,ruleName,rulesOfModel,semanticKindLabel,semanticView,semanticsOfModel,sourcesOfModel,
 type BindingInput,type BindingRecord,type FunctionInput,type FunctionRecord,type RuleInput,type RuleKind,type RuleRecord,type SemanticInput,type SourceCatalogEntry,
} from './ontology-studio-collections.ts';

const inputValue=(value:unknown)=>typeof value==='string'?value:value===undefined||value===null?'':String(value);
const recordValue=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};

export type OverviewDemoStatsKey='objects'|'interfaces'|'relations'|'actions'|'rules'|'semantics'|'bindings';
export type DefinitionExportStateKind='working-draft'|'published';
export interface DefinitionExportState {kind:DefinitionExportStateKind;label:string;}
export interface OntologyDefinitionExport {
 format:'metaontoos.ontology-definition';
 formatVersion:1;
 model:{modelId:string;version:string};
 exportState:DefinitionExportStateKind;
 exportStateLabel:string;
 definition:{
  schemaVersion:2;
  objects:unknown[];interfaces:unknown[];relations:unknown[];actions:unknown[];flows:unknown[];bindings:unknown[];
  rules:unknown[];identityRules:unknown[];valueRules:unknown[];functions:unknown[];measures:unknown[];semantics:{items:unknown[]};
 };
}

export const DEFINITION_EXPORT_FORMAT='metaontoos.ontology-definition' as const;
export const DEFINITION_EXPORT_VERSION=1 as const;
type JsonObject=Record<string,unknown>;

const isJsonRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const asText=(value:unknown):string|undefined=>typeof value==='string'?value:undefined;
const asBoolean=(value:unknown):boolean|undefined=>typeof value==='boolean'?value:undefined;
const asFiniteNumber=(value:unknown):number|undefined=>typeof value==='number'&&Number.isFinite(value)?value:undefined;
const asTextArray=(value:unknown):string[]|undefined=>Array.isArray(value)?value.filter((item):item is string=>typeof item==='string'):undefined;
type FieldReader=(value:unknown)=>unknown;

/** Explicit allowlists are the export boundary: unknown runtime fields never travel implicitly. */
function selectDefinitionFields(source:unknown,readers:Record<string,FieldReader>):JsonObject{
 const input=isJsonRecord(source)?source:{};
 const output:JsonObject={};
 for(const key of Object.keys(readers).sort()){
  if(!Object.hasOwn(input,key))continue;
  const normalized=readers[key](input[key]);
  if(normalized!==undefined)output[key]=normalized;
 }
 return output;
}

const forbiddenPlainKeys=new Set([
 'instances','instance','records','record','rows','row','examples','example','samples','sample','datasets','dataset','rawdata','raw','facts','fact',
 'source','sources','credentials','credential','secrets','secret','passwords','password','tokens','token','apikeys','apikey','accesskeys','accesskey',
 'secretkeys','secretkey','privatekeys','privatekey','sessionids','sessionid','cookies','cookie','authorization','headers','header','connectionstring',
 'dsn','endpoint','endpoints','execution','executions','runtimes','runtime','maintenancetarget','maintenancelocation',
]);
// Normalization removes casing and punctuation, so also reject sensitive fragments
// (for example rawRows, instanceRecords, sourceEndpoint or dbPassword) inside free-form settings.
const forbiddenKeyFragments=[
 'instance','record','row','example','sample','dataset','fact','raw','source','credential','secret','password','passwd',
 'token','apikey','accesskey','privatekey','sessionid','cookie','authorization','header','connectionstring','dsn','endpoint','runtime','execution','maintenanc',
];

/** Only definition literals survive inside nested free-form settings; credentials and instance/fact containers are removed by key. */
function sanitizeDefinitionLiteral(value:unknown,depth=0):unknown{
 if(value===null||typeof value==='string'||typeof value==='boolean')return value;
 if(typeof value==='number')return Number.isFinite(value)?value:undefined;
 if(depth>16)return undefined;
 if(Array.isArray(value)){
  const output:unknown[]=[];
  for(const item of value){const clean=sanitizeDefinitionLiteral(item,depth+1);if(clean!==undefined)output.push(clean);}
  return output;
 }
 if(!isJsonRecord(value))return undefined;
 const output:JsonObject={};
 for(const key of Object.keys(value).sort()){
  if(key==='__proto__'||key==='constructor'||key==='prototype')continue;
  const normalizedKey=key.replace(/[^A-Za-z0-9]/g,'').toLowerCase();
  if(!normalizedKey||forbiddenPlainKeys.has(normalizedKey)||forbiddenKeyFragments.some(fragment=>normalizedKey.includes(fragment)))continue;
  const clean=sanitizeDefinitionLiteral(value[key],depth+1);
  if(clean!==undefined)output[key]=clean;
 }
 return output;
}
const asPlainLiteral=(value:unknown):unknown=>sanitizeDefinitionLiteral(value);
const asRecordArray=(value:unknown,mapper:(item:unknown)=>JsonObject):JsonObject[]|undefined=>Array.isArray(value)?value.map(mapper):undefined;

const exportSemanticRef=(item:unknown)=>selectDefinitionFields(item,{semanticId:asText,version:asText});
const asSemanticRefs=(value:unknown):JsonObject[]|undefined=>Array.isArray(value)?value.map(exportSemanticRef):undefined;

export function exportPropertyRecord(source:unknown):JsonObject{
 return selectDefinitionFields(source,{
  id:asText,name:asText,key:asText,type:asText,origin:asText,required:asBoolean,description:asText,
  primaryKey:asBoolean,enumValues:asTextArray,array:asBoolean,targetObjectId:asText,expression:asText,defaultRule:asPlainLiteral,
  semanticId:asText,semanticIdVersion:asText,unitSemanticId:asText,unitSemanticIdVersion:asText,enumSemanticId:asText,enumSemanticIdVersion:asText,
 });
}
const exportProperties=(value:unknown):JsonObject[]|undefined=>asRecordArray(value,exportPropertyRecord);

const exportRoleRecord=(source:unknown)=>selectDefinitionFields(source,{id:asText,name:asText,min:asFiniteNumber,max:asFiniteNumber,objectTypeIds:asTextArray,maxRelationsPerObject:asFiniteNumber});
function exportRoleContractRecord(value:unknown):JsonObject|undefined{
 if(!isJsonRecord(value))return undefined;
 return selectDefinitionFields(value,{from:asText,to:asText,cardinality:asText,roles:roles=>Array.isArray(roles)?roles.map(exportRoleRecord):undefined});
}

const exportObjectRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,description:asText,parentId:asText,identifier:asText,icon:asText,tile:asText,
 lifecycle:asTextArray,semanticRefs:asSemanticRefs,implements:asTextArray,properties:exportProperties,
});
const exportInterfaceRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,description:asText,properties:exportProperties,
});
const exportRelationRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,description:asText,from:asText,to:asText,direction:asText,cardinality:asText,
 condition:asText,status:asText,properties:exportProperties,roleContract:exportRoleContractRecord,
});
const exportActionParameterRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,type:asText,required:asBoolean,description:asText,propertyId:asText,
});
const exportActionRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,objectId:asText,targetObjectId:asText,description:asText,status:asText,
 goal:asText,precondition:asText,expectedResult:asText,failureMeaning:asText,confirmation:asText,compensation:asText,unknownMeaning:asText,compensationMeaning:asText,
 provider:asText,providerId:asText,parameters:parameters=>asRecordArray(parameters,exportActionParameterRecord),
});
const exportFlowStepRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,kind:asText,actionId:asText,condition:asText,inputs:asText,outputs:asText,nextIds:asTextArray,
});
const exportFlowRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,objectId:asText,description:asText,
 goal:asText,trigger:asText,participants:asText,scope:asText,endCondition:asText,exceptionPath:asText,
 steps:steps=>asRecordArray(steps,exportFlowStepRecord),
});
const exportBindingMappingRecord=(source:unknown)=>selectDefinitionFields(source,{property:asText,propertyId:asText,sourceField:asText,transform:asText});
const exportBindingRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,description:asText,objectId:asText,objectTypeId:asText,
 sourceId:asText,sourceName:asText,sourceType:asText,entity:asText,sourceEntity:asText,sourceKey:asText,revision:asText,
 mappings:mappings=>asRecordArray(mappings,exportBindingMappingRecord),
});
const exportRuleRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,objectId:asText,ownerObjectId:asText,description:asText,kind:asText,expression:asText,
 refs:asTextArray,propertyIds:asTextArray,priority:asFiniteNumber,exceptionHandling:asText,scope:asText,exceptionCondition:asText,semanticRefs:asSemanticRefs,
});
function exportIdentityRuntime(value:unknown):JsonObject|null|undefined{
 if(value===null)return null;
 if(!isJsonRecord(value))return undefined;
 return selectDefinitionFields(value,{kind:asText,version:asFiniteNumber});
}
const exportIdentityRuleRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,objectId:asText,ownerObjectId:asText,description:asText,kind:asText,
 keys:asTextArray,keyProperties:asTextArray,matchPolicy:asText,mergeImpact:asText,splitImpact:asText,runtime:exportIdentityRuntime,
 priority:asFiniteNumber,exceptionHandling:asText,semanticRefs:asSemanticRefs,
});
const exportValueRuleRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,objectId:asText,ownerObjectId:asText,description:asText,kind:asText,
 property:asText,propertyId:asText,authoritativeSource:asText,authoritativeSourceId:asText,fallback:asText,priority:asFiniteNumber,exceptionHandling:asText,
 scope:asText,condition:asText,prioritySources:asTextArray,semanticRefs:asSemanticRefs,
});
const exportFunctionRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,objectId:asText,ownerObjectId:asText,description:asText,
 returns:asText,returnType:asText,expression:asText,status:asText,executable:asBoolean,
});
const exportMeasureRecord=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,description:asText,objectId:asText,ownerObjectId:asText,propertyId:asText,aggregation:asText,
});

const exportSemanticMappingRecord=(source:unknown)=>selectDefinitionFields(source,{id:asText,sourceId:asText,sourceTerm:asText,available:asBoolean});
const exportSemanticSnapshot=(source:unknown)=>selectDefinitionFields(source,{
 id:asText,name:asText,key:asText,apiName:asText,displayName:asText,kind:asText,definition:asText,description:asText,scope:asText,
 synonyms:asTextArray,linkedProperties:asTextArray,ownerObjectId:asText,objectId:asText,status:asText,version:asText,changeNote:asText,
 settings:settings=>isJsonRecord(settings)?asPlainLiteral(settings):undefined,
 mappings:mappings=>asRecordArray(mappings,exportSemanticMappingRecord),
});
const exportSemanticVersion=(source:unknown)=>selectDefinitionFields(source,{version:asText,snapshot:exportSemanticSnapshot});
function exportSemanticItemRecord(source:unknown):JsonObject{
 const item=isJsonRecord(source)?source:{};
 const output:JsonObject={id:asText(item.id)??''};
 if(Array.isArray(item.versions))output.versions=item.versions.map(exportSemanticVersion);
 if(isJsonRecord(item.draft))output.draft=exportSemanticSnapshot(item.draft);
 if(typeof item.deprecated==='boolean')output.deprecated=item.deprecated;
 return output;
}

/** Describes the actual source state of an export; this is a label for the downloaded draft, never a publish receipt. */
export function definitionExportState(dirty:boolean,savedStatus?:string):DefinitionExportState{
 if(dirty)return {kind:'working-draft',label:'工作草稿（含未保存修改）'};
 if(savedStatus==='published')return {kind:'published',label:'已发布'};
 if(savedStatus==='draft')return {kind:'working-draft',label:'工作草稿（已保存草稿）'};
 return {kind:'working-draft',label:'工作草稿（尚未保存）'};
}

/** Canonical definition-only document: no instance facts, source endpoints, credentials, execution fields or releases. */
export function ontologyDefinitionExport(model:OntologyModel,options:{modelId:string;version?:string;state?:DefinitionExportState}):OntologyDefinitionExport{
 const state=options.state??{kind:'working-draft',label:'工作草稿（未标注导出状态）'};
 const working=recordValue(model?.working);
 const collection=(key:string):unknown[]=>Array.isArray(working[key])?working[key] as unknown[]:[];
 const semantics=recordValue(model?.semantics);
 const items=Array.isArray(semantics.items)?semantics.items:[];
 return {
  format:DEFINITION_EXPORT_FORMAT,
  formatVersion:DEFINITION_EXPORT_VERSION,
  model:{modelId:options.modelId,version:options.version??'unversioned'},
  exportState:state.kind,
  exportStateLabel:state.label,
  definition:{
   schemaVersion:2,
   objects:collection('objects').map(exportObjectRecord),
   interfaces:collection('interfaces').map(exportInterfaceRecord),
   relations:collection('relations').map(exportRelationRecord),
   actions:collection('actions').map(exportActionRecord),
   flows:collection('flows').map(exportFlowRecord),
   bindings:collection('bindings').map(exportBindingRecord),
   rules:collection('rules').map(exportRuleRecord),
   identityRules:collection('identityRules').map(exportIdentityRuleRecord),
   valueRules:collection('valueRules').map(exportValueRuleRecord),
   functions:collection('functions').map(exportFunctionRecord),
   measures:collection('measures').map(exportMeasureRecord),
   semantics:{items:items.map(exportSemanticItemRecord)},
  },
 };
}

function sortExportValue(value:unknown):unknown{
 if(Array.isArray(value))return value.map(sortExportValue);
 if(isJsonRecord(value)){
  const output:JsonObject={};
  for(const key of Object.keys(value).sort())if(value[key]!==undefined)output[key]=sortExportValue(value[key]);
  return output;
 }
 return value;
}
export function serializeOntologyDefinition(document:OntologyDefinitionExport):string{
 return JSON.stringify(sortExportValue(document),null,2)+'\n';
}
export function ontologyDefinitionExportJson(model:OntologyModel,options:{modelId:string;version?:string;state?:DefinitionExportState}):string{
 return serializeOntologyDefinition(ontologyDefinitionExport(model,options));
}
export function ontologyDefinitionFilename(modelId:string,version:string,state:DefinitionExportStateKind):string{
 const safePart=(value:string,fallback:string)=>{const cleaned=value.trim().replace(/[^A-Za-z0-9._-]+/g,'-').replace(/^[.-]+|[.-]+$/g,'').replace(/\.{2,}/g,'.');return cleaned||fallback;};
 return `${safePart(modelId,'ontology')}-${safePart(version,'unversioned')}-${state}.json`;
}

export function StudioOnboardingHint({surface}:{surface:'catalog'|'overview'}){
 return <aside className="ols-onboarding-hint" data-ols="onboarding-hint" data-onboarding-surface={surface} role="note" aria-label="快速开始">
  <span className="ols-onboarding-mark" aria-hidden="true">✦</span>
  <div>
   <strong>{surface==='catalog'?'第一次打开？从新建一个本体开始':'这是一个空白本体，从第一个对象类型开始'}</strong>
   <p>{surface==='catalog'?'① 新建本体容器并填写名称、领域与说明　② 进入工作台，新建对象类型与属性　③ 保存草稿、校验后发布；也可以从领域目录打开已有本体。':'① 在“对象类型”页签添加对象与属性，主键、枚举与引用都在属性契约中声明　② 按需补充关系、动作、规则、语义口径与数据源绑定　③ 校验草稿并保存；每一步定义都可以撤销、重做。'}</p>
   <small>这里只展示你的真实模型：不会自动填充演示数据，也不会重置已有草稿。</small>
  </div>
 </aside>;
}

export function OverviewDemoStats({objects,interfaces,relations,actions,rules,functions,semantics,bindings,onSelect}:{objects:number;interfaces:number;relations:number;actions:number;rules:number;functions:number;semantics:number;bindings:number;onSelect?:(key:OverviewDemoStatsKey)=>void}){
 const items:Array<{key:OverviewDemoStatsKey;label:string;value:number;note:string;tone:string;icon:string}>= [
  {key:'objects',label:'对象类型',value:objects,note:'业务实体',tone:'indigo',icon:'▣'},
  {key:'interfaces',label:'接口',value:interfaces,note:'共享契约',tone:'violet',icon:'◈'},
  {key:'relations',label:'关系类型',value:relations,note:'对象间连接',tone:'amber',icon:'⇄'},
  {key:'actions',label:'动作类型',value:actions,note:'行为定义',tone:'rose',icon:'▶'},
  {key:'rules',label:'规则与函数',value:rules+functions,note:`${rules} 条规则 · ${functions} 个函数`,tone:'violet',icon:'§'},
  {key:'semantics',label:'语义口径',value:semantics,note:'指标 · 术语 · 枚举',tone:'teal',icon:'≡'},
  {key:'bindings',label:'数据源绑定',value:bindings,note:'来源字段映射',tone:'teal',icon:'⇥'},
 ];
 return <div className="ols-demo-stats" data-ols="overview-stats" aria-label="本体规模">
  {items.map(item=><button type="button" key={item.key} className={`ols-demo-stat ols-demo-stat--${item.tone}`} data-ols-stat={item.key} aria-label={`查看${item.label}，共 ${item.value} 项`} onClick={()=>onSelect?.(item.key)}>
   <span className="ols-demo-stat-icon" aria-hidden="true">{item.icon}</span>
   <span className="ols-demo-stat-copy"><span>{item.label}</span><strong>{item.value}</strong><small>{item.note}</small></span>
  </button>)}
 </div>;
}

export function RulesFunctionsPanel({model,objects,writable,busy,onAddRule,onDeleteRule,onAddFunction,onDeleteFunction}:{
 model:OntologyModel;objects:OntologyObject[];writable:boolean;busy:boolean;
 onAddRule:()=>void;onDeleteRule:(kind:RuleKind,id:string)=>void;onAddFunction:()=>void;onDeleteFunction:(id:string)=>void;
}){
 const functions=functionsOfModel(model);
 return <div className="ols-panel ols-collections" role="tabpanel" data-ols-panel="rules">
  <div className="ols-section-head">
   <div><p className="ols-eyebrow">RULES &amp; FUNCTIONS</p><h2>规则与函数</h2><p>规则按业务、身份与取值三组管理；函数定义可复用的派生计算。所有定义都随本体草稿保存、校验并发布。</p></div>
   <button type="button" className="ols-btn ols-btn--primary" data-ols="add-rule" disabled={!writable||busy||objects.length===0} onClick={onAddRule}>＋ 新建规则</button>
  </div>
  <div className="ols-rule-groups">
   {RULE_KINDS.map(kind=>{
    const meta=RULE_META[kind];const items=rulesOfModel(model,kind);
    return <section key={kind} className={`ols-rule-group ols-rule-group--${kind}`} data-ols-rule-group={kind}>
     <header><span className="ols-rule-group-icon" aria-hidden="true">{meta.icon}</span><div><h3>{meta.label}</h3><p>{meta.description}</p></div><span className="ols-rule-group-count" data-ols-rule-count={kind}>{items.length}</span></header>
     {items.length===0?<div className="ols-collection-empty"><strong>暂无{meta.label}</strong><span>点击右上角“新建规则”，选择“{meta.label}”分组开始定义。</span></div>
      :<div className="ols-rule-list">{items.map(rule=>{
       const id=String(rule.id);const name=ruleName(rule);const key=inputValue(rule.apiName)||inputValue(rule.key)||id;
       const refs=(Array.isArray(rule.propertyIds)?rule.propertyIds:[]).map(value=>propertyName(model,rule.objectId,String(value)));
       const identityKeys=(Array.isArray(rule.keys)?rule.keys:[]).map(value=>propertyName(model,rule.objectId,String(value)));
       const runtime=recordValue(rule.runtime);const executableRuntime=runtime.kind==='exact-tuple'&&runtime.version===1;
       return <article key={id} className="ols-rule-card" data-ols="rule-card" data-rule-kind={kind} data-rule-id={id}>
        <header><div className="ols-rule-card-title"><strong>{name}</strong><code>{key}</code></div><button type="button" className="ols-icon-btn ols-icon-btn--danger" aria-label={`删除规则 ${name}`} data-ols="delete-rule" disabled={!writable||busy} onClick={()=>onDeleteRule(kind,id)}>删除</button></header>
        {inputValue(rule.description)&&<p className="ols-rule-desc">{inputValue(rule.description)}</p>}
        {kind==='business'&&<><code className="ols-rule-expression">{inputValue(rule.expression)||'未填写表达式'}</code><div className="ols-rule-foot"><span>自由文本 · 定义已保存，不在内核中执行</span>{refs.length>0&&<div className="ols-tag-list">{refs.map(ref=><span key={ref} className="ols-tag ols-tag--sm">{ref}</span>)}</div>}{rule.priority!==undefined&&<small>优先级 {String(rule.priority)}</small>}</div></>}
        {kind==='identity'&&<><div className="ols-rule-kv"><span>关键属性</span><div className="ols-tag-list">{identityKeys.length?identityKeys.map(ref=><span key={ref} className="ols-tag ols-tag--sm">{ref}</span>):<em>尚未选择</em>}</div></div><div className="ols-rule-foot"><span className={`ols-runtime-badge${executableRuntime?' is-ok':''}`}>{executableRuntime?'精确元组运行时 v1':'未绑定应用运行时'}</span>{rule.matchPolicy!==undefined&&<small>匹配策略 {String(rule.matchPolicy)}</small>}<small>供数据映射与对象状态识别</small></div></>}
        {kind==='value'&&<><div className="ols-rule-kv"><span>属性</span><strong>{propertyName(model,rule.objectId,inputValue(rule.propertyId))}</strong></div><div className="ols-rule-kv"><span>权威来源</span><strong>{inputValue(rule.authoritativeSourceId)||'未指定权威来源'}</strong></div>{inputValue(rule.fallback)&&<div className="ols-rule-kv"><span>回退语义</span><span>{inputValue(rule.fallback)}</span></div>}<div className="ols-rule-foot"><span>供数据映射校验取值来源</span></div></>}
       </article>;
      })}</div>}
    </section>;
   })}
  </div>
  <section className="ols-function-section" data-ols="functions-section">
   <header className="ols-subhead"><div><h3>函数</h3><p>函数是可复用的派生计算定义；当前内核只保存与校验定义，不提供函数体执行器。</p></div><button type="button" className="ols-btn" data-ols="add-function" disabled={!writable||busy||objects.length===0} onClick={onAddFunction}>＋ 添加函数</button></header>
   {functions.length===0?<div className="ols-collection-empty"><strong>暂无函数</strong><span>例如为设备定义“计算连续运行时长”，并在应用编排或指标中复用。</span></div>
    :<div className="ols-function-grid">{functions.map(fn=>{
     const id=String(fn.id);const name=functionName(fn);const owner=objects.find(object=>object.id===String(fn.objectId));
     return <article key={id} className="ols-function-card" data-ols="function-card" data-function-id={id}>
      <header><div><strong>{name}</strong><code>{inputValue(fn.apiName)||inputValue(fn.key)||id}</code></div><span className="ols-badge ols-badge--draft">已定义 · 未执行</span></header>
      {inputValue(fn.description)&&<p>{inputValue(fn.description)}</p>}
      {inputValue(fn.expression)&&<code className="ols-rule-expression">{inputValue(fn.expression)}</code>}
      <div className="ols-function-meta"><span>归属 {owner?.name??String(fn.objectId)}</span><span>返回 {inputValue(fn.returns)||inputValue(fn.returnType)||'未声明'}</span><span>定义已保存</span></div>
      <footer><small>不随对象级发布进入运行时，随整个本体版本发布。</small><button type="button" className="ols-icon-btn ols-icon-btn--danger" aria-label={`删除函数 ${name}`} data-ols="delete-function" disabled={!writable||busy} onClick={()=>onDeleteFunction(id)}>删除</button></footer>
     </article>;
    })}</div>}
  </section>
 </div>;
}

export function SemanticsPanel({model,items,writable,busy,onAdd,onDelete}:{
 model:OntologyModel;items:OntologySemanticItem[];writable:boolean;busy:boolean;onAdd:()=>void;onDelete:(id:string)=>void;
}){
 return <div className="ols-panel ols-collections" role="tabpanel" data-ols-panel="semantics">
  <div className="ols-section-head">
   <div><p className="ols-eyebrow">SEMANTIC DEFINITIONS</p><h2>语义口径</h2><p>统一指标、术语、枚举、概念、单位与时间的业务定义，让对象属性、规则和指标引用同一套口径。</p></div>
   <button type="button" className="ols-btn ols-btn--primary" data-ols="add-semantic" disabled={!writable||busy} onClick={onAdd}>＋ 添加语义口径</button>
  </div>
  {items.length===0?<div className="ols-collection-empty ols-collection-empty--lg"><strong>还没有语义口径</strong><span>定义第一个指标、术语或枚举，例如“设备可用率 = 可用时间 / 计划运行时间”。</span></div>
   :<div className="ols-semantic-grid">{items.map(item=>{
    const view=semanticView(item);const published=item.versions.length>0;const owner=model.working.objects.find(object=>object.id===view.ownerObjectId);
    return <article key={item.id} className={`ols-semantic-card${item.deprecated?' is-deprecated':''}`} data-ols="semantic-card" data-semantic-id={item.id}>
     <header><span className={`ols-kind-chip ols-kind-chip--${view.kind}`}>{semanticKindLabel(view.kind)}</span><div className="ols-semantic-head-copy"><strong>{view.name}</strong><code>{view.key}</code></div><span className={`ols-badge ols-badge--${published?'published':'draft'}`}>{item.deprecated?'已停用':published?`已发布 ${view.version}`:`草稿 ${view.version}`}</span></header>
     {view.definition?<p>{view.definition}</p>:<p className="ols-empty-inline">尚未填写业务定义。</p>}
     {view.synonyms.length>0&&<div className="ols-rule-kv"><span>同义词</span><div className="ols-tag-list">{view.synonyms.map(value=><span key={value} className="ols-tag ols-tag--sm">{value}</span>)}</div></div>}
     {view.linkedProperties.length>0&&<div className="ols-rule-kv"><span>关联属性</span><div className="ols-tag-list">{view.linkedProperties.map(value=><span key={value} className="ols-tag ols-tag--sm">{propertyName(model,view.ownerObjectId,value)}</span>)}</div></div>}
     <footer><span>{owner?`归属 ${owner.name}`:view.ownerObjectId?`归属 ${view.ownerObjectId}`:'未绑定对象'}{published?` · ${item.versions.length} 个已发布版本`:''}</span><button type="button" className="ols-icon-btn ols-icon-btn--danger" aria-label={`删除语义口径 ${view.name}`} data-ols="delete-semantic" disabled={!writable||busy||published} title={published?'已发布或存在历史版本的语义口径不可删除，需保留版本记录。':undefined} onClick={()=>onDelete(item.id)}>删除</button></footer>
    </article>;
   })}</div>}
 </div>;
}

export function BindingsPanel({model,objects,bindings,writable,busy,onAdd,onDelete}:{
 model:OntologyModel;objects:OntologyObject[];bindings:BindingRecord[];writable:boolean;busy:boolean;onAdd:()=>void;onDelete:(id:string)=>void;
}){
 return <div className="ols-panel ols-collections" role="tabpanel" data-ols-panel="bindings">
  <div className="ols-section-head">
   <div><p className="ols-eyebrow">DATA SOURCE BINDINGS</p><h2>数据源绑定</h2><p>把对象属性映射到来源系统的实体字段，并声明主键与修订；绑定是数据接入、身份识别和取值校验的来源依据。</p></div>
   <button type="button" className="ols-btn ols-btn--primary" data-ols="add-binding" disabled={!writable||busy||objects.length===0} onClick={onAdd}>＋ 添加数据源绑定</button>
  </div>
  {bindings.length===0?<div className="ols-collection-empty ols-collection-empty--lg"><strong>还没有数据源绑定</strong><span>选择一个对象类型，把它的属性映射到 MES、ERP 或文件等数据源字段。</span></div>
   :<div className="ols-binding-list">{bindings.map(binding=>{
    const id=String(binding.id);const name=bindingName(binding);const owner=objects.find(object=>object.id===String(binding.objectId));
    const mappings=Array.isArray(binding.mappings)?binding.mappings.map(recordValue):[];
    const total=owner?.properties.length??0;const coverage=total?Math.min(100,Math.round(mappings.length/total*100)):0;
    const sourceName=inputValue(binding.sourceName)||inputValue(binding.sourceId)||'未声明来源';
    const sourceType=inputValue(binding.sourceType)||'数据源';
    const entity=inputValue(binding.sourceEntity)||'—';
    return <article key={id} className="ols-binding-card" data-ols="binding-card" data-binding-id={id}>
     <header>
      <div className="ols-binding-title"><span className="ols-binding-icon" aria-hidden="true">⇥</span><div><strong>{name}</strong><code>{inputValue(binding.apiName)||inputValue(binding.key)||id}</code></div></div>
      <div className="ols-binding-source"><span className="ols-kind-chip ols-kind-chip--binding">{sourceType}</span><strong>{sourceName}</strong><code>{entity}{inputValue(binding.sourceKey)?` · 主键 ${inputValue(binding.sourceKey)}`:''}</code><small>修订 {inputValue(binding.revision)||'draft'}</small></div>
      <div className="ols-binding-coverage" aria-label={`属性映射覆盖率 ${coverage}%`}><span>映射覆盖</span><strong>{mappings.length}/{total} <small>{coverage}%</small></strong><div className="ols-progress"><i style={{width:`${coverage}%`}}/></div></div>
     </header>
     {inputValue(binding.description)&&<p className="ols-binding-desc">{inputValue(binding.description)}</p>}
     <div className="ols-binding-target"><span>目标对象</span><strong>{owner?.name??String(binding.objectId)}</strong><code>{String(binding.objectId)}</code></div>
     {mappings.length>0?<div className="ols-table-wrap"><table className="ols-table ols-table--compact"><thead><tr><th>对象属性</th><th>来源字段</th><th>转换</th></tr></thead><tbody>{mappings.map((mapping,index)=><tr key={`${String(mapping.propertyId)}-${index}`}><td><strong>{propertyName(model,String(binding.objectId),String(mapping.propertyId))}</strong><code>{String(mapping.propertyId)}</code></td><td><code>{inputValue(mapping.sourceField)||'—'}</code></td><td>{inputValue(mapping.transform)||'direct'}</td></tr>)}</tbody></table></div>:<p className="ols-empty-inline">该绑定尚未配置属性映射。</p>}
     <footer><small>绑定只声明映射关系；实际同步与转换由数据中心运行记录驱动。</small><button type="button" className="ols-icon-btn ols-icon-btn--danger" aria-label={`删除数据源绑定 ${name}`} data-ols="delete-binding" disabled={!writable||busy} onClick={()=>onDelete(id)}>删除</button></footer>
    </article>;
   })}</div>}
 </div>;
}

function PropertyChecks({label,properties,selected,onToggle,writable}:{label:string;properties:OntologyObject['properties'];selected:string[];onToggle:(id:string)=>void;writable:boolean}){
 if(properties.length===0)return <p className="ols-empty-inline">该对象还没有属性，请先在“对象类型”页签添加属性。</p>;
 return <div className="ols-check-grid" role="group" aria-label={label}>{properties.map(property=><label key={property.id} className="ols-check-card"><input type="checkbox" aria-label={`${label} ${property.name}`} checked={selected.includes(property.id)} disabled={!writable} onChange={()=>onToggle(property.id)}/><span><strong>{property.name}</strong><small>{property.key} · {property.type}</small></span></label>)}</div>;
}

export function RuleForm({model,objects,onSubmit,onCancel}:{
 model:OntologyModel;objects:OntologyObject[];onSubmit:(input:RuleInput)=>string|undefined;onCancel:()=>void;
}){
 const [kind,setKind]=useState<RuleKind>('business');const [objectId,setObjectId]=useState(objects[0]?.id??'');
 const [name,setName]=useState('');const [apiName,setApiName]=useState('');const [description,setDescription]=useState('');
 const [expression,setExpression]=useState('');const [priority,setPriority]=useState('50');const [exceptionHandling,setExceptionHandling]=useState('');
 const [propertyIds,setPropertyIds]=useState<string[]>([]);const [keys,setKeys]=useState<string[]>([]);const [propertyId,setPropertyId]=useState(objects[0]?.properties[0]?.id??'');
 const [matchPolicy,setMatchPolicy]=useState('exact');const [authoritativeSourceId,setAuthoritativeSourceId]=useState('');const [fallback,setFallback]=useState('');
 const [error,setError]=useState('');
 const object=objects.find(item=>item.id===objectId)??objects[0];const sources=sourcesOfModel(model);
 const toggle=(list:string[],set:(value:string[])=>void,id:string)=>set(list.includes(id)?list.filter(item=>item!==id):[...list,id]);
 const changeKind=(next:RuleKind)=>{setKind(next);setError('');if(next==='value')setPropertyId(object?.properties[0]?.id??'');};
 const changeObject=(next:string)=>{setObjectId(next);const target=objects.find(item=>item.id===next);setPropertyIds([]);setKeys([]);setPropertyId(target?.properties[0]?.id??'');setAuthoritativeSourceId('');};
 return <form className="ols-dialog-form ols-rule-form" onSubmit={event=>{event.preventDefault();const message=onSubmit({kind,objectId:object?.id??'',name,apiName,description,expression,propertyIds,keys,propertyId,authoritativeSourceId,fallback,priority:Number(priority),exceptionHandling,matchPolicy});if(message)setError(message);}}>
  <div className="ols-form-grid">
   <label>规则分组<select aria-label="规则分组" value={kind} onChange={event=>changeKind(event.target.value as RuleKind)}>{RULE_KINDS.map(value=><option key={value} value={value}>{RULE_META[value].label}</option>)}</select><small>{RULE_META[kind].description}</small></label>
   <label>归属对象<select aria-label="规则归属对象" value={object?.id??''} onChange={event=>changeObject(event.target.value)}>{objects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
   <label>规则名称<input aria-label="规则名称" autoFocus value={name} onChange={event=>{setName(event.target.value);setError('');}} placeholder={kind==='business'?'例如：故障停机必须创建维修工单':kind==='identity'?'例如：设备身份识别':'例如：设备累计运行时长取值'}/></label>
   <label>规则标识（可选）<input aria-label="规则标识（可选）" value={apiName} onChange={event=>{setApiName(event.target.value);setError('');}} placeholder="留空自动生成英文 key"/></label>
  </div>
  <label>说明<textarea aria-label="规则说明" rows={2} value={description} onChange={event=>setDescription(event.target.value)} placeholder="这条规则解决什么业务问题？"/></label>
  {kind==='business'&&<>
   <label>表达式或规则正文<textarea aria-label="业务规则表达式" rows={3} value={expression} onChange={event=>{setExpression(event.target.value);setError('');}} placeholder="例如：WHEN 设备.状态 = '故障' AND 设备.故障停机时长 > 2h THEN 必须创建维修工单"/><small>当前为自由文本定义，内核只保存与展示，不在运行时求值。</small></label>
   <div><p className="ols-form-label">引用属性（可选）</p><PropertyChecks label="引用属性" properties={object?.properties??[]} selected={propertyIds} onToggle={id=>toggle(propertyIds,setPropertyIds,id)} writable/></div>
   <div className="ols-form-grid"><label>优先级<input aria-label="规则优先级" type="number" min="0" max="1000" value={priority} onChange={event=>setPriority(event.target.value)}/></label><label>异常处理<textarea aria-label="异常处理" rows={2} value={exceptionHandling} onChange={event=>setExceptionHandling(event.target.value)} placeholder="违反规则时如何处置？"/></label></div>
  </>}
  {kind==='identity'&&<>
   <div><p className="ols-form-label">关键属性（至少一个）</p><PropertyChecks label="关键属性" properties={object?.properties??[]} selected={keys} onToggle={id=>toggle(keys,setKeys,id)} writable/></div>
   <div className="ols-form-grid"><label>匹配策略<select aria-label="匹配策略" value={matchPolicy} onChange={event=>setMatchPolicy(event.target.value)}><option value="exact">精确匹配（exact）</option><option value="normalized">归一化后匹配（normalized）</option></select></label><div className="ols-form-note"><strong>精确元组运行时 v1</strong><small>创建时自动附带，供对象状态与数据映射识别同一实体。</small></div></div>
  </>}
  {kind==='value'&&<>
   <div className="ols-form-grid"><label>取值属性<select aria-label="取值属性" value={propertyId} onChange={event=>{setPropertyId(event.target.value);setError('');}}>{object?.properties.length?object.properties.map(property=><option key={property.id} value={property.id}>{property.name}（{property.key}）</option>):<option value="">该对象暂无属性</option>}</select></label>{sources.length>0?<label>权威来源<select aria-label="权威来源" value={authoritativeSourceId} onChange={event=>setAuthoritativeSourceId(event.target.value)}><option value="">不指定</option>{sources.map(source=><option key={source.id} value={source.id}>{source.name??source.id}（{source.id}）</option>)}</select></label>:<label>权威来源标识（可选）<input aria-label="权威来源" value={authoritativeSourceId} onChange={event=>setAuthoritativeSourceId(event.target.value)} placeholder="例如：mes-equipment"/></label>}</div>
   <label>回退语义<textarea aria-label="回退取值" rows={2} value={fallback} onChange={event=>setFallback(event.target.value)} placeholder="权威来源缺失或冲突时采用什么回退策略？"/></label>
   <p className="ols-hint">数据映射会编译取值规则：属性必须映射；配置权威来源时，映射来源须与权威来源一致。</p>
  </>}
  {error&&<div className="ols-alert ols-alert--error" role="alert" data-ols="rule-form-error">{error}</div>}
  <footer><button type="button" className="ols-btn" disabled={false} onClick={onCancel}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-rule-submit">添加规则</button></footer>
 </form>;
}

export function FunctionForm({objects,onSubmit,onCancel}:{objects:OntologyObject[];onSubmit:(input:FunctionInput)=>string|undefined;onCancel:()=>void}){
 const [objectId,setObjectId]=useState(objects[0]?.id??'');const [name,setName]=useState('');const [apiName,setApiName]=useState('');const [description,setDescription]=useState('');const [returns,setReturns]=useState('number');const [expression,setExpression]=useState('');const [error,setError]=useState('');
 return <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();const message=onSubmit({objectId,name,apiName,description,returns,expression});if(message)setError(message);}}>
  <div className="ols-form-grid"><label>归属对象<select aria-label="函数归属对象" value={objectId} onChange={event=>setObjectId(event.target.value)}>{objects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>返回类型<input aria-label="函数返回类型" value={returns} onChange={event=>setReturns(event.target.value)} placeholder="number / string / boolean"/></label></div>
  <div className="ols-form-grid"><label>函数名称<input aria-label="函数名称" autoFocus value={name} onChange={event=>{setName(event.target.value);setError('');}} placeholder="例如：计算连续运行时长"/></label><label>函数标识（可选）<input aria-label="函数标识（可选）" value={apiName} onChange={event=>{setApiName(event.target.value);setError('');}} placeholder="留空自动生成英文 key"/></label></div>
  <label>说明<textarea aria-label="函数说明" rows={2} value={description} onChange={event=>setDescription(event.target.value)} placeholder="函数的业务含义与使用场景。"/></label>
  <label>函数定义或表达式<textarea aria-label="函数表达式" rows={3} value={expression} onChange={event=>setExpression(event.target.value)} placeholder="例如：sum(运行记录.时长 WHERE 状态 = '运行')"/><small>函数定义会随草稿保存和发布，但当前不执行函数体。</small></label>
  {error&&<div className="ols-alert ols-alert--error" role="alert">{error}</div>}
  <footer><button type="button" className="ols-btn" onClick={onCancel}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-function-submit">添加函数</button></footer>
 </form>;
}

export function SemanticForm({objects,onSubmit,onCancel}:{objects:OntologyObject[];onSubmit:(input:SemanticInput)=>string|undefined;onCancel:()=>void}){
 const [name,setName]=useState('');const [apiName,setApiName]=useState('');const [kind,setKind]=useState('metric');const [definition,setDefinition]=useState('');const [synonyms,setSynonyms]=useState('');const [ownerObjectId,setOwnerObjectId]=useState(objects[0]?.id??'');const [linkedProperties,setLinkedProperties]=useState<string[]>([]);const [error,setError]=useState('');
 const owner=objects.find(item=>item.id===ownerObjectId);
 const changeOwner=(next:string)=>{setOwnerObjectId(next);setLinkedProperties([]);};
 return <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();const message=onSubmit({name,apiName,kind,definition,synonyms:synonyms.split(/[,，\n]/).map(value=>value.trim()).filter(Boolean),linkedProperties,ownerObjectId});if(message)setError(message);}}>
  <div className="ols-form-grid"><label>语义口径名称<input aria-label="语义口径名称" autoFocus value={name} onChange={event=>{setName(event.target.value);setError('');}} placeholder="例如：设备可用率"/></label><label>类型<select aria-label="语义类型" value={kind} onChange={event=>setKind(event.target.value)}>{SEMANTIC_KINDS.map(value=><option key={value} value={value}>{semanticKindLabel(value)}（{value}）</option>)}</select></label></div>
  <div className="ols-form-grid"><label>语义标识（可选）<input aria-label="语义标识（可选）" value={apiName} onChange={event=>{setApiName(event.target.value);setError('');}} placeholder="留空自动生成英文 key"/></label><label>归属对象（可选）<select aria-label="语义归属对象" value={ownerObjectId} onChange={event=>changeOwner(event.target.value)}><option value="">不绑定对象</option>{objects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
  <label>业务定义<textarea aria-label="语义业务定义" rows={3} value={definition} onChange={event=>setDefinition(event.target.value)} placeholder="这个口径在业务上如何计算或解释？"/></label>
  <label>同义词<input aria-label="语义同义词" value={synonyms} onChange={event=>setSynonyms(event.target.value)} placeholder="多个同义词用逗号分隔，例如：OEE、设备综合效率"/></label>
  {owner&&owner.properties.length>0&&<div><p className="ols-form-label">关联属性（可选）</p><PropertyChecks label="关联属性" properties={owner.properties} selected={linkedProperties} onToggle={id=>setLinkedProperties(previous=>previous.includes(id)?previous.filter(item=>item!==id):[...previous,id])} writable/></div>}
  {error&&<div className="ols-alert ols-alert--error" role="alert">{error}</div>}
  <footer><button type="button" className="ols-btn" onClick={onCancel}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-semantic-submit">添加语义口径</button></footer>
 </form>;
}

export function BindingForm({model,objects,onSubmit,onCancel}:{model:OntologyModel;objects:OntologyObject[];onSubmit:(input:BindingInput)=>string|undefined;onCancel:()=>void}){
 const catalog=sourcesOfModel(model);const initialSource=catalog[0];const initialEntity=initialSource?.entities?.[0];
 const [objectId,setObjectId]=useState(objects[0]?.id??'');const [name,setName]=useState('');const [apiName,setApiName]=useState('');const [description,setDescription]=useState('');
 const [sourceId,setSourceId]=useState(initialSource?.id??'');const [sourceName,setSourceName]=useState('');const [sourceType,setSourceType]=useState('MES');const [sourceEntity,setSourceEntity]=useState(initialEntity?.id??'');const [sourceKey,setSourceKey]=useState('');const [revision,setRevision]=useState('draft');
 const initialObject=objects[0];const initialSelected=()=>Object.fromEntries((initialObject?.properties??[]).map(property=>[property.id,true]));const initialFields=()=>Object.fromEntries((initialObject?.properties??[]).map(property=>[property.id,property.key||property.id]));
 const [selected,setSelected]=useState<Record<string,boolean>>(initialSelected);const [fields,setFields]=useState<Record<string,string>>(initialFields);const [error,setError]=useState('');
 const object=objects.find(item=>item.id===objectId)??objects[0];const source=catalog.find(item=>item.id===sourceId)??catalog[0];const entities=source?.entities??[];const entity=entities.find(item=>item.id===sourceEntity)??entities[0];
 const changeObject=(next:string)=>{setObjectId(next);const target=objects.find(item=>item.id===next);setSelected(Object.fromEntries((target?.properties??[]).map(property=>[property.id,true])));setFields(Object.fromEntries((target?.properties??[]).map(property=>[property.id,property.key||property.id])));};
 const changeSource=(next:string)=>{setSourceId(next);const target=catalog.find(item=>item.id===next);setSourceEntity(target?.entities?.[0]?.id??'');setFields({});};
 const changeEntity=(next:string)=>{setSourceEntity(next);setFields({});};
 const defaultField=(property:{id:string;key?:string})=>{if(!catalog.length)return property.key||property.id;const list=entity?.fields??[];return list.includes(property.key||'')?property.key!:list.includes(property.id)?property.id:list[0]??'';};
 const properties=object?.properties??[];
 return <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();const mappings=properties.filter(property=>selected[property.id]!==false).map(property=>({propertyId:property.id,sourceField:fields[property.id]??defaultField(property),transform:'direct'}));const message=onSubmit({name,apiName,description,objectId:object?.id??'',sourceId,sourceName,sourceType,sourceEntity:entity?.id??sourceEntity,sourceKey,revision,mappings});if(message)setError(message);}}>
  <div className="ols-form-grid"><label>绑定名称<input aria-label="绑定名称" autoFocus value={name} onChange={event=>{setName(event.target.value);setError('');}} placeholder="例如：MES 设备台账绑定"/></label><label>目标对象<select aria-label="绑定目标对象" value={object?.id??''} onChange={event=>changeObject(event.target.value)}>{objects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
  <div className="ols-form-grid"><label>绑定标识（可选）<input aria-label="绑定标识（可选）" value={apiName} onChange={event=>{setApiName(event.target.value);setError('');}} placeholder="留空自动生成英文 key"/></label><label>说明<input aria-label="绑定说明" value={description} onChange={event=>setDescription(event.target.value)} placeholder="来源系统与同步范围"/></label></div>
  {catalog.length>0?<div className="ols-form-grid"><label>目录来源<select aria-label="目录来源" value={source?.id??''} onChange={event=>changeSource(event.target.value)}>{catalog.map(item=><option key={item.id} value={item.id}>{item.name??item.id}（{item.id}）</option>)}</select></label><label>来源实体<select aria-label="来源实体" value={entity?.id??''} onChange={event=>changeEntity(event.target.value)}>{entities.map(item=><option key={item.id} value={item.id}>{item.id}</option>)}</select></label><label>源主键（可选）<select aria-label="源主键" value={sourceKey} onChange={event=>setSourceKey(event.target.value)}><option value="">不指定</option>{(entity?.fields??[]).map(field=><option key={field} value={field}>{field}</option>)}</select></label><label>修订<input aria-label="来源修订" value={revision} onChange={event=>setRevision(event.target.value)}/></label></div>
   :<div className="ols-form-grid"><label>来源名称<input aria-label="来源名称" value={sourceName} onChange={event=>{setSourceName(event.target.value);setError('');}} placeholder="例如：MES 设备台账"/></label><label>来源类型<select aria-label="来源类型" value={sourceType} onChange={event=>setSourceType(event.target.value)}>{['MES','ERP','CRM','WMS','PostgreSQL','Excel','CSV','API'].map(value=><option key={value} value={value}>{value}</option>)}</select></label><label>来源实体或表<input aria-label="来源实体或表" value={sourceEntity} onChange={event=>{setSourceEntity(event.target.value);setError('');}} placeholder="例如：equipment_master"/></label><label>源主键（可选）<input aria-label="源主键" value={sourceKey} onChange={event=>setSourceKey(event.target.value)} placeholder="例如：equipment_id"/></label><label>来源修订<input aria-label="来源修订" value={revision} onChange={event=>setRevision(event.target.value)}/></label></div>}
  <div><p className="ols-form-label">属性映射 <small>勾选要绑定的对象属性，并选择或填写来源字段。</small></p>
   {properties.length===0?<p className="ols-empty-inline">该对象还没有属性。</p>:<div className="ols-mapping-editor">{properties.map(property=>{const checked=selected[property.id]!==false;const value=fields[property.id]??defaultField(property);return <div key={property.id} className="ols-mapping-row"><label className="ols-checkbox"><input type="checkbox" aria-label={`映射属性 ${property.name}`} checked={checked} onChange={event=>setSelected(previous=>({...previous,[property.id]:event.target.checked}))}/><span><strong>{property.name}</strong><small>{property.key}</small></span></label><span aria-hidden="true">→</span>{catalog.length>0?<select aria-label={`源字段 ${property.name}`} value={value} disabled={!checked} onChange={event=>setFields(previous=>({...previous,[property.id]:event.target.value}))}>{(entity?.fields??[]).map(field=><option key={field} value={field}>{field}</option>)}</select>:<input aria-label={`源字段 ${property.name}`} value={value} disabled={!checked} onChange={event=>setFields(previous=>({...previous,[property.id]:event.target.value}))}/>}</div>;})}</div>}
  </div>
  {error&&<div className="ols-alert ols-alert--error" role="alert">{error}</div>}
  <footer><button type="button" className="ols-btn" onClick={onCancel}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-binding-submit">添加数据源绑定</button></footer>
 </form>;
}
