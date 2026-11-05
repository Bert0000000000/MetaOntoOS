import {validChartObjectId} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';

const isRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const records=value=>Array.isArray(value)?value.filter(isRecord):[];
const text=value=>typeof value==='string'?value:'';
const label=(value,fallback='未命名定义')=>text(value?.name)||text(value?.key)||text(value?.id)||fallback;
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
 if(code==='MODEL_NOT_FOUND'||code==='MODEL_NOT_ACTIVE'||code==='MODEL_READ_DENIED'||code==='SEMANTIC_REVISION_CHANGED')return '当前已发布本体模型版本已变化，请重新打开抽屉后读取。';
 if(code==='SEMANTIC_UNAVAILABLE'||code==='SEMANTIC_API_UNAVAILABLE'||code==='OBJECT_DATA_UNAVAILABLE'||status===503)return '数据中心语义对象服务暂不可用，请稍后重试。';
 return '数据实例读取失败，请稍后重试。';
}
