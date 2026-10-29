import {sql} from 'drizzle-orm';
import type {AuthorizationLease} from '../ontology-kernel/platform-authority.ts';
import {fail} from '../ontology-kernel/validation.ts';
import {leaseTx} from './snapshot.ts';
import type {StoredRun,CheckInput,MappingRun,MappingOutcome} from './contracts.ts';
export function publicRun(run:StoredRun,principalId:string):MappingRun {
 const i=run.input;return {id:run.id,revision:Number(run.revision),createdAt:new Date(run.created_at).toISOString(),updatedAt:new Date(run.updated_at).toISOString(),canAct:run.actor_id===principalId,plan:i.plan,source:i.source,graphRevision:i.graphRevision,status:run.status,summary:i.summary,issues:i.issues.slice(0,200).map(({keyDigest:_private,...issue})=>issue),issuesTruncated:i.issues.length>200,comparison:i.comparison,operationId:'mapping-'+run.id,outcome:run.outcome};
}
export class MappingRepository {
 async find(lease:AuthorizationLease,id:string,lock=false){const rows=await leaseTx(lease).execute(sql`select * from metaontoos_data.mapping_runs where workspace_id=${lease.workspaceId} and id=${id}::uuid ${lock?sql`for update`:sql``}`) as unknown as StoredRun[];return rows[0]??null;}
 async get(lease:AuthorizationLease,id:string,lock=false){const value=await this.find(lease,id,lock);if(!value)fail('MAPPING_RUN_NOT_FOUND');return value;}
 async insert(lease:AuthorizationLease,id:string,fingerprint:string,input:CheckInput){const rows=await leaseTx(lease).execute(sql`insert into metaontoos_data.mapping_runs(workspace_id,id,actor_id,fingerprint,input,status) values(${lease.workspaceId},${id}::uuid,${lease.principalId},${fingerprint},${JSON.stringify(input)}::jsonb,${input.issues.length?'blocked':'ready'}) returning *`) as unknown as StoredRun[];return rows[0]!;}
 async update(lease:AuthorizationLease,run:StoredRun,outcome:MappingOutcome,status:MappingRun['status']=outcome.state){const rows=await leaseTx(lease).execute(sql`update metaontoos_data.mapping_runs set revision=revision+1,status=${status},outcome=${JSON.stringify(outcome)}::jsonb,updated_at=now() where workspace_id=${lease.workspaceId} and id=${run.id}::uuid and revision=${Number(run.revision)} returning *`) as unknown as StoredRun[];if(!rows[0])fail('REVISION_CONFLICT');return rows[0];}
 async latestByAsset(lease:AuthorizationLease,assetIds:string[]){
  if(!assetIds.length)return [];
  const tx=leaseTx(lease),ids=sql.join(assetIds.map(id=>sql`${id}`),sql`, `);
  const rows=await tx.execute(sql`select distinct on (input->'plan'->>'assetId') input->'plan'->>'assetId' as asset_id,input->'plan'->>'typeId' as type_id,status,input->'summary'->>'issueCount' as issue_count,created_at from metaontoos_data.mapping_runs where workspace_id=${lease.workspaceId} and input->'plan'->>'assetId' in (${ids}) order by input->'plan'->>'assetId',created_at desc,id desc`) as unknown as {asset_id:string;type_id:string;status:string;issue_count:string;created_at:string|Date}[];
  return rows.map(row=>({assetId:row.asset_id,typeId:row.type_id,status:row.status as MappingRun['status'],issueCount:Number(row.issue_count??0),updatedAt:new Date(row.created_at).toISOString()}));
 }
 async list(lease:AuthorizationLease,page:number,pageSize:number,filter:{datasetId?:string;assetId?:string;status?:string}={}){const tx=leaseTx(lease);const where=sql`workspace_id=${lease.workspaceId}${filter.datasetId?sql` and input->'plan'->>'datasetId'=${filter.datasetId}`:sql``}${filter.assetId?sql` and input->'plan'->>'assetId'=${filter.assetId}`:sql``}${filter.status?sql` and status=${filter.status}`:sql``}`;const [count]=await tx.execute(sql`select count(*)::int as total from metaontoos_data.mapping_runs where ${where}`) as unknown as {total:number}[];const rows=await tx.execute(sql`select * from metaontoos_data.mapping_runs where ${where} order by created_at desc,id limit ${pageSize} offset ${(page-1)*pageSize}`) as unknown as StoredRun[];return {items:rows.map(r=>publicRun(r,lease.principalId)),page,pageSize,total:count!.total};}
}
