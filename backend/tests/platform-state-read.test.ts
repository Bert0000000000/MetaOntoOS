import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PostgresPlatformStateReader,identityKeyFromValues,releaseStateFor} from '../src/ontology-kernel/platform-state-read.ts';
import {releaseStateSchema} from '../src/ontology-kernel/platform-state-schema.ts';
import {objectStateIdentityKey,platformStateFingerprints} from '../src/data/object-state.ts';
import {latestFormalRelease} from '../src/ontology-kernel/platform-state-schema.ts';

const properties=[
 {id:'code',type:'string',required:true,origin:'source'},
 {id:'safety',type:'number',required:false,origin:'platform'},
 {id:'grade',type:'string',required:false,origin:'platform'},
];
const release={objectId:'mat',version:'1.1',publication:'formal',snapshot:{objects:[{id:'mat',properties}],identityRules:[{id:'rule-mat',objectId:'mat',keys:['code'],runtime:{kind:'exact'}}],semantics:{items:[]}}};
const schema=releaseStateSchema(release,'mat')!;
const model={modelId:'w',version:'1.2',objectTypes:[{id:'mat',properties:properties.map(p=>({id:p.id,kind:p.type as never,required:p.required}))}],relationTypes:[],sections:{releases:[release]}};
function row(overrides:Record<string,unknown>={}){
 return {business_identity_key:'[["code","string","INV-0003"]]',identity_schema_fingerprint:schema.identitySchemaFingerprint,platform_schema_fingerprint:schema.platformSchemaFingerprint,platform_values:{safety:'520',grade:'A',secret:'leak'},revision:2,updated_at:'2026-12-02T00:00:00.000Z',object_version:'1.1',...overrides};
}
const executor=(rows:unknown[])=>({execute:async()=>rows}) as never;

test('release schema is derived with the writer fingerprint functions',()=>{
 const expected=platformStateFingerprints({id:'rule-mat',keys:['code']},properties as never,[] as never);
 assert.equal(schema.identitySchemaFingerprint,expected.identitySchemaFingerprint);
 assert.equal(schema.platformSchemaFingerprint,expected.platformSchemaFingerprint);
 assert.equal(schema.definitionFingerprint,expected.definitionFingerprint);
 assert.deepEqual(schema.platform.map(p=>p.id),['safety','grade']);
 assert.equal(releaseStateFor(model,'mat','1.1')?.platformSchemaFingerprint,schema.platformSchemaFingerprint);
 assert.equal(latestFormalRelease(model as never,'mat')?.version,'1.1');
});

test('reader overlays only known fields and exposes only authorized platform fields',async()=>{
 const reader=new PostgresPlatformStateReader();
 const result=await reader.read(executor([row()]),{workspaceId:'w',schema,objectVersion:'1.1',identityKeys:['[["code","string","INV-0003"]]']});
 const state=result.rows.get('[["code","string","INV-0003"]]');
 assert.deepEqual(state?.platformValues,{safety:'520',grade:'A'});
 assert.deepEqual(reader.overlay(new Set(['safety','code']),state),{safety:'520'});
 assert.deepEqual(reader.overlay(new Set(['grade']),state),{grade:'A'});
 assert.deepEqual(reader.overlay(new Set(),state),{});
});

test('reader fails closed on stale fingerprints, wrong release version and damaged values',async()=>{
 const reader=new PostgresPlatformStateReader();
 const result=await reader.read(executor([
  row({object_version:'1.0'}),
  row({identity_schema_fingerprint:'0'.repeat(64)}),
  row({platform_values:{safety:'not-a-number'}}),
 ]),{workspaceId:'w',schema,objectVersion:'1.1',identityKeys:['[["code","string","INV-0003"]]']});
 assert.equal(result.rows.size,0);
 assert.equal(result.skipped,3);
});

test('reader keeps the newest revision per identity and deduplicates keys',async()=>{
 const reader=new PostgresPlatformStateReader();
 const result=await reader.read(executor([row({revision:3}),row({revision:1,platform_values:{safety:'20'}})]),{workspaceId:'w',schema,objectVersion:'1.1',identityKeys:['[["code","string","INV-0003"]]','[["code","string","INV-0003"]]']});
 assert.equal(result.rows.size,1);
 assert.equal(result.rows.get('[["code","string","INV-0003"]]')?.revision,3);
});

test('reader bounds the key batch instead of scanning a whole type',async()=>{
 const reader=new PostgresPlatformStateReader({maxKeys:2});
 await assert.rejects(reader.read(executor([]),{workspaceId:'w',schema,objectVersion:'1.1',identityKeys:['a','b','c']}),{code:'STATE_LIMIT'});
});

test('identity keys accept exact decimals and fail closed on lossy numbers',()=>{
 const keys=schema.keys;
 assert.equal(identityKeyFromValues(schema,{code:'INV-0003'}),objectStateIdentityKey({values:{code:'INV-0003'},rawValues:{}},keys));
 const numericSchema={...schema,keys:[{id:'qty',type:'number',required:true}]} as never;
 const typedKeys=(numericSchema as {keys:{id:string;type:string}[]}).keys as never;
 assert.equal(identityKeyFromValues(numericSchema,{qty:25}),objectStateIdentityKey({values:{qty:25},rawValues:{qty:'25'}},typedKeys));
 assert.equal(identityKeyFromValues(numericSchema,{qty:25.5}),null);
 assert.equal(identityKeyFromValues(numericSchema,{qty:'25.50'}),objectStateIdentityKey({values:{qty:'25.50'},rawValues:{qty:'25.50'}},typedKeys));
});
