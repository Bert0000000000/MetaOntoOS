import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {KernelError, type KernelStore,type KernelTransaction,type Command,type ModelDefinition,type Authorizer} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

// A transaction test double exercises service rollback/authorization; engine locking is verified on Neo4j.
function memoryStore():KernelStore{
  let state=new Map<string,any>();
  return {async transaction(workspaceId,write,callback){
    const pending=structuredClone(state),key=(kind:string,id:string)=>JSON.stringify([workspaceId,kind,id]);
    const get=async(kind:string,id:string,revision?:number)=>{const all=pending.get(key(kind,id))??[];return structuredClone(revision===undefined?all.at(-1)??null:all.find((v:any)=>v.revision===revision)??null);};
    const append=async(kind:string,id:string,value:any)=>{const k=key(kind,id);pending.set(k,[...(pending.get(k)??[]),structuredClone(value)]);};
    const tx:KernelTransaction={getModel:(k,r)=>get('model',JSON.stringify(k),r),saveModel:r=>append('model',JSON.stringify({modelId:r.definition.modelId,version:r.definition.version}),r),
      getActiveModel:async id=>pending.get(key('active',id))??null,setActiveModel:async r=>{pending.set(key('active',r.modelId),structuredClone(r));},
      getObject:(id,r)=>get('object',id,r),appendObject:r=>append('object',r.objectId,r),getRelation:(id,r)=>get('relation',id,r),appendRelation:r=>append('relation',r.relationId,r),
      listRelations:async()=>[...pending.entries()].filter(([k])=>{const [w,t]=JSON.parse(k);return w===workspaceId&&t==='relation';}).map(([,v])=>v.at(-1)),
      getOperation:async id=>pending.get(key('operation',id))??null,saveOperation:async r=>{pending.set(key('operation',r.operationId),structuredClone(r));}};
    const result=await callback(tx);if(write)state=pending;return result;
  }};
}
const actor={principalId:'alice'};
const definition:ModelDefinition={modelId:'m',version:'1',objectTypes:[{id:'thing',properties:[{id:'name',kind:'string',required:true},{id:'secret',kind:'string',required:false}]}],relationTypes:[]};
const allow:Authorizer=async()=>({revision:'1'});
const command=(operationId:string,kind:Command['kind'],payload:any,expectedRevision=0):Command=>({workspaceId:'w',operationId,kind,payload,expectedRevision} as Command);
async function ready(authorizer=allow,model=definition){const store=memoryStore(),service=new OntologyKernelService(store,authorizer);await service.execute(actor,command('save','saveModel',model));await service.execute(actor,command('pub','publishModel',{modelId:model.modelId,version:model.version},1));return {store,service};}
const object={objectId:'o',typeId:'thing',model:{modelId:'m',version:'1',digest:canonicalDigest(definition)},values:{name:'one',secret:'hidden'}};
test('authorization provider is mandatory and denied requests cannot create operation markers',async()=>{
  assert.throws(()=>new OntologyKernelService(memoryStore(),undefined as any),{code:'AUTHORIZER_REQUIRED'});
  const store=memoryStore(),service=new OntologyKernelService(store,async()=>{throw new KernelError('FORBIDDEN','Denied');});
  assert.deepEqual(await service.execute(actor,command('s','saveModel',definition)),{state:'rejected',operationId:'s',code:'FORBIDDEN'});
  assert.equal(await new OntologyKernelService(store,allow).readOperation(actor,{workspaceId:'w',operationId:'s'}),null);
});
test('save, publish, idempotency, principal isolation, optimistic conflict and immutable history',async()=>{
  const {service}=await ready();const c=command('put','putObject',object);
  const first=await service.execute(actor,c);assert.equal(first.state,'committed');assert.deepEqual(await service.execute(actor,c),first);
  assert.equal((await service.execute(actor,{...c,payload:{...object,values:{name:'changed'}}} as Command)).state,'conflict');
  assert.equal((await service.execute({principalId:'bob'},c)).state,'rejected');
  await assert.rejects(service.readOperation({principalId:'bob'},{workspaceId:'w',operationId:'put'}),{code:'FORBIDDEN'});
  assert.equal((await service.execute(actor,command('stale','putObject',object))).state,'conflict');
  assert.equal((await service.execute(actor,command('update','putObject',{...object,values:{name:'two'}},1))).state,'committed');
  assert.equal((await service.readObject(actor,{workspaceId:'w',objectId:'o',revision:1}))?.values.name,'one');
  assert.equal((await service.readObject(actor,{workspaceId:'w',objectId:'o'}))?.revision,2);
  assert.equal(await service.readObject(actor,{workspaceId:'another',objectId:'o'}),null);
  assert.equal((await service.execute(actor,command('resave','saveModel',definition,2))).state,'rejected');
});
test('authorization revision changes roll back both domain and marker',async()=>{
  const {store}=await ready();let calls=0;
  const service=new OntologyKernelService(store,async()=>({revision:++calls<=3?'1':'2'}));
  assert.deepEqual(await service.execute(actor,command('put','putObject',object)),{state:'rejected',operationId:'put',code:'AUTHORIZATION_CHANGED'});
  const reader=new OntologyKernelService(store,allow);assert.equal(await reader.readObject(actor,{workspaceId:'w',objectId:'o'}),null);assert.equal(await reader.readOperation(actor,{workspaceId:'w',operationId:'put'}),null);
});
test('field projection hides only explicit FORBIDDEN; history and replay honor revocation',async()=>{
  const {store,service}=await ready();const c=command('put','putObject',object);await service.execute(actor,c);
  const projected=new OntologyKernelService(store,async r=>{if(r.field==='secret')throw new KernelError('FORBIDDEN','Denied');return {revision:'1'};});
  assert.deepEqual((await projected.readObject(actor,{workspaceId:'w',objectId:'o'}))?.values,{name:'one'});
  const broken=new OntologyKernelService(store,async r=>{if(r.field)throw new Error('auth unavailable');return {revision:'1'};});
  await assert.rejects(broken.readObject(actor,{workspaceId:'w',objectId:'o'}),{code:'AUTHORIZATION_UNAVAILABLE'});
  const revoked=new OntologyKernelService(store,async()=>{throw new KernelError('FORBIDDEN','Denied');});
  await assert.rejects(revoked.readObject(actor,{workspaceId:'w',objectId:'o',revision:1}),{code:'FORBIDDEN'});
  assert.equal((await revoked.execute(actor,c)).state,'rejected');
});
test('replacing an object cannot erase a field the caller cannot write',async()=>{
  const {store,service}=await ready();await service.execute(actor,command('put','putObject',object));
  const limited=new OntologyKernelService(store,async request=>{if(request.action==='object:write'&&request.field==='secret')throw new KernelError('FORBIDDEN','Denied');return {revision:'1'};});
  const result=await limited.execute(actor,command('erase','putObject',{...object,values:{name:'two'}},1));
  assert.equal(result.state,'rejected');
  assert.equal((await service.readObject(actor,{workspaceId:'w',objectId:'o'}))?.values.secret,'hidden');
});
test('caller mutation during authorization cannot change operation ownership',async()=>{
  const store=memoryStore(),caller={principalId:'alice'};
  const service=new OntologyKernelService(store,async()=>{caller.principalId='bob';return {revision:'1'};});
  const result=await service.execute(caller,command('save','saveModel',definition));assert.equal(result.state,'committed');
  const marker=await new OntologyKernelService(store,allow).readOperation(actor,{workspaceId:'w',operationId:'save'});assert.equal(marker?.principalId,'alice');
});
test('relation replacement checks removed participants and preserves relation and marker on denial',async()=>{
  const model={...definition,relationTypes:[{id:'optional',roles:[{id:'member',objectTypeIds:['thing'],min:0,max:1}]}]};
  const {store,service}=await ready(allow,model),ref={...object.model,digest:canonicalDigest(model)};
  assert.equal((await service.execute(actor,command('object','putObject',{...object,model:ref}))).state,'committed');
  const relation={relationId:'r',model:ref,typeId:'optional',authority:{kind:'platform'},participants:[{roleId:'member',objectId:'o'}]};
  assert.equal((await service.execute(actor,command('relation','putRelation',relation))).state,'committed');
  const before=await service.readRelation(actor,{workspaceId:'w',relationId:'r'});let hiddenObjectChecks=0;
  const limited=new OntologyKernelService(store,async r=>{if(r.action==='object:read'&&r.resourceId==='o'){hiddenObjectChecks++;throw new KernelError('FORBIDDEN','Denied');}return {revision:'1'};});
  const removal=command('remove','putRelation',{...relation,participants:[]},1);
  assert.deepEqual(await limited.execute(actor,removal),{state:'rejected',operationId:'remove',code:'FORBIDDEN'});
  assert.equal(hiddenObjectChecks,1);assert.deepEqual(await service.readRelation(actor,{workspaceId:'w',relationId:'r'}),before);
  assert.equal(await service.readOperation(actor,{workspaceId:'w',operationId:'remove'}),null);
  let removedParticipantChecks=0;
  const revokedBeforeCommit=new OntologyKernelService(store,async r=>{
    if(r.action==='object:read'&&r.resourceId==='o'&&++removedParticipantChecks===2)throw new KernelError('FORBIDDEN','Denied');
    return {revision:'1'};
  });
  assert.deepEqual(await revokedBeforeCommit.execute(actor,{...removal,operationId:'late-remove'}),{state:'rejected',operationId:'late-remove',code:'FORBIDDEN'});
  assert.equal(removedParticipantChecks,2);assert.deepEqual(await service.readRelation(actor,{workspaceId:'w',relationId:'r'}),before);
  assert.equal(await service.readOperation(actor,{workspaceId:'w',operationId:'late-remove'}),null);
  // A successful removal must still require the removed participant on later replay.
  assert.equal((await service.execute(actor,removal)).state,'committed');hiddenObjectChecks=0;
  assert.deepEqual(await limited.execute(actor,removal),{state:'rejected',operationId:'remove',code:'FORBIDDEN'});
  assert.equal(hiddenObjectChecks,1);assert.equal((await service.readRelation(actor,{workspaceId:'w',relationId:'r'}))?.revision,2);
});
test('relation type properties use the same rules as object properties and survive save/publish',async()=>{
 const relationType={id:'has',roles:[{id:'member',objectTypeIds:['thing'],min:0,max:1}],properties:[{id:'qty',kind:'number' as const,required:true}]};
 const model={...definition,relationTypes:[relationType]};
 const {service}=await ready(allow,model);
 const read=await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'1'}});
 assert.deepEqual(read?.definition.relationTypes[0].properties,[{id:'qty',kind:'number',required:true}]);
 const duplicate={...definition,relationTypes:[{...relationType,properties:[{id:'qty',kind:'number' as const,required:true},{id:'qty',kind:'string' as const,required:false}]}]};
 const invalid={...definition,relationTypes:[{...relationType,properties:[{id:'qty',kind:'geometry' as any,required:true}]}]};
 for(const [value,code] of [[duplicate,'DUPLICATE_DEFINITION'],[invalid,'INVALID_RELATION_PROPERTY']] as const){
  const fresh=new OntologyKernelService(memoryStore(),allow);
  assert.deepEqual(await fresh.execute(actor,command('save','saveModel',value as any)),{state:'rejected',operationId:'save',code});
 }
});
test('relation instance values follow declared relation properties and history keeps them',async()=>{
 const model={...definition,relationTypes:[
  {id:'has',roles:[{id:'member',objectTypeIds:['thing'],min:0,max:1}],properties:[{id:'quantity',kind:'number' as const,required:true},{id:'note',kind:'string' as const,required:false}]},
  {id:'plain',roles:[{id:'member',objectTypeIds:['thing'],min:0,max:1}]},
 ]};
 const {service}=await ready(allow,model),ref={...object.model,digest:canonicalDigest(model)};
 await service.execute(actor,command('object','putObject',{...object,model:ref}));
 const relation={relationId:'r',model:ref,typeId:'has',authority:{kind:'platform' as const},participants:[{roleId:'member',objectId:'o'}],values:{quantity:2}};
 assert.equal((await service.execute(actor,command('relation','putRelation',relation))).state,'committed');
 assert.deepEqual((await service.readRelation(actor,{workspaceId:'w',relationId:'r'}))?.values,{quantity:2});
 assert.equal((await service.execute(actor,command('relation-2','putRelation',{...relation,values:{quantity:3,note:'per-unit'}},1))).state,'committed');
 assert.deepEqual((await service.readRelation(actor,{workspaceId:'w',relationId:'r',revision:1}))?.values,{quantity:2});
 assert.deepEqual((await service.readRelation(actor,{workspaceId:'w',relationId:'r'}))?.values,{quantity:3,note:'per-unit'});
 const invalid:[any,string][]=[
  [{...relation,values:{}},'REQUIRED_RELATION_PROPERTY'],
  [{...relation,values:{quantity:2,unknown:1}},'UNKNOWN_RELATION_PROPERTY'],
  [{...relation,values:{quantity:'2'}},'RELATION_PROPERTY_TYPE'],
  [{...relation,values:[]},'INVALID_RELATION_VALUES'],
  [{...relation,typeId:'plain',values:{quantity:2}},'UNKNOWN_RELATION_PROPERTY'],
  [{...relation,typeId:'missing'},'UNKNOWN_RELATION_TYPE'],
  [{...relation,model:{...ref,digest:'b'.repeat(64)}},'MODEL_NOT_ACTIVE'],
 ];
 for(const [index,[payload,code]] of invalid.entries())assert.deepEqual(await service.execute(actor,command('invalid-'+index,'putRelation',payload,2)),{state:'rejected',operationId:'invalid-'+index,code});
 assert.deepEqual((await service.readRelation(actor,{workspaceId:'w',relationId:'r'}))?.values,{quantity:3,note:'per-unit'},'a rejected write must not touch the current revision');
});
test('replay restores removed-field authorization from original history even after newer writes',async()=>{
  const {store,service}=await ready();await service.execute(actor,command('put','putObject',object));
  const removal=command('remove-secret','putObject',{...object,values:{name:'two'}},1);
  assert.equal((await service.execute(actor,removal)).state,'committed');
  await service.execute(actor,command('later','putObject',{...object,values:{name:'three'}},2));
  const marker=await service.readOperation(actor,{workspaceId:'w',operationId:'remove-secret'});let secretFieldChecks=0;
  const limited=new OntologyKernelService(store,async r=>{if(r.action==='object:write'&&r.field==='secret'){secretFieldChecks++;throw new KernelError('FORBIDDEN','Denied');}return {revision:'1'};});
  assert.deepEqual(await limited.execute(actor,removal),{state:'rejected',operationId:'remove-secret',code:'FORBIDDEN'});
  assert.equal(secretFieldChecks,1);assert.equal((await service.readObject(actor,{workspaceId:'w',objectId:'o'}))?.revision,3);
  assert.deepEqual(await service.readOperation(actor,{workspaceId:'w',operationId:'remove-secret'}),marker);
  assert.deepEqual(Object.keys(marker!).sort(),['digest','operationId','principalId','result']);
});
