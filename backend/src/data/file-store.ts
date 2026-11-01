import {createHash} from 'node:crypto';
import {sql} from 'drizzle-orm';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {RecognitionFile,RecognitionSelection,RecognitionTable,RecognitionTextBlock} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import type {LocalFileSource,LocalPreviewPageRequest,LocalPreviewFile,LocalSourceResult} from '../../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
import type {DataPreviewResult} from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import {DomainError} from '../ontology/domain.ts';
import {escapeLike} from './domain.ts';
import {localPreviewFiles} from '../ontology/local-data-preview.ts';

type Selection=Omit<RecognitionSelection,'fileId'>;
interface StoredTable extends Omit<RecognitionTable,'pagination'> {scope:'original'|'saved-sample'}
interface StoredData {tables:StoredTable[];blocks:RecognitionTextBlock[];scope?:'original'|'saved-sample'}
export type StoredDataSet={id:string;sha256:string;metadata:StoredData};
export type StoredDataSetCache=Map<string,Promise<StoredDataSet|undefined>>;
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const normalized=(selections:Selection[])=>selections.map(s=>({sheet:s.sheet,headerRow:s.headerRow,rowStart:s.rowStart,rowEnd:s.rowEnd,columnStart:s.columnStart??1,columnEnd:s.columnEnd??null})).sort((a,b)=>a.sheet.localeCompare(b.sheet));
export const parsedDataSetId=(sha256:string,selections:Selection[]=[])=>digest(['parsed-file-data-v1',sha256,normalized(selections)]);
const effectiveDataSetId=(sha256:string,tables:Pick<RecognitionTable,'sheet'|'headerRow'|'columnStart'|'columnCount'|'rows'>[],blocks:RecognitionTextBlock[])=>digest(['parsed-effective-data-v2',sha256,tables.map(table=>({sheet:table.sheet,headerRow:table.headerRow,columnStart:table.columnStart,columnCount:table.columnCount,rows:table.rows.map(row=>row.row)})).sort((a,b)=>a.sheet.localeCompare(b.sheet)),blocks.map(block=>block.id)]);
export function sourceDataSetId(file:LocalFileSource):string{
  if(file.dataSetId)return file.dataSetId;
  // An old partial receipt without saved selections proves only its saved sample.
  return file.tableSelections===undefined&&file.tables.length?digest(['legacy-saved-sample-v1',file.sha256,file.tables,file.excerpts]):parsedDataSetId(file.sha256,file.tableSelections);
}
export function boundedRecognitionFile(file:RecognitionFile):RecognitionFile{
  return {...file,tables:file.tables.map(table=>({...table,rows:table.rows.slice(0,20),sampledRows:Math.min(table.rows.length,20),sampleLimit:20}))};
}
/** Provenance aliases share a dataset; overlapping sheet/block scopes form a union. */
export function canonicalDataSources(files:LocalFileSource[]):LocalFileSource[]{
  const grouped=new Map<string,LocalFileSource>();
  for(const file of [...files].sort((a,b)=>b.adoptedAt.localeCompare(a.adoptedAt))){
    const id=sourceDataSetId(file),prior=grouped.get(id),sheets=file.tableSheets??file.tables.map(table=>table.sheet);
    if(!prior)grouped.set(id,{...file,tableSheets:[...new Set(sheets)],textBlockIds:[...new Set(file.textBlockIds??[])]});
    else{prior.tableSheets=[...new Set([...prior.tableSheets!,...sheets])];prior.textBlockIds=[...new Set([...prior.textBlockIds!,...(file.textBlockIds??[])])];}
  }
  return [...grouped.values()];
}
export async function dataSetExists(tx:OntologyTransaction,workspace:string,id:string):Promise<boolean>{
  return !!await storedDataSet(tx,workspace,id);
}
export async function storedDataSet(tx:OntologyTransaction,workspace:string,id:string):Promise<StoredDataSet|undefined>{
  const [dataset]=await tx.execute(sql`select id,sha256,metadata from metaontoos_ontology.recognition_data_sets where workspace_id=${workspace} and id=coalesce((select dataset_id from metaontoos_ontology.recognition_data_aliases where workspace_id=${workspace} and id=${id}),${id})`) as unknown as {id:string;sha256:string;metadata:StoredData}[];return dataset;
}
/** Reuse one dataset lookup across a single request, including its canonical alias. */
export function cachedStoredDataSet(tx:OntologyTransaction,workspace:string,id:string,cache:StoredDataSetCache):Promise<StoredDataSet|undefined>{
  const existing=cache.get(id);if(existing)return existing;
  const pending=storedDataSet(tx,workspace,id);cache.set(id,pending);
  void pending.then(dataset=>{if(dataset&&!cache.has(dataset.id))cache.set(dataset.id,Promise.resolve(dataset));});
  return pending;
}
async function dataAlias(tx:OntologyTransaction,workspace:string,id:string,datasetId:string){
  if(id===datasetId)return;
  await tx.execute(sql`insert into metaontoos_ontology.recognition_data_aliases(workspace_id,id,dataset_id) values(${workspace},${id},${datasetId}) on conflict do nothing`);
  const actual=await storedDataSet(tx,workspace,id);if(actual?.id!==datasetId)throw new DomainError('解析数据集标识冲突，未重复写入数据。',409,'DATA_IDENTITY_CONFLICT');
}
/** Inserts dataset and rows in the caller's transaction. Unique content identity makes retries no-ops. */
export async function persistParsedData(tx:OntologyTransaction,workspace:string,file:RecognitionFile,selections:Selection[]=[],legacy?:LocalFileSource):Promise<string>{
  const requestedId=legacy?sourceDataSetId(legacy):parsedDataSetId(file.sha256,selections);
  const sample=legacy?.tableSelections===undefined&&!!legacy?.tables.length;
  const tables=(sample?legacy!.tables:file.tables).map(table=>{
    if(!sample&&table.rows.length!==table.rowCount)throw new DomainError('完整解析数据缺失，不能用预览样本代替入库。',422,'DATA_INCOMPLETE');
    const header=table.rows.find(row=>row.row===table.headerRow);
    if(!header)throw new DomainError('解析表头缺失，不能入库。',422,'DATA_INCOMPLETE');
    const rows=table.rows.filter(row=>row.row!==table.headerRow&&row.values.slice(table.columnStart-1,table.columnStart-1+table.columnCount).some(value=>value.trim()!==''));
    return {...table,rows:[header,...rows],dataRowCount:rows.length,sampledRows:1,sampleLimit:1,scope:sample?'saved-sample' as const:'original' as const};
  });
  const metadata:StoredData={scope:sample?'saved-sample':'original',tables:tables.map(table=>({...table,rows:table.rows.slice(0,1)})),blocks:sample?legacy!.excerpts.map((block,index)=>({...block,id:legacy!.textBlockIds?.[index]??String(index)})):file.blocks};
  const canonicalId=effectiveDataSetId(file.sha256,tables,metadata.blocks);
  let existing=await storedDataSet(tx,workspace,canonicalId);
  if(!existing){
    // Resolve pre-canonical stored datasets using actual row coordinates, without copying their rows.
    const candidates=await tx.execute(sql`select id,sha256,metadata from metaontoos_ontology.recognition_data_sets where workspace_id=${workspace} and sha256=${file.sha256} order by created_at,id`) as unknown as {id:string;sha256:string;metadata:StoredData}[];
    for(const candidate of candidates){
      const coordinates=await tx.execute(sql`select sheet,original_row as row from metaontoos_ontology.recognition_data_rows where workspace_id=${workspace} and dataset_id=${candidate.id} order by sheet,row_index`) as unknown as {sheet:string;row:number}[];
      const identity=effectiveDataSetId(file.sha256,candidate.metadata.tables.map(table=>({...table,rows:[...table.rows,...coordinates.filter(row=>row.sheet===table.sheet).map(row=>({row:row.row,values:[]}))]})),candidate.metadata.blocks);
      if(identity===canonicalId){existing=candidate;break;}
    }
  }
  if(existing){await dataAlias(tx,workspace,canonicalId,existing.id);await dataAlias(tx,workspace,requestedId,existing.id);return existing.id;}
  const id=canonicalId;
  const inserted=await tx.execute(sql`insert into metaontoos_ontology.recognition_data_sets(workspace_id,id,sha256,metadata) values(${workspace},${id},${file.sha256},${JSON.stringify(metadata)}::jsonb) on conflict do nothing returning id`) as unknown as unknown[];
  if(inserted.length){
    for(const table of tables)for(let offset=0;offset<table.rows.length-1;offset+=300){
      const rows=table.rows.slice(1+offset,1+offset+300).map((row,index)=>({row_index:offset+index+1,original_row:row.row,values:row.values}));
      await tx.execute(sql`insert into metaontoos_ontology.recognition_data_rows(workspace_id,dataset_id,sheet,row_index,original_row,values) select ${workspace},${id},${table.sheet},r.row_index,r.original_row,r.values from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(row_index integer,original_row integer,values jsonb)`);
    }
  }
  await dataAlias(tx,workspace,requestedId,id);
  return id;
}
/** This read path never opens an attachment or invokes a parser. */
export async function previewStoredData(tx:OntologyTransaction,workspace:string,information:LocalSourceResult,pagination?:LocalPreviewPageRequest,limit=19,dataSets?:StoredDataSetCache):Promise<DataPreviewResult>{
  const object=information.objects[0],target=pagination?.target;
  // Multiple uploads of the same content are provenance aliases, not additional data to sum.
  const unique=canonicalDataSources(object.files);
  const recent=localPreviewFiles(unique);
  if(target){const alias=object.files.find(file=>file.taskId===target.taskId&&file.fileId===target.fileId),index=alias?recent.findIndex(file=>sourceDataSetId(file)===sourceDataSetId(alias)):-1;if(alias&&index>=0)recent[index]={...recent[index],taskId:alias.taskId,fileId:alias.fileId};}
  const selected=target?recent.filter(file=>file.taskId===target.taskId&&file.fileId===target.fileId&&(file.tableSheets??file.tables.map(table=>table.sheet)).includes(target.sheet)):recent;
  if(target&&!selected.length)throw new DomainError('此本体没有对应的文件工作表来源。',404,'SOURCE_NOT_FOUND');
  const localData={...object,files:[] as LocalPreviewFile[],omittedFiles:Math.max(0,unique.length-recent.length)};
  const result:DataPreviewResult={revision:information.revision,mode:'local',modelVersion:null,objectId:object.objectId,status:'empty',message:'本体字段已入库，尚无文件数据行。',sources:[],localData};
  const activeSearch=pagination?.search??'';
  let remaining=250000;
  for(const file of selected){
    let id=sourceDataSetId(file);const dataset=dataSets?await cachedStoredDataSet(tx,workspace,id,dataSets):await storedDataSet(tx,workspace,id);if(dataset)id=dataset.id;
    const preview:LocalPreviewFile={...file,dataSetId:id,available:false,retrieval:'unavailable',message:'文件解析数据尚未入库，请先完成历史数据补录。',previewStatus:'unavailable',tables:[],excerpts:[]};localData.files.push(preview);
    if(!dataset||dataset.sha256!==file.sha256)continue;
    const sheets=target?[target.sheet]:file.tableSheets??file.tables.map(table=>table.sheet);
    for(const stored of dataset.metadata.tables.filter(table=>sheets.includes(table.sheet))){
      const {scope,...table}=stored,page=pagination?.page??1,pageSize=pagination?.pageSize??limit;
      // A search describes a filtered set, so the totals must come from the filter, not the saved row count.
      const totalRows=activeSearch?await countStoredRows(tx,workspace,id,table.sheet,activeSearch):table.dataRowCount!,totalPages=Math.max(1,Math.ceil(totalRows/pageSize));
      if(page>totalPages)throw new DomainError('页码超出此工作表的数据范围，请返回第一页。',422,'PREVIEW_PAGE_RANGE');
      const rows=await readStoredRows(tx,workspace,id,table.sheet,pageSize,(page-1)*pageSize,activeSearch);
      preview.tables.push({...table,rows:[...table.rows,...rows],sampledRows:rows.length+1,sampleLimit:pageSize+1,...(pagination?{pagination:{page,pageSize,totalRows,totalPages,scope}}:{})});
    }
    const excerpts=dataset.metadata.blocks.filter(block=>file.textBlockIds?.includes(block.id));
    if(excerpts.length)await assertStoredAssetEnabled(tx,workspace,id,'','document');
    preview.excerpts=excerpts.map(block=>({label:block.label,text:block.text.slice(0,2000)}));
    const size=JSON.stringify({tables:preview.tables,excerpts:preview.excerpts}).length;
    if(size>remaining){preview.tables=[];preview.excerpts=[];preview.message='本次数据页内容过大，请减少每页条数。';continue;}
    if(!preview.tables.length&&!preview.excerpts.length)continue;
    remaining-=size;preview.available=true;preview.previewStatus='saved';preview.retrieval='database';preview.message='读取数据库中已保存的解析数据；原文件不参与本次查询。';
  }
  if(selected.length){result.status=localData.files.some(file=>file.previewStatus!=='saved')?'unavailable':localData.files.some(file=>file.tables.some(table=>table.dataRowCount)||file.excerpts.some(block=>block.text.trim()))?'available':'empty';result.message=result.status==='unavailable'?'部分已关联的数据集暂不可读取。':'读取已入库文件数据，按同一数据集分页展示。';}
  return result;
}

/** Shared record access for data pages and ontology consumers; never reopens originals. */
export async function assertStoredAssetEnabled(tx:OntologyTransaction,workspace:string,datasetId:string,sheet:string,kind:'table'|'document'='table'):Promise<void>{
  const [setting]=await tx.execute(sql`select status from metaontoos_data.asset_settings where workspace_id=${workspace} and dataset_id=${datasetId} and kind=${kind} and sheet=${sheet}`) as unknown as {status:string}[];
  if(setting?.status==='disabled')throw new DomainError('此数据资产已停用，请先恢复资产。',409,'ASSET_DISABLED');
}
export async function readStoredRows(tx:OntologyTransaction,workspace:string,datasetId:string,sheet:string,limit:number,offset=0,search=''):Promise<RecognitionTable['rows']>{
  if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0)throw new DomainError('数据读取范围无效。',422,'INVALID_DATA_REQUEST');
  await assertStoredAssetEnabled(tx,workspace,datasetId,sheet);
  const pattern=search?`%${escapeLike(search)}%`:null;
  const rows=pattern?sql`select original_row as row,values from metaontoos_ontology.recognition_data_rows where workspace_id=${workspace} and dataset_id=${datasetId} and sheet=${sheet} and values::text ilike ${pattern} escape '\\' order by row_index limit ${limit} offset ${offset}`:sql`select original_row as row,values from metaontoos_ontology.recognition_data_rows where workspace_id=${workspace} and dataset_id=${datasetId} and sheet=${sheet} order by row_index limit ${limit} offset ${offset}`;
  return await tx.execute(rows) as unknown as RecognitionTable['rows'];
}
/** Counts the rows a search matches, so pagination totals describe the filtered set. */
export async function countStoredRows(tx:OntologyTransaction,workspace:string,datasetId:string,sheet:string,search=''):Promise<number>{
  await assertStoredAssetEnabled(tx,workspace,datasetId,sheet);
  const pattern=search?`%${escapeLike(search)}%`:null;
  const rows=pattern?sql`select count(*)::int as n from metaontoos_ontology.recognition_data_rows where workspace_id=${workspace} and dataset_id=${datasetId} and sheet=${sheet} and values::text ilike ${pattern} escape '\\'`:sql`select count(*)::int as n from metaontoos_ontology.recognition_data_rows where workspace_id=${workspace} and dataset_id=${datasetId} and sheet=${sheet}`;
  const [row]=await tx.execute(rows) as unknown as {n:number}[];
  return Number(row?.n??0);
}
