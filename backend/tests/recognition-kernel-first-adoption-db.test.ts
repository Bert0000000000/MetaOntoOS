import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import {kernelAdoptionDraftVersion} from '../src/recognition/kernel-first-adoption.ts';

/**
 * Slice 2B isolated PostgreSQL evidence: the read-only plan and the post-commit applied write run on
 * a disposable database created by `.local/scratch-db2.mjs`. No Neo4j is configured; the kernel head
 * is supplied in-memory so this proves the PostgreSQL boundary only:
 * - the plan writes nothing (snapshot, objects, intents unchanged);
 * - applied stores a kernel receipt without model content in the adoption row;
 * - the task advances only after the receipt insert, and a duplicate operation is idempotent.
 *
 * Reproduce:
 *   node .local/scratch-db2.mjs "npx tsx --test --test-concurrency=1 backend/tests/recognition-kernel-first-adoption-db.test.ts"
 */
const optIn=process.env.METAONTOOS_ACCEPTANCE_MUTATIONS==='true';
test('kernel-first adoption plan and applied write stay off the PostgreSQL model snapshot',{skip:!optIn&&'requires .local/scratch-db2.mjs (disposable database)',timeout:180_000},async()=>{
  const config={...await readConfig(),workspaceId:'test-kernel-first-'+randomUUID(),auth:undefined,ontologyKernel:undefined};
  const scope=config.workspaceId,operationId='adopt-kf-'+randomUUID(),taskId='task-kf-'+randomUUID();
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const ontology=new OntologyRepository(config),repo=new RecognitionRepository(ontology);
  const now=new Date().toISOString();
  const baseline=projectOntologyModel(emptyModel(),{modelId:scope,version:'22'},{revision:22,updatedAt:now});
  const head={source:'active-published' as const,modelId:scope,version:'22',revision:22,digest:canonicalDigest(baseline),definition:baseline};
  const candidate={id:'candidate-1',kind:'object',confidence:0.9,definition:{id:'object-new',name:'Object New',key:'object_new',parentId:'',description:'',identifier:'id',lifecycle:[],semanticRefs:[],properties:[{id:'property-name',name:'名称',key:'name',type:'string',origin:'source',required:true,description:''}]},evidence:[],rationale:'review',questions:[]};
  const payload={modelId:scope,taskId,expectedModelRevision:22,candidates:[{candidateId:'candidate-1',decision:'adopt' as const,mode:'create' as const}]};
  try{
    await ontology.load(); // bootstraps the workspace root/row without a kernel
    const task={id:taskId,revision:0,entry:'upload',files:[],selections:[],runs:[],candidates:[candidate],questions:[],createdAt:now,updatedAt:now,status:'ready',targetModelRevision:22};
    await admin`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${scope},${taskId},0,${admin.json(task)})`;
    const [before]=await admin`select snapshot,revision from metaontoos_ontology.workspaces where id=${scope}`;

    const plan=await repo.planKernelAdoption({operationId,payload,base:head});
    assert.equal(plan.workspaceRevision,Number(before.revision));
    assert.ok(plan.model.working.objects.some(object=>object.id==='object-new'));
    assert.deepEqual(plan.adopted,[{candidateId:'candidate-1',kind:'object',id:'object-new'}]);
    assert.equal(plan.localSources.length,1);
    assert.deepEqual(plan.localSources[0]!.files,[],'a candidate without file evidence captures no file source');
    const [afterPlan]=await admin`select snapshot,revision from metaontoos_ontology.workspaces where id=${scope}`;
    assert.deepEqual(afterPlan,before,'planning writes no snapshot');
    const [planCounts]=await admin`select (select count(*)::int from metaontoos_ontology.model_sync_intents where workspace_id=${scope}) as intents,(select count(*)::int from metaontoos_ontology.objects where workspace_id=${scope}) as objects,(select count(*)::int from metaontoos_ontology.recognition_adoptions where workspace_id=${scope}) as adoptions`;
    assert.deepEqual(planCounts,{intents:0,objects:0,adoptions:0});

    const kernel={version:kernelAdoptionDraftVersion(operationId),revision:1,digest:canonicalDigest(projectOntologyModel(plan.model,{modelId:scope,version:kernelAdoptionDraftVersion(operationId)})),receipt:{kind:'adoptRecognitionCandidates' as const,entityId:taskId,revision:1}};
    const applied=await repo.recordKernelAdoption({operationId,payloadHash:plan.payloadHash,plan,kernel});
    assert.deepEqual(applied,{receipt:kernel.receipt});

    const [stored]=await admin`select result from metaontoos_ontology.recognition_adoptions where workspace_id=${scope} and task_id=${taskId} and request_id=${operationId}`;
    assert.equal(stored.result.kernel.version,kernel.version);
    assert.equal(stored.result.kernel.revision,1);
    assert.deepEqual(stored.result.kernel.receipt,kernel.receipt);
    assert.equal(stored.result.snapshot.model,undefined,'the adoption receipt stores no model content');
    assert.equal(typeof stored.result.snapshot.updatedAt,'string');
    const [afterRecord]=await admin`select snapshot,revision from metaontoos_ontology.workspaces where id=${scope}`;
    assert.deepEqual(afterRecord,before,'applied writes no snapshot and does not advance the PG revision');
    const [recordCounts]=await admin`select (select count(*)::int from metaontoos_ontology.model_sync_intents where workspace_id=${scope}) as intents,(select count(*)::int from metaontoos_ontology.objects where workspace_id=${scope}) as objects`;
    assert.deepEqual(recordCounts,{intents:0,objects:0});

    const [taskRow]=await admin`select payload,revision from metaontoos_ontology.recognition_tasks where workspace_id=${scope} and id=${taskId}`;
    assert.equal(taskRow.payload.workflow.step,4);
    assert.equal(taskRow.payload.workflow.status,'completed');
    assert.deepEqual(taskRow.payload.workflow.adoptedCandidateIds,['candidate-1']);
    assert.equal(taskRow.payload.targetModelRevision,1);

    assert.deepEqual(await repo.findKernelAdoption({taskId,operationId}),{payloadHash:plan.payloadHash,receipt:kernel.receipt});
    const replay=await repo.recordKernelAdoption({operationId,payloadHash:plan.payloadHash,plan,kernel});
    assert.deepEqual(replay,{receipt:kernel.receipt});
    const [afterReplay]=await admin`select (select count(*)::int from metaontoos_ontology.recognition_adoptions where workspace_id=${scope}) as adoptions,(select revision from metaontoos_ontology.recognition_tasks where workspace_id=${scope} and id=${taskId}) as revision`;
    assert.deepEqual(afterReplay,{adoptions:1,revision:taskRow.revision});
    await assert.rejects(repo.recordKernelAdoption({operationId,payloadHash:'different-candidates',plan,kernel}),{code:'OPERATION_CONFLICT'});
  }finally{
    await ontology.close().catch(()=>{});
    try{await admin.begin(async tx=>{
      await tx`delete from metaontoos_ontology.recognition_adoptions where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.recognition_tasks where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.model_history where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.draft_history where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.objects where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.drafts where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
      await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;
      await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
    });}finally{await admin.end();}
  }
});
