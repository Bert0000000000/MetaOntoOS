import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {emptyModel,type OntologyModel,type OntologyObject} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionKernelAdoption} from '../src/recognition/kernel-adoption.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest,validateModel} from '../src/ontology-kernel/validation.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {persistParsedData} from '../src/data/file-store.ts';

/**
 * Task 27 isolation evidence: the link-existing adoption SUCCESS path.
 *
 * Seeds an isolated Neo4j namespace with an active published model (target object with source-origin
 * properties), persists a real parsed file dataset through the production file-store path, registers
 * that dataset as a model source, seeds one object candidate, then submits the production kernel
 * `adoptRecognitionCandidates` command in `link-existing` mode. Asserts the committed receipt, the PG
 * outbox intent, the single `auto-*` kernel draft (sections kept, target object gained the binding /
 * source, no new object type), that active is unchanged and that the same operationId replays the
 * same receipt without a second intent. Runs only through `.local/scratch-db2.mjs` with an isolated
 * namespace.
 */
const origin=process.env.METAONTOOS_NEO4J_ORIGIN;
const disposable=process.env.NODE_ENV==='test'&&Boolean(process.env.METAONTOOS_TEST_DATABASE_NAME);
const skip=!origin||!process.env.METAONTOOS_NEO4J_NAMESPACE?'METAONTOOS_NEO4J_* not set':!disposable?'requires the disposable database from .local/scratch-db2.mjs':false;
const NS=process.env.METAONTOOS_NEO4J_NAMESPACE??'p3-link-existing';
const property=(id:string,type='string',originKind='source')=>({id,name:id,key:id,type,origin:originKind,required:true,description:''});
const target:OntologyObject={id:'orders',name:'订单',key:'orders',parentId:'',description:'existing target',identifier:'order-id',lifecycle:['active'],semanticRefs:[],properties:[property('order-id'),property('amount','number'),property('review-status','string','platform')]};
const modelWithTarget=():OntologyModel=>{const model=emptyModel();model.working.objects=[structuredClone(target)];return model;};

test('link-existing adoption succeeds through the outbox into one auto draft while active stays published',{skip,timeout:180_000},async t=>{
 if(NS==='metaontoos_local')throw new Error('refusing the fixed kernel namespace metaontoos_local');
 const config=await readConfig();
 if(config.workspaceId==='local-ontology')throw new Error('refusing the fixed local-ontology workspace');
 const kernel={provider:'neo4j' as const,origin:origin!,username:process.env.METAONTOOS_NEO4J_USER??'neo4j',password:process.env.METAONTOOS_NEO4J_PASSWORD??'',namespace:NS};
 const workspace=`p3-link-${randomBytes(5).toString('hex')}`,operatorId='p3-link-operator',taskId='task-p3-link',candidateId='candidate-link';
 const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')) as {databaseUrl:string};
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const store=new Neo4jKernelStore(kernel),client=new Neo4jClient(kernel);
 const repo=new OntologyRepository({...config,workspaceId:workspace,operatorId,legacyModeling:{mode:'writable'},ontologyKernel:kernel});
 const executor=new RecognitionKernelAdoption({...config,workspaceId:workspace,operatorId,legacyModeling:{mode:'writable'},ontologyKernel:kernel},{ontology:repo,store});
 const kernelService=new OntologyKernelService(store,async()=>({revision:'7'}),executor);
 const active=async()=>store.transaction(workspace,false,async tx=>{const ref=await tx.getActiveModel(workspace);return ref?await tx.getModel({modelId:ref.modelId,version:ref.version}):null;});
 const autoRecords=async()=>{const page=await store.transaction(workspace,false,tx=>tx.listModels!({offset:0,limit:50}));return page.items.filter(record=>record.definition.modelId===workspace&&record.definition.version.startsWith('auto-'));};
 const intents=async()=>Number((await admin`select count(*)::int as n from metaontoos_ontology.model_sync_intents where workspace_id=${workspace}`)[0]!.n);
 try{
  await t.test('seed active v22, persist a parsed dataset and register it as a model source',async()=>{
   const baseline=projectOntologyModel(modelWithTarget(),{modelId:workspace,version:'22'},{revision:22,updatedAt:new Date().toISOString()});
   validateModel(baseline,false);
   let digest=canonicalDigest(baseline);
   await store.transaction(workspace,true,async tx=>{await tx.saveModel({definition:baseline,revision:22,status:'published',digest});await tx.setActiveModel({modelId:workspace,version:'22',digest});});
   await repo.load();
   assert.equal((await active())!.definition.version,'22');
   const files=(await parseRecognitionFiles([{name:'orders.csv',base64:Buffer.from('id,amount\nA-1,100\nA-2,200').toString('base64')}],{persistRows:true})).files;
   const parsed=files[0]!;
   const dataSetId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,workspace,parsed));
   const [dataset]=await admin`select id,sha256,metadata from metaontoos_ontology.recognition_data_sets where workspace_id=${workspace} and id=${dataSetId}`;
   assert.equal(dataset.sha256,parsed.sha256,'persisted dataset keeps the registered file digest');
   const table=dataset.metadata.tables[0] as {sheet:string;headerRow:number;columnStart:number;columnCount:number;dataRowCount:number;columns:{column:number;name:string}[]};
   assert.equal(table.sheet,'CSV');
   const sheet='CSV',range={sheet,headerRow:table.headerRow,rowStart:table.headerRow+1,rowEnd:table.headerRow+table.dataRowCount,columnStart:table.columnStart,columnEnd:table.columnStart+table.columnCount-1};
   const source={id:'file-'+dataSetId.slice(0,24),name:'文件：orders.csv / CSV',mode:'file',status:'available',assetRef:{provider:'local-file',taskId,fileId:parsed.id,dataSetId,sha256:parsed.sha256,sheet,range},provenance:[{taskId,fileId:parsed.id}],entities:[{id:sheet,name:sheet,fields:table.columns.map(column=>column.name),records:[],assetRef:{provider:'local-file',taskId,fileId:parsed.id,dataSetId,sha256:parsed.sha256,sheet,range}}]};
   const withSource=modelWithTarget();(withSource.sources as unknown[])=[source];
   const next=projectOntologyModel(withSource,{modelId:workspace,version:'23'},{revision:23,updatedAt:new Date().toISOString()});
   validateModel(next,false);digest=canonicalDigest(next);
   await store.transaction(workspace,true,async tx=>{await tx.saveModel({definition:next,revision:1,status:'draft',digest:canonicalDigest(next)});await tx.saveModel({definition:next,revision:2,status:'published',digest});await tx.setActiveModel({modelId:workspace,version:'23',digest});});
   const published=await active();assert.equal(published!.definition.version,'23');assert.equal(published!.revision,2);
   // Persisted parsed file is the reviewed source in one ready task; the candidate only proposes fields.
   const candidate={id:candidateId,kind:'object',confidence:0.92,definition:{id:'candidate-orders',name:'订单（识别）',key:'orders_recognized',parentId:'',description:'',identifier:'order-id',lifecycle:['active'],semanticRefs:[],properties:[property('candidate-id'),property('candidate-amount','number')],discovery:{version:1,engine:'reverse-ontology',accepted:false,identityStatus:'proposed',identity:['candidate-id'],mappings:[{fileId:parsed.id,sheet,bindings:[{propertyId:'candidate-id',sourceField:'id'},{propertyId:'candidate-amount',sourceField:'amount'}]}]}},evidence:[{fileId:parsed.id,sha256:parsed.sha256,location:{kind:'table',sheet,rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'id\tamount',kind:'inference',explanation:'header'}],rationale:'review',questions:[]};
   const task={id:taskId,revision:0,entry:'upload',files:[{...parsed,dataSetId,status:'parsed'}],selections:[],runs:[],candidates:[candidate],questions:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),status:'ready',targetModelRevision:2};
   await admin`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${workspace},${taskId},0,${admin.json(task as never)})`;
   (globalThis as Record<string,unknown>).__linkSeed={dataSetId,sheet,parsedId:parsed.id,sha256:parsed.sha256,expectedModelRevision:2};
   t.diagnostic(`seeded active v23 rev2 dataset ${dataSetId.slice(0,10)} sheet ${sheet} rows ${table.dataRowCount}`);
  });
  const seed=(globalThis as Record<string,unknown>).__linkSeed as {dataSetId:string;sheet:string;parsedId:string;sha256:string;expectedModelRevision:number};
  const linkCommand={workspaceId:workspace,operationId:'link-success-op-1',expectedRevision:seed.expectedModelRevision,kind:'adoptRecognitionCandidates' as const,payload:{modelId:workspace,taskId,expectedModelRevision:seed.expectedModelRevision,candidates:[{candidateId,decision:'adopt' as const,mode:'link-existing' as const,targetObjectId:'orders',sources:[{fileId:seed.parsedId,sheet:seed.sheet,sourceKey:'id',mappings:[{candidatePropertyId:'candidate-id',targetPropertyId:'order-id',sourceField:'id'},{candidatePropertyId:'candidate-amount',targetPropertyId:'amount',sourceField:'amount'}]}]}]}};
  await t.test('link-existing commits, applies one outbox intent and mirrors one auto draft without publishing',async()=>{
   const before=await active();
   const result=await kernelService.execute({principalId:'alice'},linkCommand);
   assert.equal(result.state,'committed','command committed: '+JSON.stringify(result));
   assert.deepEqual((result as any).receipt.entityId,taskId);
   assert.equal(await intents(),1,'one internal outbox intent');
   await repo.flushModelSync();
   assert.deepEqual(await repo.reconcileModelSync(),{pending:0,inSync:true});
   const autos=await autoRecords();assert.equal(autos.length,1,'one reserved auto-* version');
   const draft=autos[0]!;assert.equal(draft.status,'draft');assert.equal(draft.revision,1);
   assert.deepEqual(draft.definition.objectTypes.map(type=>type.id),['orders'],'link-existing adds no object type');
   assert.ok(draft.definition.sections&&typeof draft.definition.sections==='object','sections survive the internal channel');
   const working=(draft.definition.sections as Record<string,any>).source.working;
   assert.deepEqual(working.objects.map((object:any)=>object.id),['orders']);
   const binding=working.bindings.find((item:any)=>item.objectId==='orders');
   assert.ok(binding,'target object gained a file binding from the reviewed source');
   assert.equal(binding.sourceEntity,'CSV');assert.equal(binding.sourceKey,'id');assert.deepEqual(binding.mappings.map((mapping:any)=>mapping.propertyId),['order-id','amount']);
   const sectionSource=(draft.definition.sections as Record<string,any>).source;
   assert.equal(sectionSource.sources.length,1,'registered source survives in sections');
   assert.equal(sectionSource.working.bindings.length,1,'exactly one reviewed binding is added');
   const now=await active();assert.equal(now!.definition.version,before!.definition.version,'active version is unchanged by adoption');assert.equal(now!.digest,before!.digest);
   const [adoptions]=await admin`select count(*)::int as n from metaontoos_ontology.recognition_adoptions where workspace_id=${workspace} and task_id=${taskId}`;
   assert.equal(adoptions.n,1,'durable adoption receipt');
   t.diagnostic(`draft ${draft.definition.version} rev ${draft.revision} bindings ${working.bindings.length} active ${now!.definition.version} unchanged`);
   // Same operationId replays the exact receipt without a second intent or kernel revision.
   const replay=await kernelService.execute({principalId:'alice'},linkCommand);
   assert.deepEqual(replay,result);
   assert.equal(await intents(),1,'replay enqueues no second intent');
   assert.equal((await autoRecords())[0]!.revision,1,'replay appends no kernel revision');
  });
  await t.test('unregistered source and unknown candidate stay rejected without new intents or drafts',async()=>{
   const before=await intents();
   const unregistered=await kernelService.execute({principalId:'alice'},{...linkCommand,operationId:'link-fail-op-1',payload:{...linkCommand.payload,candidates:[{...linkCommand.payload.candidates[0],sources:[{...linkCommand.payload.candidates[0].sources[0],fileId:'missing-file'}]}]}});
   assert.equal(unregistered.state,'rejected');
   assert.ok(['LINK_INVALID','SOURCE_REGISTRATION_REQUIRED'].includes((unregistered as any).code),'stable link rejection code: '+(unregistered as any).code);
   const unknownCandidate=await kernelService.execute({principalId:'alice'},{...linkCommand,operationId:'link-fail-op-2',payload:{...linkCommand.payload,candidates:[{...linkCommand.payload.candidates[0],candidateId:'absent-candidate'}]}});
   assert.equal(unknownCandidate.state,'rejected');assert.equal((unknownCandidate as any).code,'CANDIDATE_NOT_FOUND');
   assert.equal(await intents(),before,'rejected link plans enqueue no outbox intent');
   assert.deepEqual((await autoRecords()).map(record=>record.revision),[1],'rejections create no new draft revision');
  });
 }finally{
  try{await admin.begin(async tx=>{
   for(const table of ['recognition_adoptions','recognition_tasks','recognition_data_rows','recognition_data_sets','draft_history','model_history','objects','drafts','model_sync_intents']){
    if(table==='recognition_data_rows')continue;
    await tx.unsafe('DELETE FROM metaontoos_ontology.'+table+' WHERE '+(table==='recognition_adoptions'||table==='recognition_tasks'||table==='recognition_data_rows'||table==='recognition_data_sets'?'workspace_id=$1':'workspace_id=$1'),[workspace]);
   }
   await tx.unsafe('DELETE FROM metaontoos_ontology.recognition_data_rows WHERE workspace_id=$1',[workspace]);
   await tx`DELETE FROM metaontoos_ontology.workspaces WHERE id=${workspace}`;
   await tx`DELETE FROM metaontoos_shared.history WHERE workspace_id=${workspace}`;
   await tx`DELETE FROM metaontoos_shared.secrets WHERE workspace_id=${workspace}`;
   await tx`DELETE FROM metaontoos_shared.workspaces WHERE id=${workspace}`;
  });}catch(error){console.error('postgres cleanup:',error instanceof Error?error.message:error);}
  finally{await admin.end({timeout:5}).catch(()=>{});}
  try{await client.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:NS,workspaceId:workspace}));}catch(error){console.error('kernel cleanup:',error instanceof Error?error.message:error);}
  await repo.close();
 }
});
