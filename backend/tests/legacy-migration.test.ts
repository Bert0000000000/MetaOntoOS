import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {OntologyModel,OntologySnapshot} from '../../frontend/packages/workbench/src/contracts/ontology.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {evaluateConsolidation,renderMigrationReport,type KernelViewInput,type PgSourceInput} from '../src/ontology-kernel/legacy-migration.ts';

const property=(id:string,type:string,required=false)=>({id,name:id,key:id,type,origin:'source',required,description:''});
const object=(id:string,properties=[] as ReturnType<typeof property>[])=>({id,name:id,key:id,parentId:'',description:'',identifier:'',lifecycle:['active'],semanticRefs:[],properties});
const model=():OntologyModel=>({
 schemaVersion:2,
 working:{
  objects:[object('partner',[property('partner-name','string',true),property('partner-tier','enum')]),object('work-item',[property('work-title','string',true)])],
  relations:[{id:'partner-work',from:'partner',to:'work-item',name:'参与',cardinality:'1:n',direction:'forward',condition:'',description:''}],
  actions:[{id:'action-1',objectId:'partner'}],flows:[{id:'flow-1',objectId:'partner',steps:[]}],
  bindings:[{id:'binding-1',objectId:'partner',sourceId:'source-a',sourceEntity:'partner',mappings:[{propertyId:'partner-name',sourceField:'name'}]}],
  rules:[{id:'rule-1',objectId:'partner',propertyIds:['partner-name']}],identityRules:[{id:'identity-1',objectId:'partner',keys:['partner-name']}],
  valueRules:[{id:'value-1',objectId:'partner',propertyId:'partner-name',authoritativeSourceId:'source-a'}],measures:[],
 },
 semantics:{items:[{id:'partner',versions:[{version:'1.0',snapshot:{}}]},{id:'partner-tier',versions:[],draft:{}}]},
 releases:[{version:'v1.0',objectId:'partner',publication:'formal',publishedAt:'2026-10-16T04:56:24.045Z',snapshot:{}},{version:'1.0',simulated:true,snapshot:{}}],
 sources:[{id:'source-a',name:'来源 A',mode:'http-snapshot',status:'available',entities:[{id:'partner',fields:['name']}]}],
});
const snapshot=():OntologySnapshot=>({schemaVersion:1,revision:22,updatedAt:'2026-10-26T02:39:14.803Z',source:'database',model:model()});
const source=(overrides:Partial<PgSourceInput>={}):PgSourceInput=>({workspaceId:'local-ontology',revision:22,snapshot:snapshot(),pendingIntents:[],archived:{modelHistoryRevisions:23,drafts:13,recognitionTasks:6},...overrides});
const sourceDefinition=()=>projectOntologyModel(model(),{modelId:'local-ontology',version:'22'},{revision:22,updatedAt:'2026-10-26T02:39:14.803Z'});
const sourceDigest=()=>canonicalDigest(sourceDefinition());
const kernel=(overrides:Partial<KernelViewInput>={}):KernelViewInput=>({namespace:'metaontoos_local',workspaceId:'local-ontology',dataRevision:'11',models:[],active:null,records:{},...overrides});
const targetRecords=(digest=sourceDigest(),status:'draft'|'published'='published',revision=23)=>({[`local-ontology@22`]:[{revision,status,digest,definition:sourceDefinition()}]});

test('already-consolidated requires a published target digest and the matching active pointer, with no planned writes',()=>{
 const report=evaluateConsolidation(source(),kernel({models:[{modelId:'local-ontology',version:'22',currentRevision:23}],active:{modelId:'local-ontology',version:'22',digest:sourceDigest()},records:targetRecords()}));
 assert.equal(report.state,'already-consolidated');assert.equal(report.result,'no-op');assert.equal(report.writesPerformed,0);assert.deepEqual(report.plannedCommands,[]);
 assert.equal(report.source.sourceDigest,sourceDigest());
 assert.deepEqual(report.mapping.counts.objectTypes,{source:2,projected:2});
 assert.deepEqual(report.mapping.counts.actions,{source:1,inSections:1});
 assert.equal(report.archiveOnly.releases.length,2);
 assert.equal(report.archiveOnly.releases.filter(release=>release.objectId).length,1);
 assert.ok(report.mapping.invariantChecks.every(check=>check.result!=='fail'));
 assert.match(renderMigrationReport(report),/already-consolidated/);
});

test('a digest-matching draft is published with a stable operation id; apply is not executed here',()=>{
 const report=evaluateConsolidation(source(),kernel({records:targetRecords(sourceDigest(),'draft',7)}));
 assert.equal(report.state,'needs-publish');assert.equal(report.result,'ready');
 assert.deepEqual(report.plannedCommands.map(command=>command.kind),['publishModel']);
 assert.equal(report.plannedCommands[0]!.operationId,'consolidate:local-ontology:22:publishModel:v1');
 assert.equal(report.plannedCommands[0]!.expectedRevision,7);
 assert.equal(report.writesPerformed,0);
});

test('a published target without an active pointer plans a pointer move, never a new revision',()=>{
 const report=evaluateConsolidation(source(),kernel({records:targetRecords(sourceDigest(),'published',5)}));
 assert.equal(report.state,'needs-activation');assert.deepEqual(report.plannedCommands.map(command=>command.kind),['activateModel']);
 assert.equal(report.plannedCommands[0]!.operationId,'consolidate:local-ontology:22:activateModel:v1');
 assert.equal(report.plannedCommands[0]!.expectedRevision,5);
});

test('a missing kernel version plans save + publish in order; the mirror version is frozen revision based',()=>{
 const report=evaluateConsolidation(source(),kernel());
 assert.equal(report.state,'needs-mirror');assert.deepEqual(report.plannedCommands.map(command=>command.kind),['saveModel','publishModel']);
 assert.equal(report.plannedCommands[0]!.operationId,'consolidate:local-ontology:22:saveModel:v1');
 assert.equal(report.plannedCommands[1]!.expectedRevision,1);
 assert.equal(report.versionPolicy.plannedVersion,'22');
});

test('an internal auto draft is reported for manual decision instead of being overwritten',()=>{
 const report=evaluateConsolidation(source(),kernel({records:{'local-ontology@auto-22':[{revision:1,status:'draft',digest:'a'.repeat(64)}]}}));
 assert.equal(report.state,'needs-mirror-with-draft');assert.equal(report.result,'blocked');assert.deepEqual(report.plannedCommands,[]);
 assert.ok(report.abortConditions.some(condition=>condition.code==='INTERNAL_DRAFT_EXISTS'));
});

test('snapshot drift and pending intents block before any version decision',()=>{
 const drift=evaluateConsolidation(source({snapshot:{...snapshot(),revision:21}}),kernel());
 assert.equal(drift.state,'blocked-drift');assert.equal(drift.result,'blocked');
 assert.ok(drift.abortConditions.some(condition=>condition.code==='SNAPSHOT_REVISION_DRIFT'));
 const pending=evaluateConsolidation(source({pendingIntents:[{revision:22,status:'pending',digest:null,payloadPresent:false}]}),kernel());
 assert.equal(pending.state,'blocked-drift');assert.ok(pending.abortConditions.some(condition=>condition.code==='PENDING_INTENTS'));
});

test('a different active version or a digest mismatch is a blocked divergence',()=>{
 const activeOther=evaluateConsolidation(source(),kernel({active:{modelId:'local-ontology',version:'2',digest:'b'.repeat(64)},records:targetRecords()}));
 assert.equal(activeOther.state,'blocked-diverged');
 const digestMismatch=evaluateConsolidation(source(),kernel({records:targetRecords('c'.repeat(64),'published')}));
 assert.equal(digestMismatch.state,'blocked-diverged');
 assert.ok(digestMismatch.abortConditions.some(condition=>condition.code==='KERNEL_DIGEST_DIVERGED'));
});

test('projection or legacy invariant failures are hard blocks with named issues',()=>{
 const broken=model();(broken.working.objects[0]!.properties[0] as {type:string}).type='geometry';
 const projection=evaluateConsolidation(source({snapshot:{...snapshot(),model:broken}}),kernel());
 assert.equal(projection.state,'blocked-invalid');assert.ok(projection.checks.some(check=>check.code==='PROJECTION_VALID'&&check.level==='block'));
 const invalid=model();invalid.working.objects.push(object('partner'));
 (invalid.working as {objects:OntologyModel['working']['objects']}).objects.push(object('orphan'));
 (invalid.working.relations[0] as {from?:string}).from='missing';
 const invariants=evaluateConsolidation(source({snapshot:{...snapshot(),model:invalid}}),kernel());
 assert.equal(invariants.state,'blocked-invalid');
 assert.ok(invariants.mapping.invariantChecks.some(check=>check.code==='OBJECT_ID_UNIQUENESS'&&check.result==='fail'));
 assert.ok(invariants.mapping.invariantChecks.some(check=>check.code==='RELATION_ENDPOINTS'&&check.result==='fail'));
 assert.ok(invariants.abortConditions.some(condition=>condition.code==='INVARIANT_CHECK_FAILED'));
});

test('the digest is computed from the raw frozen snapshot exactly like the mirror bridge',()=>{
 // Older snapshots may not contain every `working` collection (the local one predates `measures`).
 // Normalizing before projection would add an empty array to sections.source and change the digest.
 const raw=model();delete (raw.working as unknown as Record<string,unknown>).measures;
 const rawSnapshot:OntologySnapshot={...snapshot(),model:raw};
 const rawDefinition=projectOntologyModel(raw,{modelId:'local-ontology',version:'22'},{revision:22,updatedAt:rawSnapshot.updatedAt});
 const rawDigest=canonicalDigest(rawDefinition);
 const report=evaluateConsolidation(source({snapshot:rawSnapshot}),kernel({records:{'local-ontology@22':[{revision:23,status:'published',digest:rawDigest,definition:rawDefinition}]},active:{modelId:'local-ontology',version:'22',digest:rawDigest}}));
 assert.equal(report.state,'already-consolidated');
 assert.equal(report.source.sourceDigest,rawDigest);
});

test('the report is deterministic for a fixed clock and excludes secrets',()=>{
 const fixed='2026-11-06T00:00:00.000Z';
 const first=evaluateConsolidation(source(),kernel({records:targetRecords()}),fixed),second=evaluateConsolidation(source(),kernel({records:targetRecords()}),fixed);
 assert.deepEqual(first,second);
 const text=JSON.stringify(first);assert.equal(text.includes('password'),false);assert.equal(text.includes('apiToken'),false);
});
