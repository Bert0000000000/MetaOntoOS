import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {KernelError, type KernelStore,type KernelTransaction,type Command,type ModelDefinition,type Authorizer} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

// A transaction test double exercises service rollback/authorization; engine locking is verified on Neo4j.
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
      if(matches.length>1)throw new KernelError(kind==='object'?'OBJECT_ID_AMBIGUOUS':'RELATION_ID_AMBIGUOUS','Ambiguous id');
      return matches[0]?entityRevision(matches[0][1],revision):null;
    };
    const allScoped=(kind:'object'|'relation',id:string)=>[...pending.entries()].filter(([k])=>{const p=JSON.parse(k);return Array.isArray(p)&&p.length===4&&p[0]===workspaceId&&p[1]===kind&&p[3]===id;}).map(([,entries])=>entityRevision(entries)).filter(Boolean);
    const tx:KernelTransaction={getModel:(k,r)=>get('model',JSON.stringify(k),r),saveModel:r=>append('model',JSON.stringify({modelId:r.definition.modelId,version:r.definition.version}),r),
      getActiveModel:async id=>pending.get(key('active',id))??null,setActiveModel:async r=>{pending.set(key('active',r.modelId),structuredClone(r));},
      getObject:(id,r,typeId)=>getScoped('object',id,r,typeId),getObjectCandidates:async id=>allScoped('object',id),
      appendObject:async r=>{const k=entityKey('object',r.typeId,r.objectId);pending.set(k,[...(pending.get(k)??[]),structuredClone(r)]);},
      getRelation:(id,r,ownerTypeId)=>getScoped('relation',id,r,ownerTypeId),
      appendRelation:async(r,scope)=>{if(!scope)throw new KernelError('RELATION_OWNER_REQUIRED','Owner required');const k=entityKey('relation',scope.ownerTypeId,r.relationId);pending.set(k,[...(pending.get(k)??[]),structuredClone(r)]);},
      listRelations:async ownerTypeId=>[...pending.entries()].filter(([k])=>{const p=JSON.parse(k);return Array.isArray(p)&&p.length===4&&p[0]===workspaceId&&p[1]==='relation'&&(ownerTypeId===undefined||p[2]===ownerTypeId);}).map(([,v])=>v.at(-1)),
      getOperation:async id=>pending.get(key('operation',id))??null,saveOperation:async r=>{pending.set(key('operation',r.operationId),structuredClone(r));}};
    const result=await callback(tx);if(write)state=pending;return result;
  },activeOf:(workspaceId:string,modelId:string)=>structuredClone(state.get(JSON.stringify([workspaceId,'active',modelId]))??null)};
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
test('republishing a published model is idempotent and reports already',async()=>{
  const {store,service}=await ready();
  const before=(await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'1'}}))!;
  const result=await service.execute(actor,command('pub-again','publishModel',{modelId:'m',version:'1'},2));
  assert.deepEqual(result,{state:'committed',operationId:'pub-again',receipt:{kind:'publishModel',entityId:'m',revision:2},already:true});
  assert.deepEqual(await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'1'}}),before);
  assert.deepEqual(store.activeOf('w','m'),{modelId:'m',version:'1',digest:canonicalDigest(definition)});
  assert.equal((await service.readOperation(actor,{workspaceId:'w',operationId:'pub-again'}))?.result.already,true);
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
test('activateModel moves the active pointer to a published version without rewriting history',async()=>{
  const {store,service}=await ready();
  const second={...definition,version:'2'};
  assert.equal((await service.execute(actor,command('save-2','saveModel',second,0))).state,'committed');
  assert.equal((await service.execute(actor,command('publish-2','publishModel',{modelId:'m',version:'2'},1))).state,'committed');
  assert.deepEqual(store.activeOf('w','m'),{modelId:'m',version:'2',digest:canonicalDigest(second)});
  const third={...definition,version:'3'};
  await service.execute(actor,command('save-3','saveModel',third,0));
  // Not-yet-published target is refused; missing target is distinguished.
  assert.deepEqual(await service.execute(actor,command('activate-unpublished','activateModel',{modelId:'m',version:'3'},2)),{state:'rejected',operationId:'activate-unpublished',code:'MODEL_NOT_PUBLISHED'});
  assert.deepEqual(await service.execute(actor,command('activate-missing','activateModel',{modelId:'m',version:'9'},2)),{state:'rejected',operationId:'activate-missing',code:'MODEL_NOT_FOUND'});
  // Stale expectedRevision pins the current active record (m@2 published revision 2) and conflicts instead of overwriting it.
  assert.deepEqual(await service.execute(actor,command('activate-stale','activateModel',{modelId:'m',version:'1'},0)),{state:'conflict',operationId:'activate-stale',code:'REVISION_CONFLICT',actualRevision:2});
  const rollback=command('rollback-1','activateModel',{modelId:'m',version:'1'},2);
  const committed=await service.execute(actor,rollback);
  assert.deepEqual(committed,{state:'committed',operationId:'rollback-1',receipt:{kind:'activateModel',entityId:'m',revision:2}});
  assert.deepEqual(store.activeOf('w','m'),{modelId:'m',version:'1',digest:canonicalDigest(definition)});
  // Both versions remain published/immutable and replay is idempotent (no second marker write).
  assert.equal((await service.readModel(actor,{workspaceId:'w',key:{modelId:'m',version:'2'}}))?.status,'published');
  assert.deepEqual(await service.execute(actor,rollback),committed);
  assert.equal((await service.readOperation(actor,{workspaceId:'w',operationId:'rollback-1'}))?.result.receipt.kind,'activateModel');
  // A new operation can move the pointer forward again (no MODEL_IMMUTABLE for the pointer itself).
  assert.equal((await service.execute(actor,command('rollback-forward','activateModel',{modelId:'m',version:'2'},2))).state,'committed');
  assert.deepEqual(store.activeOf('w','m'),{modelId:'m',version:'2',digest:canonicalDigest(second)});
});
test('activateModel requires model:publish and cannot write without authorization',async()=>{
  const {store,service}=await ready();
  const second={...definition,version:'2'};await service.execute(actor,command('save-2','saveModel',second,0));await service.execute(actor,command('publish-2','publishModel',{modelId:'m',version:'2'},1));
  const seen:string[]=[];const denied=new OntologyKernelService(store,async r=>{seen.push(r.action);if(r.action==='model:publish')throw new KernelError('FORBIDDEN','Denied');return {revision:'1'};});
  assert.deepEqual(await denied.execute(actor,command('activate-denied','activateModel',{modelId:'m',version:'1'},2)),{state:'rejected',operationId:'activate-denied',code:'FORBIDDEN'});
  assert.deepEqual(seen,['model:publish']);
  assert.equal(await denied.readOperation(actor,{workspaceId:'w',operationId:'activate-denied'}),null);
  assert.deepEqual(store.activeOf('w','m'),{modelId:'m',version:'2',digest:canonicalDigest(second)});
});
test('object and relation ids are scoped by type or owner so equal ids coexist and unscoped reads report ambiguity',async()=>{
  const m={...definition,relationTypes:[{id:'optional',roles:[{id:'member',objectTypeIds:['thing'],min:0,max:1}]}]};
  const n={modelId:'n',version:'1',objectTypes:[{id:'thing',properties:[]},{id:'other',properties:[{id:'name',kind:'string' as const,required:true},{id:'secret',kind:'string' as const,required:false}]}],relationTypes:[{id:'link',roles:[{id:'member',objectTypeIds:['thing'],min:0,max:1}]},{id:'link2',roles:[{id:'member',objectTypeIds:['other'],min:0,max:1}]}]};
  const store=memoryStore(),service=new OntologyKernelService(store,allow);
  for(const model of [m,n]){
    assert.equal((await service.execute(actor,command('save-'+model.modelId,'saveModel',model))).state,'committed');
    assert.equal((await service.execute(actor,command('publish-'+model.modelId,'publishModel',{modelId:model.modelId,version:model.version},1))).state,'committed');
  }
  const mref={...object.model,digest:canonicalDigest(m)},nref={modelId:'n',version:'1',digest:canonicalDigest(n)};
  assert.equal((await service.execute(actor,command('object','putObject',{...object,model:mref}))).state,'committed');
  assert.equal((await service.execute(actor,command('relation','putRelation',{relationId:'r',model:mref,typeId:'optional',authority:{kind:'platform'},participants:[{roleId:'member',objectId:'o'}]}))).state,'committed');
  assert.equal((await service.execute(actor,command('object-other','putObject',{objectId:'o',typeId:'other',model:nref,values:{name:'two'}}))).state,'committed');
  assert.equal((await service.readObject(actor,{workspaceId:'w',objectId:'o',typeId:'thing'}))?.values.name,'one');
  assert.equal((await service.readObject(actor,{workspaceId:'w',objectId:'o',typeId:'other'}))?.values.name,'two');
  await assert.rejects(service.readObject(actor,{workspaceId:'w',objectId:'o'}),{code:'OBJECT_ID_AMBIGUOUS'});
  assert.equal((await service.execute(actor,command('object-n','putObject',{objectId:'o2',typeId:'thing',model:nref,values:{}}))).state,'committed');
  assert.equal((await service.execute(actor,command('relation-n','putRelation',{relationId:'r2',model:nref,typeId:'link',authority:{kind:'platform'},participants:[{roleId:'member',objectId:'o2'}]}))).state,'committed');
  assert.equal((await service.execute(actor,command('relation-other-owner','putRelation',{relationId:'r2',model:nref,typeId:'link2',authority:{kind:'platform'},participants:[{roleId:'member',objectId:'o'}]}))).state,'committed');
  assert.equal((await service.readRelation(actor,{workspaceId:'w',relationId:'r2',ownerTypeId:'thing'}))?.typeId,'link');
  assert.equal((await service.readRelation(actor,{workspaceId:'w',relationId:'r2',ownerTypeId:'other'}))?.typeId,'link2');
  await assert.rejects(service.readRelation(actor,{workspaceId:'w',relationId:'r2'}),{code:'RELATION_ID_AMBIGUOUS'});
  const unchangedRelation=await service.readRelation(actor,{workspaceId:'w',relationId:'r',ownerTypeId:'thing'});
  assert.equal(unchangedRelation?.typeId,'optional');assert.equal(unchangedRelation?.revision,1);
});
test('a relation type may link canonical objects of another type and another type version when its roles allow them',async()=>{
  const alpha={modelId:'alpha',version:'1',objectTypes:[{id:'alpha',properties:[{id:'name',kind:'string' as const,required:true}]}],relationTypes:[{id:'owns',roles:[{id:'owner',objectTypeIds:['alpha'],min:1,max:1},{id:'target',objectTypeIds:['beta'],min:1,max:1}],properties:[{id:'qty',kind:'number' as const,required:false}]}]};
  const beta={modelId:'beta',version:'1',objectTypes:[{id:'beta',properties:[{id:'name',kind:'string' as const,required:true}]}],relationTypes:[]};
  const store=memoryStore(),service=new OntologyKernelService(store,allow);
  for(const model of [alpha,beta]){
    assert.equal((await service.execute(actor,command('save-'+model.modelId,'saveModel',model))).state,'committed');
    assert.equal((await service.execute(actor,command('publish-'+model.modelId,'publishModel',{modelId:model.modelId,version:model.version},1))).state,'committed');
  }
  const alphaRef={modelId:'alpha',version:'1',digest:canonicalDigest(alpha)},betaRef={modelId:'beta',version:'1',digest:canonicalDigest(beta)};
  assert.equal((await service.execute(actor,command('object-a','putObject',{objectId:'a1',typeId:'alpha',model:alphaRef,values:{name:'甲'}}))).state,'committed');
  assert.equal((await service.execute(actor,command('object-b','putObject',{objectId:'b1',typeId:'beta',model:betaRef,values:{name:'乙'}}))).state,'committed');
  const relation={relationId:'cross-1',model:alphaRef,typeId:'owns',authority:{kind:'platform'},participants:[{roleId:'owner',objectId:'a1'},{roleId:'target',objectId:'b1'}],values:{qty:2}};
  assert.equal((await service.execute(actor,command('relation-cross','putRelation',relation))).state,'committed');
  const stored=await service.readRelation(actor,{workspaceId:'w',relationId:'cross-1'});
  assert.deepEqual(stored?.participants.map(participant=>[participant.roleId,participant.objectId,participant.objectRevision]),[['owner','a1',1],['target','b1',1]]);
  assert.deepEqual(stored?.values,{qty:2});
  // Wrong endpoint type is still rejected even though the object exists and its model is canonical.
  assert.deepEqual(await service.execute(actor,command('relation-wrong-type','putRelation',{...relation,relationId:'cross-bad',participants:[{roleId:'owner',objectId:'a1'},{roleId:'target',objectId:'a1'}]})),{state:'rejected',operationId:'relation-wrong-type',code:'PARTICIPANT_TYPE'});
  // A newer version of the owner type can link an object written under the older active version.
  const alpha2={...alpha,version:'2'};
  assert.equal((await service.execute(actor,command('save-alpha-2','saveModel',alpha2))).state,'committed');
  assert.equal((await service.execute(actor,command('publish-alpha-2','publishModel',{modelId:'alpha',version:'2'},1))).state,'committed');
  const alpha2Ref={modelId:'alpha',version:'2',digest:canonicalDigest(alpha2)};
  assert.equal((await service.execute(actor,command('relation-v2','putRelation',{...relation,relationId:'cross-2',model:alpha2Ref}))).state,'committed');
  const v2=await service.readRelation(actor,{workspaceId:'w',relationId:'cross-2'});
  assert.equal(v2?.model.version,'2');assert.deepEqual(v2?.participants.map(participant=>participant.objectId),['a1','b1']);
});
