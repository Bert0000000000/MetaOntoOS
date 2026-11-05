import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {emptyModel,type OntologyModel} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionKernelAdoption} from '../src/recognition/kernel-adoption.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {kernelAdoptionSelections} from '../src/recognition/kernel-adoption-selection.ts';
import {adoptRecognitionCandidates} from '../src/recognition/domain.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';

/**
 * Task 34: relation / semantic candidate adoption evidence.
 *
 * 1. A DB-free planner proof: `kernelAdoptionSelections` keeps `create` decisions for relation and
 *    semantic candidates (only `link-existing` is object-only), and the legacy planner appends both
 *    definition kinds into the workbench model while rejecting duplicate keys/ids and uncovered
 *    relation endpoints. This part runs in the normal unit gate (no env).
 * 2. An opt-in isolated end-to-end proof (scratch database + isolated Neo4j namespace): the production
 *    `adoptRecognitionCandidates` kernel command commits relation + semantic create decisions through
 *    the internal outbox into exactly one `auto-*` draft, keeps sections, never publishes, is
 *    idempotent, and rejects key conflicts / unknown candidates without enqueueing intents.
 */
const workspaceId='p3-adoption-relations';void workspaceId;
const object=(id:string,name:string)=>({id,name,key:id,parentId:'',description:'',identifier:'',lifecycle:['active'],semanticRefs:[],properties:[]});
const relation=(id:string,name:string,key:string,from:string,to:string)=>({id,name,key,from,to,cardinality:'n:1',direction:'forward',description:''});
const semantic=(id:string,name:string,key:string)=>({id,name,key,kind:'term' as const,definition:'识别得到的术语定义。',scope:'供应域',settings:{},changeNote:'识别结果。',synonyms:[]});
const baseModel=():OntologyModel=>{
 const model=emptyModel();
 (model.working.objects as unknown[])=[object('orders','订单'),object('customer','客户')];
 (model.working.relations as unknown[])=[relation('rel-placed-by','下单客户','placed_by','orders','customer')];
 return model;
};
const candidate=(id:string,kind:'object'|'relation'|'semantic',definition:unknown)=>({id,kind,definition,evidence:[],rationale:'review',questions:[]});
const baseTask=(candidates:unknown[])=>({id:'task-relations',revision:0,entry:'upload',files:[],selections:[],runs:[],candidates,questions:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),status:'ready',targetModelRevision:0});
const relationCandidate=candidate('candidate-relation','relation',relation('engine_rel_customer','归属客户','belongs_to_customer','orders','customer'));
const semanticCandidate=candidate('candidate-semantic','semantic',semantic('engine_sem_cycle','履约周期','fulfillment_cycle'));
const objectCandidate=candidate('candidate-object','object',{...object('engine_obj_unused','未采纳对象'),properties:[],key:'unadopted'});
const conflictRelation=candidate('candidate-conflict','relation',relation('engine_rel_conflict','冲突关系','placed_by','orders','customer'));

test('kernel selection translation keeps relation/semantic create decisions and only link-existing is object-only',()=>{
 const task=baseTask([relationCandidate,semanticCandidate,objectCandidate]) as never;
 const model=baseModel();
 const selections=kernelAdoptionSelections({modelId:'m',taskId:'task-relations',expectedModelRevision:0,candidates:[
  {candidateId:'candidate-relation',decision:'adopt'},{candidateId:'candidate-semantic',decision:'adopt'},{candidateId:'candidate-object',decision:'skip'},
 ]},task,model);
 assert.equal(selections.length,2,'skip produces no selection');
 assert.deepEqual(selections.map(selection=>selection.mode),['create','create']);
 assert.deepEqual(selections.map(selection=>selection.candidateId),['candidate-relation','candidate-semantic']);
 assert.deepEqual((selections[0] as {definition:{kind?:string}}).definition,(relationCandidate.definition as {kind?:string}));
 assert.equal((selections[1] as {definition:{id:string}}).definition.id,'engine_sem_cycle');
});
test('the legacy planner appends relation and semantic drafts, keeps skip unapplied and rejects conflicts',()=>{
 const task=baseTask([relationCandidate,semanticCandidate,objectCandidate,conflictRelation]) as never;
 const input={requestId:'adopt-create-1',revision:0,modelRevision:0,acknowledgeModelChange:true,selections:[
  {candidateId:'candidate-relation',mode:'create',definition:relationCandidate.definition},
  {candidateId:'candidate-semantic',mode:'create',definition:semanticCandidate.definition},
 ]};
 const result=adoptRecognitionCandidates(task,input as never,baseModel());
 assert.deepEqual(result.adopted.map(entry=>({candidateId:entry.candidateId,kind:entry.kind,id:entry.id})),[
  {candidateId:'candidate-relation',kind:'relation',id:'engine_rel_customer'},
  {candidateId:'candidate-semantic',kind:'semantic',id:'engine_sem_cycle'},
 ]);
 assert.deepEqual((result.model.working.relations as {id:string}[]).map(item=>item.id),['rel-placed-by','engine_rel_customer']);
 const appended=(result.model.semantics.items as unknown as {id:string;draft:{key:string}}[]).find(item=>item.id==='engine_sem_cycle');
 assert.equal(appended?.draft.key,'fulfillment_cycle');
 assert.equal((result.model.working.objects as {id:string}[]).some(item=>item.id==='engine_obj_unused'),false,'skipped candidate is never appended');
 // Duplicate relation key is a stable CONFLICT; duplicate semantic id is INVALID_CANDIDATE.
 assert.throws(()=>adoptRecognitionCandidates(task,{...input,requestId:'conflict-1',selections:[{candidateId:'candidate-conflict',mode:'create',definition:conflictRelation.definition}]} as never,baseModel()),(error:any)=>error.code==='CANDIDATE_CONFLICT');
 const duplicateSemantic=candidate('candidate-semantic-dupe','semantic',semantic('engine_sem_existing','重复语义','fulfillment_cycle'));
 const modelWithSemantic=baseModel();
 (modelWithSemantic.semantics.items as unknown[])=[{id:'engine_sem_existing',versions:[],draft:semantic('engine_sem_existing','既有语义','fulfillment_cycle'),deprecated:false}];
 const dupTask=baseTask([duplicateSemantic]) as never;
 assert.throws(()=>adoptRecognitionCandidates(dupTask,{requestId:'dupe-1',revision:0,modelRevision:0,selections:[{candidateId:'candidate-semantic-dupe',mode:'create',definition:duplicateSemantic.definition}]} as never,modelWithSemantic),(error:any)=>error.code==='INVALID_CANDIDATE');
 // A relation candidate whose endpoint does not exist is a planner rejection, not a silent skip.
 // Task 37: the planner pre-checks endpoints and returns one stable code instead of whichever
 // generic validateTransition error happens to fire first.
 const uncovered=candidate('candidate-uncovered','relation',relation('engine_rel_missing','缺失端点','missing_endpoint','orders','absent-object'));
 const uncoveredTask=baseTask([uncovered]) as never;
 assert.throws(()=>adoptRecognitionCandidates(uncoveredTask,{requestId:'uncovered-1',revision:0,modelRevision:0,selections:[{candidateId:'candidate-uncovered',mode:'create',definition:uncovered.definition}]} as never,baseModel()),(error:any)=>error.code==='INVALID_CANDIDATE');
});

test('semantic shape failures keep the stable INVALID_CANDIDATE code instead of generic VALIDATION',()=>{
 const invalidKind=candidate('candidate-bad-semantic','semantic',{...semantic('engine_sem_bad','坏语义','bad_semantic'),kind:'unknown'});
 assert.throws(()=>adoptRecognitionCandidates(baseTask([invalidKind]) as never,{requestId:'bad-sem-1',revision:0,modelRevision:0,selections:[{candidateId:'candidate-bad-semantic',mode:'create',definition:invalidKind.definition}]} as never,baseModel()),(error:any)=>error.code==='INVALID_CANDIDATE');
 const missingText=candidate('candidate-missing-text','semantic',{...semantic('engine_sem_missing','缺字段语义','missing_text'),changeNote:''});
 assert.throws(()=>adoptRecognitionCandidates(baseTask([missingText]) as never,{requestId:'bad-sem-2',revision:0,modelRevision:0,selections:[{candidateId:'candidate-missing-text',mode:'create',definition:missingText.definition}]} as never,baseModel()),(error:any)=>error.code==='INVALID_CANDIDATE');
});

test('metric inputConcepts references are validated by the planner with a stable code',()=>{
 const metric=(id:string,name:string,key:string,inputs:unknown)=>({id,name,key,kind:'metric' as const,definition:'指标口径',scope:'经营范围',settings:{inputConcepts:inputs},changeNote:'识别结果',synonyms:[]});
 const adoptMetric=(definition:unknown,model=baseModel())=>adoptRecognitionCandidates(baseTask([candidate('candidate-metric','semantic',definition)]) as never,{requestId:'metric-1',revision:0,modelRevision:0,selections:[{candidateId:'candidate-metric',mode:'create',definition}]} as never,model);
 const missing=metric('engine_metric_missing','缺输入指标','metric_missing',undefined);
 assert.throws(()=>adoptMetric(missing),(error:any)=>error.code==='INVALID_CANDIDATE');
 const empty=metric('engine_metric_empty','空输入指标','metric_empty',[]);
 assert.throws(()=>adoptMetric(empty),(error:any)=>error.code==='INVALID_CANDIDATE');
 const dangling=metric('engine_metric_dangling','悬空指标','metric_dangling',[{semanticId:'absent_concept',version:'__draft__'}]);
 assert.throws(()=>adoptMetric(dangling),(error:any)=>error.code==='INVALID_CANDIDATE');
 const malformed=metric('engine_metric_malformed','格式指标','metric_malformed',[{semanticId:'',version:''}]);
 assert.throws(()=>adoptMetric(malformed),(error:any)=>error.code==='INVALID_CANDIDATE');
 // References to a semantic draft that already exists stay valid.
 const withConcept=baseModel();
 (withConcept.semantics.items as unknown[])=[{id:'existing_concept',versions:[],draft:{id:'existing_concept',name:'基础概念',key:'base_concept',kind:'term',definition:'概念口径',scope:'范围',settings:{},changeNote:'已保存',synonyms:[]},deprecated:false}];
 const pinned=metric('engine_metric_pinned','输入指标','metric_pinned',[{semanticId:'existing_concept',version:'__draft__'}]);
 const result=adoptMetric(pinned,withConcept);
 assert.equal((result.model.semantics.items as unknown as {id:string;draft:{key:string}}[]).find(item=>item.id==='engine_metric_pinned')?.draft.key,'metric_pinned');
 // A metric may also reference a semantic candidate adopted in the same batch (draft pin).
 const batchInput=candidate('candidate-term-input','semantic',semantic('engine_sem_input','输入概念','input_concept'));
 const batchMetric=candidate('candidate-metric-batch','semantic',metric('engine_metric_batch','批量指标','metric_batch',[{semanticId:'engine_sem_input',version:'__draft__'}]));
 const batchResult=adoptRecognitionCandidates(baseTask([batchInput,batchMetric]) as never,{requestId:'metric-batch-1',revision:0,modelRevision:0,selections:[
  {candidateId:'candidate-term-input',mode:'create',definition:batchInput.definition},
  {candidateId:'candidate-metric-batch',mode:'create',definition:batchMetric.definition},
 ]} as never,baseModel());
 assert.ok((batchResult.model.semantics.items as unknown as {id:string}[]).some(item=>item.id==='engine_metric_batch'));
});

/* -------------------- opt-in isolated end-to-end evidence -------------------- */
const origin=process.env.METAONTOOS_NEO4J_ORIGIN;
const disposable=process.env.NODE_ENV==='test'&&Boolean(process.env.METAONTOOS_TEST_DATABASE_NAME);
const NS=process.env.METAONTOOS_NEO4J_NAMESPACE;
const skipE2e=!origin||!NS?'METAONTOOS_NEO4J_* not set':!disposable?'requires the disposable database from .local/scratch-db2.mjs':false;
test('relation/semantic adoption reaches one auto draft through the outbox without publishing (isolated E2E)',{skip:skipE2e,timeout:180_000},async t=>{
 if(NS==='metaontoos_local')throw new Error('refusing the fixed kernel namespace metaontoos_local');
 const config=await readConfig();
 if(config.workspaceId==='local-ontology')throw new Error('refusing the fixed local-ontology workspace');
 const kernel={provider:'neo4j' as const,origin:origin!,username:process.env.METAONTOOS_NEO4J_USER??'neo4j',password:process.env.METAONTOOS_NEO4J_PASSWORD??'',namespace:NS!};
 const workspace=`p3-adopt-rel-${randomBytes(5).toString('hex')}`,taskId='task-relations-e2e',operatorId='p3-adopt-rel-operator';
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')) as {databaseUrl:string};
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const store=new Neo4jKernelStore(kernel),client=new Neo4jClient(kernel);
 const repo=new OntologyRepository({...config,workspaceId:workspace,operatorId,ontologyKernel:kernel});
 const executor=new RecognitionKernelAdoption({...config,workspaceId:workspace,operatorId,ontologyKernel:kernel},{ontology:repo,store});
 const kernelService=new OntologyKernelService(store,async()=>({revision:'7'}),executor);
 const active=async()=>store.transaction(workspace,false,async tx=>{const ref=await tx.getActiveModel(workspace);return ref?await tx.getModel({modelId:ref.modelId,version:ref.version}):null;});
 const autoDrafts=async()=>{const page=await store.transaction(workspace,false,tx=>{if(!tx.listModels)throw new Error('listModels unavailable');return tx.listModels({offset:0,limit:50});});return page.items.filter(record=>record.definition.modelId===workspace&&record.definition.version.startsWith('auto-'));};
 const intents=async()=>Number((await admin`select count(*)::int as n from metaontoos_ontology.model_sync_intents where workspace_id=${workspace}`)[0]!.n);
 try{
  const model=baseModel();
  const definition=projectOntologyModel(model,{modelId:workspace,version:'22'},{revision:22,updatedAt:new Date().toISOString()});
  validateModel(definition,false);const digest=canonicalDigest(definition);
  await store.transaction(workspace,true,async tx=>{await tx.saveModel({definition,revision:22,status:'published',digest});await tx.setActiveModel({modelId:workspace,version:'22',digest});});
  await repo.load();
  const task=baseTask([relationCandidate,semanticCandidate,objectCandidate,conflictRelation]);
  await admin`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${workspace},${taskId},0,${admin.json(task as never)})`;
  const expectedModelRevision=22;
  const command=(operationId:string,candidates:any[])=>({workspaceId:workspace,operationId,expectedRevision:expectedModelRevision,kind:'adoptRecognitionCandidates' as const,payload:{modelId:workspace,taskId,expectedModelRevision,candidates}}) as never;
  await t.test('create decisions for a relation and a semantic candidate commit into one auto draft',async()=>{
   const beforeActive=await active();
   const result=await kernelService.execute({principalId:'alice'},command('adopt-rel-sem-1',[
    {candidateId:'candidate-relation',decision:'adopt'},{candidateId:'candidate-semantic',decision:'adopt'},{candidateId:'candidate-object',decision:'skip'},
   ]));
   assert.equal(result.state,'committed','command committed: '+JSON.stringify(result));
   assert.equal((result as any).receipt.entityId,taskId);
   assert.equal(await intents(),1,'one internal outbox intent');
   assert.deepEqual(await repo.reconcileModelSync(),{pending:0,inSync:true});
   const drafts=await autoDrafts();assert.equal(drafts.length,1,'one reserved auto-* version');
   const draft=drafts[0]!,working=(draft.definition.sections as Record<string,any>).source.working;
   assert.ok(draft.definition.sections,'sections survive the channel');
   assert.deepEqual(draft.definition.objectTypes.map(type=>type.id),['orders','customer'],'no object type is created by relation/semantic adoption');
   assert.deepEqual(draft.definition.relationTypes.map(type=>type.id),['rel-placed-by','engine_rel_customer'],'relation candidate lands in the typed core');
   assert.ok(working.relations.some((entry:any)=>entry.id==='engine_rel_customer'&&entry.key==='belongs_to_customer'),'relation candidate lands in sections.source');
   const semanticItem=(draft.definition.sections as Record<string,any>).source.semantics.items.find((item:any)=>item.id==='engine_sem_cycle');
   assert.ok(semanticItem,'semantic candidate lands in sections.source');
   assert.equal(semanticItem.draft.key,'fulfillment_cycle');
   assert.equal(working.objects.some((entry:any)=>entry.id==='engine_obj_unused'),false,'skipped candidate stays out of the draft');
   const now=await active();
   assert.equal(now!.definition.version,beforeActive!.definition.version,'adoption never publishes');
   assert.equal(now!.digest,beforeActive!.digest);
   const replay=await kernelService.execute({principalId:'alice'},command('adopt-rel-sem-1',[
    {candidateId:'candidate-relation',decision:'adopt'},{candidateId:'candidate-semantic',decision:'adopt'},{candidateId:'candidate-object',decision:'skip'},
   ]));
   assert.deepEqual(replay,result,'same operationId replays the same receipt');
   assert.equal(await intents(),1,'replay enqueues no second intent');
   assert.equal((await autoDrafts())[0]!.revision,1,'replay appends no kernel revision');
   t.diagnostic(`draft ${draft.definition.version} rev ${draft.revision} relationTypes ${draft.definition.relationTypes.length} semanticItems ${(draft.definition.sections as any).source.semantics.items.length}`);
  });
  await t.test('relation key conflicts and unknown candidates stay rejected without intents or drafts',async()=>{
   const before=await intents();
   const conflict=await kernelService.execute({principalId:'alice'},command('adopt-rel-conflict-1',[{candidateId:'candidate-conflict',decision:'adopt'}]));
   assert.equal(conflict.state,'rejected');assert.equal((conflict as any).code,'CANDIDATE_CONFLICT','duplicate relation key is a stable conflict');
   const unknown=await kernelService.execute({principalId:'alice'},command('adopt-rel-unknown-1',[{candidateId:'candidate-absent',decision:'adopt'}]));
   assert.equal(unknown.state,'rejected');assert.equal((unknown as any).code,'CANDIDATE_NOT_FOUND');
   assert.equal(await intents(),before,'rejected adoption plans enqueue no outbox intent');
   assert.deepEqual((await autoDrafts()).map(record=>record.revision),[1],'rejections add no draft revision');
  });
 }finally{
  try{await admin.begin(async tx=>{
   for(const sqlText of [
    `delete from metaontoos_ontology.recognition_adoptions where workspace_id=$1`,
    `delete from metaontoos_ontology.recognition_tasks where workspace_id=$1`,
    `delete from metaontoos_ontology.draft_history where workspace_id=$1`,
    `delete from metaontoos_ontology.model_history where workspace_id=$1`,
    `delete from metaontoos_ontology.objects where workspace_id=$1`,
    `delete from metaontoos_ontology.drafts where workspace_id=$1`,
    `delete from metaontoos_ontology.model_sync_intents where workspace_id=$1`,
    `delete from metaontoos_ontology.workspaces where id=$1`,
    `delete from metaontoos_shared.secrets where workspace_id=$1`,
    `delete from metaontoos_shared.history where workspace_id=$1`,
    `delete from metaontoos_shared.workspaces where id=$1`,
   ])await tx.unsafe(sqlText,[workspace]);
  });}catch(error){console.error('postgres cleanup:',error instanceof Error?error.message:error);}
  finally{await admin.end({timeout:5}).catch(()=>{});}
  try{await client.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:NS,workspaceId:workspace}));}catch(error){console.error('kernel cleanup:',error instanceof Error?error.message:error);}
  await repo.close();
 }
});
