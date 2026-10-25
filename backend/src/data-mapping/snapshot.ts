import {sql} from 'drizzle-orm';
import type {AuthorizationLease} from '../ontology-kernel/platform-authority.ts';
import {canonicalDigest,fail} from '../ontology-kernel/validation.ts';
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
