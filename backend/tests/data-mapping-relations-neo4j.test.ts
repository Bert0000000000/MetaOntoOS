import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {SourceImportService,type SourceBatch} from '../src/ontology-kernel/source-import.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import type {AuthorizationLease} from '../src/ontology-kernel/platform-authority.ts';

const origin=process.env.METAONTOOS_NEO4J_ORIGIN,username=process.env.METAONTOOS_NEO4J_USER??'neo4j',password=process.env.METAONTOOS_NEO4J_PASSWORD??'';
const skip=origin?false:'METAONTOOS_NEO4J_ORIGIN not set';

/** Opt-in against a real graph: a mapped foreign key must become a relation instance, once. */
test('mapping materializes a foreign key as one relation instance between the source and target objects',{skip},async()=>{
 const namespace='relations-'+randomUUID().replace(/-/g,'').slice(0,12),workspace='w-'+randomUUID().slice(0,8);
 const store=new Neo4jKernelStore({origin:origin!,username,password,namespace});
 await store.initialize();
 const model:any={schemaVersion:2,working:{objects:[
  {id:'order',key:'order',name:'订单',parentId:'',description:'',identifier:'code',lifecycle:[],semanticRefs:[],properties:[{id:'code',name:'编号',key:'code',type:'string',origin:'source',required:true,description:''}]},
  {id:'customer',key:'customer',name:'客户',parentId:'',description:'',identifier:'code',lifecycle:[],semanticRefs:[],properties:[{id:'code',name:'编号',key:'code',type:'string',origin:'source',required:true,description:''}]}],
  relations:[{id:'placed-by',from:'order',to:'customer',name:'下单客户',condition:'',direction:'forward',cardinality:'1:1',description:''}],
  actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[]},semantics:{items:[]},releases:[]};
 const definition=projectOntologyModel(model,{modelId:'m',version:'1'}),modelRef={modelId:'m',version:'1',digest:canonicalDigest(definition)};
 await store.transaction(workspace,true,tx=>tx.saveModel({definition,revision:1,status:'published',digest:modelRef.digest}));
 await store.transaction(workspace,true,tx=>tx.setActiveModel(modelRef));
 const graphRevision=await store.transaction(workspace,false,tx=>tx.getDataRevision!()),runId=randomUUID();
 const source={kind:'http-snapshot' as const,datasetId:'d',sourceId:'s',runId:'r',row:1,keyDigest:'k',inputDigest:'i',mappingRunId:runId,planDigest:'p'};
 const objects:any[]=[
  {objectId:'o1',typeId:'order',model:modelRef,values:{code:'O1'},revision:1,source:{...source,keyDigest:'ko'}},
  {objectId:'c1',typeId:'customer',model:modelRef,values:{code:'C1'},revision:1,source:{...source,keyDigest:'kc'}}];
 const expected=[{objectId:'o1',revision:0,fields:['code']},{objectId:'c1',revision:0,fields:['code']}];
 const relations=[{relationId:'relation-o1-C1',model:modelRef,typeId:'placed-by',participants:[{roleId:'from',objectId:'o1'},{roleId:'to',objectId:'c1'}],authority:{kind:'platform' as const}}];
 const batch:SourceBatch={id:runId,actorId:'alice',graphRevision,planDigest:'p',inputDigest:'i',model:modelRef,expected,objects,relations,digest:canonicalDigest({id:'batch',actorId:'alice',input:{expected,relations}})};
 const lease:AuthorizationLease={workspaceId:workspace,principalId:'alice',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
 const outcome=await new SourceImportService(store).apply(lease,batch);
 assert.equal(outcome.state,'committed',JSON.stringify(outcome));
 const relation=await store.transaction(workspace,false,tx=>tx.getRelation('relation-o1-C1'));
 assert.ok(relation,'the mapped foreign key must become a relation instance');
 assert.equal(relation!.typeId,'placed-by');
 assert.deepEqual(relation!.participants.map(participant=>[participant.roleId,participant.objectId]).sort(),[['from','o1'],['to','c1']]);
 const replay=await new SourceImportService(store).apply(lease,batch);
 assert.equal(replay.state,'committed',JSON.stringify(replay));
 const stored=await store.transaction(workspace,false,tx=>tx.listRelations());
 assert.equal(stored.length,1,'a replay must return the receipt instead of stacking a second edge');
});

test('a published model revision stays immutable when a draft mirror replay arrives',{skip},async()=>{
 const namespace='publish-'+randomUUID().replace(/-/g,'').slice(0,12),workspace='w-'+randomUUID().slice(0,8);
 const store=new Neo4jKernelStore({origin:origin!,username,password,namespace});await store.initialize();
 const definition:any={modelId:'m',version:'1',objectTypes:[{id:'t',properties:[]}],relationTypes:[]},digest=canonicalDigest(definition);
 await store.transaction(workspace,true,tx=>tx.saveModel({definition,revision:1,status:'published',digest}));
 await store.transaction(workspace,true,tx=>tx.saveModel({definition,revision:1,status:'draft',digest}));
 const afterReplay=await store.transaction(workspace,false,tx=>tx.getModel({modelId:'m',version:'1'}));
 assert.equal(afterReplay?.status,'published','a replay must not downgrade a published revision');
 await store.transaction(workspace,true,tx=>tx.saveModel({definition,revision:2,status:'draft',digest}));
 const draft=await store.transaction(workspace,false,tx=>tx.getModel({modelId:'m',version:'1'}));
 assert.equal(draft?.revision,2);assert.equal(draft?.status,'draft');
 await store.transaction(workspace,true,tx=>tx.saveModel({definition,revision:1,status:'draft',digest}));
 const still=await store.transaction(workspace,false,tx=>tx.getModel({modelId:'m',version:'1'}));
 assert.equal(still?.revision,2,'an out-of-order replay must not move currentRevision backwards');
});
