import {validChartObjectId} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';

const isRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const records=value=>Array.isArray(value)?value.filter(isRecord):[];
const text=value=>typeof value==='string'?value:'';
const label=(value,fallback='未命名定义')=>text(value?.name)||text(value?.key)||text(value?.id)||fallback;
const typeVersionPattern=/^[A-Za-z0-9_.-]{1,128}$/;
const digestPattern=/^[a-f0-9]{64}$/;
const propertyKinds=new Set(['string','number','boolean','date','enum','reference']);
const safeKey=value=>typeof value==='string'&&value.length>0&&value.length<=200&&!/[\u0000-\u001f\u007f]/.test(value);
const isoTime=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const definitionNames={
 actions:'动作',
 flows:'编排',
 bindings:'数据源绑定',
 rules:'规则',
 identityRules:'身份规则',
 valueRules:'取值规则',
};

function semanticReference(model,id,version){
 if(!text(id)||!text(version))return null;
 const item=records(model.semantics?.items).find(value=>value.id===id);
 const fixed=version==='__draft__'?undefined:records(item?.versions).find(value=>value.version===version);
 const definition=version==='__draft__'?item?.draft:fixed?.snapshot;
 const name=isRecord(definition)&&text(definition.name)?definition.name:id;
 return {id,version,name,label:version==='__draft__'?`${name} · 草稿（随本体发布）`:`${name} · 固定 ${/^v/i.test(version)?version:`v${version}`}`};
}

function parentPath(objects,object){
 const path=[],seen=new Set();
 let current=object;
 while(current&&!seen.has(current.id)){
  seen.add(current.id);
  path.unshift(label(current));
  current=objects.find(item=>item.id===current.parentId);
 }
 return path;
}

/**
 * Build the drawer's read-only view from one authorized ontology snapshot.
 * Missing or structurally unusable snapshots return null; the caller shows a
 * non-navigating unavailable state instead of synthesizing details.
 */
export function chartObjectDetail(snapshot,objectId){
 if(!validChartObjectId(objectId)||!isRecord(snapshot)||snapshot.source!=='database'||!isRecord(snapshot.model)||!isRecord(snapshot.model.working))return null;
 const working=snapshot.model.working,objects=records(working.objects),object=objects.find(item=>item.id===objectId);
 if(!object)return null;
 const objectName=id=>{
  const value=objects.find(item=>item.id===id);
  return value?label(value):text(id)||'已移除对象';
 };
 const relationRows=records(working.relations).filter(relation=>relation.from===objectId||relation.to===objectId).map(relation=>({
  id:text(relation.id)||`${text(relation.from)}-${text(relation.to)}-${text(relation.name)}`,
  name:label(relation,'未命名关系'),
  direction:relation.from===objectId&&relation.to===objectId?'self':relation.from===objectId?'outgoing':'incoming',
  otherId:text(relation.from===objectId?relation.to:relation.from),
  otherName:objectName(relation.from===objectId?relation.to:relation.from),
  cardinality:text(relation.cardinality),
  description:text(relation.description),
 }));
 const properties=records(object.properties).map(property=>({
  id:text(property.id)||text(property.key),
  name:label(property,'未命名属性'),
  key:text(property.key),
  type:text(property.type),
  origin:text(property.origin),
  required:property.required===true,
  description:text(property.description),
  example:text(property.example),
  semantics:[
   semanticReference(snapshot.model,property.semanticId,property.semanticIdVersion),
   semanticReference(snapshot.model,property.unitSemanticId,property.unitSemanticIdVersion),
   semanticReference(snapshot.model,property.enumSemanticId,property.enumSemanticIdVersion),
  ].filter(Boolean),
 }));
 const sources=records(snapshot.model.sources);
 const groups=Object.entries(definitionNames).map(([collection,title])=>({
  collection,
  title,
  items:records(working[collection]).filter(value=>value.objectId===objectId).map(value=>{
   const source=collection==='bindings'?sources.find(item=>item.id===value.sourceId):undefined;
   const detail=collection==='bindings'
    ?[text(value.sourceEntity),source?text(source.name):text(value.sourceId)].filter(Boolean).join(' · ')
    :text(value.description)||text(value.goal)||text(value.condition)||text(value.expression)||text(value.matchPolicy)||text(value.cardinality);
   return {id:text(value.id),name:label(value),key:text(value.key),detail};
  }),
 }));
 const lifecycle=Array.isArray(object.lifecycle)?object.lifecycle.filter(value=>typeof value==='string'&&value):[];
 const semanticRefs=records(object.semanticRefs).map(value=>semanticReference(snapshot.model,value.semanticId,value.version)).filter(Boolean);
 return {
  id:objectId,
  name:label(object,'未命名对象'),
  key:text(object.key),
  identifier:text(object.identifier),
  description:text(object.description),
  example:text(object.example),
  lifecycle,
  parentPath:parentPath(objects,object),
  revision:Number.isSafeInteger(snapshot.revision)?snapshot.revision:0,
  readAt:text(snapshot.updatedAt),
  properties,
  relations:relationRows,
  semanticRefs,
  definitionGroups:groups,
  counts:{
   properties:properties.length,
   relations:relationRows.length,
   actions:groups.find(group=>group.collection==='actions')?.items.length||0,
   flows:groups.find(group=>group.collection==='flows')?.items.length||0,
   bindings:groups.find(group=>group.collection==='bindings')?.items.length||0,
  },
 };
}

/**
 * The active published model reference the kernel snapshot was built from. The drawer needs it to
 * address the data center semantic object contract; a snapshot without it cannot read instances.
 */
export function chartObjectModelRef(snapshot){
 if(!isRecord(snapshot)||!isRecord(snapshot.modelRef))return null;
 const modelId=text(snapshot.modelRef.modelId),version=text(snapshot.modelRef.version);
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(modelId)||!/^[A-Za-z0-9_.-]{1,128}$/.test(version))return null;
 return {modelId,version,digest:text(snapshot.modelRef.digest)};
}

/**
 * Summarize one `GET /api/data/semantic/objects` page for the drawer. Only the page the data
 * center actually returned is described: total comes from its pagination, never from a guess.
 * File/sheet/row evidence is not part of the semantic object contract, so it is explicitly
 * reported as unavailable instead of being synthesized from legacy preview data.
 */
export function chartObjectInstanceSummary(page){
 const unavailable={available:false,hasRows:false,total:0,rows:0,page:1,pageSize:1,totalPages:0,model:null,dataRevision:'',modeLabel:'数据中心语义对象契约',fileEvidence:'unavailable',fileEvidenceNote:'数据中心语义对象契约不提供文件行证据'};
 if(!isRecord(page)||!Array.isArray(page.items))return unavailable;
 const pagination=isRecord(page.pagination)?page.pagination:{};
 const count=value=>Number.isSafeInteger(value)&&value>=0;
 const total=count(pagination.total)?pagination.total:0,pageSize=count(pagination.pageSize)&&pagination.pageSize>0?pagination.pageSize:1;
 const rows=records(page.items).length;
 const model=isRecord(page.model)&&text(page.model.modelId)&&text(page.model.version)?{modelId:text(page.model.modelId),version:text(page.model.version),digest:text(page.model.digest)}:null;
 return {
  available:true,hasRows:rows>0,total,rows,
  page:count(pagination.page)&&pagination.page>0?pagination.page:1,
  pageSize,totalPages:count(pagination.totalPages)?pagination.totalPages:Math.max(1,Math.ceil(total/pageSize)),
  model,dataRevision:text(page.dataRevision),modeLabel:'数据中心语义对象契约',fileEvidence:'unavailable',fileEvidenceNote:'数据中心语义对象契约不提供文件行证据',
 };
}

/** Stable Chinese messages for the semantic object contract failures; backend text never leaks. */
export function chartObjectInstanceError(error){
  const code=isRecord(error)?text(error.code):'',status=isRecord(error)?Number(error.status):undefined;
  if(code==='SEMANTIC_UNCONFIGURED')return '数据中心语义对象服务尚未配置，无法读取该对象的实例摘要。';
  if(code==='PERSONAL_ACCOUNT_UNAUTHORIZED'||code==='PERSONAL_ACCOUNT_FORBIDDEN'||code==='OBJECT_DATA_BUSINESS_READ_REJECTED'||code==='FORBIDDEN'||status===401||status===403)return '当前账号没有读取该对象实例的权限。';
  if(code==='MODEL_NOT_FOUND'||code==='MODEL_NOT_ACTIVE'||code==='MODEL_READ_DENIED'||code==='SEMANTIC_REVISION_CHANGED')return '当前已发布本体版本已变化，请重新打开抽屉后读取。';
  if(code==='SEMANTIC_UNAVAILABLE'||code==='SEMANTIC_API_UNAVAILABLE'||code==='OBJECT_DATA_UNAVAILABLE'||status===503)return '数据中心语义对象服务暂不可用，请稍后重试。';
  return '数据实例读取失败，请稍后重试。';
}

/**
 * Map one kernel active ModelRecord (ADR 0024: one published object type version) onto the
 * type header the entity drawer shows. Only a published record whose definition declares the
 * requested type is accepted; every other shape returns null so the drawer never guesses an
 * identity, name or property list.
 */
export function chartObjectTypeDetail(record,expectedTypeId){
 if(!isRecord(record)||record.status!=='published'||!Number.isSafeInteger(record.revision)||record.revision<1||!digestPattern.test(text(record.digest)))return null;
 const definition=record.definition;
 if(!isRecord(definition)||!validChartObjectId(definition.modelId)||!typeVersionPattern.test(text(definition.version))||!Array.isArray(definition.objectTypes))return null;
 if(expectedTypeId!==undefined&&(!validChartObjectId(expectedTypeId)||definition.modelId!==expectedTypeId))return null;
 const type=records(definition.objectTypes).find(item=>validChartObjectId(item.id)&&item.id===definition.modelId);
 if(!type)return null;
 const properties=records(type.properties).filter(property=>safeKey(property.id)).map(property=>{
  const kind=text(property.type);
  return {id:property.id,name:label(property,'未命名属性'),key:text(property.key),type:propertyKinds.has(kind)?kind:'',required:property.required===true};
 });
 return {typeId:type.id,name:label(type,type.id),version:definition.version,revision:record.revision,digest:record.digest,properties,propertyCount:properties.length};
}

/**
 * One `GET /api/data/semantic/objects/<id>` entity. Values are restricted to the primitive
 * kinds the semantic contract renders, and source evidence is copied field by field so the
 * drawer can state asset/row/mapping provenance without trusting arbitrary nested payloads.
 */
export function chartObjectInstanceRecord(value,expectedTypeId,expectedObjectId){
 if(!isRecord(value)||typeof value.objectId!=='string'||!validChartObjectId(value.objectId)||typeof value.typeId!=='string'||!value.typeId.length||value.typeId.length>160||!Number.isSafeInteger(value.revision)||value.revision<0||!isRecord(value.values))return null;
 if(expectedTypeId!==undefined&&value.typeId!==expectedTypeId)return null;
 if(expectedObjectId!==undefined&&value.objectId!==expectedObjectId)return null;
 const values={};
 for(const [key,raw] of Object.entries(value.values).slice(0,500)){
  if(!safeKey(key))continue;
  if(typeof raw==='string')values[key]=raw.slice(0,4000);
  else if(typeof raw==='number'&&Number.isFinite(raw)||typeof raw==='boolean')values[key]=raw;
 }
 const source=isRecord(value.source)?{
  kind:text(value.source.kind).slice(0,40),
  assetId:text(value.source.assetId).slice(0,1500),
  datasetId:text(value.source.datasetId),
  row:Number.isSafeInteger(value.source.row)&&value.source.row>=1?value.source.row:null,
  mappingRunId:text(value.source.mappingRunId),
  batchId:text(value.source.batchId),
 }:null;
 const model=isRecord(value.model)&&text(value.model.modelId)&&text(value.model.version)?{modelId:text(value.model.modelId),version:text(value.model.version)}:null;
 return {objectId:value.objectId,typeId:value.typeId,revision:value.revision,values,source,model};
}

/**
 * Assemble the entity drawer's read-only detail from the already-validated type and entity
 * records. Unknown value keys stay visible rather than being silently dropped, and an absent
 * value is reported as missing instead of a fabricated zero or empty string.
 */
export function chartObjectEntityDetail(input,expectedTypeId,expectedObjectId){
 const type=isRecord(input)&&isRecord(input.type)?input.type:null,instance=isRecord(input)&&isRecord(input.object)?input.object:null;
 if(!isRecord(type)||typeof type.typeId!=='string'||typeof type.name!=='string'||typeof type.version!=='string'||!Number.isSafeInteger(type.revision)||typeof type.digest!=='string'||!Array.isArray(type.properties))return null;
 if(expectedTypeId!==undefined&&type.typeId!==expectedTypeId)return null;
 if(!isRecord(instance)||typeof instance.objectId!=='string'||instance.typeId!==type.typeId||!Number.isSafeInteger(instance.revision)||!isRecord(instance.values))return null;
 if(expectedObjectId!==undefined&&instance.objectId!==expectedObjectId)return null;
 const properties=[],seen=new Set();
 for(const property of type.properties){
  if(!isRecord(property)||!safeKey(property.id))continue;
  seen.add(property.id);
  properties.push({id:property.id,name:label(property,property.id),key:text(property.key),type:propertyKinds.has(text(property.type))?property.type:'',required:property.required===true,value:Object.hasOwn(instance.values,property.id)?instance.values[property.id]:undefined});
 }
 for(const key of Object.keys(instance.values)){
  if(seen.has(key)||!safeKey(key))continue;
  properties.push({id:key,name:key,key:'',type:'',required:false,value:instance.values[key]});
 }
 const source=isRecord(instance.source)?instance.source:null;
 return {
  variant:'object-instance',
  typeId:type.typeId,
  typeName:type.name,
  typeVersion:type.version,
  typeRevision:type.revision,
  typeDigest:type.digest,
  entityId:instance.objectId,
  entityRevision:instance.revision,
  entityModel:isRecord(instance.model)?instance.model:null,
  totalRows:isRecord(input)&&Number.isSafeInteger(input.totalRows)&&input.totalRows>=0?input.totalRows:null,
  properties,
  source,
  readAt:isRecord(input)&&isoTime(input.readAt)?input.readAt:'',
 };
}

/** Stable Chinese states for type-first entity detail failures; backend text never leaks. */
export function chartObjectEntityError(error){
 const code=isRecord(error)?text(error.code):'',status=isRecord(error)?Number(error.status):undefined;
 if(code==='CHART_TYPE_INVALID'||code==='CHART_TYPE_INSTANCES_INVALID'||code==='CHART_ENTITY_INVALID')return '对象类型或实体详情响应无效，无法显示可信数据。';
 if(code==='PERSONAL_ACCOUNT_UNAUTHORIZED'||code==='PERSONAL_ACCOUNT_FORBIDDEN'||code==='FORBIDDEN'||status===401||status===403)return '当前账号没有读取该对象类型或实体详情的权限。';
 if(status===409||code==='SEMANTIC_REVISION_CHANGED')return '对象类型版本或数据版本已变化，请重新打开抽屉后读取。';
 if(code==='CHART_TYPE_UNAVAILABLE'&&status===404)return '该对象类型没有可读取的已发布版本。';
 if(status===404||code==='CHART_ENTITY_UNAVAILABLE')return '该实体已不在当前可查看范围，可能已随数据版本移除。';
 if(status===503||status===502||code==='CHART_TYPE_INSTANCES_UNAVAILABLE'||code==='SEMANTIC_UNAVAILABLE'||code==='SEMANTIC_UNCONFIGURED'||code==='SEMANTIC_API_UNAVAILABLE')return '对象详情服务暂不可用，请稍后重试。';
 return '对象详情读取失败，请稍后重试。';
}
