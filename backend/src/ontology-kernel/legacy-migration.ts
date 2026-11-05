import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {normalizeOntologyModel} from '../../../frontend/packages/workbench/src/services/modeling-helpers.ts';
import type {ModelDefinition,ModelRecord} from './contracts.ts';
import {projectOntologyModel} from './model-projection.ts';
import {canonicalDigest} from './validation.ts';

/** Version identifier of the dry-run contract in this module; the CLI prints it in the report. */
export const CONSOLIDATION_TOOL='migrate-ontology-legacy-to-kernel@0.1.0';
export const REPORT_SCHEMA_VERSION=1 as const;

export type MigrationState=
 |'already-consolidated'
 |'needs-publish'
 |'needs-activation'
 |'needs-mirror'
 |'needs-mirror-with-draft'
 |'blocked-diverged'
 |'blocked-drift'
 |'blocked-invalid';

export type PlannedCommandKind='saveModel'|'publishModel'|'activateModel';

export interface PgSourceInput {
 /** Workspace whose legacy model is being consolidated. */
 workspaceId:string;
 /** `metaontoos_ontology.workspaces.revision` (CAS anchor), not the frozen snapshot revision. */
 revision:number;
 snapshot:OntologySnapshot;
 pendingIntents:Array<{revision:number;status:string;digest:string|null;payloadPresent:boolean}>;
 archived?:{modelHistoryRevisions:number|null;drafts:number|null;recognitionTasks:number|null};
}

export interface KernelRecordInput {
 revision:number;
 status:ModelRecord['status'];
 digest:string;
 definition?:ModelDefinition;
}

export interface KernelViewInput {
 namespace:string;
 workspaceId:string;
 dataRevision:string;
 models:Array<{modelId:string;version:string;currentRevision:number}>;
 active:{modelId:string;version:string;digest:string}|null;
 /** Records grouped by `modelId@version`, newest revision first. */
 records:Record<string,KernelRecordInput[]>;
}

export interface MappingCount {source:number;projected?:number;inSections?:number}
export interface InvariantCheck {code:string;checked:true;result:'pass'|'fail'|'info';detail?:string}
export interface PlannedCommand {kind:PlannedCommandKind;operationId:string;expectedRevision:number;payloadDigest?:string;note?:string}
export interface AbortCondition {code:string;detail:string}

export interface MigrationReport {
 schemaVersion:1;
 generatedAt:string;
 mode:'dry-run';
 tool:string;
 source:{
  workspaceId:string;revision:number;snapshotRevision:number|null;snapshotUpdatedAt:string|null;
  snapshotBytes:number;sourceDigest:string|null;normalized:boolean;
 };
 target:{
  namespace:string;workspaceId:string;dataRevision:string;
  models:Array<{modelId:string;version:string;currentRevision:number}>;
  active:{modelId:string;version:string;digest:string}|null;
  pendingIntents:number;
 };
 state:MigrationState;
 mapping:{
  counts:Record<string,MappingCount>;
  differences:string[];
  unmappedFields:Array<{path:string;reason:string;preservedIn:string}>;
  invariantChecks:InvariantCheck[];
 };
 archiveOnly:{
  releases:Array<{version:string;objectId:string|null;publication:string|null;publishedAt:string|null}>;
  modelHistoryRevisions:number|null;
  drafts:number|null;
  recognition:{tasks:number|null};
 };
 versionPolicy:{
  modelId:string;baselineVersion:string;plannedVersion:string|null;reason:string;
 };
 plannedCommands:PlannedCommand[];
 idempotency:{
  operationIdScheme:string;
  existingOperationMarkers:Array<{operationId:string;kind:string}>;
 };
 checks:Array<{code:string;level:'pass'|'info'|'block';detail:string}>;
 abortConditions:AbortCondition[];
 writesPerformed:0;
 result:'ready'|'no-op'|'blocked'|'error';
}

const recordKey=(modelId:string,version:string)=>modelId+'@'+version;
const latest=(records:KernelRecordInput[]) => records.length?[...records].sort((left,right)=>right.revision-left.revision)[0]!:null;

function definitionDigest(definition:ModelDefinition):string{return canonicalDigest(definition);}

function propertyCount(model:ReturnType<typeof normalizeOntologyModel>):number{
 return model.working.objects.reduce((total,object)=>total+(Array.isArray(object.properties)?object.properties.length:0),0);
}

function unique(values:string[]):boolean{return new Set(values).size===values.length;}

/** Invariants the kernel does not re-check after the typed-core projection; the report must name them. */
export function checkLegacyInvariants(model:ReturnType<typeof normalizeOntologyModel>):InvariantCheck[]{
 const checks:InvariantCheck[]=[];
 const objects=model.working.objects;
 const objectIds=new Set(objects.map(object=>object.id));
 checks.push({code:'OBJECT_ID_UNIQUENESS',checked:true,result:unique(objects.map(object=>object.id))?'pass':'fail'});
 checks.push({code:'KEY_UNIQUENESS',checked:true,result:unique(objects.map(object=>object.key))?'pass':'fail'});
 const propertyIds=objects.flatMap(object=>(Array.isArray(object.properties)?object.properties:[]).map(property=>object.id+'\0'+property.id));
 checks.push({code:'PROPERTY_ID_UNIQUENESS',checked:true,result:unique(propertyIds)?'pass':'fail'});
 checks.push({code:'PARENT_EXISTENCE',checked:true,result:objects.every(object=>!object.parentId||objectIds.has(object.parentId))?'pass':'fail'});
 const parentByObject=new Map(objects.map(object=>[object.id,object.parentId??'']));
 let acyclic=true;
 for(const object of objects){const seen=new Set<string>();let cursor=object.parentId??'';while(cursor){if(seen.has(cursor)||!objectIds.has(cursor)){acyclic=cursor!==object.id?acyclic:false;break;}seen.add(cursor);cursor=parentByObject.get(cursor)??'';}}
 checks.push({code:'PARENT_ACYCLIC',checked:true,result:acyclic?'pass':'fail'});
 const relations=model.working.relations as Array<{id?:unknown;from?:unknown;to?:unknown}>;
 checks.push({code:'RELATION_ENDPOINTS',checked:true,result:relations.every(relation=>typeof relation.from==='string'&&typeof relation.to==='string'&&objectIds.has(relation.from)&&objectIds.has(relation.to))?'pass':'fail'});
 const knownOrigins=new Set(['source','platform','computed','manual','imported']);
 const origins=objects.flatMap(object=>(Array.isArray(object.properties)?object.properties:[]).map(property=>String(property.origin??'source')));
 checks.push({code:'ORIGIN_ENUM',checked:true,result:origins.every(origin=>knownOrigins.has(origin))?'pass':'info',detail:origins.filter(origin=>!knownOrigins.has(origin)).slice(0,10).join(',')||undefined});
 const references=objects.flatMap(object=>(Array.isArray(object.properties)?object.properties:[]).filter(property=>property.type==='reference'));
 const referenceTargets=[...references.flatMap(property=>[property.referenceObjectId,property.targetObjectId].filter((value):value is string=>typeof value==='string'))];
 checks.push({code:'REFERENCE_TARGET',checked:true,result:referenceTargets.every(targetId=>objectIds.has(targetId))?'pass':'fail',detail:referenceTargets.filter(targetId=>!objectIds.has(targetId)).slice(0,10).join(',')||undefined});
 const semanticItems=Array.isArray(model.semantics?.items)?model.semantics.items:[];
 const semanticIds=new Set(semanticItems.map(item=>item.id));
 const objectPins=objects.flatMap(object=>((object as {semanticRefs?:Array<{semanticId?:unknown}>}).semanticRefs??[]).map(reference=>reference.semanticId).filter((value):value is string=>typeof value==='string'));
 const propertyPins=objects.flatMap(object=>(Array.isArray(object.properties)?object.properties:[]).flatMap(property=>[property.semanticId,property.unitSemanticId,property.enumSemanticId])).filter((value):value is string=>typeof value==='string');
 const pins=[...objectPins,...propertyPins];
 checks.push({code:'SEMANTIC_PINS',checked:true,result:pins.every(pin=>semanticIds.has(pin))?'pass':'fail',detail:[...new Set(pins.filter(pin=>!semanticIds.has(pin)))].slice(0,10).join(',')||undefined});
 const releaseObjectIds=(Array.isArray(model.releases)?model.releases:[]).flatMap(release=>release.objectId?[release.objectId]:[]);
 checks.push({code:'RELEASE_OBJECT_REFERENCE',checked:true,result:releaseObjectIds.every(objectId=>objectIds.has(objectId))?'pass':'info',detail:releaseObjectIds.filter(objectId=>!objectIds.has(objectId)).slice(0,10).join(',')||undefined});
 return checks;
}

export function countMapping(model:ReturnType<typeof normalizeOntologyModel>,definition:ModelDefinition):{counts:Record<string,MappingCount>;projectedOk:boolean}{
 const properties=propertyCount(model);
 const projectedProperties=definition.objectTypes.reduce((total,type)=>total+type.properties.length,0);
 const projectedRoles=definition.relationTypes.reduce((total,type)=>total+type.roles.length,0);
 const projectedRelationProperties=definition.relationTypes.reduce((total,type)=>total+(type.properties?.length??0),0);
 const working=model.working;
 const count=(value:unknown)=>Array.isArray(value)?value.length:0;
 const sections=(definition.sections??{}) as Record<string,unknown>;
 const source=(sections.source??{}) as Record<string,unknown>;
 const sectionWorking=(source.working??{}) as Record<string,unknown>;
 const inSections=(key:string)=>count(sectionWorking[key]);
 return {
  projectedOk:projectedProperties===properties&&(working.relations.length===0||projectedRoles===working.relations.length*2),
  counts:{
   objectTypes:{source:working.objects.length,projected:definition.objectTypes.length},
   properties:{source:properties,projected:projectedProperties},
   relationTypes:{source:working.relations.length,projected:definition.relationTypes.length},
   relationProperties:{source:countsRelationProperties(working.relations),projected:projectedRelationProperties},
   roles:{source:working.relations.length*2,projected:projectedRoles},
   actions:{source:count(working.actions),inSections:inSections('actions')},
   flows:{source:count(working.flows),inSections:inSections('flows')},
   bindings:{source:count(working.bindings),inSections:inSections('bindings')},
   rules:{source:count(working.rules),inSections:inSections('rules')},
   identityRules:{source:count(working.identityRules),inSections:inSections('identityRules')},
   valueRules:{source:count(working.valueRules),inSections:inSections('valueRules')},
   measures:{source:count(working.measures),inSections:inSections('measures')},
   semanticsItems:{source:Array.isArray(model.semantics?.items)?model.semantics.items.length:0,inSections:Array.isArray((source.semantics as {items?:unknown}|undefined)?.items)?((source.semantics as {items:unknown[]}).items.length):0},
   sources:{source:count(model.sources),inSections:count(source.sources)},
  },
 };
}

function countsRelationProperties(relations:unknown):number{
 return (Array.isArray(relations)?relations:[]).reduce((total,relation)=>total+(relation&&typeof relation==='object'&&Array.isArray((relation as {properties?:unknown[]}).properties)?(relation as {properties:unknown[]}).properties.length:0),0);
}

/** Expected command ids are stable per source revision, so a repeated dry-run/apply resolves the same markers. */
function operationId(workspaceId:string,revision:number,kind:PlannedCommandKind):string{
 return 'consolidate:'+workspaceId+':'+revision+':'+kind+':v1';
}

function releaseSummary(model:ReturnType<typeof normalizeOntologyModel>):MigrationReport['archiveOnly']['releases']{
 return (Array.isArray(model.releases)?model.releases:[]).map(release=>({
  version:String(release.version??''),
  objectId:typeof release.objectId==='string'?release.objectId:null,
  publication:typeof release.publication==='string'?release.publication:null,
  publishedAt:typeof release.publishedAt==='string'?release.publishedAt:null,
 }));
}

/**
 * Pure dry-run decision for one legacy workspace.
 *
 * The caller supplies already-read PostgreSQL and Neo4j views; this function performs no I/O, so the
 * state machine and the planned command ids can be unit tested without a database or a graph.
 */
export function evaluateConsolidation(source:PgSourceInput,kernel:KernelViewInput,generatedAt=new Date().toISOString()):MigrationReport{
 // The frozen snapshot is projected exactly as the mirror bridge projected it (`projectOntologyModel(
 // snapshot.model, …)`, without normalization): adding an empty collection here would change
 // `sections.source` and therefore the digest, making an already-consolidated model look diverged.
 const rawModel=source.snapshot.model;
 const model=normalizeOntologyModel(rawModel);
 const snapshotRevision=Number.isSafeInteger(source.snapshot.revision)?source.snapshot.revision:null;
 const pending=source.pendingIntents.filter(intent=>intent.status==='pending');
 const checks:MigrationReport['checks']=[];
 const abort:AbortCondition[]=[];
 const targetVersion=String(source.revision),modelId=source.workspaceId;
 const base={
  schemaVersion:REPORT_SCHEMA_VERSION,
  generatedAt,
  mode:'dry-run' as const,
  tool:CONSOLIDATION_TOOL,
  source:{
   workspaceId:source.workspaceId,
   revision:source.revision,
   snapshotRevision,
   snapshotUpdatedAt:typeof source.snapshot.updatedAt==='string'?source.snapshot.updatedAt:null,
   snapshotBytes:Buffer.byteLength(JSON.stringify(source.snapshot),'utf8'),
   sourceDigest:null as string|null,
   normalized:true,
  },
  target:{
   namespace:kernel.namespace,
   workspaceId:kernel.workspaceId,
   dataRevision:kernel.dataRevision,
   models:kernel.models.filter(entry=>entry.modelId===modelId),
   active:kernel.active&&kernel.active.modelId===modelId?kernel.active:null,
   pendingIntents:pending.length,
  },
 };
 const defineEmpty=(state:MigrationState,result:MigrationReport['result'],reason:string):MigrationReport=>({
  ...base,
  state,result,
  mapping:{counts:{},differences:[],unmappedFields:[],invariantChecks:[]},
  archiveOnly:{releases:releaseSummary(model),modelHistoryRevisions:source.archived?.modelHistoryRevisions??null,drafts:source.archived?.drafts??null,recognition:{tasks:source.archived?.recognitionTasks??null}},
  versionPolicy:{modelId,baselineVersion:targetVersion,plannedVersion:null,reason},
  plannedCommands:[],
  idempotency:{operationIdScheme:'consolidate:<workspaceId>:<revision>:<kind>:v1',existingOperationMarkers:[]},
  checks,
  abortConditions:abort,
  writesPerformed:0,
 });

 // 1. Drift between the CAS anchor and the frozen snapshot blocks every later decision.
 if(snapshotRevision!==source.revision){checks.push({code:'SNAPSHOT_REVISION_MATCH',level:'block',detail:'workspaces.revision='+source.revision+' but snapshot.revision='+String(snapshotRevision)});abort.push({code:'SNAPSHOT_REVISION_DRIFT',detail:'PG 快照 revision 与工作区 revision 不一致'});return defineEmpty('blocked-drift','blocked','快照修订与工作区修订不一致');}
 checks.push({code:'SNAPSHOT_REVISION_MATCH',level:'pass',detail:'workspaces.revision='+source.revision});
 if(pending.length){checks.push({code:'PENDING_INTENTS_EMPTY',level:'block',detail:pending.map(intent=>intent.revision).join(',')});abort.push({code:'PENDING_INTENTS',detail:'存在未应用的模型同步意图'});return defineEmpty('blocked-drift','blocked','存在 pending 发件箱意图');}
 checks.push({code:'PENDING_INTENTS_EMPTY',level:'pass',detail:'0 pending'});

 // 2. Projection is the migration's only representation; refusal is a hard block.
 let definition:ModelDefinition;
 try{
  definition=projectOntologyModel(rawModel,{modelId,version:targetVersion},{revision:source.revision,updatedAt:typeof source.snapshot.updatedAt==='string'?source.snapshot.updatedAt:new Date(0).toISOString()});
  checks.push({code:'PROJECTION_VALID',level:'pass',detail:definition.objectTypes.length+' object types / '+definition.relationTypes.length+' relation types'});
 }catch(error){
  const code=error instanceof Error&&typeof (error as Error&{code?:unknown}).code==='string'?String((error as Error&{code?:unknown}).code):'PROJECTION_FAILED';
  checks.push({code:'PROJECTION_VALID',level:'block',detail:code});
  abort.push({code:code,detail:'旧模型无法投影为内核定义'});
  return defineEmpty('blocked-invalid','blocked','投影失败：'+code);
 }
 const sourceDigest=definitionDigest(definition);
 const invariants=checkLegacyInvariants(model);
 const failedInvariants=invariants.filter(check=>check.result==='fail');
 for(const check of invariants)checks.push({code:check.code,level:check.result==='fail'?'block':'pass',detail:check.detail??('result='+check.result)});
 if(failedInvariants.length){abort.push({code:'INVARIANT_CHECK_FAILED',detail:failedInvariants.map(check=>check.code).join(',')});return {...defineEmpty('blocked-invalid','blocked','旧模型不变量未通过：'+failedInvariants.map(check=>check.code).join(',')),source:{...base.source,sourceDigest},mapping:{counts:countMapping(model,definition).counts,differences:[],unmappedFields:unmappedFields(),invariantChecks:invariants}};}
 const mapping=countMapping(model,definition);
 if(!mapping.projectedOk)abort.push({code:'PROJECTION_COUNT_MISMATCH',detail:'typed core 属性/角色计数与工作模型不一致'});

 // 3. Kernel view: decide from the version that mirrors the frozen PG revision.
 const targetRecords=kernel.records[recordKey(modelId,targetVersion)]??[];
 const targetLatest=latest(targetRecords);
 const active=kernel.active&&kernel.active.modelId===modelId?kernel.active:null;
 const internalDraftKeys=Object.keys(kernel.records).filter(key=>key.startsWith(modelId+'@auto-')).filter(key=>(kernel.records[key]??[]).some(record=>record.status==='draft'));
 const existingOperationMarkers:Array<{operationId:string;kind:string}>=targetLatest?[{operationId:'publish-model:'+modelId+':'+targetVersion,kind:'publishModel'}]:[];
 const reportFor=(state:MigrationState,result:MigrationReport['result'],reason:string,commands:PlannedCommand[]):MigrationReport=>({
  ...defineEmpty(state,result,reason),
  source:{...base.source,sourceDigest},
  mapping:{counts:mapping.counts,differences:definitionDifferences(targetLatest?.definition,definition),unmappedFields:unmappedFields(),invariantChecks:invariants},
  idempotency:{operationIdScheme:'consolidate:<workspaceId>:<revision>:<kind>:v1',existingOperationMarkers},
  plannedCommands:commands,
 });

 if(active&&active.version!==targetVersion){
  checks.push({code:'ACTIVE_VERSION_MATCH',level:'block',detail:'active='+active.modelId+'@'+active.version+' target='+targetVersion});
  abort.push({code:'KERNEL_ACTIVE_DIVERGED',detail:'内核 active 版本不是旧修订版本'});
  return reportFor('blocked-diverged','blocked','内核工作区已发布不同命名版本，先人工收敛版本口径',[]);
 }
 checks.push({code:'ACTIVE_VERSION_MATCH',level:'pass',detail:active?active.modelId+'@'+active.version:'no active'});

 if(!targetLatest){
  if(internalDraftKeys.length){
   checks.push({code:'INTERNAL_DRAFT',level:'info',detail:internalDraftKeys.join(',')});
   abort.push({code:'INTERNAL_DRAFT_EXISTS',detail:'存在内部变更 draft（'+internalDraftKeys.join(',')+'），迁移目标与内部通道可能分叉'});
   return reportFor('needs-mirror-with-draft','blocked','存在内部 auto-* draft，需人工决策迁移目标',[]);
  }
  checks.push({code:'KERNEL_TARGET_PRESENT',level:'info',detail:'no '+modelId+'@'+targetVersion});
  const report=reportFor('needs-mirror','ready','内核无目标版本，计划 saveModel→checkModel→publishModel',[
   {kind:'saveModel',operationId:operationId(modelId,source.revision,'saveModel'),expectedRevision:0,payloadDigest:sourceDigest,note:'new model version draft'},
   {kind:'publishModel',operationId:operationId(modelId,source.revision,'publishModel'),expectedRevision:1,payloadDigest:sourceDigest,note:'expectedRevision=save receipt revision'},
  ]);
  report.versionPolicy={modelId,baselineVersion:targetVersion,plannedVersion:targetVersion,reason:'mirror frozen revision as a draft, validate, publish'};
  return report;
 }
 checks.push({code:'KERNEL_TARGET_PRESENT',level:'pass',detail:targetLatest.status+' revision '+targetLatest.revision});
 const targetDigest=targetLatest.digest;
 const digestMatches=targetDigest===sourceDigest;
 checks.push({code:'KERNEL_DIGEST_MATCH',level:digestMatches?'pass':'block',detail:digestMatches?'digest matches projected definition':'kernel digest '+targetDigest.slice(0,16)+'… != source '+sourceDigest.slice(0,16)+'…'});
 if(!digestMatches){abort.push({code:'KERNEL_DIGEST_DIVERGED',detail:'内核目标版本摘要与 PG 投影不一致'});return reportFor('blocked-diverged','blocked','内核目标版本摘要与 PG 投影不一致',[]);}
 if(targetLatest.status==='published'){
  if(active&&active.digest===targetDigest){checks.push({code:'ACTIVE_DIGEST_MATCH',level:'pass',detail:active.digest.slice(0,16)+'…'});return reportFor('already-consolidated','no-op','已镜像、已发布且 active digest 一致，无需写入',[]);}
  checks.push({code:'ACTIVE_DIGEST_MATCH',level:'info',detail:'published target is not active'});
  abort.push({code:'ACTIVE_MISSING',detail:'目标版本已发布但当前没有 active 指针'});
  return reportFor('needs-activation','ready','目标版本已发布但未 active，计划 activateModel 切回',[
   {kind:'activateModel',operationId:operationId(modelId,source.revision,'activateModel'),expectedRevision:targetLatest.revision,payloadDigest:targetDigest,note:'pointer move only; no new revision'},
  ]);
 }
 // Draft with the exact digest: publish is the only write.
 const publishReport=reportFor('needs-publish','ready','目标版本 draft digest 一致，计划 publishModel',[
  {kind:'publishModel',operationId:operationId(modelId,source.revision,'publishModel'),expectedRevision:targetLatest.revision,payloadDigest:targetDigest},
 ]);
 publishReport.versionPolicy={modelId,baselineVersion:targetVersion,plannedVersion:targetVersion,reason:'draft digest matches; publish it as active'};
 return publishReport;
}

function unmappedFields():Array<{path:string;reason:string;preservedIn:string}>{
 return [
  {path:'model.releases[*]',reason:'NO_KERNEL_FIRST_CLASS_VERSION',preservedIn:'sections.source'},
  {path:'model.working.actions/flows/bindings/rules/identityRules/valueRules/measures',reason:'SECTIONS_ONLY',preservedIn:'sections.source.working'},
  {path:'model.sources[*]',reason:'SECTIONS_ONLY',preservedIn:'sections.source.sources'},
  {path:'model.releases[*].importProvenance',reason:'NO_KERNEL_FIELD',preservedIn:'sections.source'},
 ];
}

function definitionDifferences(stored:ModelDefinition|undefined,projected:ModelDefinition):string[]{
 if(!stored)return [];
 const differences:string[]=[];
 try{
  if(stored.modelId!==projected.modelId||stored.version!==projected.version)differences.push('model identity');
  if(stored.objectTypes.length!==projected.objectTypes.length)differences.push('object type count');
  if(stored.relationTypes.length!==projected.relationTypes.length)differences.push('relation type count');
  const storedSections=JSON.stringify(stored.sections?.source??null),projectedSections=JSON.stringify(projected.sections?.source??null);
  if(storedSections!==projectedSections)differences.push('sections.source differs');
  if(canonicalDigest(stored)!==canonicalDigest(projected))differences.push('definition digest differs');
 }catch{differences.push('stored definition unreadable');}
 return differences;
}

/** Human-readable one-page summary; the CLI writes this next to the JSON report. */
export function renderMigrationReport(report:MigrationReport):string{
 const lines:string[]=[];
 lines.push('# 本体中心收敛迁移 dry-run 报告','');
 lines.push('- 工具：`'+report.tool+'`');
 lines.push('- 生成时间：'+report.generatedAt);
 lines.push('- 模式：**dry-run**（writesPerformed=0）');
 lines.push('- 工作区：`'+report.source.workspaceId+'`；源 revision '+report.source.revision+'；快照 revision '+String(report.source.snapshotRevision));
 lines.push('- 决策：**'+report.state+'** / result=`'+report.result+'`','');
 lines.push('## 计数');
 lines.push('| 分区 | 源 | 内核/投影 | sections |');
 lines.push('| --- | ---: | ---: | ---: |');
 for(const [key,value] of Object.entries(report.mapping.counts))lines.push('| '+key+' | '+value.source+' | '+(value.projected??'—')+' | '+(value.inSections??'—')+' |');
 lines.push('','## 不变量');
 lines.push('| 检查 | 结果 | 说明 |','| --- | --- | --- |');
 for(const check of report.mapping.invariantChecks)lines.push('| '+check.code+' | '+check.result+' | '+(check.detail??'')+' |');
 lines.push('','## 计划命令（apply 未实现，需用户批准）');
 if(!report.plannedCommands.length)lines.push('- 无（state='+report.state+'）');
 for(const command of report.plannedCommands)lines.push('- `'+command.kind+'` operationId=`'+command.operationId+'` expectedRevision='+command.expectedRevision+(command.payloadDigest?' payloadDigest='+command.payloadDigest.slice(0,16)+'…':''));
 lines.push('','## 归档只读');
 lines.push('- releases：'+report.archiveOnly.releases.length+'（对象级 '+(report.archiveOnly.releases.filter(release=>release.objectId).length)+'）');
 lines.push('- model_history：'+String(report.archiveOnly.modelHistoryRevisions)+'；drafts：'+String(report.archiveOnly.drafts)+'；识别任务：'+String(report.archiveOnly.recognition.tasks));
 lines.push('','## 中止/备注');
 if(!report.abortConditions.length)lines.push('- 无');
 for(const condition of report.abortConditions)lines.push('- **'+condition.code+'**：'+condition.detail);
 if(report.mapping.differences.length){lines.push('','## 差异','');for(const difference of report.mapping.differences)lines.push('- '+difference);}
 return lines.join('\n')+'\n';
}
