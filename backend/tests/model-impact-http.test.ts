import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {sql} from 'drizzle-orm';
import {readConfig} from '../src/config.ts';
import {DataImpactService} from '../src/data/impact-analysis.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';
import type {OntologyModel} from '../src/ontology/domain.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {initialSharedState} from '../src/shared/domain.ts';
import * as schema from '../src/ontology/schema.ts';

/**
 * Task 20 isolation evidence for the model-level publish impact contract.
 *
 * Seeds an isolated Neo4j namespace with an active published v22 model (sections + object/relation
 * definitions), seeds the disposable PostgreSQL database with the shared authorization state and
 * mapping runs that reference the model, then runs the production `DataImpactService.modelAnalyze`
 * against a real request-shaped candidate that removes a property/type/relation and adds a new type.
 * Asserts scope/breaking/additive/consumers/digests and that neither PostgreSQL nor the kernel were
 * written. Runs only through `.local/scratch-db2.mjs` with an isolated namespace; the fixed
 * `metaontoos_local` namespace and `local-ontology` workspace are refused.
 */
const disposable=process.env.NODE_ENV==='test'&&Boolean(process.env.METAONTOOS_TEST_DATABASE_NAME);
const NS=process.env.METAONTOOS_NEO4J_NAMESPACE,NEO4J_ORIGIN=process.env.METAONTOOS_NEO4J_ORIGIN,NEO4J_USER=process.env.METAONTOOS_NEO4J_USER,NEO4J_PASSWORD=process.env.METAONTOOS_NEO4J_PASSWORD;
const skip=!disposable?'requires the disposable database from .local/scratch-db2.mjs':!NS?'METAONTOOS_NEO4J_NAMESPACE not set':!NEO4J_ORIGIN||!NEO4J_USER||NEO4J_PASSWORD===undefined?'METAONTOOS_NEO4J_ORIGIN/USER/PASSWORD not set':false;
const base=(id:string,name:string,properties:{id:string;name:string;kind:string}[]):Record<string,unknown>=>({id,name,key:id,parentId:'',description:'',identifier:'',lifecycle:[],semanticRefs:[],properties:properties.map(property=>({...property,key:property.id,type:property.kind,origin:'source',required:true,description:''}))});
function workbenchModel():OntologyModel{
 const model=emptyModel();
 model.working.objects=[
  base('device','设备',[{id:'serial',name:'序列号',kind:'string'},{id:'status',name:'状态',kind:'string'}]) as never,
  base('site','站点',[{id:'siteName',name:'名称',kind:'string'}]) as never,
 ];
 model.working.relations=[{id:'device-site',name:'所属站点',from:'device',to:'site',cardinality:'n:1',direction:'forward'}];
 model.working.actions=[{id:'inspect',name:'巡检',objectId:'device',parameters:[],execution:{provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'status',value:'已巡检'}],preconditions:[],amount:{kind:'nonmonetary'}}}];
 model.working.flows=[{id:'inspect-flow',name:'巡检流程',objectId:'device',steps:[{id:'step',kind:'action',actionId:'inspect',nextIds:[]}]}];
 return model;
}
test('model impact summary reads real mapping runs and the kernel active baseline without writing',{skip,timeout:180_000},async t=>{
 if(NS==='metaontoos_local')throw new Error('refusing the fixed kernel namespace metaontoos_local');
 const config=await readConfig();
 if(config.workspaceId==='local-ontology')throw new Error('refusing the fixed local-ontology workspace');
 const kernel={provider:'neo4j' as const,origin:NEO4J_ORIGIN!,username:NEO4J_USER!,password:NEO4J_PASSWORD!,namespace:NS!};
 const workspace=`p3-model-impact-${randomBytes(5).toString('hex')}`,principal='p3-impact-probe',operatorId='p3-impact-operator';
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')) as {databaseUrl:string};
 const admin=postgres(adminConfig.databaseUrl,{max:2,onnotice:()=>{}});
 const appClient=postgres(config.databaseUrl,{max:2,onnotice:()=>{}}),db=drizzle(appClient,{schema});
 const store=new Neo4jKernelStore(kernel),graph=new Neo4jClient(kernel);
 const kernelCount=async()=>{const [row]=await graph.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId RETURN count(n) AS n',{namespace:NS,workspaceId:workspace}));return Number(row?.n??0);};
 const mappingCount=async()=>Number((await admin`select count(*)::int as n from metaontoos_data.mapping_runs where workspace_id=${workspace}`)[0]!.n);
 const service=new DataImpactService({...config,workspaceId:workspace,operatorId,ontologyKernel:kernel,principalId:principal,sessionCreatedAt:new Date().toISOString(),sessionAgeMinutes:1},
  {withLease:async(_identity:any,run:any)=>db.transaction(async tx=>{
    await tx.execute(sql`select set_config('metaontoos.workspace_id',${workspace},true),set_config('metaontoos.operator_id',${operatorId},true)`);
    return run({workspaceId:workspace,principalId:principal,authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'}),transaction:tx});
   }),close:async()=>{}} as never,
  ()=>store as never);
 try{
  await t.test('seed isolated active published v22 and disposable PostgreSQL consumers',async()=>{
   const model=workbenchModel();
   const definition=projectOntologyModel(model,{modelId:workspace,version:'22'},{revision:22,updatedAt:new Date().toISOString()});
   validateModel(definition,false);const digest=canonicalDigest(definition);
   await store.transaction(workspace,true,async tx=>{await tx.saveModel({definition,revision:22,status:'published',digest});await tx.setActiveModel({modelId:workspace,version:'22',digest});});
   const snapshot={schemaVersion:1,revision:0,source:'database',updatedAt:new Date().toISOString(),model:emptyModel()};
   const shared=initialSharedState(principal);
   // The shared root owns workspace identity: every other schema (and mapping_runs) hangs off it.
   // Objects (not pre-stringified JSON) are handed to the driver so jsonb columns store JSON objects.
   await admin`insert into metaontoos_shared.workspaces(id,operator_id,revision,state) values(${workspace},${operatorId},0,${shared as never})`;
   await admin`insert into metaontoos_ontology.workspaces(id,operator_id,revision,snapshot) values(${workspace},${operatorId},0,${snapshot as never})`;
   assert.equal((await mappingCount()),0);
   const plan=(typeId:string,assetDatasetId:string,fields:string[],relations:{relationId:string;targetTypeId:string}[]=[])=>({plan:{datasetId:assetDatasetId,model:{modelId:workspace,version:'22',digest},typeId,identityColumnId:fields[0],fields:fields.map((propertyId,index)=>({propertyId,columnId:'column-'+(index+1),conversion:'string'})),...(relations.length?{relations}:{})}});
   const assetA='a'.repeat(64),assetB='b'.repeat(64);
   // Two runs for the same dataset/type: only the latest must be analyzed.
   await admin`insert into metaontoos_data.mapping_runs(workspace_id,id,actor_id,fingerprint,status,input,created_at,updated_at) values
     (${workspace},${randomUUID()},${operatorId},${'f'.repeat(64)},'committed',${plan('device',assetA,['serial','status']) as never},now()-interval '2 hours',now()-interval '1 hour'),
     (${workspace},${randomUUID()},${operatorId},${'e'.repeat(64)},'committed',${plan('device',assetA,['serial','status']) as never},now()-interval '10 minutes',now()-interval '5 minutes'),
     (${workspace},${randomUUID()},${operatorId},${'d'.repeat(64)},'committed',${plan('device',assetB,['serial','status'],[{relationId:'device-site',targetTypeId:'site'}]) as never},now()-interval '3 minutes',now()-interval '2 minutes'),
     (${workspace},${randomUUID()},${operatorId},${'c'.repeat(64)},'committed',${plan('site',assetB,['siteName']) as never},now()-interval '2 minutes',now()-interval '1 minute')`;
   assert.equal((await mappingCount()),4);
  });
  await t.test('candidate removing a property/type/relation yields real breaking entries with scope and additive',async()=>{
   const beforeMapping=await mappingCount(),beforeKernel=await kernelCount();
   const model=workbenchModel();
   // Candidate: drop device.status, drop site type + device-site relation, add a new sensor type.
   (model.working.objects[0] as {properties:unknown[]}).properties=(model.working.objects[0] as {properties:{id:string}[]}).properties.filter(property=>property.id!=='status');
   model.working.objects=model.working.objects.filter(object=>object.id!=='site');
   model.working.relations=[];
   model.working.objects.push(base('sensor','传感器',[{id:'sensorId',name:'编号',kind:'string'}]) as never);
   const candidateDefinition=projectOntologyModel(model,{modelId:workspace,version:'23'},{revision:23,updatedAt:new Date().toISOString()});
   const digest=canonicalDigest(JSON.parse(JSON.stringify(candidateDefinition)));
   const result=await service.modelAnalyze({id:'probe',principalId:principal} as never,{modelId:workspace,version:'23',candidateDefinition});
   t.diagnostic(`scope assets=${result.scope.assets} runs=${result.scope.runs} truncated=${result.scope.truncated} breaking=${result.breaking.length} additive=${result.additive.length}`);
   assert.equal(result.scope.assets,2,'two distinct datasets referenced by the runs');
   assert.equal(result.scope.runs,3,'latest run per dataset/type');
   assert.equal(result.scope.truncated,false);
   const kinds=result.breaking.map(entry=>entry.kind+':'+entry.item).sort();
   assert.ok(kinds.includes('property-removed:status'),'dropped property is breaking: '+JSON.stringify(kinds));
   assert.ok(kinds.includes('object-type-removed:site'),'dropped type is breaking: '+JSON.stringify(kinds));
   assert.ok(kinds.includes('relation-removed:device-site'),'dropped relation is breaking: '+JSON.stringify(kinds));
   for(const entry of result.breaking){assert.ok(entry.runId&&entry.datasetId&&entry.reason&&entry.collection);assert.ok(['object','property','relation'].includes(entry.collection));}
   assert.ok(result.additive.some(entry=>entry.item==='sensor'&&entry.kind==='object-type-added'),'new type is additive');
   assert.ok(result.consumers.mappings.length===3,'one consumer per analyzed run');
   assert.ok(result.consumers.applicationActions.some(consumer=>consumer.id===workspace+':inspect'),'candidate action referencing an affected type is a consumer');
   assert.ok(result.consumers.semanticQueries.length>=1);
   assert.match(result.model.fromDigest!,/^[a-f0-9]{64}$/);
   assert.equal(result.model.candidateDigest,digest);
   assert.notEqual(result.model.fromDigest,result.model.candidateDigest);
   assert.equal(result.model.modelId,workspace);assert.equal(result.model.version,'23');
   assert.equal(await mappingCount(),beforeMapping,'no PostgreSQL write');
   assert.equal(await kernelCount(),beforeKernel,'no kernel write');
  });
  await t.test('candidate keeping every mapped definition reports no breaking items but keeps scope/consumers',async()=>{
   const model=workbenchModel();
   const candidateDefinition=projectOntologyModel(model,{modelId:workspace,version:'24'},{revision:24,updatedAt:new Date().toISOString()});
   const result=await service.modelAnalyze({id:'probe',principalId:principal} as never,{modelId:workspace,version:'24',candidateDefinition});
   assert.deepEqual(result.breaking,[]);
   assert.equal(result.scope.runs,3);
   assert.equal(result.consumers.mappings.length,3);
   t.diagnostic(`unchanged candidate: breaking=0 scope.assets=${result.scope.assets} consumers.mappings=${result.consumers.mappings.length}`);
  });
 }finally{
  // Each cleanup step is independent so one failure cannot skip the remaining stores.
  try{
   await admin.begin(async tx=>{
    await tx`delete from metaontoos_data.mapping_runs where workspace_id=${workspace}`;
    // The shared root is the parent row: delete the ontology workspace (child) first.
    await tx`delete from metaontoos_ontology.workspaces where id=${workspace}`;
    await tx`delete from metaontoos_shared.workspaces where id=${workspace}`;
   });
  }catch(error){console.error('postgres cleanup:',error instanceof Error?error.message:error);}
  finally{await admin.end({timeout:5}).catch(()=>{});}
  try{await graph.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:NS,workspaceId:workspace}));}
  catch(error){console.error('kernel cleanup:',error instanceof Error?error.message:error);}
  await service.close().catch?.(()=>{});
  await appClient.end({timeout:5}).catch(()=>{});
 }
});
