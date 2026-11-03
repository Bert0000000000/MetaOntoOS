import {sql} from 'drizzle-orm';
import type {AuthorizationLease} from '../ontology-kernel/platform-authority.ts';
import {canonicalDigest,fail} from '../ontology-kernel/validation.ts';
import {decodeAssetIdentity} from '../data/domain.ts';
import type {DatasetRow,SourceRow,RunRow} from '../data/integration-records.ts';
export function leaseTx(lease:AuthorizationLease){if(!lease.transaction)fail('AUTHORIZATION_UNAVAILABLE');return lease.transaction;}
export async function lockSource(lease:AuthorizationLease,datasetId:string){
 const tx=leaseTx(lease),w=lease.workspaceId;
 const [hint]=await tx.execute(sql`select source_id from metaontoos_data.integration_datasets where workspace_id=${w} and id=${datasetId}`) as unknown as {source_id:string}[];if(!hint)fail('DATASET_NOT_FOUND');
 const [source]=await tx.execute(sql`select * from metaontoos_data.http_sources where workspace_id=${w} and id=${hint.source_id}::uuid for share`) as unknown as SourceRow[];
 const [dataset]=await tx.execute(sql`select * from metaontoos_data.integration_datasets where workspace_id=${w} and id=${datasetId} for share`) as unknown as DatasetRow[];
 if(!source||!dataset||dataset.source_id!==source.id)fail('SOURCE_CHANGED');return {source,dataset};
}
export async function snapshot(lease:AuthorizationLease,datasetId:string,runId:string){
 const {source,dataset}=await lockSource(lease,datasetId),tx=leaseTx(lease);
 if(source.payload.status!=='active'||dataset.payload.status!=='active'||dataset.payload.mode!=='copy'||dataset.current_run_id!==runId)fail('SOURCE_NOT_CURRENT');
 const [run]=await tx.execute(sql`select * from metaontoos_data.integration_runs where workspace_id=${lease.workspaceId} and id=${runId}::uuid for share`) as unknown as RunRow[];
 if(!run||run.dataset_id!==datasetId||run.kind!=='sync'||run.status!=='succeeded'||!run.complete||run.row_count>2000)fail('SOURCE_INCOMPLETE');
 const columns=run.checkpoint.columns.length?run.checkpoint.columns:run.snapshot.columns;
 const rows=await tx.execute(sql`select row_index as row,values from metaontoos_data.integration_run_rows where workspace_id=${lease.workspaceId} and run_id=${runId}::uuid order by row_index limit 2001`) as unknown as {row:number;values:string[]}[];
 if(rows.length!==run.row_count||rows.some((r,i)=>r.row!==i+1||!Array.isArray(r.values)||r.values.length!==columns.length))fail('SOURCE_INCOMPLETE');
 return {columns,rows,source:{sourceId:source.id,datasetRevision:Number(dataset.revision),sourceRevision:Number(source.revision),rowCount:run.row_count,inputDigest:canonicalDigest({columns,rows})}};
}
/** Freeze one uploaded worksheet exactly as saved; the asset revision is the only mutable fact. */
export async function assetSnapshot(lease:AuthorizationLease,assetId:string,revision:number){
 const {datasetId,kind,sheet}=decodeAssetIdentity(assetId);if(kind!=='table')fail('SOURCE_INCOMPLETE');
 const tx=leaseTx(lease),w=lease.workspaceId;
 const [setting]=await tx.execute(sql`select status,revision from metaontoos_data.asset_settings where workspace_id=${w} and dataset_id=${datasetId} and kind='table' and sheet=${sheet} for share`) as unknown as {status:string;revision:number|string}[];
 if(setting?.status==='disabled')fail('SOURCE_INCOMPLETE');
 const [dataset]=await tx.execute(sql`select metadata from metaontoos_ontology.recognition_data_sets where workspace_id=${w} and id=${datasetId} for share`) as unknown as {metadata:{tables?:{sheet?:string;columns?:{column:number;name:string}[]}[]}}[];
 const table=(dataset?.metadata.tables??[]).find(item=>item.sheet===sheet),raw=table?.columns??[];
 if(!table||!raw.length||raw.some(column=>!Number.isSafeInteger(column.column)||column.column<1))fail('SOURCE_INCOMPLETE');
 const columns=raw.map(column=>({id:'column-'+column.column,name:String(column.name??'')}));
 // Stored values are padded to the sheet width and indexed by absolute column, so a selection
 // starting after column 1 is a sparse slice of a wider array. Normalize to a dense array
 // aligned with `columns` before any length or positional checks downstream.
 const lastColumn=Math.max(...raw.map(column=>column.column));
 // `original_row` is the spreadsheet's own row number, so a sheet with a header starts at 2.
 // Completeness is a property of `row_index`, which counts the stored data rows from 1.
 const stored=await tx.execute(sql`select row_index,original_row as row,values from metaontoos_ontology.recognition_data_rows where workspace_id=${w} and dataset_id=${datasetId} and sheet=${sheet} order by row_index limit 2001`) as unknown as {row_index:number;row:number;values:string[]}[];
 if(stored.length>2000)fail('MAPPING_INPUT_TOO_LARGE');
 if(stored.some((row,index)=>row.row_index!==index+1||!Array.isArray(row.values)||row.values.length<lastColumn))fail('SOURCE_INCOMPLETE');
 const rows=stored.map(({row,values})=>({row,values:raw.map(column=>values[column.column-1]??'')}));
 const current=Number(setting?.revision??0);if(current!==revision)fail('SOURCE_NOT_CURRENT');
 return {columns,rows,source:{assetId,assetRevision:current,rowCount:rows.length,inputDigest:canonicalDigest({columns,rows})}};
}
