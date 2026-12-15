import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {ModelDefinition,ObjectRecord,RelationRecord} from '../src/ontology-kernel/contracts.ts';
import {typePublishDataConflict} from '../src/ontology-kernel/type-publish-guard.ts';

const active:ModelDefinition={modelId:'ot-warehouse',version:'1.0',objectTypes:[{id:'ot-warehouse',properties:[{id:'name',kind:'string',required:true},{id:'legacy',kind:'string',required:false}]}],relationTypes:[]};
const next=(properties:{id:string;kind:'string';required:boolean}[]):ModelDefinition=>({...active,version:'1.1',objectTypes:[{id:'ot-warehouse',properties}]});
const object=(values:Record<string,string|number|boolean>,typeId='ot-warehouse'):ObjectRecord=>({objectId:'o-1',typeId,revision:1,model:{modelId:'ot-warehouse',version:'1.0',digest:'a'.repeat(64)},values});
const relation=(typeId='link'):RelationRecord=>({relationId:'r-1',typeId,revision:1,model:{modelId:'ot-warehouse',version:'1.0',digest:'a'.repeat(64)},authority:{kind:'platform'},participants:[]});

test('removing a property that existing instances still carry blocks type publication',()=>{
 const conflict=typePublishDataConflict(active,next([{id:'name',kind:'string',required:true}]),[object({name:'一号仓',legacy:'old'})],[]);
 assert.equal(conflict?.code,'PUBLISH_PROPERTY_IN_USE');assert.match(conflict?.message??'',/legacy/);
 assert.equal(typePublishDataConflict(active,next([{id:'name',kind:'string',required:true}]),[object({name:'一号仓'})],[]),null,'objects without the removed field stay publishable');
});

test('removing an object type with instances blocks type publication and an empty first publish is unrestricted',()=>{
 const conflict=typePublishDataConflict(active,{...active,version:'1.1',objectTypes:[]},[object({name:'一号仓'})],[]);
 assert.equal(conflict?.code,'PUBLISH_TYPE_IN_USE');
 assert.equal(typePublishDataConflict(null,next([{id:'name',kind:'string',required:true}]),[],[]),null);
});

test('a truncated instance scan is reported instead of pretending there is no data',()=>{
 assert.equal(typePublishDataConflict(active,next([{id:'name',kind:'string',required:true}]),[],[],{truncated:true})?.code,'PUBLISH_DATA_SCAN_TRUNCATED');
});

test('removing a relation type that still has instances blocks type publication',()=>{
 const activeRelations={...active,relationTypes:[{id:'link',roles:[{id:'member',objectTypeIds:['ot-warehouse'],min:0,max:1}]}]};
 const nextRelations={...next([{id:'name',kind:'string',required:true}]),relationTypes:[]};
 const conflict=typePublishDataConflict(activeRelations,nextRelations,[],[relation('link')]);
 assert.equal(conflict?.code,'PUBLISH_RELATION_TYPE_IN_USE');assert.match(conflict?.message??'',/link/);
 assert.equal(typePublishDataConflict(activeRelations,{...nextRelations,relationTypes:[{id:'link',roles:[{id:'member',objectTypeIds:['ot-warehouse'],min:0,max:1}]}]},[],[relation('link')]),null);
});
