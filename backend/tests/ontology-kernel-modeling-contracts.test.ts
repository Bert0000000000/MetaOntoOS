import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectOntologyModel,restoreOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {validateModel,canonicalDigest} from '../src/ontology-kernel/validation.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import type {Authorizer,Command,KernelStore,KernelTransaction,ModelDefinition} from '../src/ontology-kernel/contracts.ts';
import {canonical} from '../src/shared/identity.ts';
import type {OntologyModel} from '../../frontend/packages/workbench/src/contracts/ontology.ts';

// Regression coverage for the modeling contracts that round-trip between the workbench model
// (working.objects / working.relations / working.actions) and the typed kernel core:
// PropertyDefinition.primaryKey / enumValues / targetObjectId, relation properties and
// roleContract, ActionDefinition contract text, and ActionParameter id / key / description.

const KEY={modelId:'ontology-procurement',version:'1'};
const property=(id:string,type:string,extra:Record<string,unknown>={})=>({id,key:id,name:id,type,origin:'source',required:false,description:id,...extra});
const object=(id:string,properties:ReturnType<typeof property>[])=>({id,key:id,name:id,parentId:'',description:'',identifier:'',lifecycle:['active'],semanticRefs:[],properties});

const ROLE_CONTRACT={
  from:'purchase-order',to:'supplier',cardinality:'n:1',
  roles:[
    {id:'order',name:'采购订单',min:1,max:Number.MAX_SAFE_INTEGER,objectTypeIds:['purchase-order']},
    {id:'vendor',name:'供应商',min:0,max:1,maxRelationsPerObject:3,objectTypeIds:['supplier']},
  ],
};

const ACTION={
  id:'procure',objectId:'purchase-order',
  goal:'创建采购订单',precondition:'供应商已启用',expectedResult:'生成待处理采购订单',
  failureMeaning:'未写入订单',confirmation:'确认后写入',compensation:'撤销未提交的订单',
  provider:'erp',providerId:'erp',
  parameters:[
    {id:'param-supplier',key:'supplier',name:'供应商',type:'reference',required:true,propertyId:'po-supplier',description:'目标供应商'},
    {id:'param-quantity',key:'quantity',name:'数量',type:'number',required:false,description:'默认 1'},
  ],
};

const source=():OntologyModel=>structuredClone({
  schemaVersion:2,
  working:{
    objects:[
      object('supplier',[
        property('supplier-code','string',{required:true,primaryKey:true}),
        property('supplier-status','enum',{enumValues:['active','archived']}),
        property('supplier-owner','reference',{targetObjectId:'contact'}),
        property('supplier-tier','enum'),
      ]),
      object('contact',[property('contact-id','string',{required:true,primaryKey:true})]),
      object('purchase-order',[
        property('po-id','string',{required:true,primaryKey:true}),
        property('po-supplier','reference',{targetObjectId:'supplier'}),
        property('po-state','enum',{enumValues:['draft','issued']}),
      ]),
    ],
    relations:[{
      id:'purchase-order-supplier',key:'purchase-order-supplier',name:'采购订单-供应商',
      from:'purchase-order',to:'supplier',direction:'forward',cardinality:'n:1',condition:'',description:'',
      properties:[
        property('po-qty','number',{required:true,origin:'derived',description:'订单数量',name:'数量'}),
        property('po-grade','enum',{enumValues:['A','B']}),
        property('po-contact-ref','reference',{targetObjectId:'contact'}),
      ],
      roleContract:ROLE_CONTRACT,
    }],
    actions:[ACTION],
    flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[],
    sources:[
      {id:'erp',name:'ERP',entities:[{id:'purchase-orders',fields:['po-id','po-supplier','po-state']},{id:'suppliers',fields:['supplier-code','supplier-status','supplier-owner']}]},
    ],
  },
  semantics:{items:[]},
  releases:[],
});

const definition=()=>projectOntologyModel(source(),KEY);
const propertyOf=(matrix:ModelDefinition,objectId:string,propertyId:string)=>matrix.objectTypes.find(type=>type.id===objectId)!.properties.find(prop=>prop.id===propertyId)!;
const relationPropertyOf=(matrix:ModelDefinition,propertyId:string)=>matrix.relationTypes.find(type=>type.id==='purchase-order-supplier')!.properties!.find(prop=>prop.id===propertyId)!;
const actionOf=(matrix:ModelDefinition)=>((matrix.sections as Record<string,any>).source.working.actions as Record<string,any>[])[0]!;
function rejects(mutate:(matrix:ModelDefinition)=>void,code:string,publish=false){
  const matrix=definition();
  mutate(matrix);
  assert.throws(()=>validateModel(matrix,publish),(error:any)=>{assert.equal(error.code,code);return true;});
}

test('projection carries primaryKey, enumValues and reference targets into typed object and relation properties',()=>{
  const matrix=definition();
  const code=propertyOf(matrix,'supplier','supplier-code');
  assert.equal(code.primaryKey,true);
  assert.equal(code.required,true);
  // `key` stays the API identifier; primaryKey is the semantic marker.
  assert.equal(code.key,'supplier-code');
  assert.deepEqual(propertyOf(matrix,'supplier','supplier-status').enumValues,['active','archived']);
  assert.equal(propertyOf(matrix,'supplier','supplier-owner').targetObjectId,'contact');
  // A legacy enum without enumValues is not rewritten with invented members.
  assert.equal('enumValues' in propertyOf(matrix,'supplier','supplier-tier'),false);

  const quantity=relationPropertyOf(matrix,'po-qty');
  assert.deepEqual([quantity.kind,quantity.required,quantity.origin,quantity.name,quantity.description],['number',true,'derived','数量','订单数量']);
  assert.equal('primaryKey' in quantity,false);
  assert.deepEqual(relationPropertyOf(matrix,'po-grade').enumValues,['A','B']);
  assert.equal(relationPropertyOf(matrix,'po-contact-ref').targetObjectId,'contact');
});

test('relation properties, roleContract roles and action contracts survive projection, validation and round trip',()=>{
  const original=source(),matrix=definition();
  const relation=matrix.relationTypes.find(type=>type.id==='purchase-order-supplier')!;
  assert.deepEqual(relation.roles,[
    {id:'order',objectTypeIds:['purchase-order'],min:1,max:Number.MAX_SAFE_INTEGER},
    {id:'vendor',objectTypeIds:['supplier'],min:0,max:1,maxRelationsPerObject:3},
  ]);
  assert.deepEqual(relation.properties?.map(prop=>prop.id),['po-qty','po-grade','po-contact-ref']);
  assert.doesNotThrow(()=>validateModel(matrix,true));
  assert.doesNotThrow(()=>validateModel(matrix,false));

  const restored=restoreOntologyModel(matrix);
  assert.deepEqual(canonical(restored),canonical(original));
  assert.deepEqual(restored.working.actions[0],ACTION);
  assert.deepEqual((restored.working.relations[0] as any).roleContract,ROLE_CONTRACT);
  assert.deepEqual((restored.working.objects[0] as any).properties.map((prop:any)=>prop.id),['supplier-code','supplier-status','supplier-owner','supplier-tier']);
  assert.deepEqual((matrix.sections as Record<string,any>).source.working.actions[0],ACTION);
});

test('a legacy model without the new optional fields keeps its exact typed shape and digest',()=>{
  const legacy:OntologyModel={
    schemaVersion:2,
    working:{objects:[object('thing',[property('name','string',{required:true})])],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},
    semantics:{items:[]},releases:[],
  };
  const matrix=projectOntologyModel(legacy,{modelId:'thing',version:'1'});
  const core={modelId:matrix.modelId,version:matrix.version,objectTypes:matrix.objectTypes,relationTypes:matrix.relationTypes};
  const expectedCore={
    modelId:'thing',version:'1',
    objectTypes:[{id:'thing',name:'thing',key:'thing',parentId:'',description:'',properties:[{id:'name',kind:'string',required:true,name:'name',key:'name',origin:'source',description:'name'}]}],
    relationTypes:[],
  };
  assert.deepEqual(core,expectedCore);
  // No primaryKey / enumValues / targetObjectId key is invented for models that never had them.
  assert.deepEqual(Object.keys(matrix.objectTypes[0].properties[0]).sort(),['description','id','key','kind','name','origin','required']);
  assert.equal(canonicalDigest(core),canonicalDigest(expectedCore));
  assert.doesNotThrow(()=>validateModel(matrix,true));
  assert.deepEqual(canonical(restoreOntologyModel(matrix)),canonical(legacy));
});

test('a canonical single-type model may reference an object type outside its own definition',()=>{
  const single:OntologyModel={
    schemaVersion:2,
    working:{
      objects:[object('purchase-order',[property('po-supplier','reference',{targetObjectId:'supplier'})])],
      relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[],
    },
    semantics:{items:[]},releases:[],
  };
  const matrix=projectOntologyModel(single,{modelId:'purchase-order',version:'1'});
  assert.equal(matrix.objectTypes[0].properties[0].targetObjectId,'supplier');
  assert.doesNotThrow(()=>validateModel(matrix,true));
});

test('primaryKey must be boolean, true only on required properties and stays a known field',()=>{
  rejects(matrix=>{(propertyOf(matrix,'supplier','supplier-code') as any).primaryKey='yes';},'INVALID_PROPERTY');
  rejects(matrix=>{propertyOf(matrix,'supplier','supplier-status').primaryKey=true;},'INVALID_PROPERTY');
  rejects(matrix=>{(propertyOf(matrix,'supplier','supplier-code') as any).primary=true;},'UNKNOWN_FIELD');
  rejects(matrix=>{relationPropertyOf(matrix,'po-grade').primaryKey=true;},'INVALID_RELATION_PROPERTY');
  rejects(matrix=>{relationPropertyOf(matrix,'po-qty').primaryKey=1 as any;},'INVALID_RELATION_PROPERTY');
  // primaryKey:false is consistent with an optional property and must stay savable.
  const matrix=definition();
  propertyOf(matrix,'supplier','supplier-status').primaryKey=false;
  assert.doesNotThrow(()=>validateModel(matrix,true));
  // A relation property may be the required key of the association.
  relationPropertyOf(matrix,'po-qty').primaryKey=true;
  assert.doesNotThrow(()=>validateModel(matrix,true));
});

test('enumValues must be a non-empty unique string list on enum properties only',()=>{
  rejects(matrix=>{(propertyOf(matrix,'supplier','supplier-code') as any).enumValues=['x'];},'INVALID_PROPERTY');
  rejects(matrix=>{propertyOf(matrix,'supplier','supplier-status').enumValues=[];},'INVALID_PROPERTY');
  rejects(matrix=>{propertyOf(matrix,'supplier','supplier-status').enumValues=['active','active'];},'INVALID_PROPERTY');
  rejects(matrix=>{propertyOf(matrix,'supplier','supplier-status').enumValues=['active',1 as any];},'INVALID_PROPERTY');
  rejects(matrix=>{propertyOf(matrix,'supplier','supplier-status').enumValues=['  '];},'INVALID_PROPERTY');
  rejects(matrix=>{(propertyOf(matrix,'supplier','supplier-status') as any).enumValues='active';},'INVALID_PROPERTY');
  rejects(matrix=>{relationPropertyOf(matrix,'po-grade').enumValues=[];},'INVALID_RELATION_PROPERTY');
  rejects(matrix=>{relationPropertyOf(matrix,'po-grade').enumValues=['A','A'];},'INVALID_RELATION_PROPERTY');
  rejects(matrix=>{(relationPropertyOf(matrix,'po-qty') as any).enumValues=['x'];},'INVALID_RELATION_PROPERTY');
  // An enum without stored members, and relation enums with valid distinct members, stay legal.
  const matrix=definition();
  delete propertyOf(matrix,'supplier','supplier-status').enumValues;
  relationPropertyOf(matrix,'po-grade').enumValues=['A','B','C'];
  assert.doesNotThrow(()=>validateModel(matrix,true));
});

test('reference targets must be non-blank, typed on reference properties and resolve inside library-shaped models',()=>{
  rejects(matrix=>{propertyOf(matrix,'supplier','supplier-owner').targetObjectId='ghost';},'UNKNOWN_OBJECT_TYPE');
  rejects(matrix=>{propertyOf(matrix,'supplier','supplier-owner').targetObjectId='';},'INVALID_PROPERTY');
  rejects(matrix=>{propertyOf(matrix,'supplier','supplier-owner').targetObjectId='   ';},'INVALID_PROPERTY');
  rejects(matrix=>{(propertyOf(matrix,'supplier','supplier-owner') as any).targetObjectId=42;},'INVALID_PROPERTY');
  rejects(matrix=>{propertyOf(matrix,'supplier','supplier-code').targetObjectId='contact';},'INVALID_PROPERTY');
  rejects(matrix=>{relationPropertyOf(matrix,'po-contact-ref').targetObjectId='ghost';},'UNKNOWN_OBJECT_TYPE');
  rejects(matrix=>{relationPropertyOf(matrix,'po-grade').targetObjectId='contact';},'INVALID_RELATION_PROPERTY');
  // A reference may leave its target open; legacy data must stay savable.
  const matrix=definition();
  delete propertyOf(matrix,'supplier','supplier-owner').targetObjectId;
  delete relationPropertyOf(matrix,'po-contact-ref').targetObjectId;
  assert.doesNotThrow(()=>validateModel(matrix,true));
});

test('action contract fields are optional bounded text and never accepted as non-strings',()=>{
  for(const field of ['goal','precondition','expectedResult','failureMeaning','confirmation','compensation']){
    rejects(matrix=>{actionOf(matrix)[field]=7;},'INVALID_ACTION');
    rejects(matrix=>{actionOf(matrix)[field]='x'.repeat(4001);},'INVALID_ACTION');
  }
  rejects(matrix=>{actionOf(matrix).provider=7;},'INVALID_ACTION');
  rejects(matrix=>{actionOf(matrix).provider='p'.repeat(201);},'INVALID_ACTION');
  // Boundary values are accepted, including an empty string from a partially filled contract.
  const matrix=definition(),action=actionOf(matrix);
  action.goal='';
  action.compensation='x'.repeat(4000);
  action.parameters[0].description='y'.repeat(2000);
  assert.doesNotThrow(()=>validateModel(matrix,true));
});

test('action parameter id, key and description are validated while staying optional',()=>{
  rejects(matrix=>{actionOf(matrix).parameters[1].id='param-supplier';},'INVALID_ACTION');
  rejects(matrix=>{actionOf(matrix).parameters[0].id='   ';},'INVALID_ACTION');
  rejects(matrix=>{actionOf(matrix).parameters[0].id='p'.repeat(201);},'INVALID_ACTION');
  rejects(matrix=>{actionOf(matrix).parameters[0].key='   ';},'INVALID_ACTION');
  rejects(matrix=>{actionOf(matrix).parameters[0].key='k'.repeat(201);},'INVALID_ACTION');
  rejects(matrix=>{actionOf(matrix).parameters[0].description=9;},'INVALID_ACTION');
  rejects(matrix=>{actionOf(matrix).parameters[0].description='d'.repeat(2001);},'INVALID_ACTION');
  // Legacy parameters without the optional identity fields still validate.
  const matrix=definition(),parameter=actionOf(matrix).parameters[0];
  delete parameter.id;
  delete parameter.key;
  delete parameter.description;
  assert.doesNotThrow(()=>validateModel(matrix,true));
});

// Minimal transactional double for the model save/publish path; engine locking is verified on Neo4j.
function memoryStore():KernelStore&{activeOf:(workspaceId:string,modelId:string)=>any}{
  let state=new Map<string,any>();
  return {async transaction(workspaceId,write,callback){
    const pending=structuredClone(state),key=(kind:string,id:string)=>JSON.stringify([workspaceId,kind,id]);
    const get=async(kind:string,id:string,revision?:number)=>{const all=pending.get(key(kind,id))??[];return structuredClone(revision===undefined?all.at(-1)??null:all.find((v:any)=>v.revision===revision)??null);};
    const append=async(kind:string,id:string,value:any)=>{const k=key(kind,id);pending.set(k,[...(pending.get(k)??[]),structuredClone(value)]);};
    const entityKey=(kind:'object'|'relation',scope:string,id:string)=>JSON.stringify([workspaceId,kind,scope,id]);
    const entityRevision=(entries:any[],revision?:number)=>structuredClone(revision===undefined?entries.at(-1)??null:entries.find((v:any)=>v.revision===revision)??null);
    const getScoped=(kind:'object'|'relation',id:string,revision?:number,scope?:string)=>{
      if(scope!==undefined)return entityRevision(pending.get(entityKey(kind,scope,id))??[],revision);
      const matches=[...pending.entries()].filter(([k])=>{const p=JSON.parse(k);return Array.isArray(p)&&p.length===4&&p[0]===workspaceId&&p[1]===kind&&p[3]===id;});
      if(matches.length>1)return null;
      return matches[0]?entityRevision(matches[0][1],revision):null;
    };
    const allScoped=(kind:'object'|'relation',id:string)=>[...pending.entries()].filter(([k])=>{const p=JSON.parse(k);return Array.isArray(p)&&p.length===4&&p[0]===workspaceId&&p[1]===kind&&p[3]===id;}).map(([,entries])=>entityRevision(entries)).filter(Boolean);
    const tx:KernelTransaction={getModel:(k,r)=>get('model',JSON.stringify(k),r),saveModel:r=>append('model',JSON.stringify({modelId:r.definition.modelId,version:r.definition.version}),r),
      getActiveModel:async id=>pending.get(key('active',id))??null,setActiveModel:async r=>{pending.set(key('active',r.modelId),structuredClone(r));},
      getObject:(id,r,typeId)=>getScoped('object',id,r,typeId),getObjectCandidates:async id=>allScoped('object',id),
      appendObject:async r=>{const k=entityKey('object',r.typeId,r.objectId);pending.set(k,[...(pending.get(k)??[]),structuredClone(r)]);},
      getRelation:(id,r,ownerTypeId)=>getScoped('relation',id,r,ownerTypeId),
      appendRelation:async(r,scope)=>{if(!scope)return;const k=entityKey('relation',scope.ownerTypeId,r.relationId);pending.set(k,[...(pending.get(k)??[]),structuredClone(r)]);},
      listRelations:async ownerTypeId=>[...pending.entries()].filter(([k])=>{const p=JSON.parse(k);return Array.isArray(p)&&p.length===4&&p[0]===workspaceId&&p[1]==='relation'&&(ownerTypeId===undefined||p[2]===ownerTypeId);}).map(([,v])=>v.at(-1)),
      getOperation:async id=>get('operation',id),saveOperation:async r=>append('operation',r.operationId,r)};
    const result=await callback(tx);if(write)state=pending;return result;
  },activeOf:(workspaceId:string,modelId:string)=>structuredClone(state.get(JSON.stringify([workspaceId,'active',modelId]))??null)};
}

const actor={principalId:'alice'};
const allow:Authorizer=async()=>({revision:'1'});
const command=(operationId:string,kind:Command['kind'],payload:any,expectedRevision=0):Command=>({workspaceId:'w',operationId,kind,payload,expectedRevision} as Command);

test('saving and publishing a model with the extended contracts stores, digests and returns it unchanged',async()=>{
  const service=new OntologyKernelService(memoryStore(),allow);
  const matrix=definition();
  assert.equal((await service.execute(actor,command('save-contracts','saveModel',matrix))).state,'committed');
  assert.equal((await service.execute(actor,command('publish-contracts','publishModel',{modelId:KEY.modelId,version:KEY.version},1))).state,'committed');
  const record=await service.readModel(actor,{workspaceId:'w',key:KEY});
  assert.equal(record?.status,'published');
  assert.equal(record?.digest,canonicalDigest(matrix));
  assert.deepEqual(record?.definition,matrix);
  assert.deepEqual(canonical(restoreOntologyModel(record!.definition)),canonical(source()));
});

test('saving a draft with a malformed typed contract is rejected without consuming a revision',async()=>{
  const service=new OntologyKernelService(memoryStore(),allow);
  const broken=definition();
  (propertyOf(broken,'supplier','supplier-code') as any).primaryKey='yes';
  const rejected=await service.execute(actor,command('save-bad','saveModel',broken));
  assert.equal(rejected.state,'rejected');
  assert.equal(rejected.code,'INVALID_PROPERTY');
  assert.equal(await service.readModel(actor,{workspaceId:'w',key:KEY}),null);
});
