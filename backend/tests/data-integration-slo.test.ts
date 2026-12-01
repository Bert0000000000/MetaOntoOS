import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';
import {resetMetricsForTest,renderMetrics} from '../src/observability/metrics.ts';
import type {DataDatasetDetail,DataHttpSourceInput,DataQualityRule,DataSloConfig} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const finished=async(service:DataIntegrationServiceImpl,id:string)=>{
 for(let attempt=0;attempt<400;attempt++){const run=await service.getRun(id);if(!['pending','running'].includes(run.status))return run;await new Promise(resolve=>setTimeout(resolve,20));}
 throw new Error('integration run did not finish');
};
const adminConfig=async()=>JSON.parse(await readFile(process.env.METAONTOOS_DATA_TEST_ADMIN_CONFIG??new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
const code=(expected:string)=>(error:unknown)=>(error as {code?:string}).code===expected;
const inputOf=(detail:DataDatasetDetail,qualityRules:DataQualityRule[],slo?:DataSloConfig)=>({
 name:detail.dataset.name,description:detail.dataset.description,sourceId:detail.dataset.sourceId,sourceRevision:detail.dataset.sourceRevision,
 mode:detail.dataset.mode,fields:detail.dataset.fields,status:detail.dataset.status,...(detail.dataset.schedule?{schedule:detail.dataset.schedule}:{}),
 qualityRules,...(slo?{slo}:{}),
});
const missingNote:DataQualityRule={id:'rule_missing1',name:'备注必填',type:'missing',columnIds:['/note'],severity:'error',enabled:true,params:{}};
const sloConfig:DataSloConfig={freshness:{maxAgeMinutes:60},volume:{minRowsPerRun:2,maxDropPercent:50},schema:{maxBreakingChanges:0},quality:{maxIssueCount:0}};
const statusOf=(checks:{kind:string;status:string}[])=>Object.fromEntries(checks.map(item=>[item.kind,item.status]));

async function cleanup(admin:ReturnType<typeof postgres>,scopes:string[]){
 await admin.begin(async tx=>{
  // The workspace cascade would hit the append-only guard; clear the log explicitly first.
  await tx`alter table metaontoos_data.metadata_change_log disable trigger metadata_change_log_immutable`;
  for(const scope of scopes)await tx`delete from metaontoos_data.metadata_change_log where workspace_id=${scope}`;
  await tx`alter table metaontoos_data.metadata_change_log enable trigger metadata_change_log_immutable`;
  for(const table of ['metaontoos_data.integration_run_rows','metaontoos_data.integration_runs','metaontoos_data.integration_datasets','metaontoos_data.http_sources','metaontoos_ontology.model_history','metaontoos_ontology.draft_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.secrets','metaontoos_shared.history'])
   for(const scope of scopes)await tx`delete from ${tx(table)} where workspace_id=${scope}`;
  for(const scope of scopes){await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;await tx`delete from metaontoos_shared.workspaces where id=${scope}`;}
 });
}

test('asset SLOs evaluate freshness, volume, schema and quality with unknown distinct from pass',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Disposable workspace mutation opt-in required.');
 resetMetricsForTest();
 const source=await readConfig(),scope='test-slo-'+randomUUID();
 const admin=postgres((await adminConfig()).databaseUrl,{max:1,onnotice:()=>{}});
 let records=[{id:'A',note:'a'},{id:'B',note:'b'},{id:'C',note:'c'},{id:'D',note:'d'}];
 const server=createServer((request,response)=>{
  response.writeHead(200,{'content-type':'application/json'});response.end(JSON.stringify({data:records}));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+(server.address() as {port:number}).port;
 const config={...source,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[{origin,addresses:['127.0.0.1']}]}};
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config);
 const sync=async(detail:DataDatasetDetail)=>{
  const run=await service.startRun(detail.dataset.id,{requestId:randomUUID(),revision:detail.dataset.revision,kind:'sync'});
  assert.equal((await finished(service,run.id)).status,'succeeded');
  return service.getDataset(detail.dataset.id);
 };
 try{
  await shared.load();await ontology.load();
  const sourceInput:DataHttpSourceInput={name:'SLO 来源',description:'',status:'active',config:{url:origin+'/items',method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/data',keyPath:'',pagination:{kind:'none'}}};
  const created=await service.createSource({...sourceInput,requestId:randomUUID()});
  await service.inspectSource(created.id,{revision:created.revision});
  let detail=await service.createDataset({requestId:randomUUID(),name:'SLO 数据集',description:'',sourceId:created.id,sourceRevision:created.revision,mode:'copy',fields:[{name:'编号',path:'/id'},{name:'备注',path:'/note'}],status:'active'});
  assert.equal(Object.hasOwn(detail.dataset,'slo'),false);assert.equal(Object.hasOwn(detail.dataset,'sloEvaluation'),false);
  assert.deepEqual(await service.sloEvaluations(detail.dataset.id),{latest:null,history:[]});
  await assert.rejects(service.runSloEvaluation(detail.dataset.id,{revision:detail.dataset.revision}),code('SLO_CONFIG_REQUIRED'));

  await t.test('a dataset without configuration keeps the old behaviour and is skipped',async()=>{
   assert.deepEqual(await service.sloEvaluations(detail.dataset.id),{latest:null,history:[]});
   const list=await service.datasets();const item=list.items.find(value=>value.id===detail.dataset.id)!;
   assert.equal(Object.hasOwn(item,'slo'),false);assert.equal(Object.hasOwn(item,'sloEvaluation'),false);
  });

  detail=await service.saveDataset(detail.dataset.id,{...inputOf(detail,[missingNote],sloConfig),revision:detail.dataset.revision});
  assert.deepEqual(detail.dataset.slo,sloConfig);
  assert.equal(detail.dataset.sloEvaluation,null,'configured but never evaluated is not a pass');

  await t.test('before any successful run every metric is unknown',async()=>{
   const evaluation=await service.runSloEvaluation(detail.dataset.id,{revision:detail.dataset.revision});
   assert.equal(evaluation.overall,'unknown');
   assert.deepEqual(statusOf(evaluation.checks),{freshness:'unknown',volume:'unknown',schema:'unknown',quality:'unknown'});
   assert.deepEqual(evaluation.checks.map(item=>item.code),['NO_SUCCESSFUL_RUN','NO_SUCCESSFUL_RUN','NO_RUN','QUALITY_NOT_EVALUATED']);
   assert.equal(evaluation.datasetRevision,detail.dataset.revision+1);
   detail=await service.getDataset(detail.dataset.id);
   assert.deepEqual(detail.dataset.sloEvaluation,{overall:'unknown',evaluatedAt:evaluation.evaluatedAt,stale:false});
   const list=await service.sloEvaluations(detail.dataset.id);
   assert.equal(list.latest!.evaluatedAt,evaluation.evaluatedAt);assert.equal(list.latest!.datasetRevision,detail.dataset.revision);
   assert.equal(list.history.length,1);assert.equal(list.history[0]!.overall,'unknown');
  });

  await t.test('the first successful run cannot pass volume and an unevaluated quality cannot pass',async()=>{
   detail=await sync(detail);
   const evaluation=await service.runSloEvaluation(detail.dataset.id,{revision:detail.dataset.revision});
   assert.equal(evaluation.overall,'unknown');
   assert.deepEqual(statusOf(evaluation.checks),{freshness:'pass',volume:'unknown',schema:'pass',quality:'unknown'});
   assert.equal(evaluation.checks.find(item=>item.kind==='volume')!.code,'NO_PREVIOUS_SUCCESS');
   assert.deepEqual(evaluation.comparison,{newFailures:[],resolved:[]});
   detail=await service.getDataset(detail.dataset.id);
   assert.equal(detail.dataset.sloEvaluation!.overall,'unknown');
  });

  await t.test('a passing quality evaluation lets all configured checks pass',async()=>{
   await service.runQualityCheck(detail.dataset.id,{revision:detail.dataset.revision});
   detail=await service.getDataset(detail.dataset.id);
   const evaluation=await service.runSloEvaluation(detail.dataset.id,{revision:detail.dataset.revision});
   assert.equal(evaluation.overall,'unknown','volume is still unknown after only one successful run');
   assert.deepEqual(statusOf(evaluation.checks),{freshness:'pass',volume:'unknown',schema:'pass',quality:'pass'});
   detail=await service.getDataset(detail.dataset.id);
  });

  await t.test('a triggered row-count threshold fails only the volume metric and emits a breach counter',async()=>{
   records=[{id:'A',note:'a'}];
   detail=await sync(detail);
   const evaluation=await service.runSloEvaluation(detail.dataset.id,{revision:detail.dataset.revision});
   assert.equal(evaluation.overall,'fail');
   const volume=evaluation.checks.find(item=>item.kind==='volume')!;
   assert.equal(volume.status,'fail');assert.equal(volume.code,'ROW_COUNT_BELOW_MIN');assert.equal(volume.observed,1);assert.equal(volume.threshold,2);
   assert.deepEqual(evaluation.comparison!.newFailures,['volume']);
   assert.match(renderMetrics(),/metaontoos_data_slo_breaches_total\{kind="volume"\} 1/);
   assert.ok(!renderMetrics().includes('kind="schema"'),'passing and unknown metrics are not counted');
   detail=await service.getDataset(detail.dataset.id);
  });

  await t.test('raising the threshold after a threshold change is visible as stale and then resolves the failure',async()=>{
   const relaxed:DataSloConfig={...sloConfig,volume:{minRowsPerRun:0,maxDropPercent:100}};
   detail=await service.saveDataset(detail.dataset.id,{...inputOf(detail,[missingNote],relaxed),revision:detail.dataset.revision});
   assert.equal(detail.dataset.sloEvaluation!.stale,true,'the stored evaluation belongs to the previous thresholds');
   const evaluation=await service.runSloEvaluation(detail.dataset.id,{revision:detail.dataset.revision});
   assert.equal(evaluation.overall,'pass');
   assert.deepEqual(statusOf(evaluation.checks),{freshness:'pass',volume:'pass',schema:'pass',quality:'pass'});
   assert.deepEqual(evaluation.comparison,{newFailures:[],resolved:['volume']});
   detail=await service.getDataset(detail.dataset.id);
   assert.deepEqual(detail.dataset.sloEvaluation,{overall:'pass',evaluatedAt:evaluation.evaluatedAt,stale:false});
   const list=await service.sloEvaluations(detail.dataset.id);
   assert.equal(list.history.length,5);
   assert.equal(list.history.at(-1)!.evaluatedAt,evaluation.evaluatedAt);
   assert.equal(list.latest!.overall,'pass');
  });

  await t.test('an evaluation uses CAS and never overwrites a newer revision',async()=>{
   await assert.rejects(service.runSloEvaluation(detail.dataset.id,{revision:detail.dataset.revision-1}),code('REVISION_CONFLICT'));
   detail=await service.getDataset(detail.dataset.id);
   assert.equal(detail.dataset.sloEvaluation!.overall,'pass');
  });
 }finally{
  server.closeAllConnections();server.close();
  await runtime.close();
  await Promise.all([repo.close(),shared.close(),ontology.close()]);
  try{await cleanup(admin,[scope]);}finally{await admin.end({timeout:5});}
 }
});
