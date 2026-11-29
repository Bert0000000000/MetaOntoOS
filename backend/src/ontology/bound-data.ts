import {sql} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import type {OntologyTransaction} from './repository.ts';
import type {OntologySnapshot,OntologyProperty} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {LocalFileSource} from '../../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
import type {RecognitionTable} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import {formalObjectReleases} from '../../../frontend/packages/workbench/src/services/object-publication.ts';
import {assertStoredAssetEnabled,cachedStoredDataSet,readStoredRows} from '../data/file-store.ts';
import {DomainError} from './domain.ts';

type RecordValue=Record<string,any>;
const records=(value:unknown):RecordValue[]=>Array.isArray(value)?value:[];
export interface BoundSelection {objectId:string;mode:'draft'|'published';version?:string}
export interface BoundRow {
 recordId:string;values:Record<string,unknown>;rawValues:Record<string,string>;missingFields:string[];
 updatedAt?:string;
 canonicalRowId:string;
 provenance:{dataSetId?:string;sha256?:string;sheet:string;originalRow?:number;bindingIds:string[];sourceId:string};
 identityStatus:'present'|'missing';
}
export interface BoundSourcePlan {
 key:string;bindingIds:string[];sourceId:string;sourceName:string;sourceEntity:string;
 kind:'file'|'inline';status:'available'|'unavailable';error?:string;totalRows:number|null;
 complete:boolean;scope:'original'|'saved-sample'|'inline';dataSetId?:string;sha256?:string;
 missingFields:string[];
 mappedPropertyIds:string[];
 table?:RecognitionTable;file?:LocalFileSource;
}
export interface BoundObjectReader {
 readonly selection:BoundSelection;readonly fields:OntologyProperty[];
 revision:number;modelVersion:string|null;sources:BoundSourcePlan[];
 readPage:(sourceKey:string,page:{offset:number;limit:number})=>Promise<BoundRow[]>;
 scan:(options:{batchSize?:number;maxRows:number},consume:(batch:BoundRow[])=>Promise<void>)=>Promise<{scannedRows:number;totalRows:number;complete:true;duplicateRecordIds:string[];missingIdentityRows:number}>;
}
interface InternalPlan {public:BoundSourcePlan;binding:RecordValue;entity:RecordValue;properties:OntologyProperty[]}
const fail=(message:string,code='BOUND_SOURCE_UNAVAILABLE',status=422):never=>{throw new DomainError(message,status,code);};
// Mirrors file-bindings' `clean` so binding field names match stored raw header names.
const cleanName=(value:unknown)=>String(value??'').trim().replace(/\s+/g,' ');
const signature=(binding:RecordValue)=>JSON.stringify([binding.sourceKey,records(binding.mappings).map(m=>[m.propertyId,m.sourceField]).sort()]);
const physicalMapping=(plan:InternalPlan)=>plan.public.kind==='file'
 ?[plan.public.table!.columns.find(column=>cleanName(column.name)===cleanName(plan.binding.sourceKey))?.column,records(plan.binding.mappings).map(mapping=>[mapping.propertyId,plan.public.table!.columns.find(column=>cleanName(column.name)===cleanName(mapping.sourceField))?.column]).sort()]
 :null;
function typed(raw:string,property:OntologyProperty):unknown{
 if(property.type==='number'){
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim())||!Number.isFinite(Number(raw)))return fail('来源包含无效数值。','BOUND_VALUE_INVALID');
  return Number(raw);
 }
 if(property.type==='boolean'){
  if(raw==='true'||raw==='1')return true;if(raw==='false'||raw==='0')return false;
  return fail('来源包含无效布尔值。','BOUND_VALUE_INVALID');
 }
 return raw;
}

/** Caller must consume inside its existing transaction. The gate runs before any file metadata or rows. */
export async function openBoundObjectReader(
 tx:OntologyTransaction,
 context:{scope:RuntimeConfig;snapshot:OntologySnapshot;assertDataRead:()=>Promise<void>;assertActive:()=>void},
 selection:BoundSelection,
):Promise<BoundObjectReader>{
 context.assertActive();await context.assertDataRead();context.assertActive();
 const {scope,snapshot}=context;
 const releases=formalObjectReleases(snapshot.model,selection.objectId);
 const release=selection.mode==='published'?(selection.version?releases.find(r=>r.version===selection.version):releases.at(-1)):undefined;
 if(selection.mode==='published'&&(!release||release.deleted))fail('指定正式版本不可读取。','RELEASE_NOT_FOUND',404);
 const working=release?release.snapshot:snapshot.model.working;
 const object=records(working.objects).find(o=>o.id===selection.objectId);
 // A missing object/version is a caller error about what exists, not an unavailable source: keep
 // it 404 with the same codes the lineage read uses, instead of masking it as BOUND_SOURCE_UNAVAILABLE.
 if(!object)fail('本体不存在。','OBJECT_NOT_FOUND',404);
 // Only legacy inline sources may use the pre-snapshot compatibility path.
 const frozenSources=release?.snapshot.sources;
 const sources=records(release?(frozenSources??snapshot.model.sources):snapshot.model.sources);
 const plans:InternalPlan[]=[],canonical=new Map<string,InternalPlan>(),cache=new Map();
 for(const binding of records(working.bindings).filter(b=>b.objectId===selection.objectId)){
  const source=sources.find(s=>s.id===binding.sourceId),entity=records(source?.entities).find(e=>e.id===binding.sourceEntity);
  const publishedPin=release?.boundFilePins?.find(pin=>pin.bindingId===binding.id);
  const refs=(publishedPin?[publishedPin.assetRef]:[source?.assetRef,entity?.assetRef,binding.assetRef].filter(Boolean)) as RecordValue[];
  const fileProvider=refs.some(ref=>ref.provider==='local-file')||source?.mode==='file';
  const fields=[...new Set([String(binding.sourceKey),...records(binding.mappings).map(mapping=>String(mapping.sourceField))])];
  const plan:InternalPlan={binding,entity:entity??{},properties:object!.properties,public:{key:String(binding.id),bindingIds:[String(binding.id)],sourceId:String(binding.sourceId),sourceName:String(source?.name??binding.sourceId),sourceEntity:String(binding.sourceEntity),kind:fileProvider?'file':'inline',status:'available',totalRows:null,complete:false,scope:fileProvider?'original':'inline',missingFields:[],mappedPropertyIds:records(binding.mappings).map(mapping=>String(mapping.propertyId))}};
  plans.push(plan);
  try{
   if(!source||!entity||source.status!=='available')fail('绑定来源或实体不可用。');
   if(publishedPin&&(publishedPin.sourceId!==binding.sourceId||publishedPin.sourceEntity!==binding.sourceEntity))fail('正式文件 pin 与冻结绑定不一致。');
   if(release&&!frozenSources&&release.localSource?.files.length)fail('历史来源缺少冻结定义，不能借用当前来源。');
   if(!fileProvider){
    if(!Array.isArray(entity!.records))fail('登记来源缺少持久化副本。');
    plan.public.missingFields=fields.filter(field=>!Array.isArray(entity!.fields)||!entity!.fields.includes(field));
    plan.public.totalRows=entity!.records.length;plan.public.complete=true;continue;
   }
   if(release&&!frozenSources)fail('历史文件版本缺少可验证冻结来源。');
   if(!refs.length||refs.some(ref=>ref.provider!=='local-file'))fail('文件 provider 不一致。');
   const resolved=await Promise.all(refs.map(async ref=>{
    if(ref.workspaceId!==undefined&&ref.workspaceId!==scope.workspaceId)fail('文件引用不属于当前工作区。');
    if(typeof ref.dataSetId!=='string'||typeof ref.sha256!=='string')fail('文件引用缺少数据集或 SHA。');
    const dataset=await cachedStoredDataSet(tx,scope.workspaceId,ref.dataSetId,cache);
    if(!dataset||dataset.sha256!==ref.sha256)fail('文件数据集缺失或 SHA 不一致。');
    return {ref,dataset:dataset!};
   }));
   const dataset=resolved[0].dataset;
   if(resolved.some(r=>r.dataset.id!==dataset.id||r.ref.sha256!==dataset.sha256||r.ref.sheet&&r.ref.sheet!==binding.sourceEntity))fail('来源各层数据集或工作表引用冲突。');
   const table=dataset.metadata.tables.find(t=>t.sheet===binding.sourceEntity);
   if(!table)fail('数据集缺少指定工作表。');
   plan.public.missingFields=fields.filter(field=>table!.columns.filter(column=>cleanName(column.name)===cleanName(field)).length!==1);
   await assertStoredAssetEnabled(tx,scope.workspaceId,dataset.id,table!.sheet);
   const [count]=await tx.execute(sql`select count(*)::int as n,min(original_row)::int as first,max(original_row)::int as last from metaontoos_ontology.recognition_data_rows where workspace_id=${scope.workspaceId} and dataset_id=${dataset.id} and sheet=${table!.sheet}`) as unknown as {n:number;first:number|null;last:number|null}[];
   for(const {ref} of resolved){
    const range=ref.range??ref;
    for(const [field,actual] of Object.entries({headerRow:table!.headerRow,columnStart:table!.columnStart,columnEnd:table!.columnStart+table!.columnCount-1})){
     if(range[field]!==undefined&&range[field]!==actual)fail('文件引用列范围或表头不一致。');
    }
    if(range.rowStart!==undefined&&count.first!==null&&count.first<range.rowStart||range.rowEnd!==undefined&&count.last!==null&&count.last>range.rowEnd)fail('文件引用行范围不一致。');
   }
   if(count.n!==table!.dataRowCount)fail('已保存行集与完整计数不一致。','DATA_INCOMPLETE');
   const ref=resolved.at(-1)!.ref;
   Object.assign(plan.public,{dataSetId:dataset.id,sha256:dataset.sha256,table:table!,totalRows:count.n,complete:table!.scope==='original',scope:table!.scope});
   plan.public.file={dataSetId:dataset.id,taskId:String(ref.taskId??''),fileId:String(ref.fileId??''),sha256:dataset.sha256,name:String(source!.name??entity!.id),size:0,format:'table',entry:'upload',adoptedAt:String(ref.adoptedAt??snapshot.updatedAt),available:true,previewStatus:'saved',tables:[],excerpts:[],tableSheets:[table!.sheet],textBlockIds:[],tableSelections:[{sheet:table!.sheet,headerRow:table!.headerRow,rowStart:count.first??table!.headerRow+1,rowEnd:count.last??table!.headerRow,columnStart:table!.columnStart,columnEnd:table!.columnStart+table!.columnCount-1}]};
   const key=JSON.stringify([dataset.id,table!.sheet]),prior=canonical.get(key);
   if(prior){
    if(signature(prior.binding)!==signature(binding))fail('同一事实集存在冲突映射。','BOUND_MAPPING_CONFLICT');
    prior.public.bindingIds.push(String(binding.id));plans.pop();
   }else canonical.set(key,plan);
  }catch(error){
   if(!(error instanceof DomainError))throw error;
   if(error.code==='ASSET_DISABLED')throw error;
   plan.public.status='unavailable';plan.public.error=error.code;plan.public.totalRows=null;plan.public.complete=false;
  }
 }
 const readPage=async(key:string,page:{offset:number;limit:number}):Promise<BoundRow[]>=>{
  context.assertActive();
  const plan=plans.find(p=>p.public.key===key);
  if(!plan||plan.public.status!=='available')fail('绑定来源不可读取。');
  if(!Number.isSafeInteger(page.limit)||page.limit<1||page.limit>100||!Number.isSafeInteger(page.offset)||page.offset<0)fail('数据读取范围无效。');
  const {public:p,binding,entity,properties}=plan!;
  const sourceRows=p.kind==='file'?await readStoredRows(tx,scope.workspaceId,p.dataSetId!,p.sourceEntity,page.limit,page.offset):records(entity.records).slice(page.offset,page.offset+page.limit);
  context.assertActive();
  return sourceRows.map((row:any,index)=>{
   const missing:string[]=[...p.missingFields],rawValues:Record<string,string>={},values:Record<string,unknown>={};
   const field=(name:string):unknown=>{
    if(p.kind==='inline'){if(!Object.hasOwn(row,name))missing.push(name);return row[name];}
    const columns=p.table!.columns.filter(column=>cleanName(column.name)===cleanName(name));
    if(columns.length!==1||row.values[columns[0].column-1]===undefined){missing.push(name);return undefined;}
    return row.values[columns[0].column-1];
   };
   const keyValue=field(String(binding.sourceKey));
   for(const mapping of records(binding.mappings)){
    const property=properties.find(prop=>prop.id===mapping.propertyId);
    if(!property)fail('绑定引用不存在的属性。','BOUND_MAPPING_INVALID');
    const value=field(String(mapping.sourceField));
    if(value!==undefined){if(p.kind==='file'){rawValues[property!.id]=String(value);values[property!.id]=typed(String(value),property!);}else{values[property!.id]=value;if(typeof value==='string'||typeof value==='number')rawValues[property!.id]=String(value);}}
   }
   const recordId=keyValue===null||keyValue===undefined?'':String(keyValue);
   return {recordId,...(typeof row.updatedAt==='string'?{updatedAt:row.updatedAt}:{}),values,rawValues,missingFields:[...new Set(missing)],canonicalRowId:JSON.stringify([p.dataSetId??p.sourceId,p.sourceEntity,p.kind==='file'?row.row:page.offset+index]),provenance:{dataSetId:p.dataSetId,sha256:p.sha256,sheet:p.sourceEntity,originalRow:p.kind==='file'?row.row:undefined,bindingIds:p.bindingIds,sourceId:p.sourceId},identityStatus:recordId?'present':'missing'};
  });
 };
 const capturedSelection=structuredClone(selection);
 return {get selection(){context.assertActive();return structuredClone(capturedSelection);},get fields(){context.assertActive();return structuredClone(object!.properties);},revision:snapshot.revision,modelVersion:release?.version??null,sources:structuredClone(plans.map(p=>p.public)),readPage,
  scan:async(options,consume)=>{
   context.assertActive();
   const batchSize=options.batchSize??100;
   if(!Number.isSafeInteger(options.maxRows)||options.maxRows<1||!Number.isInteger(batchSize)||batchSize<1||batchSize>100)fail('扫描上限无效。');
   if(!plans.length)fail('对象尚未绑定可查询来源。','BOUND_OBJECT_UNBOUND');
   if(plans.some(p=>!p.public.complete||p.public.status!=='available'))fail('来源不完整，无法确认完整行集。','DATA_INCOMPLETE');
   if(plans.some(p=>p.public.missingFields.length))fail('来源缺少映射字段。','BOUND_FIELD_MISSING');
   if(plans.reduce((n,p)=>n+p.public.totalRows!,0)>options.maxRows)fail('扫描超过明确行数上限。','BOUND_SCAN_LIMIT');
   const seen=new Map<string,string>(),identities=new Set<string>(),duplicates=new Set<string>();let scannedRows=0,missingIdentityRows=0;
   for(const plan of plans)for(let offset=0;offset<plan.public.totalRows!;offset+=batchSize){
    const rows=await readPage(plan.public.key,{offset,limit:batchSize}),batch:BoundRow[]=[];
    if(rows.length!==Math.min(batchSize,plan.public.totalRows!-offset))fail('扫描行数不完整。','DATA_INCOMPLETE');
    for(const row of rows){
     if(row.missingFields.length)fail('来源缺少映射字段。','BOUND_FIELD_MISSING');
     const coordinate=plan.public.kind==='file'?JSON.stringify([plan.public.sha256,row.provenance.sheet,row.provenance.originalRow]):row.canonicalRowId;
     const mapping=JSON.stringify([signature(plan.binding),physicalMapping(plan),row.recordId,Object.entries(row.rawValues).sort(),Object.entries(row.values).sort()]);
     if(seen.has(coordinate)){if(seen.get(coordinate)!==mapping)fail('重叠来源坐标的映射或数据冲突。','BOUND_OVERLAP_AMBIGUOUS');continue;}
     seen.set(coordinate,mapping);batch.push(row);scannedRows++;
     if(!row.recordId)missingIdentityRows++;else if(identities.has(row.recordId))duplicates.add(row.recordId);else identities.add(row.recordId);
    }
    if(batch.length)await consume(batch);
    context.assertActive();
   }
   return {scannedRows,totalRows:scannedRows,complete:true,duplicateRecordIds:[...duplicates],missingIdentityRows};
  }};
}
