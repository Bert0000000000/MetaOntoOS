import postgres from 'postgres';
import {lockWorkspaceAssets} from './asset-lock.ts';
import {sql,type SQL} from 'drizzle-orm';
import {drizzle as postgresDrizzle,type PostgresJsDatabase} from 'drizzle-orm/postgres-js';
import type {RuntimeConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import * as schema from '../ontology/schema.ts';
import {normalizeSharedState,evaluateAccess} from '../shared/domain.ts';
import {actorSessionAge} from '../shared/actor-session.ts';
import type {SharedState,AccessDecision} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {OntologyModel} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {DataAsset,DataAssetDetail,DataAssetKind,DataCatalog,DataColumn,DataConsumer,DataRowPage,DataService} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import {assetIdentity,decodeAssetIdentity,catalogQuery,rowsQuery,assetUpdate,visibleColumns,projectRows,dataPermission} from './domain.ts';
import {assertStoredAssetEnabled,readStoredRows,sourceDataSetId} from './file-store.ts';

type Database=PostgresJsDatabase<typeof schema>;
interface AssetRow {dataset_id:string;sha256:string;created_at:Date|string;kind:DataAssetKind;sheet:string;structure:{columns?:{column:number;name:string;types?:Record<string,number>}[];scope?:string};row_count:number;name:string;source_name:string;description:string;status:'active'|'disabled';revision:number|string;updated_at:Date|string|null}
const records=<T>(value:unknown)=>value as T[];
const iso=(value:Date|string)=>new Date(value).toISOString();
const bounded=<T>(value:T):T=>{if(Buffer.byteLength(JSON.stringify(value),'utf8')>2*1024*1024)throw new DomainError('本次数据页内容过大，请减少每页条数。',422,'DATA_PAGE_TOO_LARGE');return value;};
const unavailable=()=>{throw new DomainError('数据资产不存在或不在当前工作区。',404,'DATA_ASSET_NOT_FOUND');};
const conflict=()=>{throw new DomainError('资产配置已更新，请重新读取并核对当前修改。',409,'REVISION_CONFLICT');};
function columns(row:AssetRow,hidden:string[]):DataColumn[]{return visibleColumns({columns:row.kind==='document'?[{column:1,name:'位置',types:{text:row.row_count}},{column:2,name:'原文',types:{text:row.row_count}}]:row.structure.columns??[]},hidden);}
function asset(row:AssetRow,_hidden:string[]):DataAsset{return {id:assetIdentity(row.dataset_id,row.kind,row.sheet),datasetId:row.dataset_id,kind:row.kind,sheet:row.sheet,name:row.name,description:row.description,sourceName:row.source_name,rowCount:Number(row.row_count),columnCount:columns(row,[]).length,status:row.status,revision:Number(row.revision),createdAt:iso(row.created_at),updatedAt:row.updated_at?iso(row.updated_at):null,scope:row.structure.scope==='original'?'original':'saved-sample'};}

/** Catalog entries come from persisted datasets, including sheets without ontology consumers. */
function catalog(workspace:string):SQL{return sql`with pieces as (
  select d.id as dataset_id,d.sha256,d.created_at,'table'::text as kind,t->>'sheet' as sheet,t-'rows' as structure,
    (select count(*)::int from metaontoos_ontology.recognition_data_rows r where r.workspace_id=${workspace} and r.dataset_id=d.id and r.sheet=t->>'sheet') as row_count
  from metaontoos_ontology.recognition_data_sets d cross join lateral jsonb_array_elements(coalesce(d.metadata->'tables','[]'::jsonb)) t where d.workspace_id=${workspace}
  union all
  select d.id,d.sha256,d.created_at,'document','',jsonb_build_object('columns','[]'::jsonb,'scope',coalesce(d.metadata->>'scope','saved-sample')),jsonb_array_length(d.metadata->'blocks')
  from metaontoos_ontology.recognition_data_sets d where d.workspace_id=${workspace} and jsonb_array_length(coalesce(d.metadata->'blocks','[]'::jsonb))>0
),named as (
  select p.*,coalesce((select f->>'name' from metaontoos_ontology.recognition_tasks t cross join lateral jsonb_array_elements(coalesce(t.payload->'files','[]'::jsonb)) f
    where t.workspace_id=${workspace} and f->>'sha256'=p.sha256 order by t.payload->>'createdAt',t.id,f->>'id' limit 1),'已保存文件') as source_name,
    coalesce(s.name,case when p.kind='table' then p.sheet else '正文资料' end) as name,coalesce(s.description,'') as description,
    coalesce(s.status,'active') as status,coalesce(s.revision,0) as revision,s.updated_at
  from pieces p left join metaontoos_data.asset_settings s on s.workspace_id=${workspace} and s.dataset_id=p.dataset_id and s.kind=p.kind and s.sheet=p.sheet
)`;
}

export class DataRepository implements Omit<DataService,'register'> {
  private readonly client:ReturnType<typeof postgres>;private readonly db:Database;
  constructor(private readonly config:RuntimeConfig,connection?:{client:ReturnType<typeof postgres>;db:Database}){this.client=connection?.client??postgres(config.databaseUrl,{max:4,onnotice:()=>{}});this.db=connection?.db??postgresDrizzle(this.client,{schema});}
  forActor(actor:{principalId:string;createdAt:string}):DataRepository{return new DataRepository({...this.config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt},{client:this.client,db:this.db});}
  private async transaction<T>(run:(tx:OntologyTransaction,state:SharedState,access:AccessDecision)=>Promise<T>,action:'read'|'write'='read'):Promise<T>{
    try{return await this.db.transaction(async tx=>{
      await tx.execute(sql`select set_config('metaontoos.workspace_id',${this.config.workspaceId},true),set_config('metaontoos.operator_id',${this.config.operatorId},true),set_config('statement_timeout','15000',true)`);
      const [row]=records<{state:SharedState}>(await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${this.config.workspaceId} for share`));
      if(!row)throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
      const state=normalizeSharedState(row.state),access=dataPermission(state,this.config,action);
      return bounded(await run(tx,state,access));
    },{isolationLevel:'repeatable read'});}catch(error){const failure=error as {code?:string;cause?:{code?:string}};if((failure.code??failure.cause?.code)==='40001')conflict();throw error;}
  }
  private async lookup(tx:OntologyTransaction,id:string):Promise<AssetRow>{
    const key=decodeAssetIdentity(id);
    const [row]=records<AssetRow>(await tx.execute(sql`${catalog(this.config.workspaceId)} select * from named where dataset_id=${key.datasetId} and kind=${key.kind} and sheet=${key.sheet}`));
    if(!row)unavailable();return row!;
  }
  list(input:unknown={}):Promise<DataCatalog>{
    const query=catalogQuery(input),pattern='%'+query.search.replace(/[\\%_]/g,'\\$&')+'%';
    const filter=sql`where (${query.kind??null}::text is null or kind=${query.kind??null}) and (${query.status??null}::text is null or status=${query.status??null}) and (name ilike ${pattern} or source_name ilike ${pattern} or sheet ilike ${pattern})`;
    return this.transaction(async(tx,_state,access)=>{
      const [count]=records<{total:number}>(await tx.execute(sql`${catalog(this.config.workspaceId)} select count(*)::int as total from named ${filter}`));
      const total=count!.total,totalPages=Math.max(1,Math.ceil(total/query.pageSize));
      if(query.page>totalPages)throw new DomainError('页码超出资产目录范围。',422,'DATA_PAGE_RANGE');
      const result=records<AssetRow>(await tx.execute(sql`${catalog(this.config.workspaceId)} select * from named ${filter} order by created_at,dataset_id,kind,sheet limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
      const [summary]=records<{datasets:number;assets:number;stored_rows:string|number}>(await tx.execute(sql`${catalog(this.config.workspaceId)} select count(distinct dataset_id)::int as datasets,count(*)::int as assets,coalesce(sum(case when kind='table' then row_count else 0 end),0) as stored_rows from named`));
      return {items:result.map(row=>asset(row,access.hiddenFields)),pagination:{page:query.page,pageSize:query.pageSize,total,totalPages},summary:{datasets:summary!.datasets,assets:summary!.assets,storedRows:Number(summary!.stored_rows)}};
    });
  }
  private async detail(tx:OntologyTransaction,state:SharedState,access:AccessDecision,row:AssetRow):Promise<DataAssetDetail>{
    const sourceRows=records<{task_id:string;file_id:string;name:string;entry:'upload'|'conversation';task_status:string;file_status:string;created_at:string;original_available:boolean;total_count:number|string}>(await tx.execute(sql`select count(*) over() as total_count,t.id as task_id,f->>'id' as file_id,f->>'name' as name,t.payload->>'entry' as entry,t.payload->>'status' as task_status,f->>'status' as file_status,t.payload->>'createdAt' as created_at,
      exists(select 1 from metaontoos_ontology.recognition_attachments a where a.workspace_id=${this.config.workspaceId} and a.task_id=t.id and a.id=f->>'id' and a.sha256=${row.sha256}) as original_available
      from metaontoos_ontology.recognition_tasks t cross join lateral jsonb_array_elements(coalesce(t.payload->'files','[]'::jsonb)) f where t.workspace_id=${this.config.workspaceId} and f->>'sha256'=${row.sha256} order by t.payload->>'createdAt',t.id,f->>'id' limit 100`));
    const permission=evaluateAccess(state,{subjectId:this.config.principalId??this.config.operatorId,resourceId:'ontology',action:'read',sessionAgeMinutes:actorSessionAge(this.config)},false);
    const consumersRestricted=permission.decision!=='allow'||permission.scope!=='all'||permission.hiddenFields.length>0;
    const consumers:DataConsumer[]=[];
    if(!consumersRestricted){
      const aliases=records<{id:string}>(await tx.execute(sql`select id from metaontoos_ontology.recognition_data_aliases where workspace_id=${this.config.workspaceId} and dataset_id=${row.dataset_id}`));
      const identities=new Set([row.dataset_id,...aliases.map(a=>a.id)]);
      const [snapshot]=records<{model:OntologyModel}>(await tx.execute(sql`select snapshot->'model' as model from metaontoos_ontology.workspaces where id=${this.config.workspaceId}`));
      const model=snapshot?.model;
      if(model){
        const matched=(ref:any,sheet?:string)=>ref&&identities.has(ref.dataSetId)&& (row.kind==='document'||(ref.sheet??sheet)===row.sheet);
        for(const object of model.working.objects){
          const count=model.working.bindings.filter((binding:any)=>binding.objectId===object.id&&matched(binding.assetRef,binding.sourceEntity)).length;
          if(count)consumers.push({objectId:object.id,name:object.name,version:null,bindingCount:count});
        }
        for(const release of model.releases){
          const source=release.localSource;
          if(release.publication==='formal'&&source&&source.files.some(file=>identities.has(sourceDataSetId(file))&&(row.kind==='document'?(file.textBlockIds?.length??0)>0:(file.tableSheets??file.tables.map(t=>t.sheet)).includes(row.sheet)))){
            consumers.push({objectId:release.objectId??source.objectId,name:release.objectName??source.objectName,version:release.version,bindingCount:1});
          }
        }
      }
    }
    const indexBuilds=records<{status:string;count:number}>(await tx.execute(sql`select status,count(*)::int as count from metaontoos_ontology.recognition_index_builds where workspace_id=${this.config.workspaceId} and dataset_ids @> ${JSON.stringify([row.dataset_id])}::jsonb group by status order by status`));
    let canEdit=false;try{dataPermission(state,this.config,'write');canEdit=access.hiddenFields.length===0;}catch(error){if(!(error instanceof DomainError)||error.status!==403)throw error;}
    const visible=columns(row,access.hiddenFields),all=columns(row,[]);
    return {asset:asset(row,access.hiddenFields),columns:visible,hiddenColumnCount:all.length-visible.length,canEdit,sources:sourceRows.map(s=>({taskId:s.task_id,fileId:s.file_id,name:s.name,entry:s.entry,taskStatus:s.task_status,fileStatus:s.file_status,createdAt:iso(s.created_at),originalAvailable:s.original_available})),omittedSources:Math.max(0,Number(sourceRows[0]?.total_count??0)-sourceRows.length),consumers:consumers.slice(0,100),consumersRestricted,omittedConsumers:Math.max(0,consumers.length-100),indexBuilds};
  }
  get(id:string):Promise<DataAssetDetail>{decodeAssetIdentity(id);return this.transaction(async(tx,state,access)=>this.detail(tx,state,access,await this.lookup(tx,id)));}
  rows(id:string,input:unknown={}):Promise<DataRowPage>{
    decodeAssetIdentity(id);const query=rowsQuery(input);
    return this.transaction(async(tx,_state,access)=>{
      const row=await this.lookup(tx,id),total=Number(row.row_count),totalPages=Math.max(1,Math.ceil(total/query.pageSize));
      await assertStoredAssetEnabled(tx,this.config.workspaceId,row.dataset_id,row.sheet,row.kind);
      if(query.page>totalPages)throw new DomainError('页码超出此数据资产的范围。',422,'DATA_PAGE_RANGE');
      const visible=columns(row,access.hiddenFields);
      if(!visible.length&&columns(row,[]).length)throw new DomainError('此数据资产没有可读取的字段。',403,'DATA_FIELDS_FORBIDDEN');
      if(!visible.length&&total)throw new DomainError('已保存的数据缺少可解释的结构，请核对来源。',422,'DATA_STRUCTURE_UNAVAILABLE');
      let result:{row:number;values:string[]}[];
      if(row.kind==='table')result=await readStoredRows(tx,this.config.workspaceId,row.dataset_id,row.sheet,query.pageSize,(query.page-1)*query.pageSize);
      else{
        const blocks=records<{row:number;label:string;text:string}>(await tx.execute(sql`select b.ordinality::int as row,b.value->>'label' as label,b.value->>'text' as text from metaontoos_ontology.recognition_data_sets d cross join lateral jsonb_array_elements(d.metadata->'blocks') with ordinality b(value,ordinality) where d.workspace_id=${this.config.workspaceId} and d.id=${row.dataset_id} order by b.ordinality limit ${query.pageSize} offset ${(query.page-1)*query.pageSize}`));
        result=blocks.map(b=>({row:b.row,values:[b.label,b.text]}));
      }
      return {assetId:id,columns:visible,rows:projectRows(result,visible),pagination:{...query,total,totalPages},scope:row.structure.scope==='original'?'original':'saved-sample'};
    });
  }
  save(id:string,value:unknown):Promise<DataAssetDetail>{
    decodeAssetIdentity(id);const input=assetUpdate(value);
    return this.transaction(async(tx,state,_access)=>{
      await lockWorkspaceAssets(tx,this.config.workspaceId,true);
      if(dataPermission(state,this.config).hiddenFields.length)throw new DomainError('资产配置修改需要完整的数据读取权限。',403,'FORBIDDEN');
      const row=await this.lookup(tx,id);if(Number(row.revision)!==input.revision)conflict();
      const changed=input.revision===0
        ?await tx.execute(sql`insert into metaontoos_data.asset_settings(workspace_id,dataset_id,kind,sheet,name,description,status,revision,updated_by) values(${this.config.workspaceId},${row.dataset_id},${row.kind},${row.sheet},${input.name},${input.description},${input.status},1,${this.config.principalId??this.config.operatorId}) on conflict do nothing returning revision`)
        :await tx.execute(sql`update metaontoos_data.asset_settings set name=${input.name},description=${input.description},status=${input.status},revision=revision+1,updated_at=now(),updated_by=${this.config.principalId??this.config.operatorId} where workspace_id=${this.config.workspaceId} and dataset_id=${row.dataset_id} and kind=${row.kind} and sheet=${row.sheet} and revision=${input.revision} returning revision`);
      if(!records(changed).length)conflict();
      return this.detail(tx,state,dataPermission(state,this.config),await this.lookup(tx,id));
    },'write');
  }
  close():Promise<void>{return this.client.end();}
}
