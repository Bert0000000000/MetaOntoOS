import {test} from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error -- plain ESM migration tooling is exercised directly by the source suite
import {splitAdoptedTypeModel} from '../../tools/ontology-migration/split-adopted-types.mjs';

const object=(id:string,name:string)=>(
  {id,name,key:id,parentId:'',description:'',identifier:'code',lifecycle:['active'],semanticRefs:[],properties:[{id:`${id}-code`,name:'编码',key:'code',type:'string',origin:'source',required:true,description:''}]}
);
function mixed(){return {
  modelId:'ot-target',version:'1.2',digest:'0'.repeat(64),
  objectTypes:[
    {id:'ot-target',name:'目标台账',key:'ot_target',parentId:'',description:'',properties:[{id:'ot-target-code',kind:'string',required:true}]},
    {id:'engine_device',name:'设备',key:'engine_device',parentId:'',description:'',properties:[{id:'engine_device-code',kind:'string',required:true}]},
    {id:'engine_location',name:'位置',key:'engine_location',parentId:'',description:'',properties:[{id:'engine_location-code',kind:'string',required:true}]},
  ],
  relationTypes:[{id:'device-at',name:'位于',roles:[{id:'from',objectTypeIds:['engine_device'],min:1,max:1},{id:'to',objectTypeIds:['engine_location'],min:0,max:Number.MAX_SAFE_INTEGER}],from:'engine_device',to:'engine_location',cardinality:'n:1'}],
  sections:{snapshot:{revision:4,updatedAt:'2026-12-14T00:00:00.000Z'},source:{schemaVersion:2,working:{
    objects:[object('ot-target','目标台账'),object('engine_device','设备'),object('engine_location','位置')],
    relations:[{id:'device-at',name:'位于',from:'engine_device',to:'engine_location',cardinality:'n:1',properties:[],key:'device_at'}],
    actions:[],flows:[],bindings:[
      {id:'binding-target',objectId:'ot-target',name:'目标绑定'},
      {id:'binding-device',objectId:'engine_device',name:'设备绑定'},
    ],rules:[],identityRules:[],valueRules:[],measures:[],
  },semantics:{items:[]},releases:[]}},
};}

test('mixed adopted model splits into canonical per-type definitions without touching history',()=>{
  const source=mixed(),before=JSON.stringify(source);
  const plan=splitAdoptedTypeModel(source,{targetVersion:'1.3',now:'2026-12-15T00:00:00.000Z'});
  assert.equal(JSON.stringify(source),before,'planner must not mutate the published source definition');
  assert.equal(plan.target.typeId,'ot-target');
  assert.equal(plan.target.version,'1.3');
  assert.deepEqual(plan.target.definition.objectTypes.map((type:{id:string})=>type.id),['ot-target']);
  assert.deepEqual(plan.target.definition.sections.source.working.bindings.map((binding:{id:string})=>binding.id),['binding-target']);
  assert.equal(plan.target.definition.relationTypes.length,0);
  assert.deepEqual(plan.newTypes.map((item:{typeId:string})=>item.typeId),['engine_device','engine_location']);
  const device=plan.newTypes.find((item:{typeId:string})=>item.typeId==='engine_device');
  const location=plan.newTypes.find((item:{typeId:string})=>item.typeId==='engine_location');
  assert.deepEqual(device.definition.objectTypes.map((type:{id:string})=>type.id),['engine_device']);
  assert.deepEqual(device.definition.sections.source.working.bindings.map((binding:{id:string})=>binding.id),['binding-device']);
  assert.deepEqual(device.definition.relationTypes.map((type:{id:string})=>type.id),['device-at'],'relation follows its source type');
  assert.deepEqual(location.definition.objectTypes.map((type:{id:string})=>type.id),['engine_location']);
  assert.equal(location.definition.sections.source.working.bindings.length,0);
  assert.equal(plan.bindings.target,1,'the target keeps its own binding only');
  assert.deepEqual(plan.bindings.byType,{'ot-target':1,engine_device:1,engine_location:0});
});

test('a mixed model with library-level rules or semantics fails closed instead of dropping content',()=>{
  const withAction=mixed();(withAction.sections.source.working as {actions:unknown[]}).actions=[{id:'a1'}];
  assert.throws(()=>splitAdoptedTypeModel(withAction,{targetVersion:'1.3'}),/MIXED_MODEL_UNSUPPORTED_ACTIONS/);
  const alreadyCanonical=structuredClone(mixed());alreadyCanonical.objectTypes=[alreadyCanonical.objectTypes[0]!];
  assert.throws(()=>splitAdoptedTypeModel(alreadyCanonical,{targetVersion:'1.3'}),/NOT_MIXED_TYPE_MODEL/);
  const extraSection=mixed();(extraSection.sections as Record<string,unknown>).custom={keep:true};
  assert.throws(()=>splitAdoptedTypeModel(extraSection,{targetVersion:'1.3'}),/MIXED_MODEL_UNSUPPORTED_SECTIONS/);
  const unowned=mixed();
  (unowned.relationTypes as unknown[]).push({id:'orphan',roles:[{id:'from',objectTypeIds:['unknown'],min:1,max:1}],from:'unknown',to:'ot-target',cardinality:'n:1'});
  (unowned.sections.source.working.relations as unknown[]).push({id:'orphan',from:'unknown',to:'ot-target',cardinality:'n:1',properties:[],key:'orphan'});
  assert.throws(()=>splitAdoptedTypeModel(unowned,{targetVersion:'1.3'}),/MIXED_MODEL_UNOWNED_RELATION/);
});
