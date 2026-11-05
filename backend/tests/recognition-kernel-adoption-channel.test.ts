import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {emptyModel,type OntologyModel,type OntologyObject} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionKernelAdoption} from '../src/recognition/kernel-adoption.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {PlatformKernelService} from '../src/ontology-kernel/platform-service.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';

/**
 * Phase 3 Task 14 isolation evidence: seed active published v22 in an isolated Neo4j namespace,
 * adopt one recognition candidate through the production executor, prove the PostgreSQL outbox
 * intent is applied to ONE `auto-*` draft (sections preserved, active not moved), replay the same
 * operationId without a second intent, then explicitly publish and read the new active via the
 * platform catalog. Runs only through `.local/scratch-db2.mjs` with an isolated namespace.
 */
const origin=process.env.METAONTOOS_NEO4J_ORIGIN;
const disposable=process.env.NODE_ENV==='test'&&Boolean(process.env.METAONTOOS_TEST_DATABASE_NAME);
const skip=!origin?'METAONTOOS_NEO4J_ORIGIN not set':!disposable?'requires the disposable database from .local/scratch-db2.mjs':false;
const NS=process.env.METAONTOOS_NEO4J_NAMESPACE??'p1-recognition-adoption';
const object=(id:string,name:string):OntologyObject=>({id:`object-${id}`,name,key:`object_${id}`,parentId:'',description:'',identifier:'统一对象标识',lifecycle:['有效'],semanticRefs:[],properties:[{id:`property-${id}-name`,name:'名称',key:'name',type:'string',origin:'source',required:true,description:''}]});
const modelWith=(...ids:string[]):OntologyModel=>{const model=emptyModel();for(const id of ids)model.working.objects.push(object(id,`对象${id.toUpperCase()}`));return model;};

test('recognized candidates adopt through the outbox into one auto draft and only publish on demand',{skip,timeout:180_000},async t=>{
  if(NS==='metaontoos_local')throw new Error('refusing the fixed kernel namespace metaontoos_local');
  const config=await readConfig();
  if(config.workspaceId==='local-ontology')throw new Error('refusing the fixed local-ontology workspace');
  const kernel={provider:'neo4j' as const,origin:origin!,username:process.env.METAONTOOS_NEO4J_USER??'neo4j',password:process.env.METAONTOOS_NEO4J_PASSWORD??'',namespace:NS};
  const workspace=`p1-adopt-${randomBytes(5).toString('hex')}`,taskId='task-p1-adoption';
  const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
  const store=new Neo4jKernelStore(kernel),client=new Neo4jClient(kernel);
  const repo=new OntologyRepository({...config,workspaceId:workspace,operatorId:'p1-adopt-probe',ontologyKernel:kernel});
  const executor=new RecognitionKernelAdoption({...config,workspaceId:workspace,operatorId:'p1-adopt-probe',ontologyKernel:kernel},{ontology:repo,store});
  const kernelService=new OntologyKernelService(store,async()=>({revision:'7'}),executor);
  const candidateDefinition=object('recognized','识别对象');
  const candidate={id:'candidate-1',kind:'object',confidence:0.9,definition:candidateDefinition,evidence:[]};
  const task={id:taskId,revision:0,entry:'upload',files:[],selections:[],runs:[],candidates:[candidate],questions:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),status:'ready',targetModelRevision:0};
  const autoRecords=async()=>{
    const page=await store.transaction(workspace,false,tx=>tx.listModels!({offset:0,limit:50}));
    return page.items.filter(record=>record.definition.modelId===workspace&&record.definition.version.startsWith('auto-'));
  };
  try{
    await t.test('seed an active published v22 with a lossless sections snapshot',async()=>{
      const definition=projectOntologyModel(modelWith('a'),{modelId:workspace,version:'22'},{revision:22,updatedAt:new Date().toISOString()});
      validateModel(definition,false);const digest=canonicalDigest(definition);
      assert.ok(definition.sections&&typeof definition.sections==='object','baseline carries sections');
      await store.transaction(workspace,true,async tx=>{await tx.saveModel({definition,revision:22,status:'published',digest});await tx.setActiveModel({modelId:workspace,version:'22',digest});});
      await repo.load();
      assert.equal((await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace)))!.version,'22');
    });
    await t.test('adoption enqueues one outbox intent and mirrors it into one auto draft without publishing',async()=>{
      await admin`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${workspace},${taskId},0,${admin.json(task as never)})`;
      const command={workspaceId:workspace,operationId:'adopt-op-1',expectedRevision:22,kind:'adoptRecognitionCandidates' as const,payload:{modelId:workspace,taskId,expectedModelRevision:22,candidates:[{candidateId:'candidate-1',decision:'adopt' as const,mode:'create' as const}]}};
      const result=await kernelService.execute({principalId:'alice'},command);
      assert.equal(result.state,'committed');assert.equal((result as any).receipt.entityId,taskId);
      const outboxRevision=(result as any).receipt.revision;assert.equal(outboxRevision,1,'internal outbox revision of the first write');
      await repo.flushModelSync();
      assert.deepEqual(await repo.reconcileModelSync(),{pending:0,inSync:true});
      const autos=await autoRecords();assert.equal(autos.length,1,'one reserved internal version');
      const draft=autos[0]!;
      assert.equal(draft.status,'draft');assert.equal(draft.revision,1);
      assert.equal(draft.definition.objectTypes.length,2,'baseline + adopted candidate');
      assert.ok(draft.definition.sections&&typeof draft.definition.sections==='object','sections survive the channel');
      const sectionsSource=(draft.definition.sections as Record<string,any>).source;
      assert.equal(sectionsSource.working.objects.length,2);
      assert.ok(sectionsSource.working.objects.some((item:any)=>item.id==='object-recognized'));
      const active=await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace));
      assert.equal(active!.version,'22','adoption never publishes');
      const [intents]=await admin`select count(*)::int as n from metaontoos_ontology.model_sync_intents where workspace_id=${workspace}`;
      assert.equal(intents.n,1);
      const [adoptions]=await admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${workspace} and task_id=${taskId}`;
      assert.equal(adoptions.n,1);
      const replay=await kernelService.execute({principalId:'alice'},command);
      assert.deepEqual(replay,result,'same operationId returns the same receipt');
      const [after]=await admin`select count(*)::int as n from metaontoos_ontology.model_sync_intents where workspace_id=${workspace}`;
      assert.equal(after.n,1,'replay enqueues no second intent');
      assert.equal((await autoRecords())[0]!.revision,1,'replay does not append a kernel revision');
    });
    await t.test('explicit publishModel moves active and the platform catalog serves the new version',async()=>{
      const draft=(await autoRecords())[0]!;
      const publish={workspaceId:workspace,operationId:'publish-op-1',expectedRevision:draft.revision,kind:'publishModel' as const,payload:{modelId:workspace,version:draft.definition.version}};
      assert.equal((await kernelService.execute({principalId:'alice'},publish)).state,'committed');
      const active=await store.transaction(workspace,false,tx=>tx.getActiveModel(workspace));
      assert.equal(active!.version,draft.definition.version);assert.equal(active!.digest,draft.digest);
      const lease={workspaceId:workspace,principalId:'alice',authorizationRevision:'7',assertUnexpired:()=>{},authorizer:async()=>({revision:'7'})};
      const platform=new PlatformKernelService({...config,workspaceId:workspace,ontologyKernel:kernel},{withLease:async(_evidence:any,run:any)=>run(lease),close:async()=>{}} as never,()=>store as never,()=>null as never);
      try{
        const catalog=await platform.catalog({id:'a',principalId:'alice'} as never);
        const item=catalog.models.find((entry:any)=>entry.model.modelId===workspace&&entry.model.version===draft.definition.version);
        assert.ok(item,'published internal version is in the consumer catalog');
        assert.equal(item.active,true,'consumers read the new active model');
        assert.equal(item.objectTypes.length,2);
        t.diagnostic(`catalog active ${draft.definition.version} digest ${draft.digest.slice(0,12)}`);
      }finally{await platform.close();}
    });
    await t.test('link-existing decisions are server-validated and enqueue no intent when the reviewed source is absent',async()=>{
      const linkTaskId='task-p1-link',linkCandidateId='candidate-link';
      const activeRecord=await store.transaction(workspace,false,async tx=>{
        const ref=await tx.getActiveModel(workspace);
        return ref?await tx.getModel({modelId:ref.modelId,version:ref.version}):null;
      });
      const target=activeRecord!.definition.objectTypes[0]!;
      const linkCandidate={id:linkCandidateId,kind:'object',confidence:0.9,definition:{id:'object-linked',name:'Linked object',key:'linked_object',parentId:'',description:'',identifier:'unified object identifier',lifecycle:['active'],semanticRefs:[],properties:[{id:'property-linked-name',name:'Name',key:'name',type:'string',origin:'source',required:true,description:''}]},evidence:[]};
      const linkTask={id:linkTaskId,revision:0,entry:'upload',files:[],selections:[],runs:[],candidates:[linkCandidate],questions:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),status:'ready',targetModelRevision:0};
      await admin`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${workspace},${linkTaskId},0,${admin.json(linkTask as never)})`;
      const expectedModelRevision=activeRecord!.revision;
      const linkCommand={workspaceId:workspace,operationId:'link-op-1',expectedRevision:expectedModelRevision,kind:'adoptRecognitionCandidates' as const,payload:{modelId:workspace,taskId:linkTaskId,expectedModelRevision,candidates:[{candidateId:linkCandidateId,decision:'adopt' as const,mode:'link-existing' as const,targetObjectId:target.id,sources:[{fileId:'missing-file',sheet:'CSV',sourceKey:'name',mappings:[{candidatePropertyId:'property-linked-name',targetPropertyId:target.properties[0]!.id,sourceField:'name'}]}]}]}};
      const rejected=await kernelService.execute({principalId:'alice'},linkCommand);
      assert.equal(rejected.state,'rejected');
      assert.equal((rejected as any).code,'LINK_INVALID','the legacy link planner validates the reviewed source server-side');
      const [intents]=await admin`select count(*)::int as n from metaontoos_ontology.model_sync_intents where workspace_id=${workspace}`;
      assert.equal(intents.n,1,'a rejected link plan enqueues no outbox intent');
      const missingTarget=await kernelService.execute({principalId:'alice'},{...linkCommand,operationId:'link-op-2',payload:{...linkCommand.payload,candidates:[{...linkCommand.payload.candidates[0],targetObjectId:'object-absent'}]}});
      assert.equal(missingTarget.state,'rejected');
      assert.equal((missingTarget as any).code,'INVALID_CANDIDATE','a missing link target is rejected before the legacy planner');
    });
  }finally{
    try{await admin.begin(async tx=>{
      await tx`DELETE FROM metaontoos_ontology.recognition_adoptions WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.recognition_tasks WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.draft_history WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.objects WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.drafts WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.model_sync_intents WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_ontology.workspaces WHERE id=${workspace}`;
      await tx`DELETE FROM metaontoos_shared.secrets WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_shared.history WHERE workspace_id=${workspace}`;
      await tx`DELETE FROM metaontoos_shared.workspaces WHERE id=${workspace}`;
    });}finally{await admin.end();}
    await client.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:NS,workspaceId:workspace})).catch(()=>{});
    await repo.close();
  }
});
