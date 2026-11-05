import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {OntologySnapshot} from '../../frontend/packages/workbench/src/contracts/ontology.ts';
import {
 ARCHIVE_TABLES,ARCHIVE_TOOL,ARCHIVE_SCHEMA_VERSION,buildArchiveManifest,buildArchivePayload,buildArchiveTables,buildObjectReferences,verifyArchive,type LiveArchiveView,
} from '../src/ontology-kernel/legacy-archive.ts';

const property={id:'name',name:'名称',key:'name',type:'string',origin:'source',required:true,description:''};
const snapshot=(revision=22):OntologySnapshot=>({schemaVersion:1,revision,updatedAt:'2026-10-26T02:39:14.803Z',source:'database',model:{schemaVersion:2,working:{objects:[{id:'partner',name:'业务伙伴',key:'partner',parentId:'',description:'',identifier:'name',lifecycle:[],semanticRefs:[],properties:[property]}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[],sources:[]}});
const rows=(workingRevision=22)=>({
 workspaces:[{id:'local-ontology',operator_id:'local-operator',revision:workingRevision,snapshot:snapshot(workingRevision)}],
 model_history:[{workspace_id:'local-ontology',revision:22,snapshot:snapshot(22)},{workspace_id:'local-ontology',revision:21,snapshot:snapshot(21)}],
 drafts:[{workspace_id:'local-ontology',id:'draft-1',revision:22,payload:{model:{}},completion_revision:null,completion_result:null}],
 draft_history:[{workspace_id:'local-ontology',id:'draft-1',revision:20,payload:{model:{}}}],
 objects:[{workspace_id:'local-ontology',id:'partner',key:'partner',name:'业务伙伴',parent_id:'',identifier:'name',description:'',definition:{}}],
 model_sync_intents:[{workspace_id:'local-ontology',revision:22,status:'applied',attempts:0,last_error:null,created_at:new Date('2026-10-26T02:39:14.803Z'),applied_at:new Date('2026-10-26T02:39:15.000Z'),payload:null,digest:'a'.repeat(64)}],
 recognition_tasks:[{workspace_id:'local-ontology',id:'task-1',revision:0,payload:{}}],
 recognition_attachments:[{workspace_id:'local-ontology',task_id:'task-2',id:'file-b',sha256:'b'.repeat(64)},{workspace_id:'local-ontology',task_id:'task-1',id:'file-a',sha256:'a'.repeat(64)}],
 recognition_adoptions:[{workspace_id:'local-ontology',task_id:'task-1',request_id:'request-1',payload_hash:'c'.repeat(64),result:{}}],
 recognition_data_sets:[{workspace_id:'local-ontology',id:'d'.repeat(64),sha256:'e'.repeat(64),metadata:{},created_at:new Date('2026-10-26T02:39:14.803Z')}],
 recognition_data_aliases:[{workspace_id:'local-ontology',id:'alias-1',dataset_id:'d'.repeat(64)}],
 recognition_index_builds:[{workspace_id:'local-ontology',id:'build-1',task_id:'task-1',relation_id:'relation-1',binding:{},dataset_ids:[],generation:1,status:'ready',counts:{},error:null,created_at:new Date('2026-10-26T02:39:14.803Z')}],
 recognition_object_instances:[{workspace_id:'local-ontology',build_id:'build-1',dataset_id:'d'.repeat(64),object_id:'partner',sheet:'CSV',row_index:1,original_row:2,key_hash:'f'.repeat(64),key_text:'partner-1',values:[],created_at:new Date('2026-10-26T02:39:14.803Z')}],
 recognition_instance_links:[],
});
const kernel=(digest?:string)=>digest?{namespace:'metaontoos_local',active:{modelId:'local-ontology',version:'22',digest},result:'pass' as const,detail:'active 22'}:null;
const roundTrip=()=>{
 const payload=buildArchivePayload({workspaceId:'local-ontology',rowsByTable:rows(),generatedAt:'2026-11-06T00:00:00.000Z'});
 const archive=Buffer.from(JSON.stringify(payload),'utf8');
 const manifest=buildArchiveManifest(payload,{name:'archive.json.gz',sha256:'a'.repeat(64),bytes:archive.length},null);
 return {payload,manifest,archive};
};
const live=(payload:ReturnType<typeof roundTrip>['payload'],overrides:Partial<LiveArchiveView>={}):LiveArchiveView=>({
 workspaceId:'local-ontology',
 counts:Object.fromEntries(payload.tables.map(table=>[table.name,table.count])),
 tableDigests:Object.fromEntries(payload.tables.map(table=>[table.name,table.contentSha256])),
 source:{revision:payload.source.revision,snapshotRevision:payload.source.snapshotRevision,snapshotUpdatedAt:payload.source.snapshotUpdatedAt,snapshotDigest:payload.source.snapshotDigest},
 kernel:null,
 ...overrides,
});

test('archive tables are deterministic, json-safe and capture every legacy table in manifest order',()=>{
 const first=buildArchiveTables(rows()),second=buildArchiveTables(rows());
 assert.deepEqual(first,second);
 assert.equal(first.length,ARCHIVE_TABLES.length);
 assert.equal(first.find(table=>table.name==='model_sync_intents')!.rows[0]!.created_at,'2026-10-26T02:39:14.803Z');
 assert.equal(first.find(table=>table.name==='workspaces')!.columns.includes('snapshot'),true);
 assert.equal(first.find(table=>table.name==='recognition_attachments')!.columns.includes('original'),false,'attachment bytes are never exported');
});

test('the payload records source digest, excluded binary payloads and object-store references',()=>{
 const payload=buildArchivePayload({workspaceId:'local-ontology',rowsByTable:rows(),generatedAt:'2026-11-06T00:00:00.000Z'});
 assert.equal(payload.schemaVersion,ARCHIVE_SCHEMA_VERSION);assert.equal(payload.tool,ARCHIVE_TOOL);assert.equal(payload.source.revision,22);
 assert.match(payload.source.snapshotDigest,/^[a-f0-9]{64}$/);
 assert.equal(payload.tables.find(table=>table.name==='model_history')!.count,2);
 assert.equal(payload.excluded.some(entry=>entry.column==='original'),true);
 assert.equal(payload.excluded.some(entry=>entry.table==='recognition_data_rows'),true);
 assert.deepEqual(payload.objectReferences.map(reference=>reference.fileId),['file-a','file-b']);
 assert.equal(payload.objectReferences[0]!.sha256,'a'.repeat(64));
 assert.equal(payload.objectReferences[0]!.storageKey,undefined);
 assert.equal(payload.checks.some(check=>check.code==='SNAPSHOT_REVISION'&&check.level==='pass'),true);
});

test('a fresh database view and untouched archive verify cleanly; kernel active digest is cross-checked',()=>{
 const {payload,manifest}=roundTrip();
 const clean=verifyArchive(payload,manifest,live(payload));
 assert.equal(clean.ok,true,clean.issues.join(','));assert.deepEqual(clean.issues,[]);
 const withKernel=verifyArchive(payload,manifest,live(payload,{kernel:{namespace:'metaontoos_local',active:{modelId:'local-ontology',version:'22',digest:payload.source.snapshotDigest},result:'pass',detail:'ok'}}));
 assert.equal(withKernel.ok,true);
 const skipped=verifyArchive(payload,manifest,live(payload,{kernel:{namespace:'metaontoos_local',active:null,result:'skipped',detail:'not configured'}}));
 assert.equal(skipped.ok,true);assert.ok(skipped.warnings.includes('KERNEL_ACTIVE_DIGEST_SKIPPED'));
});

test('verification detects tampered rows, changed counts, drift and a different kernel active version',()=>{
 const {payload,manifest}=roundTrip();
 const tampered=structuredClone(payload);tampered.tables[0]!.rows[0]!.revision=999;
 assert.ok(verifyArchive(tampered,manifest,live(tampered)).issues.some(issue=>issue.startsWith('ARCHIVE_ROWS_TAMPERED')));
 const count=live(payload);count.counts.objects=0;
 assert.ok(verifyArchive(payload,manifest,count).issues.some(issue=>issue.startsWith('COUNT_MISMATCH:objects')));
 const drift=live(payload);drift.source={...drift.source,snapshotDigest:'0'.repeat(64)};
 assert.ok(verifyArchive(payload,manifest,drift).issues.includes('DATABASE_SOURCE_DIGEST_DRIFT'));
 const kernel=live(payload,{kernel:{namespace:'metaontoos_local',active:{modelId:'local-ontology',version:'23',digest:'9'.repeat(64)},result:'pass',detail:'wrong active'}});
 assert.ok(verifyArchive(payload,manifest,kernel).issues.includes('KERNEL_ACTIVE_DIGEST_MISMATCH'));
 const manifestTampered={...manifest,tables:manifest.tables.map((table,index)=>index===0?{...table,contentSha256:'0'.repeat(64)}:table)};
 assert.ok(verifyArchive(payload,manifestTampered,live(payload)).issues.some(issue=>issue.startsWith('MANIFEST_TABLE_DIGEST_MISMATCH')));
});

test('workspace/schema mismatches are rejected instead of compared across workspaces',()=>{
 const {payload,manifest}=roundTrip();
 const other=live(payload);other.workspaceId='other-workspace';
 const verification=verifyArchive(payload,manifest,other);
 assert.equal(verification.ok,false);assert.ok(verification.issues.includes('WORKSPACE_OR_SCHEMA_MISMATCH'));
});
