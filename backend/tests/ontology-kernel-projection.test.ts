import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectOntologyModel,restoreOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {validateModel} from '../src/ontology-kernel/validation.ts';
import {canonical} from '../src/shared/identity.ts';
import type {OntologyModel} from '../../frontend/packages/workbench/src/contracts/ontology.ts';

const property=(id:string,type:string,required=false)=>({id,key:id,name:id,type,origin:'source',required,description:id+' description'});
const object=(id:string,properties:ReturnType<typeof property>[])=>({id,key:id,name:id,parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties});
const relation=(id:string,from:string,to:string,cardinality:string,properties:ReturnType<typeof property>[]=[])=>({id,from,to,name:id,condition:'',direction:'forward',cardinality,description:'',...(properties.length?{properties}:{})});

const model:OntologyModel={
  schemaVersion:2,
  working:{
    objects:[object('partner',[property('partner-name','string',true),property('partner-code','string'),property('partner-size','number'),property('partner-active','boolean'),property('partner-since','date'),property('partner-tier','enum'),property('partner-parent','reference')]),object('work-item',[property('work-title','string',true)])],
    relations:[relation('partner-work','partner','work-item','1:n',[property('partner-work-quantity','number',true),property('partner-work-unit','string')]),relation('work-partner','work-item','partner','n:1'),relation('peer','partner','partner','n:n'),relation('single','partner','work-item','1:1')],
    actions:[{id:'action-1'}],flows:[{id:'flow-1'}],bindings:[{id:'binding-1'}],rules:[{id:'rule-1',objectId:'partner',propertyIds:[]}],identityRules:[{id:'identity-1',objectId:'partner',keys:[]}],valueRules:[{id:'value-1',objectId:'partner',propertyId:'partner-name',authoritativeSourceId:'source-1'}],measures:[],
  },
  semantics:{items:[{id:'semantic-1',versions:[]}]},
  releases:[{version:'1.0.0',snapshot:{}}],
};

test('every property type survives the projection',()=>{
  const definition=projectOntologyModel(model,{modelId:'m',version:'1'});
  assert.deepEqual(definition.objectTypes[0].properties.map(p=>p.kind),['string','string','number','boolean','date','enum','reference']);
  assert.equal(definition.objectTypes[0].properties[0].required,true);
});

test('relation type properties survive the projection with their kind and required flag',()=>{
 const definition=projectOntologyModel(model,{modelId:'m',version:'1'});
 const type=definition.relationTypes.find(candidate=>candidate.id==='partner-work')!;
 assert.deepEqual(type.properties?.map(property=>[property.id,property.kind,property.required]),[
  ['partner-work-quantity','number',true],
  ['partner-work-unit','string',false],
 ]);
 const {sections:_sections,...core}=definition;
 assert.doesNotThrow(()=>validateModel(core,true));
 assert.deepEqual((restoreOntologyModel(definition).working.relations[0] as any).properties?.map((property:any)=>property.id),['partner-work-quantity','partner-work-unit']);
});

test('partitions the typed core cannot model travel in sections',()=>{
  const definition=projectOntologyModel(model,{modelId:'m',version:'1'});
  const source=(definition.sections as Record<string,any>).source;
  assert.deepEqual(source.working.actions,[{id:'action-1'}]);
  assert.deepEqual(source.working.identityRules,[{id:'identity-1',objectId:'partner',keys:[]}]);
  assert.deepEqual(source.releases,[{version:'1.0.0',snapshot:{}}]);
});

test('cardinality maps onto role bounds',()=>{
  const definition=projectOntologyModel(model,{modelId:'m',version:'1'});
  const bounds=Object.fromEntries(definition.relationTypes.map(type=>[type.id,type.roles.map(role=>`${role.id}:${role.min}-${role.max}`)]));
  assert.deepEqual(bounds['partner-work'],['from:1-1','to:0-9007199254740991']);
  assert.deepEqual(bounds['work-partner'],['from:1-9007199254740991','to:0-1']);
  assert.deepEqual(bounds['single'],['from:1-1','to:0-1']);
});

test('the projected typed core passes kernel validation',()=>{
  // `sections` carries the original workbench model, whose placeholder partitions are deliberately
  // incomplete in this fixture; the typed core is what the graph authority stores and validates.
  const {sections:_sections,...core}=projectOntologyModel(model,{modelId:'m',version:'1'});
  assert.doesNotThrow(()=>validateModel(core,false));
});

test('a full round trip loses nothing',()=>{
  const definition=projectOntologyModel(model,{modelId:'m',version:'1'});
  const restored=restoreOntologyModel(definition);
  assert.deepEqual(canonical(restored),canonical(model));
});

test('an unknown property type is refused rather than dropped',()=>{
  const broken:OntologyModel={...model,working:{...model.working,objects:[object('x',[property('weird','geometry')])]}};
  assert.throws(()=>projectOntologyModel(broken,{modelId:'m',version:'1'}),(error:any)=>error.code==='UNSUPPORTED_PROPERTY_TYPE');
});

test('an unknown cardinality is refused rather than guessed',()=>{
  const broken:OntologyModel={...model,working:{...model.working,relations:[relation('r','a','b','many:many')]}};
  assert.throws(()=>projectOntologyModel(broken,{modelId:'m',version:'1'}),(error:any)=>error.code==='UNSUPPORTED_CARDINALITY');
});

test('an unspecified cardinality is the same default as a missing one',()=>{
  const unspecified:OntologyModel={...model,working:{...model.working,relations:[relation('r','partner','work-item','')]}};
  const definition=projectOntologyModel(unspecified,{modelId:'m',version:'1'});
  assert.deepEqual(definition.relationTypes[0].roles.map(role=>`${role.id}:${role.min}-${role.max}`),['from:1-9007199254740991','to:0-9007199254740991']);
});
