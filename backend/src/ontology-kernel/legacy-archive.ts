import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {projectOntologyModel} from './model-projection.ts';
import {canonicalDigest} from './validation.ts';

/** Version of the read-only archive contract produced by the Phase 4 scripts. */
export const ARCHIVE_SCHEMA_VERSION=1;
export const ARCHIVE_TOOL='legacy-ontology-archive@0.1.0';

export interface ArchiveTableSpec{name:string;columns:string[];orderBy:string}
/**
 * Every legacy ontology table the archive must capture. `recognition_attachments.original` is a bytea
 * up to 8 MiB; the archive only records its object reference (sha256/bytes) instead of copying bytes.
 */
export const ARCHIVE_TABLES:ArchiveTableSpec[]=[
 {name:'workspaces',columns:['id','operator_id','revision','snapshot'],orderBy:'id'},
 {name:'model_history',columns:['workspace_id','revision','snapshot'],orderBy:'revision'},
 {name:'drafts',columns:['workspace_id','id','revision','payload','completion_revision','completion_result'],orderBy:'id'},
 {name:'draft_history',columns:['workspace_id','id','revision','payload'],orderBy:'id,revision'},
 {name:'objects',columns:['workspace_id','id','key','name','parent_id','identifier','description','definition'],orderBy:'id'},
 {name:'model_sync_intents',columns:['workspace_id','revision','status','attempts','last_error','created_at','applied_at','payload','digest'],orderBy:'revision'},
 {name:'recognition_tasks',columns:['workspace_id','id','revision','payload'],orderBy:'id'},
 {name:'recognition_attachments',columns:['workspace_id','task_id','id','sha256'],orderBy:'task_id,id'},
 {name:'recognition_adoptions',columns:['workspace_id','task_id','request_id','payload_hash','result'],orderBy:'task_id,request_id'},
 {name:'recognition_data_sets',columns:['workspace_id','id','sha256','metadata','created_at'],orderBy:'id'},
 {name:'recognition_data_aliases',columns:['workspace_id','id','dataset_id'],orderBy:'id'},
 {name:'recognition_index_builds',columns:['workspace_id','id','task_id','relation_id','binding','dataset_ids','generation','status','counts','error','created_at'],orderBy:'id'},
 {name:'recognition_object_instances',columns:['workspace_id','build_id','dataset_id','object_id','sheet','row_index','original_row','key_hash','key_text','values','created_at'],orderBy:'build_id,dataset_id,object_id,sheet,row_index'},
 {name:'recognition_instance_links',columns:['workspace_id','build_id','relation_id','from_object_id','to_object_id','from_key_hash','to_key_hash','from_row','to_row','status','created_at'],orderBy:'build_id,relation_id,from_key_hash,to_key_hash,from_row,to_row'},
];

export interface ArchiveTable{name:string;columns:string[];count:number;contentSha256:string;rows:Record<string,unknown>[]}
export interface ArchiveObjectReference{kind:string;workspaceId?:string;taskId?:string;fileId?:string;dataSetId?:string;sha256:string;bytes?:number;storageKey?:string}
export interface ArchivePayload{
 schemaVersion:1;
 tool:string;
 generatedAt:string;
 workspaceId:string;
 source:{revision:number;snapshotRevision:number|null;snapshotUpdatedAt:string|null;snapshotDigest:string;snapshotBytes:number};
 tables:ArchiveTable[];
 objectReferences:ArchiveObjectReference[];
 excluded:{table:string;column:string;reason:string}[];
 checks:Array<{code:string;level:'pass'|'info'|'block';detail:string}>;
}
export interface ArchiveManifest{
 schemaVersion:1;
 tool:string;
 generatedAt:string;
 workspaceId:string;
 source:ArchivePayload['source'];
 files:Array<{name:string;sha256:string;bytes:number}>;
 tables:Array<{name:string;count:number;contentSha256:string}>;
 objectReferences:{count:number;contentSha256:string};
 kernel:ArchiveKernelCheck|null;
 checks:ArchivePayload['checks'];
}

/** JSON-native value: PostgreSQL `Date`/custom classes are not JSON and must not change the digest. */
export function jsonSafe<T>(value:T):T{return JSON.parse(JSON.stringify(value)) as T;}

export function buildArchiveTables(rowsByTable:Record<string,Record<string,unknown>[]>):ArchiveTable[]{
 return ARCHIVE_TABLES.map(spec=>{
  const rows=jsonSafe(rowsByTable[spec.name]??[]);
  return {name:spec.name,columns:spec.columns,count:rows.length,contentSha256:canonicalDigest(rows),rows};
 });
}

/** Object-store references are metadata only; the archive never copies attachment bytes. */
export function buildObjectReferences(rowsByTable:Record<string,Record<string,unknown>[]>):ArchiveObjectReference[]{
 const attachments=rowsByTable.recognition_attachments??[];
 return attachments.map(row=>({
  kind:'recognition-attachment',
  ...(typeof row.workspace_id==='string'?{workspaceId:row.workspace_id}:{}),
  ...(typeof row.task_id==='string'?{taskId:row.task_id}:{}),
  ...(typeof row.id==='string'?{fileId:row.id}:{}),
  sha256:String(row.sha256??''),
 })).sort((left,right)=>JSON.stringify(left)<JSON.stringify(right)?-1:1);
}

/** The frozen PostgreSQL snapshot must project to the kernel's active definition digest. */
export function projectSnapshotDigest(snapshot:OntologySnapshot,workspaceId:string):{digest:string;revision:number;updatedAt:string|null}{
 const revision=Number(snapshot.revision);
 return {
  digest:canonicalDigest(projectOntologyModel(snapshot.model,{modelId:workspaceId,version:String(revision)},{revision,updatedAt:typeof snapshot.updatedAt==='string'?snapshot.updatedAt:new Date(0).toISOString()})),
  revision,
  updatedAt:typeof snapshot.updatedAt==='string'?snapshot.updatedAt:null,
 };
}

export interface ArchiveKernelCheck{namespace:string;active:{modelId:string;version:string;digest:string}|null;result:'pass'|'blocked'|'skipped';detail:string}

export function buildArchivePayload(input:{workspaceId:string;rowsByTable:Record<string,Record<string,unknown>[]>;generatedAt?:string;kernel?:ArchiveKernelCheck|null}):ArchivePayload{
 const workspaceRow=input.rowsByTable.workspaces?.[0] as {revision:string|number;snapshot:OntologySnapshot}|undefined;
 if(!workspaceRow)throw new Error('归档源缺少工作区快照。');
 const snapshot=workspaceRow.snapshot,projected=projectSnapshotDigest(snapshot,input.workspaceId);
 const kernel=input.kernel??null;
 const checks:ArchivePayload['checks']=[
  {code:'WORKSPACE_PRESENT',level:'pass',detail:input.workspaceId},
  {code:'SNAPSHOT_REVISION',level:'pass',detail:'workspaces.revision='+Number(workspaceRow.revision)+' snapshot.revision='+projected.revision},
  ...(kernel?[{code:'KERNEL_ACTIVE_DIGEST',level:kernel.result==='pass'?'pass' as const:kernel.result==='blocked'?'block' as const:'info' as const,detail:kernel.detail}]:[]),
 ];
 const rows=jsonSafe(input.rowsByTable);
 return {
  schemaVersion:ARCHIVE_SCHEMA_VERSION,
  tool:ARCHIVE_TOOL,
  generatedAt:input.generatedAt??new Date().toISOString(),
  workspaceId:input.workspaceId,
  source:{revision:Number(workspaceRow.revision),snapshotRevision:Number.isSafeInteger(snapshot.revision)?snapshot.revision:null,snapshotUpdatedAt:projected.updatedAt,snapshotDigest:projected.digest,snapshotBytes:Buffer.byteLength(JSON.stringify(snapshot),'utf8')},
  tables:buildArchiveTables(rows),
  objectReferences:buildObjectReferences(rows),
  excluded:[
   {table:'recognition_attachments',column:'original',reason:'BYTEA_OBJECT_STORE_POINTER_ONLY'},
   {table:'recognition_data_rows',column:'*',reason:'PARSED_DATA_PAYLOAD_NOT_ARCHIVED_METADATA_ONLY'},
  ],
  checks,
 };
}

export function buildArchiveManifest(payload:ArchivePayload,file:{name:string;sha256:string;bytes:number},kernel:ArchiveKernelCheck|null):ArchiveManifest{
 return {
  schemaVersion:ARCHIVE_SCHEMA_VERSION,
  tool:ARCHIVE_TOOL,
  generatedAt:payload.generatedAt,
  workspaceId:payload.workspaceId,
  source:payload.source,
  files:[file],
  tables:payload.tables.map(table=>({name:table.name,count:table.count,contentSha256:table.contentSha256})),
  objectReferences:{count:payload.objectReferences.length,contentSha256:canonicalDigest(payload.objectReferences)},
  kernel,
  checks:payload.checks,
 };
}

export interface LiveArchiveView{
 workspaceId:string;
 counts:Record<string,number>;
 tableDigests:Record<string,string>;
 source:{revision:number;snapshotRevision:number|null;snapshotUpdatedAt:string|null;snapshotDigest:string};
 kernel:ArchiveKernelCheck|null;
}
export interface ArchiveVerification{ok:boolean;issues:string[];warnings:string[];checkedAt:string}

/** Pure verification of a read-back archive/manifest against a fresh read-only database view. */
export function verifyArchive(payload:ArchivePayload,manifest:ArchiveManifest,live:LiveArchiveView,checkedAt=new Date().toISOString()):ArchiveVerification{
 const issues:string[]=[],warnings:string[]=[];
 if(manifest.schemaVersion!==payload.schemaVersion||manifest.workspaceId!==payload.workspaceId||payload.workspaceId!==live.workspaceId)issues.push('WORKSPACE_OR_SCHEMA_MISMATCH');
 if(manifest.source.snapshotDigest!==payload.source.snapshotDigest)issues.push('MANIFEST_SOURCE_DIGEST_MISMATCH');
 if(live.source.snapshotDigest!==payload.source.snapshotDigest)issues.push('DATABASE_SOURCE_DIGEST_DRIFT');
 if(live.source.revision!==payload.source.revision)issues.push('DATABASE_REVISION_DRIFT');
 for(const table of payload.tables){
  if(live.counts[table.name]!==table.count)issues.push('COUNT_MISMATCH:'+table.name+' expected='+table.count+' live='+String(live.counts[table.name]));
  if(live.tableDigests[table.name]!==table.contentSha256)issues.push('CONTENT_DIGEST_MISMATCH:'+table.name);
  if(canonicalDigest(table.rows)!==table.contentSha256)issues.push('ARCHIVE_ROWS_TAMPERED:'+table.name);
 }
 if(manifest.tables.length!==payload.tables.length)issues.push('MANIFEST_TABLE_LIST_MISMATCH');
 for(const entry of manifest.tables){const table=payload.tables.find(candidate=>candidate.name===entry.name);if(!table){issues.push('MANIFEST_TABLE_MISSING:'+entry.name);continue;}if(table.count!==entry.count||table.contentSha256!==entry.contentSha256)issues.push('MANIFEST_TABLE_DIGEST_MISMATCH:'+entry.name);}
 if(manifest.objectReferences.count!==payload.objectReferences.length||manifest.objectReferences.contentSha256!==canonicalDigest(payload.objectReferences))issues.push('MANIFEST_OBJECT_REFERENCES_MISMATCH');
 const kernel=live.kernel;
 if(!kernel||kernel.result==='skipped')warnings.push('KERNEL_ACTIVE_DIGEST_SKIPPED');
 else if(kernel.result==='blocked'||!kernel.active||kernel.active.digest!==payload.source.snapshotDigest)issues.push('KERNEL_ACTIVE_DIGEST_MISMATCH');
 return {ok:issues.length===0,issues,warnings,checkedAt};
}
