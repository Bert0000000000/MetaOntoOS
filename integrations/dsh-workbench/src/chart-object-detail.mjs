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

/** Prefer the chart's working draft, then its formal release, then stored file data. */
export function chartObjectPreviewModes(snapshot,objectId){
 if(!validChartObjectId(objectId)||!isRecord(snapshot)||!isRecord(snapshot.model)||!isRecord(snapshot.model.working))return ['local'];
 const sources=records(snapshot.model.sources),bindings=records(snapshot.model.working.bindings).filter(binding=>binding.objectId===objectId);
 const fileBound=bindings.some(binding=>sources.find(source=>source.id===binding.sourceId)?.mode==='file'||binding.assetRef?.provider==='local-file');
 const modes=[];
 if(fileBound)modes.push('local');
 else if(bindings.length)modes.push('draft');
 if(records(snapshot.model.releases).some(release=>release.objectId===objectId))modes.push('published');
 modes.push('local');
 return [...new Set(modes)];
}

/** Summarize only rows actually returned by the authorized preview request. */
export function chartObjectInstanceSummary(result){
 if(!isRecord(result))return {rows:0,totalRows:0,sourceRows:0,localRows:0,hasRows:false,modeLabel:'数据实例'};
 const sourceRows=records(result.sources).reduce((count,source)=>count+records(source.rows).length,0);
 const files=records(result.localData?.files),tables=files.flatMap(file=>records(file.tables));
 const localRows=tables.reduce((count,table)=>count+records(table.rows).filter(row=>row.row!==table.headerRow).length,0);
 const totalLocal=tables.reduce((count,table)=>{
  const total=table.pagination?.totalRows??table.dataRowCount;
  return count+(Number.isSafeInteger(total)?Number(total):records(table.rows).filter(row=>row.row!==table.headerRow).length);
 },0);
 const mode=result.mode,version=typeof result.modelVersion==='string'&&result.modelVersion?`v${result.modelVersion.replace(/^v/i,'')}`:'';
 const modeLabel=mode==='draft'?'当前草稿来源数据':mode==='published'?`正式版本${version?' '+version:''}`:'已入库文件数据';
 return {rows:sourceRows||localRows,totalRows:sourceRows||totalLocal,sourceRows,localRows,hasRows:sourceRows>0||localRows>0,modeLabel};
}
