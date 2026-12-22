import type {OntologyModel,OntologyObject,OntologySemanticItem} from '../../../contracts/ontology.ts';

/**
 * Pure adapters for the three ontology workbench tabs that were missing from the formal lifecycle
 * studio: rules & functions, semantic definitions and data-source bindings.
 *
 * Records are written in the kernel-native shapes (objectId / propertyIds / keys / propertyId /
 * authoritativeSourceId, semantics.items[].draft, bindings[].mappings[].propertyId). The Demo's
 * presentation fields (displayName, ownerObjectId, expression, …) are carried alongside them; they
 * never replace the native fields and are never sent through the retired prototype bridge.
 */
export type RuleKind='business'|'identity'|'value';
export type RuleRecord=Record<string,unknown>&{id:string;name?:string;objectId:string;key?:string};
export type FunctionRecord=Record<string,unknown>&{id:string;name?:string;objectId:string};
export type BindingRecord=Record<string,unknown>&{id:string;objectId:string};
export type SourceCatalogEntity={id:string;fields?:string[];records?:Record<string,unknown>[]};
export type SourceCatalogEntry={id:string;name?:string;status?:string;entities?:SourceCatalogEntity[]};

export const RULE_KINDS:readonly RuleKind[]=['business','identity','value'];
export const RULE_COLLECTION:Record<RuleKind,'rules'|'identityRules'|'valueRules'>={business:'rules',identity:'identityRules',value:'valueRules'};
export const RULE_META:Record<RuleKind,{label:string;short:string;description:string;icon:string}> = {
 business:{label:'业务规则',short:'业务',description:'用自然语言或受控表达式描述业务约束，供应用编排和人员理解。',icon:'§'},
 identity:{label:'身份识别规则',short:'身份',description:'声明对象身份的关键属性，供数据映射与对象状态运行时识别同一实体。',icon:'◇'},
 value:{label:'取值规则',short:'取值',description:'声明属性的权威来源与回退语义，供数据映射校验取值可信度。',icon:'≡'},
};
export const SEMANTIC_KINDS:readonly string[]=['metric','term','enum','concept','unit','time'];
export const SEMANTIC_KIND_LABELS:Record<string,string>={metric:'指标',term:'术语',enum:'枚举值',concept:'概念',unit:'单位',time:'时间'};

const objectValue=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const text=(value:unknown,fallback='')=>typeof value==='string'&&value.trim()?value.trim():fallback;
const uniqueKey=(base:string,taken:Iterable<string>)=>{const used=new Set(taken);if(!used.has(base))return base;for(let index=2;;index+=1){const candidate=`${base}_${index}`;if(!used.has(candidate))return candidate;}};
const asciiKey=(value:string,fallback:string)=>{const key=value.normalize('NFKD').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').replace(/_+/g,'_').slice(0,100).toLowerCase();return key||fallback;};
const newId=(prefix:string)=>`${prefix}-${crypto.randomUUID().slice(0,8)}`;

export function ruleCollection(kind:RuleKind){return RULE_COLLECTION[kind];}
export function rulesOfModel(model:OntologyModel,kind:RuleKind):RuleRecord[]{
 const value=model.working[ruleCollection(kind)];
 return Array.isArray(value)?value as RuleRecord[]:[];
}
export function allRulesOfModel(model:OntologyModel):Array<{kind:RuleKind;rule:RuleRecord}>{
 return RULE_KINDS.flatMap(kind=>rulesOfModel(model,kind).map(rule=>({kind,rule})));
}
export function functionsOfModel(model:OntologyModel):FunctionRecord[]{
 return Array.isArray(model.working.functions)?model.working.functions as FunctionRecord[]:[];
}
export function semanticsOfModel(model:OntologyModel):OntologySemanticItem[]{
 const items=objectValue(model.semantics).items;
 return Array.isArray(items)?items.filter((item):item is OntologySemanticItem=>!!item&&typeof item==='object'&&!Array.isArray(item)):[];
}
export function bindingsOfModel(model:OntologyModel):BindingRecord[]{
 return Array.isArray(model.working.bindings)?model.working.bindings as BindingRecord[]:[];
}
export function sourcesOfModel(model:OntologyModel):SourceCatalogEntry[]{
 const sources=model.sources;
 return Array.isArray(sources)?sources.filter((source):source is SourceCatalogEntry=>!!source&&typeof source==='object'&&!Array.isArray(source)&&typeof (source as {id?:unknown}).id==='string'):[];
}
export function ruleName(rule:Record<string,unknown>){return text(rule.displayName)||text(rule.name)||text(rule.apiName)||text(rule.id,'未命名规则');}
export function functionName(fn:Record<string,unknown>){return text(fn.displayName)||text(fn.name)||text(fn.apiName)||text(fn.id,'未命名函数');}
export function bindingName(binding:Record<string,unknown>){return text(binding.displayName)||text(binding.name)||text(binding.apiName)||text(binding.id,'未命名绑定');}
export function propertyName(model:OntologyModel,objectId:string,propertyId:string){
 const object=model.working.objects.find(item=>item.id===objectId);
 return object?.properties.find(item=>item.id===propertyId)?.name||propertyId;
}
export function semanticKindLabel(kind:unknown){return SEMANTIC_KIND_LABELS[String(kind??'')]??text(kind,'未分类');}
/** The visible semantic definition is the latest published version overlaid by the editable draft. */
export function semanticView(item:OntologySemanticItem){
 const versions=Array.isArray(item.versions)?item.versions:[];
 const latest=versions.length?objectValue(versions[versions.length-1].snapshot):{};
 const draft=objectValue(item.draft);
 const merged={...latest,...draft};
 return {
  id:item.id,
  name:text(merged.name)||text(merged.displayName)||text(merged.key)||item.id,
  key:text(merged.key)||text(merged.apiName)||item.id,
  kind:text(merged.kind,'concept'),
  definition:text(merged.definition)||text(merged.description),
  synonyms:Array.isArray(merged.synonyms)?merged.synonyms.filter((value):value is string=>typeof value==='string'):[],
  linkedProperties:Array.isArray(merged.linkedProperties)?merged.linkedProperties.filter((value):value is string=>typeof value==='string'):[],
  ownerObjectId:text(merged.ownerObjectId)||text(merged.objectId),
  version:text(merged.version,'0.1.0'),
  status:text(merged.status,versions.length?'published':'draft'),
  latest,
  draft,
 };
}

export type RuleInput={kind:RuleKind;objectId:string;name:string;apiName?:string;description?:string;expression?:string;propertyIds?:string[];keys?:string[];propertyId?:string;authoritativeSourceId?:string;fallback?:string;priority?:number;exceptionHandling?:string;matchPolicy?:string;semanticRefs?:Array<{semanticId:string;version:string}>};
export type BuildResult<T>= {ok:true;record:T}|{ok:false;error:string};

export function buildRule(model:OntologyModel,input:RuleInput):BuildResult<RuleRecord>{
 const kind=input.kind;
 if(!RULE_KINDS.includes(kind))return{ok:false,error:'请选择规则分组。'};
 const object=model.working.objects.find(item=>item.id===input.objectId);
 if(!object)return{ok:false,error:'请选择规则归属的对象类型。'};
 const name=input.name.trim();
 if(!name)return{ok:false,error:'请填写规则名称。'};
 if(name.length>120)return{ok:false,error:'规则名称最长 120 字。'};
 const existing=rulesOfModel(model,kind);
 const provided=input.apiName?.trim();
 const base=asciiKey(provided||name,`rule_${existing.length+1}`);
 const keys=existing.map(item=>text(item.key)||text(item.apiName));
 if(provided&&keys.includes(base))return{ok:false,error:'该规则标识已存在，请更换。'};
 const key=uniqueKey(base,keys);
 const propertyIds=new Set(object.properties.map(property=>property.id));
 const semanticRefs=Array.isArray(input.semanticRefs)?input.semanticRefs:[];
 const baseRecord:RuleRecord={id:newId(`rule-${kind}`),key,apiName:key,name,displayName:name,objectId:object.id,ownerObjectId:object.id,description:input.description?.trim()??'',semanticRefs};
 if(kind==='business'){
  const expression=input.expression?.trim()??'';
  if(!expression)return{ok:false,error:'请填写业务规则的表达式或说明。'};
  const refs=[...new Set(input.propertyIds??[])];
  if(refs.some(id=>!propertyIds.has(id)))return{ok:false,error:'业务规则引用了不属于该对象的属性。'};
  return{ok:true,record:{...baseRecord,kind,expression,propertyIds:refs,priority:Number.isFinite(input.priority)?Number(input.priority):50,exceptionHandling:input.exceptionHandling?.trim()??''}};
 }
 if(kind==='identity'){
  const identityKeys=[...new Set(input.keys??[])];
  if(identityKeys.length===0)return{ok:false,error:'身份识别规则至少选择一个关键属性。'};
  if(identityKeys.some(id=>!propertyIds.has(id)))return{ok:false,error:'关键属性必须属于规则绑定的对象类型。'};
  return{ok:true,record:{...baseRecord,kind,keys:identityKeys,matchPolicy:input.matchPolicy?.trim()||'exact',runtime:{kind:'exact-tuple',version:1}}};
 }
 const propertyId=input.propertyId?.trim()??'';
 if(!propertyId||!propertyIds.has(propertyId))return{ok:false,error:'取值规则必须选择一个属于该对象的属性。'};
 const authoritativeSourceId=input.authoritativeSourceId?.trim()??'';
 if(authoritativeSourceId){
  const catalog=sourcesOfModel(model);
  if(catalog.length&&!catalog.some(source=>source.id===authoritativeSourceId))return{ok:false,error:'权威来源必须是当前本体数据源目录中的来源。'};
 }
 return{ok:true,record:{...baseRecord,kind,propertyId,...(authoritativeSourceId?{authoritativeSourceId}:{}),fallback:input.fallback?.trim()??''}};
}

export type FunctionInput={objectId:string;name:string;apiName?:string;description?:string;expression?:string;returns?:string;status?:string};
export function buildFunction(model:OntologyModel,input:FunctionInput):BuildResult<FunctionRecord>{
 const object=model.working.objects.find(item=>item.id===input.objectId);
 if(!object)return{ok:false,error:'请选择函数归属的对象类型。'};
 const name=input.name.trim();if(!name)return{ok:false,error:'请填写函数名称。'};if(name.length>120)return{ok:false,error:'函数名称最长 120 字。'};
 const existing=functionsOfModel(model);const provided=input.apiName?.trim();const base=asciiKey(provided||name,`function_${existing.length+1}`);const keys=existing.map(item=>text(item.key)||text(item.apiName));
 if(provided&&keys.includes(base))return{ok:false,error:'该函数标识已存在，请更换。'};
 const key=uniqueKey(base,keys);
 const returns=input.returns?.trim()||'string';
 return{ok:true,record:{id:newId('fn'),key,apiName:key,name,displayName:name,objectId:object.id,ownerObjectId:object.id,description:input.description?.trim()??'',returns,returnType:returns,expression:input.expression?.trim()??'',status:input.status?.trim()||'defined',executable:false}};
}

export type SemanticInput={name:string;apiName?:string;kind:string;definition?:string;synonyms?:string[];linkedProperties?:string[];ownerObjectId?:string;version?:string};
export function buildSemanticItem(model:OntologyModel,input:SemanticInput):BuildResult<OntologySemanticItem>{
 const name=input.name.trim();if(!name)return{ok:false,error:'请填写语义口径名称。'};if(name.length>120)return{ok:false,error:'语义口径名称最长 120 字。'};
 const kind=input.kind.trim()||'concept';if(!SEMANTIC_KINDS.includes(kind))return{ok:false,error:'请选择受支持的语义口径类型。'};
 const existing=semanticsOfModel(model);const taken=existing.flatMap(item=>[text(item.id),text(semanticView(item).key)]);
 const provided=input.apiName?.trim();const base=asciiKey(provided||name,`semantic_${existing.length+1}`);
 if(provided&&taken.includes(base))return{ok:false,error:'该语义口径标识已存在，请更换。'};
 const key=uniqueKey(base,taken);
 const owner=model.working.objects.find(object=>object.id===input.ownerObjectId);
 const propertyIds=new Set(owner?.properties.map(property=>property.id)??[]);
 const linkedProperties=[...new Set(input.linkedProperties??[])];
 if(linkedProperties.some(id=>!propertyIds.has(id)))return{ok:false,error:'关联属性必须属于所选归属对象。'};
 const id=newId('semantic');
 const draft={id,key,apiName:key,name,displayName:name,kind,definition:input.definition?.trim()??'',synonyms:[...new Set((input.synonyms??[]).map(item=>item.trim()).filter(Boolean))],linkedProperties,ownerObjectId:owner?.id??'',status:'draft',version:input.version?.trim()||'0.1.0'};
 return{ok:true,record:{id,versions:[],draft}};
}

export type BindingInput={name:string;apiName?:string;description?:string;objectId:string;sourceId?:string;sourceName?:string;sourceType?:string;sourceEntity:string;sourceKey?:string;revision?:string;mappings:Array<{propertyId:string;sourceField:string;transform?:string}>};
export function buildBinding(model:OntologyModel,input:BindingInput):BuildResult<BindingRecord>{
 const object=model.working.objects.find(item=>item.id===input.objectId);
 if(!object)return{ok:false,error:'请选择绑定目标对象类型。'};
 const name=input.name.trim();if(!name)return{ok:false,error:'请填写绑定名称。'};if(name.length>120)return{ok:false,error:'绑定名称最长 120 字。'};
 const existing=bindingsOfModel(model);const provided=input.apiName?.trim();const base=asciiKey(provided||name,`binding_${existing.length+1}`);const keys=existing.map(item=>text(item.key)||text(item.apiName));
 if(provided&&keys.includes(base))return{ok:false,error:'该绑定标识已存在，请更换。'};
 const key=uniqueKey(base,keys);
 const mappings=input.mappings.filter(mapping=>mapping.propertyId&&mapping.sourceField);
 if(mappings.length===0)return{ok:false,error:'至少配置一条“对象属性 → 数据源字段”的映射。'};
 const propertyIds=new Set(object.properties.map(property=>property.id));
 if(mappings.some(mapping=>!propertyIds.has(mapping.propertyId)))return{ok:false,error:'绑定映射引用了不属于目标对象的属性。'};
 if(new Set(mappings.map(mapping=>mapping.propertyId)).size!==mappings.length)return{ok:false,error:'同一对象属性只能映射一次。'};
 const catalog=sourcesOfModel(model);
 let sourceId=input.sourceId?.trim()??'';let sourceName=input.sourceName?.trim()??'';let sourceEntity=input.sourceEntity.trim();let sourceKey=input.sourceKey?.trim()??'';let sourceType=input.sourceType?.trim()??'数据源';
 let normalized=mappings.map(mapping=>({propertyId:mapping.propertyId,sourceField:mapping.sourceField.trim(),...(mapping.transform&&mapping.transform!=='direct'?{transform:mapping.transform}:{})}));
 if(catalog.length){
  const source=catalog.find(entry=>entry.id===sourceId);
  if(!source)return{ok:false,error:'当前本体已有数据源目录，请选择目录中的来源。'};
  const entity=source.entities?.find(entry=>entry.id===sourceEntity);
  if(!entity)return{ok:false,error:'所选来源中不存在该实体。'};
  const fields=new Set(entity.fields??[]);
  if(sourceKey&&!fields.has(sourceKey))return{ok:false,error:'源主键必须属于所选实体的字段。'};
  if(normalized.some(mapping=>!fields.has(mapping.sourceField)))return{ok:false,error:'映射的源字段必须属于所选实体。'};
  sourceName=source.name??source.id;sourceType='目录数据源';
 }else{
  if(!sourceName)return{ok:false,error:'请填写来源名称。'};
  if(!sourceEntity)return{ok:false,error:'请填写来源实体或表名。'};
 }
 const sourceIdFinal=sourceId||`source-${asciiKey(sourceName,'data')}`;
 return{ok:true,record:{id:newId('binding'),key,apiName:key,name,displayName:name,description:input.description?.trim()??'',objectId:object.id,objectTypeId:object.id,sourceId:sourceIdFinal,sourceName,sourceType,sourceEntity,sourceKey,revision:input.revision?.trim()||'draft',mappings:normalized}};
}
