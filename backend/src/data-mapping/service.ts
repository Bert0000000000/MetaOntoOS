import {sql} from 'drizzle-orm';
import type {RuntimeConfig} from '../config.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';
import {PlatformAuthority,type AuthorizationLease} from '../ontology-kernel/platform-authority.ts';
import {Neo4jKernelStore} from '../ontology-kernel/neo4j/store.ts';
import {SourceImportService,mappingAccess,mappingReadAccess,type SourceBatch} from '../ontology-kernel/source-import.ts';
import {KernelError,type KernelStore,type ObjectRecord,type ModelDefinition,type ObjectType,type RelationInput} from '../ontology-kernel/contracts.ts';
import {canonicalDigest,fail,sourceBatchId} from '../ontology-kernel/validation.ts';
import {restoreOntologyModel} from '../ontology-kernel/model-projection.ts';
import {compileRules,evaluateRules} from './rules.ts';
import {boundedSemanticResult} from '../ontology-kernel/platform-service.ts';
import {integrationUuid} from '../data/integration-records.ts';
import {MappingRepository,publicRun} from './repository.ts';
import {snapshot,assetSnapshot,lockSource,leaseTx} from './snapshot.ts';
import {validateMappingPlan,scanMapping,compareIssues,enumValueSets,assetMappingDatasetId,assetSnapshotRunId,relationBindings,relationValuesForRow,relationObjectId,mappingObjectId,mappingIdentityColumns} from './validation.ts';
import {assetIdentity,dataPermission} from '../data/domain.ts';
import {lockWorkspaceAssets} from '../data/asset-lock.ts';
import type {CheckInput,StoredRun,MappingOutcome,MappingPlan} from './contracts.ts';
import type {Candidate} from './contracts.ts';
import type {MappingContext} from '../../../frontend/packages/workbench/src/contracts/data-mapping.ts';
type Identity=PersistedCurrentSessionEvidence|undefined;
type Store=KernelStore&{initialize():Promise<void>};
/** Rules chosen in the plan run against the frozen rows; the model is the one already verified active. */
function ruleIssues(plan:MappingPlan,definition:ModelDefinition,type:ObjectType,objects:Candidate[],source:{sourceId?:string}|{assetId?:string}){
  if(!plan.ruleIds?.length)return [];
  return evaluateRules(compileRules(restoreOntologyModel(definition),type,plan.ruleIds),plan,objects,source);
}
/** What the UI may bind: identity and value rules can run, free-text business rules cannot. */
function ruleOptions(definition:ModelDefinition){
  try{
    const model=restoreOntologyModel(definition);
    return [
      ...model.working.identityRules.map(rule=>({id:String(rule.id),name:String(rule.name||rule.id),kind:'identity' as const,objectId:String(rule.objectId),executable:true})),
      ...model.working.valueRules.map(rule=>({id:String(rule.id),name:String(rule.name||rule.id),kind:'value' as const,objectId:String(rule.objectId),executable:true,requiresSourceIdentity:true})),
      ...model.working.rules.map(rule=>({id:String(rule.id),name:String(rule.name||rule.id),kind:'business' as const,objectId:String(rule.objectId),executable:false,reason:'自由文本表达式不在映射时执行'}))
    ];
  }catch{return [];}
}
/** Capture Graph's outcome before any PG status write or transaction cleanup can throw. */
export async function preserveMappingOutcome(run:(remember:(outcome:MappingOutcome)=>void)=>Promise<MappingOutcome>):Promise<MappingOutcome>{let known:MappingOutcome|undefined;try{return await run(outcome=>{if(outcome.state==='committed'||outcome.state==='unknown')known=outcome;});}catch(error){if(known)return known;throw error;}}
export class DataMappingService {
 private readonly authority:Pick<PlatformAuthority,'withLease'|'close'>;private initialized?:Promise<Store>;
 constructor(private readonly config:RuntimeConfig,authority?:Pick<PlatformAuthority,'withLease'|'close'>,private readonly repository=new MappingRepository(),private readonly makeStore:(config:NonNullable<RuntimeConfig['ontologyKernel']>)=>Store=c=>new Neo4jKernelStore(c)){this.authority=authority??new PlatformAuthority(config);}
 private ready(){if(!this.config.ontologyKernel)fail('KERNEL_UNAVAILABLE');if(!this.initialized){const pending=Promise.resolve().then(async()=>{const store=this.makeStore(this.config.ontologyKernel!);await store.initialize();return store;});this.initialized=pending;void pending.catch(()=>{if(this.initialized===pending)this.initialized=undefined;});}return this.initialized;}
 private async lease<T>(identity:Identity,run:(lease:AuthorizationLease,store:Store)=>Promise<T>){return this.authority.withLease(identity,async lease=>{await mappingReadAccess(lease);const store=await this.ready();const result=await run(lease,store);lease.assertUnexpired();return boundedSemanticResult(result);});}
 private batch(run:StoredRun,objects:ObjectRecord[]=[],relations:RelationInput[]=run.input.relations??[]):SourceBatch{return {id:run.id,actorId:run.actor_id,graphRevision:run.input.graphRevision,planDigest:run.input.planDigest,inputDigest:run.input.source.inputDigest,batchId:sourceBatchId({mappingRunId:run.id,planDigest:run.input.planDigest,inputDigest:run.input.source.inputDigest}),model:run.input.plan.model,expected:run.input.expected,objects,relations,digest:canonicalDigest({id:run.id,actorId:run.actor_id,input:run.input})};}
 async context(identity:Identity):Promise<MappingContext>{return this.lease(identity,async(lease,store)=>{
  const rows=await leaseTx(lease).execute(sql`select d.id as dataset_id,d.payload->>'name' as dataset_name,s.payload->>'name' as source_name,r.id as run_id,r.row_count,r.checkpoint,r.snapshot from metaontoos_data.integration_datasets d join metaontoos_data.http_sources s on s.workspace_id=d.workspace_id and s.id=d.source_id join metaontoos_data.integration_runs r on r.workspace_id=d.workspace_id and r.id=d.current_run_id where d.workspace_id=${lease.workspaceId} and d.payload->>'mode'='copy' and d.payload->>'status'='active' and s.payload->>'status'='active' and r.kind='sync' and r.status='succeeded' and r.complete=true order by d.created_at,d.id limit 200`) as unknown as any[];
  const targets=await store.transaction(lease.workspaceId,false,async tx=>{if(!tx.listPublishedModels)fail('KERNEL_UNAVAILABLE');const result:MappingContext['targets']=[];for(const record of await tx.listPublishedModels()){const d=record.definition,active=await tx.getActiveModel(d.modelId);if(active?.version===d.version&&active.digest===record.digest)result.push({model:active,objectTypes:d.objectTypes.map(t=>({id:t.id,properties:t.properties.map(p=>({id:p.id,kind:p.kind,required:p.required}))})),relationTypes:d.relationTypes.map(r=>({id:r.id,...(r.name!==undefined?{name:r.name}:{}),...(r.from!==undefined?{from:r.from}:{}),...(r.to!==undefined?{to:r.to}:{}),...(r.properties?.length?{properties:r.properties.map(p=>({id:p.id,kind:p.kind,required:p.required}))}:{}),roles:r.roles.map(role=>({id:role.id,objectTypeIds:role.objectTypeIds,min:role.min,max:role.max}))})),rules:ruleOptions(d)});}return result;});
  const assets=await assetSources(lease,this.config);
  return {canManage:true,sources:[...rows.map(r=>({kind:'http' as const,datasetId:r.dataset_id,datasetName:r.dataset_name,sourceName:r.source_name,runId:r.run_id,rowCount:r.row_count,columns:(r.checkpoint.columns.length?r.checkpoint.columns:r.snapshot.columns).map((c:any)=>({id:c.id,name:c.name}))})),...assets],targets};
 });}
 runs(identity:Identity,page=1,pageSize=20,filter:{datasetId?:string;assetId?:string;status?:string}={}){return this.lease(identity,lease=>this.repository.list(lease,page,pageSize,filter));}
 coverage(identity:Identity,assetIds:string[]){return this.lease(identity,lease=>this.repository.latestByAsset(lease,assetIds));}
 run(identity:Identity,id:string){integrationUuid(id);return this.lease(identity,async lease=>publicRun(await this.repository.get(lease,id),lease.principalId));}
  async check(identity:Identity,input:{requestId:string;plan:MappingPlan;previousRunId?:string}){const id=integrationUuid(input.requestId),plan=validateMappingPlan(input.plan);if(input.previousRunId)integrationUuid(input.previousRunId);const fingerprint=canonicalDigest(input);
   return this.lease(identity,async(lease,store)=>{
    // Hold the shared publication lock before reading the active model. A model publication takes
    // the exclusive form of this lock, so a check cannot insert a ready run for an old snapshot
    // after the publication guard has already looked for ready runs.
    await lockWorkspaceAssets(leaseTx(lease),lease.workspaceId);
    await leaseTx(lease).execute(sql`select pg_advisory_xact_lock(hashtextextended(${lease.workspaceId+':mapping:'+id},0))`);
   const old=await this.repository.find(lease,id);if(old){if(old.actor_id!==lease.principalId)fail('FORBIDDEN');if(old.fingerprint!==fingerprint)fail('OPERATION_CONFLICT');await mappingAccess(lease,this.batch(old));return publicRun(old,lease.principalId);}
   if(plan.assetId)await assertAssetAccess(lease,this.config);
   const frozen=plan.assetId?await assetSnapshot(lease,plan.assetId,plan.assetRevision!):await snapshot(lease,plan.datasetId,plan.sourceRunId);
   const checked=await store.transaction(lease.workspaceId,false,async tx=>{if(!tx.getDataRevision||!tx.getObjects)fail('BULK_STORE_REQUIRED');const graphRevision=await tx.getDataRevision(),model=await tx.getModel(plan.model),active=await tx.getActiveModel(plan.model.modelId);if(!model||model.status!=='published'||model.digest!==plan.model.digest||canonicalDigest(active)!==canonicalDigest(plan.model))fail('MODEL_NOT_ACTIVE');const type=model.definition.objectTypes.find(t=>t.id===plan.typeId);if(!type)fail('UNKNOWN_TYPE');
    const enums=enumValueSets(model.definition),scan=scanMapping(plan,type,frozen.columns,frozen.rows,enums);scan.issues.push(...ruleIssues(plan,model.definition,type,scan.objects,frozen.source));
    // Object-level failures are removed before relations resolve; relation-level failures are added
    // below and remove the whole row afterwards, so every row is either valid or counted once.
    scan.issues.sort((a,b)=>a.row-b.row);const invalidKeys=new Set(scan.issues.map(i=>i.keyDigest));scan.objects=scan.objects.filter(o=>!invalidKeys.has(o.keyDigest));
    // Relations resolve against objects already materialized from the same dataset. The foreign key
    // plus the target type determines the target object id, so no whole-graph lookup is needed.
    const relations:RelationInput[]=[];
    if(plan.relations?.length){
      const rawByRow=new Map(frozen.rows.map(row=>[row.row,row.values])),inBatch=new Set(scan.objects.map(object=>object.objectId));
      // One issue per row: the run summary counts rows, and the client rejects duplicate row numbers.
      const addRowIssue=(issue:{row:number;code:string;message:string;keyDigest?:string})=>{if(!scan.issues.some(existing=>existing.row===issue.row))scan.issues.push(issue);};
      for(const {binding,sourceRole,targetRole,valueSpecs} of relationBindings(plan,model.definition)){
        const foreignKeyIndex=frozen.columns.findIndex(column=>column.id===binding.foreignKeyColumnId);
        if(foreignKeyIndex<0||!frozen.columns.some(column=>column.id===binding.targetIdentityColumnId))fail('UNKNOWN_COLUMN');
        for(const spec of valueSpecs)if(!frozen.columns.some(column=>column.id===spec.columnId))fail('UNKNOWN_COLUMN');
        const pairs:{sourceObjectId:string;targetObjectId:string;row:number;keyDigest:string;foreignKey:string}[]=[],targetIds=new Set<string>();
        for(const object of scan.objects){
          const foreignKey=rawByRow.get(object.row)?.[foreignKeyIndex];
          if(typeof foreignKey!=='string'||!foreignKey.trim()||foreignKey!==foreignKey.trim()||foreignKey.length>512){addRowIssue({row:object.row,code:'UNRESOLVED_FOREIGN_KEY',message:'外键列为空或格式无效。',keyDigest:object.keyDigest});continue;}
          const targetObjectId=mappingObjectId(plan.datasetId,binding.targetTypeId,foreignKey);
          targetIds.add(targetObjectId);pairs.push({sourceObjectId:object.objectId,targetObjectId,row:object.row,keyDigest:object.keyDigest,foreignKey});
        }
        const existing=new Set((await tx.getObjects([...targetIds],binding.targetTypeId)).map(object=>object.objectId));
        for(const pair of pairs){
          if(!existing.has(pair.targetObjectId)&&!inBatch.has(pair.targetObjectId)){addRowIssue({row:pair.row,code:'UNRESOLVED_FOREIGN_KEY',message:'外键指向的目标对象不存在；请先用同一数据源映射该目标类型。',keyDigest:pair.keyDigest});continue;}
          // Relation properties are converted here, from the same frozen row as the object values.
          // A missing required value or failed conversion blocks the row instead of dropping the edge.
          let values:Record<string,string|number|boolean>|undefined;
          try{values=relationValuesForRow(valueSpecs,rawByRow.get(pair.row)??[],frozen.columns,enums);}
          catch(error){if(!(error instanceof KernelError))throw error;addRowIssue({row:pair.row,code:error.code,message:'关系属性值缺失或无法转换，请修正来源后重新同步。',keyDigest:pair.keyDigest});continue;}
          relations.push({relationId:relationObjectId(plan.datasetId,binding.relationId,pair.sourceObjectId,pair.foreignKey),model:plan.model,typeId:binding.relationId,...(values?{values}:{}),participants:[{roleId:sourceRole.id,objectId:pair.sourceObjectId},{roleId:targetRole.id,objectId:pair.targetObjectId}],authority:{kind:'platform'}});
        }
      }
      scan.issues.sort((a,b)=>a.row-b.row);
    }
    const blockedRows=new Set(scan.issues.map(issue=>issue.row));scan.objects=scan.objects.filter(object=>!blockedRows.has(object.row));
    const current=new Map((await tx.getObjects(scan.objects.map(o=>o.objectId),plan.typeId)).map(o=>[o.objectId,o])),expected:CheckInput['expected']=[];
    for(const object of scan.objects){const previous=current.get(object.objectId);if(previous&&(!previous.source||previous.source.datasetId!==plan.datasetId||previous.typeId!==plan.typeId||previous.source.keyDigest!==object.keyDigest)){scan.issues.push({row:object.row,keyDigest:object.keyDigest,code:'SOURCE_OWNERSHIP_CONFLICT',message:'此行的对象已被其他权威来源占用。'});continue;}expected.push({objectId:object.objectId,revision:previous?.revision??0,fields:[...new Set([...Object.keys(object.values),...Object.keys(previous?.values??{})])]});}
    if(scan.issues.some(issue=>issue.code==='SOURCE_OWNERSHIP_CONFLICT')){const conflicted=new Set(scan.issues.map(issue=>issue.row));scan.objects=scan.objects.filter(object=>!conflicted.has(object.row));}
    scan.issues.sort((a,b)=>a.row-b.row);
    if(graphRevision!==await tx.getDataRevision())fail('REVISION_CONFLICT');return {scan,expected,graphRevision,relations};});
   let comparison:CheckInput['comparison']=null;if(input.previousRunId){const previous=await this.repository.get(lease,input.previousRunId);const p=previous.input.plan,identity=JSON.stringify(mappingIdentityColumns(plan));if(p.datasetId!==plan.datasetId||p.model.modelId!==plan.model.modelId||p.typeId!==plan.typeId||JSON.stringify(mappingIdentityColumns(p))!==identity)fail('PREVIOUS_RUN_MISMATCH');comparison=compareIssues(previous.id,previous.input.issues,checked.scan);}
   const data:CheckInput={plan,source:frozen.source,graphRevision:checked.graphRevision,summary:{totalRows:frozen.rows.length,validRows:checked.scan.objects.length,issueCount:checked.scan.issues.length,createCount:checked.expected.filter(e=>e.revision===0).length,updateCount:checked.expected.filter(e=>e.revision>0).length},issues:checked.scan.issues,expected:checked.expected,relations:checked.relations,comparison,planDigest:canonicalDigest(plan)};
   await mappingAccess(lease,{actorId:lease.principalId,expected:data.expected,relations:data.relations??[]});return publicRun(await this.repository.insert(lease,id,fingerprint,data),lease.principalId);
  });
 }
 apply(identity:Identity,id:string,revision:number){return this.execute(identity,id,revision,false);}
 reconcile(identity:Identity,id:string,revision:number){return this.execute(identity,id,revision,true);}
  private execute(identity:Identity,id:string,revision:number,reconcile:boolean):Promise<MappingOutcome>{integrationUuid(id);return preserveMappingOutcome(async remember=>this.lease(identity,async(lease,store)=>{
   // Applying or reconciling changes a ready run's status. Serialise the whole transaction with the
   // publication guard so it either sees this run before apply or waits until apply has finished.
   await lockWorkspaceAssets(leaseTx(lease),lease.workspaceId);
   const hint=await this.repository.get(lease,id);if(!hint.input.plan.assetId)await lockSource(lease,hint.input.plan.datasetId);const run=await this.repository.get(lease,id,true),batch=this.batch(run),engine=new SourceImportService(store);await mappingAccess(lease,batch);if(run.input.plan.assetId)await assertAssetAccess(lease,this.config);
  if(Number(run.revision)!==revision){const prior=await engine.findCommitted(lease,batch);if(prior){remember(prior);return prior;}return {state:'conflict',operationId:'mapping-'+id,code:'REVISION_CONFLICT',actualRevision:Number(run.revision)};}
  let outcome:MappingOutcome;
  if(reconcile){outcome=await engine.reconcile(lease,batch);}
  else{
   const prior=await engine.findCommitted(lease,batch);if(prior){outcome=prior;}
   else if(run.status!=='ready'){return {state:'rejected',operationId:'mapping-'+id,code:run.status==='unknown'?'RECONCILIATION_REQUIRED':'MAPPING_NOT_READY'};}
   else{try{const frozen=run.input.plan.assetId?await assetSnapshot(lease,run.input.plan.assetId,run.input.plan.assetRevision!):await snapshot(lease,run.input.plan.datasetId,run.input.plan.sourceRunId);if(canonicalDigest(frozen.source)!==canonicalDigest(run.input.source))fail('SOURCE_CHANGED');
    const model=await store.transaction(lease.workspaceId,false,tx=>tx.getModel(run.input.plan.model));const type=model?.definition.objectTypes.find(t=>t.id===run.input.plan.typeId);if(!type)fail('MODEL_NOT_ACTIVE');const scan=scanMapping(run.input.plan,type,frozen.columns,frozen.rows,enumValueSets(model!.definition));scan.issues.push(...ruleIssues(run.input.plan,model!.definition,type,scan.objects,frozen.source));if(scan.issues.length)fail('MAPPING_QUALITY_CHANGED');
    const objects=scan.objects.map(({row,keyDigest,...object})=>({...object,revision:(run.input.expected.find(e=>e.objectId===object.objectId)?.revision??-1)+1,source:run.input.plan.assetId?{kind:'file-asset' as const,datasetId:run.input.plan.datasetId,assetId:run.input.plan.assetId,row,keyDigest,inputDigest:frozen.source.inputDigest,mappingRunId:id,batchId:batch.batchId,planDigest:run.input.planDigest}:{kind:'http-snapshot' as const,datasetId:run.input.plan.datasetId,sourceId:(frozen.source as {sourceId:string}).sourceId,runId:run.input.plan.sourceRunId,row,keyDigest,inputDigest:frozen.source.inputDigest,mappingRunId:id,batchId:batch.batchId,planDigest:run.input.planDigest}}));outcome=await engine.apply(lease,{...batch,objects,relations:run.input.relations??[]});
   }catch(error){if(!(error instanceof KernelError))throw error;outcome={state:error.code==='REVISION_CONFLICT'?'conflict':'rejected',operationId:'mapping-'+id,code:error.code};}}
  }
  remember(outcome);await this.repository.update(lease,run,outcome,reconcile&&outcome.state==='rejected'&&outcome.code==='NOT_COMMITTED'?'not_committed':outcome.state);return outcome;
 }));}
 close(){return this.authority.close();}
}

async function assertAssetAccess(lease:AuthorizationLease,config:RuntimeConfig){
 try{
  const [shared]=await leaseTx(lease).execute(sql`select state from metaontoos_shared.workspaces where id=${lease.workspaceId} for key share`) as unknown as {state:any}[];
  if(!shared)fail('AUTHORIZATION_UNAVAILABLE');const access=dataPermission(shared.state,{...config,principalId:lease.principalId},'read');
  if(access.hiddenFields.length)fail('FORBIDDEN');
 }catch(error){if(error instanceof KernelError)throw error;fail('FORBIDDEN');}
}
/** File assets are offered only with complete data read scope; hidden fields are never materialized. */
async function assetSources(lease:AuthorizationLease,config:RuntimeConfig):Promise<MappingContext['sources']>{
 try{
  const [shared]=await leaseTx(lease).execute(sql`select state from metaontoos_shared.workspaces where id=${lease.workspaceId} for key share`) as unknown as {state:any}[];
  if(!shared)return[];const access=dataPermission(shared.state,{...config,principalId:lease.principalId},'read');
  if(access.hiddenFields.length)return[];
 }catch{return[];}
 const rows=await leaseTx(lease).execute(sql`select d.id as dataset_id,t->>'sheet' as sheet,coalesce(s.name,t->>'sheet') as name,coalesce(s.revision,0) as revision,(select count(*)::int from metaontoos_ontology.recognition_data_rows r where r.workspace_id=${lease.workspaceId} and r.dataset_id=d.id and r.sheet=t->>'sheet') as row_count,coalesce(t->'columns','[]'::jsonb) as columns from metaontoos_ontology.recognition_data_sets d cross join lateral jsonb_array_elements(coalesce(d.metadata->'tables','[]'::jsonb)) t left join metaontoos_data.asset_settings s on s.workspace_id=${lease.workspaceId} and s.dataset_id=d.id and s.kind='table' and s.sheet=t->>'sheet' where d.workspace_id=${lease.workspaceId} and coalesce(s.status,'active')='active' order by d.created_at,d.id limit 200`) as unknown as {dataset_id:string;sheet:string|null;name:string|null;revision:number|string;row_count:number;columns:{column:number;name:string}[]}[];
 return rows.filter(r=>r.sheet&&r.row_count>=1&&r.row_count<=2000&&Array.isArray(r.columns)&&r.columns.length>0&&r.columns.every(c=>Number.isSafeInteger(c.column)&&c.column>0)).map(r=>{
  const assetId=assetIdentity(r.dataset_id,'table',r.sheet!),revision=Number(r.revision);
  return {kind:'asset' as const,datasetId:assetMappingDatasetId(assetId),datasetName:r.name??r.sheet!,sourceName:'文件上传',runId:assetSnapshotRunId(assetId,revision),assetId,assetRevision:revision,rowCount:r.row_count,columns:r.columns.map(c=>({id:'column-'+c.column,name:String(c.name??'')}))};
 });
}
