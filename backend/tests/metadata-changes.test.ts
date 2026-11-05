import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  METADATA_CHANGE_MAX_BYTES, METADATA_EVENT_MAX_BYTES, applyMetadataChange, changedMetadataKeys,
  datasetInputFromPayload, decodeMetadataCursor, encodeMetadataCursor, metadataChangeDigest,
  metadataChangeEventId, metadataChangeEventPayload, metadataDigest, metadataLogQuery,
  metadataProjectionQuery, metadataProposalQuery, metadataReplayEventId, metadataSummary,
  projectionChecksum, validateMetadataApplyInput, validateMetadataChange, validateMetadataProposalInput,
  validateMetadataRebuildInput, validateMetadataRejectInput,
} from '../src/data/metadata-changes.ts';
import type {DatasetPayload} from '../src/data/integration-records.ts';

const workspaceId='test-workspace',targetId='a'.repeat(64);
const basePayload=():DatasetPayload=>({
  name:'订单',description:'订单副本',sourceId:'11111111-1111-4111-8111-111111111111',sourceRevision:1,
  mode:'copy',fields:[{name:'编号',path:'/id'}],status:'active',
  qualityRules:[],qualityPolicy:'off',contract:{version:1,createdAt:'2026-11-01T00:00:00Z',compatPolicy:'strict',columns:[],primaryKey:[]},
});
const codeOf=(expected:string)=>(error:unknown)=>(error as {code?:string}).code===expected;

test('a change declaration is a closed-key partial object',()=>{
  assert.deepEqual(validateMetadataChange({name:'  新订单  '}),{name:'新订单'});
  assert.deepEqual(validateMetadataChange({contract:{compatPolicy:'additive'}}),{contract:{compatPolicy:'additive'}});
  assert.deepEqual(validateMetadataChange({qualityPolicy:'warn'}),{qualityPolicy:'warn'});
  assert.deepEqual(validateMetadataChange({partitioning:{columnId:'column-1',unit:'day'}}),{partitioning:{columnId:'column-1',unit:'day'}});
  assert.throws(()=>validateMetadataChange({}),codeOf('METADATA_CHANGE_EMPTY'));
  assert.throws(()=>validateMetadataChange({status:'active'}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataChange({rows:[{id:1}]}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataChange({name:''}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataChange({name:'x'.repeat(121)}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataChange({contract:{compatPolicy:'loose'}}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataChange({contract:{compatPolicy:'strict',columns:[]}}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataChange({partitioning:{columnId:'id',unit:'day'}}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataChange({partitioning:{columnId:'column-1',unit:'hour'}}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataChange({slo:{}}),codeOf('SLO_CONFIG_EMPTY'));
});
test('oversized declarations are rejected before storage',()=>{
  const change={description:'x'.repeat(METADATA_CHANGE_MAX_BYTES)};
  assert.throws(()=>validateMetadataChange(change),codeOf('METADATA_CHANGE_TOO_LARGE'));
});

test('digests are canonical and stable',()=>{
  const left=metadataChangeDigest({description:'a',name:'b'}),right=metadataChangeDigest({name:'b',description:'a'});
  assert.equal(left,right);
  assert.match(left,/^[a-f0-9]{64}$/);
  assert.notEqual(metadataChangeDigest({name:'b'}),left);
  const payload=basePayload();
  assert.equal(metadataDigest(payload),metadataDigest({...payload}));
  const changed={...payload,name:'新订单'};
  assert.notEqual(metadataDigest(payload),metadataDigest(changed));
  assert.deepEqual(changedMetadataKeys(payload,changed),['name']);
  // Quality/SLO/contract evidence that is not metadata does not create a log version.
  assert.deepEqual(changedMetadataKeys(payload,{...payload,qualityCheck:undefined}),[]);
});

test('the projection summary is bounded and derived from the payload',()=>{
  const summary=metadataSummary({...basePayload(),partitioning:{columnId:'column-1',unit:'day'},slo:{freshness:{maxAgeMinutes:60}}});
  assert.deepEqual(summary,{name:'订单',description:'订单副本',contractVersion:1,contractPolicy:'strict',partitioning:'column-1/day',qualityRuleCount:0,qualityPolicy:'off',slo:true,schemaColumns:null});
});

test('a proposal merges over the stored dataset input without touching other fields',()=>{
  const payload=basePayload(),input=datasetInputFromPayload(payload);
  const merged=applyMetadataChange(input,{name:'新订单',qualityPolicy:'warn'});
  assert.equal(merged.name,'新订单');
  assert.equal(merged.qualityPolicy,'warn');
  assert.equal(merged.sourceId,payload.sourceId);
  assert.deepEqual(merged.fields,payload.fields);
  assert.equal(merged.contract,undefined,'the request contract is only sent when the proposal changes it');
});

test('proposal create/approve/reject/apply/rebuild inputs are strict',()=>{
  const input=validateMetadataProposalInput({targetKind:'dataset',targetId,baseRevision:2,change:{name:'新订单'},status:'submitted'});
  assert.equal(input.status,'submitted');
  assert.equal(input.baseRevision,2);
  assert.throws(()=>validateMetadataProposalInput({targetKind:'dataset',targetId,baseRevision:-1,change:{name:'x'}}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataProposalInput({targetKind:'asset',targetId,baseRevision:1,change:{name:'x'}}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataProposalInput({targetKind:'dataset',targetId:'short',baseRevision:1,change:{name:'x'}}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataProposalInput({targetKind:'dataset',targetId,baseRevision:1,change:{name:'x'},status:'approved'}),codeOf('INVALID_METADATA_CHANGE'));
  assert.deepEqual(validateMetadataRejectInput({reason:'  不符合规范  '}),{reason:'不符合规范'});
  assert.throws(()=>validateMetadataRejectInput({reason:''}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>validateMetadataRejectInput({reason:'x',extra:true}),codeOf('INVALID_METADATA_CHANGE'));
  assert.deepEqual(validateMetadataApplyInput(undefined),{});
  assert.throws(()=>validateMetadataApplyInput({operationId:'not-a-uuid'}),codeOf('INVALID_METADATA_CHANGE'));
  assert.deepEqual(validateMetadataRebuildInput({dryRun:true}),{dryRun:true});
  assert.deepEqual(validateMetadataRebuildInput(undefined),{dryRun:false});
  assert.throws(()=>validateMetadataRebuildInput({dryRun:'yes'}),codeOf('INVALID_METADATA_CHANGE'));
});

test('list queries enforce page sizes, target pairing and closed keys',()=>{
  assert.deepEqual(metadataProposalQuery({}),{limit:50});
  assert.equal(metadataProposalQuery({limit:'100',status:'approved'}).limit,100);
  assert.throws(()=>metadataProposalQuery({limit:'101'}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>metadataProposalQuery({status:'unknown'}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>metadataProposalQuery({targetKind:'dataset'}),codeOf('INVALID_METADATA_CHANGE'));
  assert.deepEqual(metadataProposalQuery({targetKind:'dataset',targetId}).targetId,targetId);
  assert.throws(()=>metadataLogQuery({limit:'101'}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>metadataLogQuery({cursor:'bad cursor'}),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>metadataProjectionQuery({cursor:'abc'}),codeOf('INVALID_METADATA_CHANGE'));
  assert.equal(metadataProjectionQuery({}).limit,1000);
});

test('log cursors round-trip and reject malformed values',()=>{
  const id='22222222-2222-4222-8222-222222222222',at='2026-11-06T01:02:03.000Z';
  const cursor=encodeMetadataCursor({at,id});
  assert.deepEqual(decodeMetadataCursor(cursor),{at,id});
  assert.equal(decodeMetadataCursor(undefined),undefined);
  assert.throws(()=>decodeMetadataCursor('not-a-cursor'),codeOf('INVALID_METADATA_CHANGE'));
  assert.throws(()=>decodeMetadataCursor(Buffer.from(JSON.stringify(['2026-11-06T01:02:03.000Z','not-a-uuid'])).toString('base64url')),codeOf('INVALID_METADATA_CHANGE'));
});

test('event ids are deterministic and replay slots are distinct',()=>{
  const logId='33333333-3333-4333-8333-333333333333';
  assert.equal(metadataChangeEventId(workspaceId,logId),metadataChangeEventId(workspaceId,logId));
  assert.notEqual(metadataChangeEventId(workspaceId,logId),metadataChangeEventId('other',logId));
  const ids=new Set([1,2,3].map(replay=>metadataReplayEventId(workspaceId,logId,replay)));
  assert.equal(ids.size,3);
  for(const id of ids)assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
});

test('the metadata event keeps the 0042 envelope and truncates an oversized facet',()=>{
  const input={workspaceId,logId:'33333333-3333-4333-8333-333333333333',proposalId:null,targetKind:'dataset' as const,targetId,
    version:1,changeKind:'direct-save' as const,beforeDigest:'b'.repeat(64),afterDigest:'c'.repeat(64),actorId:'operator',at:'2026-11-06T01:02:03.000Z',
    changedKeys:['name'],summary:metadataSummary(basePayload())};
  const payload=metadataChangeEventPayload(input);
  assert.equal(payload.eventType,'DATASET');
  assert.equal((payload.dataset as Record<string,unknown>).name,'dataset:'+targetId);
  assert.deepEqual((payload._metaontoos as Record<string,unknown>).changedKeys,['name']);
  const oversized=metadataChangeEventPayload({...input,summary:{...input.summary,description:'x'.repeat(METADATA_EVENT_MAX_BYTES+1000)}});
  assert.equal(oversized._truncated,true);
  assert.equal((oversized._metaontoos as Record<string,unknown>).summary,undefined);
  assert.ok(Buffer.byteLength(JSON.stringify(oversized),'utf8')<=METADATA_EVENT_MAX_BYTES);
});

test('the projection checksum is order independent and target sensitive',()=>{
  const rows=[{targetKind:'dataset',targetId:'a'.repeat(64),version:2,digest:'d'.repeat(64)},{targetKind:'dataset',targetId:'b'.repeat(64),version:1,digest:'e'.repeat(64)}];
  assert.equal(projectionChecksum(rows),projectionChecksum([...rows].reverse()));
  assert.notEqual(projectionChecksum(rows),projectionChecksum([{...rows[0]!,version:3},rows[1]!]));
});

test('metadata queries accept adapter query objects with a non-Object prototype',()=>{
  // The HTTP adapter may hand @Query() an object whose prototype is not Object.prototype; the
  // strict-key parsers must normalize it instead of reporting every filtered query as invalid.
  const adapter=Object.assign(Object.create({adapter:true}),{targetKind:'dataset',targetId:'a'.repeat(64)});
  assert.deepEqual(metadataProjectionQuery(adapter),{limit:1000,targetKind:'dataset',targetId:'a'.repeat(64)});
  assert.deepEqual(metadataLogQuery({...adapter,limit:'10'}),{limit:10,targetKind:'dataset',targetId:'a'.repeat(64)});
  assert.equal(metadataProposalQuery({...adapter,limit:'5',status:'draft'}).status,'draft');
  assert.throws(()=>metadataProjectionQuery({targetKind:'unknown'}),/目标类型无效/);
  assert.throws(()=>metadataProjectionQuery([{targetKind:'dataset'}]),/格式无效/);
});
