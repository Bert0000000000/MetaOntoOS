import {randomUUID} from 'node:crypto';
import {contentKey} from '../shared/identity.ts';
import {sql} from 'drizzle-orm';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {BuildRecognitionIndexInput,RecognitionIndexBinding,RecognitionIndexBuild,RecognitionIndexCounts,RecognitionIndexSuggestion,RecognitionTask} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import {DomainError} from '../ontology/domain.ts';
import {storedDataSet,assertStoredAssetEnabled} from '../data/file-store.ts';

const rows=<T>(value:unknown)=>value as T[];
const clean=(value:unknown)=>String(value??'').trim().replace(/\s+/g,' ');
// Same bytes, same digest: contentKey hashes exactly the string's UTF-8 bytes.
const hash=(value:string)=>contentKey(Buffer.from(value,'utf8'));
type StoredRow={row_index:number;row:number;values:string[]};

function columnIndex(table:{columns:{column:number;name:string}[]},field:string):number{
  const column=table.columns.find(column=>clean(column.name)===clean(field));
  if(!column)throw new DomainError(`字段 ${field} 不存在于已入库工作表。`,422,'INDEX_FIELD_NOT_FOUND');
  return column.column;
}

async function storedRows(tx:OntologyTransaction,workspace:string,datasetId:string,sheet:string):Promise<StoredRow[]>{
  await assertStoredAssetEnabled(tx,workspace,datasetId,sheet);
  return rows<StoredRow>(await tx.execute(sql`select row_index,original_row as row,values from metaontoos_ontology.recognition_data_rows where workspace_id=${workspace} and dataset_id=${datasetId} and sheet=${sheet} order by row_index`));
}

function keyOf(row:StoredRow,columns:number[],mode:'trim'|'trim-casefold'):string{
  const parts=columns.map(column=>clean(row.values[column-1]??''));
  return mode==='trim-casefold'?parts.join('\u001f').toLowerCase():parts.join('\u001f');
}

function countInstances(rows:StoredRow[],columns:number[],mode:'trim'|'trim-casefold'){
  const keys:string[]=[],index=new Map<string,Array<StoredRow & {key:string}>>();let nullKeys=0;
  for(const row of rows){
    const key=keyOf(row,columns,mode);
    if(!key||key.includes('\u001f\u001f')||key.startsWith('\u001f')||key.endsWith('\u001f')){nullKeys++;continue;}
    keys.push(key);const bucket:Array<StoredRow & {key:string}>=index.get(key)??[];bucket.push({...row,key});index.set(key,bucket);
  }
  return {keys,index,nullKeys};
}

async function insertInstances(tx:OntologyTransaction,workspace:string,buildId:string,dataset:string,objectId:string,sheet:string,rows:StoredRow[],columns:number[],mode:'trim'|'trim-casefold'):Promise<void>{
  const values=[];
  for(const row of rows){
    const key=keyOf(row,columns,mode);
    if(!key||key.includes('\u001f\u001f')||key.startsWith('\u001f')||key.endsWith('\u001f'))continue;
    values.push({row_index:row.row_index,original_row:row.row,key_hash:hash(key),key_text:key,values:row.values});
  }
  for(let offset=0;offset<values.length;offset+=300){
    const batch=values.slice(offset,offset+300);
    await tx.execute(sql`insert into metaontoos_ontology.recognition_object_instances(workspace_id,build_id,dataset_id,object_id,sheet,row_index,original_row,key_hash,key_text,values) select ${workspace},${buildId},${dataset},${objectId},${sheet},r.row_index,r.original_row,r.key_hash,r.key_text,r.values from jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) as r(row_index integer,original_row integer,key_hash text,key_text text,values jsonb) on conflict do nothing`);
  }
}

export async function buildRecognitionIndex(tx:OntologyTransaction,workspace:string,task:RecognitionTask,snapshot:OntologySnapshot,input:BuildRecognitionIndexInput):Promise<RecognitionIndexBuild>{
  const relation=snapshot.model.working.relations.find((item:any)=>item.id===input.relationId) as Record<string,any>|undefined;
  if(!relation)throw new DomainError('关系定义不存在。',404,'RELATION_NOT_FOUND');
  const bindings=Array.isArray(snapshot.model.working.bindings)?snapshot.model.working.bindings as Record<string,any>[]:[];
  const fromBinding=bindings.find(binding=>binding.id===input.fromBindingId),toBinding=bindings.find(binding=>binding.id===input.toBindingId);
  if(!fromBinding||!toBinding)throw new DomainError('关系端点缺少平台文件绑定。',422,'INDEX_BINDING_NOT_FOUND');
  if(fromBinding.objectId!==relation.from||toBinding.objectId!==relation.to)throw new DomainError('索引绑定与关系端点不一致。',422,'INDEX_BINDING_MISMATCH');
  const fromDataset=fromBinding.assetRef?.dataSetId,toDataset=toBinding.assetRef?.dataSetId;
  if(typeof fromDataset!=='string'||typeof toDataset!=='string')throw new DomainError('索引关联只支持已入库的平台文件数据。',422,'INDEX_DATASET_REQUIRED');
  const fromStored=await storedDataSet(tx,workspace,fromDataset),toStored=await storedDataSet(tx,workspace,toDataset);
  const fromTable=fromStored?.metadata.tables.find(table=>table.sheet===fromBinding.sourceEntity),toTable=toStored?.metadata.tables.find(table=>table.sheet===toBinding.sourceEntity);
  if(!fromStored||!toStored||!fromTable||!toTable)throw new DomainError('索引关联的数据集或工作表不可用。',422,'INDEX_DATA_UNAVAILABLE');
  const fromColumn=columnIndex(fromTable,input.fromField),toColumn=columnIndex(toTable,input.toField),mode=input.normalize??'trim';
  const fromRows=await storedRows(tx,workspace,fromStored.id,fromTable.sheet),toRows=await storedRows(tx,workspace,toStored.id,toTable.sheet);
  const from=countInstances(fromRows,[fromColumn],mode),to=countInstances(toRows,[toColumn],mode);
  const matchedTargets=new Set<string>(),links:{from_key:string;to_key:string;from_row:number;to_row:number}[]=[];let orphansFrom=0,ambiguous=0;
  for(const [key,bucket] of from.index){
    const targets=to.index.get(key);
    if(!targets?.length){orphansFrom+=bucket.length;continue;}
    if(targets.length!==1){ambiguous+=bucket.length;continue;}
    matchedTargets.add(key);
    for(const source of bucket)links.push({from_key:key,to_key:key,from_row:source.row,to_row:targets[0]!.row});
  }
  const duplicateToKeys=[...to.index.values()].filter(bucket=>bucket.length>1).length,toKeys=to.index.size,fromKeys=from.index.size;
  const counts:RecognitionIndexCounts={fromRows:fromRows.length,toRows:toRows.length,fromKeys,toKeys,matched:links.length,orphansFrom,orphansTo:Math.max(0,toKeys-matchedTargets.size),duplicateToKeys,ambiguous,nullKeys:from.nullKeys+to.nullKeys,coverage:links.length/Math.max(1,fromRows.length-from.nullKeys)};
  const status:RecognitionIndexBuild['status']=links.length===0?'failed':ambiguous||duplicateToKeys||orphansFrom||counts.orphansTo?'partial':'ready';
  const error=status==='failed'?{code:'NO_MATCH',message:'没有找到可建立的实例关联；请核对连接字段与值格式。'}:undefined;
  const binding:RecognitionIndexBinding={fromBindingId:fromBinding.id,toBindingId:toBinding.id,fromObjectId:fromBinding.objectId,toObjectId:toBinding.objectId,fromSheet:fromTable.sheet,toSheet:toTable.sheet,fromField:input.fromField,toField:input.toField,normalize:mode};
  const buildId=randomUUID(),createdAt=new Date().toISOString();
  const [generationRow]=rows<{generation:number}>(await tx.execute(sql`select coalesce(max(generation),0)+1 as generation from metaontoos_ontology.recognition_index_builds where workspace_id=${workspace} and relation_id=${relation.id}`));
  const generation=generationRow?.generation??1;
  await tx.execute(sql`insert into metaontoos_ontology.recognition_index_builds(workspace_id,id,task_id,relation_id,binding,dataset_ids,generation,status,counts,error,created_at) values(${workspace},${buildId},${task.id},${relation.id},${JSON.stringify(binding)}::jsonb,${JSON.stringify([...new Set([fromStored.id,toStored.id])])}::jsonb,${generation},${status},${JSON.stringify(counts)}::jsonb,${error?JSON.stringify(error):null},${createdAt})`);
  await insertInstances(tx,workspace,buildId,fromStored.id,fromBinding.objectId,fromTable.sheet,fromRows,[fromColumn],mode);
  await insertInstances(tx,workspace,buildId,toStored.id,toBinding.objectId,toTable.sheet,toRows,[toColumn],mode);
  if(links.length){
    const values=links.map(link=>({from_key_hash:hash(link.from_key),to_key_hash:hash(link.to_key),from_row:link.from_row,to_row:link.to_row}));
    for(let offset=0;offset<values.length;offset+=300){
      const batch=values.slice(offset,offset+300);
      await tx.execute(sql`insert into metaontoos_ontology.recognition_instance_links(workspace_id,build_id,relation_id,from_object_id,to_object_id,from_key_hash,to_key_hash,from_row,to_row,status) select ${workspace},${buildId},${relation.id},${fromBinding.objectId},${toBinding.objectId},r.from_key_hash,r.to_key_hash,r.from_row,r.to_row,'matched' from jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) as r(from_key_hash text,to_key_hash text,from_row integer,to_row integer) on conflict do nothing`);
    }
  }
  return {id:buildId,relationId:String(relation.id),relationName:String(relation.name??relation.key??relation.id),binding,status,generation,counts,createdAt,...(error?{error}:{})};
}

/** Full-row, deterministic key suggestions; the model never supplies physical columns. */
export async function suggestRecognitionIndexFields(tx:OntologyTransaction,workspace:string,snapshot:OntologySnapshot,relationId:string,fromBindingId?:string,toBindingId?:string):Promise<RecognitionIndexSuggestion[]>{
  const relation=snapshot.model.working.relations.find((item:any)=>item.id===relationId) as Record<string,any>|undefined;
  if(!relation)throw new DomainError('关系定义不存在。',404,'RELATION_NOT_FOUND');
  const bindings=Array.isArray(snapshot.model.working.bindings)?snapshot.model.working.bindings as Record<string,any>[]:[];
  const fromBinding=bindings.find(binding=>binding.id===fromBindingId)??bindings.find(binding=>binding.objectId===relation.from),toBinding=bindings.find(binding=>binding.id===toBindingId)??bindings.find(binding=>binding.objectId===relation.to);
  if(!fromBinding||!toBinding)throw new DomainError('关系端点缺少平台文件绑定。',422,'INDEX_BINDING_NOT_FOUND');
  const fromDataset=fromBinding.assetRef?.dataSetId,toDataset=toBinding.assetRef?.dataSetId;
  if(typeof fromDataset!=='string'||typeof toDataset!=='string')throw new DomainError('索引关联只支持已入库的平台文件数据。',422,'INDEX_DATASET_REQUIRED');
  const fromStored=await storedDataSet(tx,workspace,fromDataset),toStored=await storedDataSet(tx,workspace,toDataset);
  const fromTable=fromStored?.metadata.tables.find(table=>table.sheet===fromBinding.sourceEntity),toTable=toStored?.metadata.tables.find(table=>table.sheet===toBinding.sourceEntity);
  if(!fromStored||!toStored||!fromTable||!toTable)throw new DomainError('索引关联的数据集或工作表不可用。',422,'INDEX_DATA_UNAVAILABLE');
  const fromRows=await storedRows(tx,workspace,fromStored.id,fromTable.sheet),toRows=await storedRows(tx,workspace,toStored.id,toTable.sheet);
  const keyish=(value:string)=>/^id$|_id$|编号$|编码$|代码$|号码$|^key$|_key$/.test(clean(value).toLowerCase());
  const candidates=(table:any)=>table.columns.filter((column:any)=>column.nonEmpty>0).sort((left:any,right:any)=>Number(keyish(right.name))-Number(keyish(left.name))||right.distinct-left.distinct).slice(0,12);
  const values=(rows:StoredRow[],column:number)=>rows.map(row=>clean(row.values[column-1]??'')).filter(Boolean);
  const suggestions:RecognitionIndexSuggestion[]=[];
  for(const fromColumn of candidates(fromTable))for(const toColumn of candidates(toTable)){
    const fromValues=values(fromRows,fromColumn.column),toValues=values(toRows,toColumn.column);
    if(!fromValues.length||!toValues.length)continue;
    const fromSet=new Set(fromValues),toSet=new Set(toValues);
    if(!fromSet.size||!toSet.size)continue;
    let intersection=0;for(const value of fromSet)if(toSet.has(value))intersection++;
    if(!intersection)continue;
    const coverage=intersection/Math.max(1,Math.min(fromSet.size,toSet.size)),duplicateToKeys=toValues.length-toSet.size,nameMatch=clean(fromColumn.name).toLowerCase()===clean(toColumn.name).toLowerCase();
    suggestions.push({fromField:String(fromColumn.name),toField:String(toColumn.name),matched:intersection,coverage,duplicateToKeys,score:coverage*100+(duplicateToKeys===0?20:0)+(nameMatch?10:0)});
  }
  return suggestions.sort((left,right)=>right.score-left.score||right.matched-left.matched).slice(0,8);
}
