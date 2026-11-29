import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {emptyModel,type OntologyModel} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';

/**
 * #94 end to end: the kernel publish command writes formal object releases to the active record only,
 * so `mode=published` must read the active published model while `mode=draft` keeps reading the
 * `auto-*` draft head. Runs on the disposable database from `.local/scratch-db2.mjs` plus an isolated
 * Neo4j namespace; never the fixed local workspace.
 */
const origin=process.env.METAONTOOS_NEO4J_ORIGIN,namespace=process.env.METAONTOOS_NEO4J_NAMESPACE;
const skip=!origin||!namespace?'METAONTOOS_NEO4J_* not set'
  :process.env.NODE_ENV!=='test'||!process.env.METAONTOOS_TEST_DATABASE_NAME?'requires the disposable database from .local/scratch-db2.mjs'
  :namespace==='metaontoos_local'?'refuses the fixed local Neo4j namespace'
  :false;
const kernelFor=(namespaceValue:string)=>({provider:'neo4j' as const,origin:origin!,username:process.env.METAONTOOS_NEO4J_USER??'neo4j',password:process.env.METAONTOOS_NEO4J_PASSWORD??'',namespace:namespaceValue});
const now='2026-11-30T00:00:00.000Z';

/** One object with an inline source so the whole read path stays inside the repository. */
function partnerModel(records:Record<string,string>[]):OntologyModel{
  const model=emptyModel();
  model.working.objects=[{id:'partner',name:'合作伙伴',key:'partner',parentId:'',description:'',identifier:'partnerId',lifecycle:[],semanticRefs:[],properties:[
    {id:'p_name',key:'name',name:'名称',type:'string',origin:'source',required:true,description:''},
    {id:'p_amount',key:'amount',name:'金额',type:'number',origin:'source',required:false,description:''},
  ]}];
  model.working.bindings=[{id:'partner-binding',name:'伙伴映射',objectId:'partner',sourceId:'partner-source',sourceEntity:'partners',sourceKey:'partnerId',mappings:[
    {propertyId:'p_name',sourceField:'name'},{propertyId:'p_amount',sourceField:'amount'},
  ]}];
  model.sources=[{id:'partner-source',name:'伙伴文件',status:'available',entities:[{id:'partners',fields:['partnerId','name','amount'],records}]}];
  return model;
}

test('published object queries read the active published model while draft reads the head',{skip,timeout:180_000},async()=>{
  assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
  const kernel=kernelFor(namespace!);
  const workspace='p94-published-'+randomUUID().slice(0,8),noActive='p94-noactive-'+randomUUID().slice(0,8);
  const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
  const store=new Neo4jKernelStore(kernel),client=new Neo4jClient(kernel);
  const head=partnerModel([{partnerId:'P1',name:'Alpha',amount:'100'},{partnerId:'P2',name:'Beta',amount:'200'}]);
  const released=partnerModel([{partnerId:'P1',name:'Alpha',amount:'100'},{partnerId:'P2',name:'Beta',amount:'200'},{partnerId:'P3',name:'Gamma',amount:'300'}]);
  released.releases=[{version:'1.0',publishedAt:now,publication:'formal',simulated:false,objectId:'partner',objectName:'合作伙伴',objectKey:'partner',snapshotVersion:'1.0',snapshotRevision:1,snapshot:{...released.working,references:[],semantics:released.semantics}}];
  const seed=async(target:string,model:OntologyModel,version:string,revision:number,status:'draft'|'published')=>{
    const definition=projectOntologyModel(model,{modelId:target,version},{revision,updatedAt:now});
    await store.transaction(target,true,async tx=>{await tx.saveModel({definition,revision,status,digest:canonicalDigest(definition)});});
    return canonicalDigest(definition);
  };
  const seedDraft=async(target:string)=>seed(target,head,'auto-1',1,'draft');
  const seedActive=async(target:string)=>{
    const digest=await seed(target,released,'7',7,'published');
    await store.transaction(target,true,tx=>tx.setActiveModel({modelId:target,version:'7',digest}));
  };
  const repositoryFor=async(target:string)=>new OntologyRepository({...(await readConfig()),legacyModeling:{mode:'writable' as const},workspaceId:target,operatorId:'operator-p94',ontologyKernel:kernel} as never);
  const cleanup=async(ids:string[])=>{
    await admin.begin(async tx=>{
      for(const id of ids){
        await tx`delete from metaontoos_ontology.recognition_data_rows where workspace_id=${id}`;
        await tx`delete from metaontoos_ontology.recognition_data_sets where workspace_id=${id}`;
        await tx`delete from metaontoos_ontology.recognition_tasks where workspace_id=${id}`;
        await tx`delete from metaontoos_ontology.draft_history where workspace_id=${id}`;
        await tx`delete from metaontoos_ontology.model_history where workspace_id=${id}`;
        await tx`delete from metaontoos_ontology.objects where workspace_id=${id}`;
        await tx`delete from metaontoos_ontology.drafts where workspace_id=${id}`;
        await tx`delete from metaontoos_ontology.model_sync_intents where workspace_id=${id}`;
        await tx`delete from metaontoos_ontology.workspaces where id=${id}`;
        await tx`delete from metaontoos_shared.secrets where workspace_id=${id}`;
        await tx`delete from metaontoos_shared.history where workspace_id=${id}`;
        await tx`delete from metaontoos_shared.workspaces where id=${id}`;
      }
    }).catch(error=>console.error('postgres cleanup:',error instanceof Error?error.message:error));
    for(const id of ids)await client.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:namespace!,workspaceId:id})).catch(error=>console.error('kernel cleanup:',error instanceof Error?error.message:error));
  };
  const first=await repositoryFor(workspace),second=await repositoryFor(noActive);
  try{
    await seedDraft(workspace);
    await seedActive(workspace);
    await first.load();
    const published=await first.queryObject({objectId:'partner',mode:'published',version:'1.0',filters:[],aggregates:[]});
    assert.equal(published.modelVersion,'1.0');
    assert.equal(published.matchingCount,3,'active published release has three rows');
    assert.deepEqual(published.rows.map(row=>row.values.p_name),['Alpha','Beta','Gamma']);
    const draft=await first.queryObject({objectId:'partner',mode:'draft',filters:[],aggregates:[]});
    assert.equal(draft.modelVersion,null,'the draft head has no release');
    assert.equal(draft.matchingCount,2,'draft keeps reading the internal draft head');

    await seedDraft(noActive);
    await second.load();
    // A kernel-only pointer move does not advance PostgreSQL; emulate that gap so the published read
    // cannot bootstrap from the frozen snapshot and must fail instead of falling back to the head.
    await admin`update metaontoos_ontology.workspaces set revision=revision+1 where id=${noActive}`;
    await assert.rejects(second.queryObject({objectId:'partner',mode:'published',version:'1.0',filters:[],aggregates:[]}),
      (error:unknown)=>(error as {status:number;code:string}).status===404&&(error as {code:string}).code==='MODEL_NOT_ACTIVE');
    const headOnly=await second.queryObject({objectId:'partner',mode:'draft',filters:[],aggregates:[]});
    assert.equal(headOnly.matchingCount,2,'the draft read is unaffected when no active model exists');
  }finally{
    await first.close().catch(()=>{});await second.close().catch(()=>{});
    await cleanup([workspace,noActive]);
    await admin.end({timeout:5}).catch(()=>{});
  }
});
