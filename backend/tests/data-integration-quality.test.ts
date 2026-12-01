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
import type {DataDatasetDetail,DataHttpSourceInput,DataHttpField,DataQualityPolicy,DataQualityRule} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const finished=async(service:DataIntegrationServiceImpl,id:string)=>{
 for(let attempt=0;attempt<400;attempt++){const run=await service.getRun(id);if(!['pending','running'].includes(run.status))return run;await new Promise(resolve=>setTimeout(resolve,20));}
 throw new Error('integration run did not finish');
};
const adminConfig=async()=>JSON.parse(await readFile(process.env.METAONTOOS_DATA_TEST_ADMIN_CONFIG??new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
const code=(expected:string)=>(error:unknown)=>(error as {code?:string}).code===expected;
const inputOf=(detail:DataDatasetDetail,qualityRules:DataQualityRule[],qualityPolicy:DataQualityPolicy)=>({
 name:detail.dataset.name,description:detail.dataset.description,sourceId:detail.dataset.sourceId,sourceRevision:detail.dataset.sourceRevision,
 mode:detail.dataset.mode,fields:detail.dataset.fields,status:detail.dataset.status,...(detail.dataset.schedule?{schedule:detail.dataset.schedule}:{}),
 qualityRules,qualityPolicy,
});
const rule=(id:string,name:string,type:DataQualityRule['type'],columnIds:string[],params:Record<string,unknown>={}):DataQualityRule=>({id,name,type,columnIds,severity:'error',enabled:true,params});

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

test('quality rules evaluate committed rows, persist a bounded recheck result and gate syncs',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Disposable workspace mutation opt-in required.');
 const source=await readConfig(),scope='test-quality-'+randomUUID();
 const admin=postgres((await adminConfig()).databaseUrl,{max:1,onnotice:()=>{}});
 const targetRecords=[{code:'A'},{code:'B'}];
 let records=[{id:'A',amount:10,note:'2026-01-01'},{id:'A',amount:20,note:''},{id:'C',amount:200,note:'bad'},{id:'B',amount:30,note:'2026-02-01'}];
 const manyRecords=Array.from({length:150},(_,index)=>({id:'M'+index,note:''}));
 const server=createServer((request,response)=>{
  const path=request.url??'/';
  const data=path.startsWith('/target')?targetRecords:path.startsWith('/many')?manyRecords:records;
  response.writeHead(200,{'content-type':'application/json'});response.end(JSON.stringify({data}));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+(server.address() as {port:number}).port;
 const config={...source,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[{origin,addresses:['127.0.0.1']}]}};
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config);
 const createSource=async(name:string,path:string,keyPath:string):Promise<{source:any;detail:DataDatasetDetail}>=>{
  const input:DataHttpSourceInput={name,description:'',status:'active',config:{url:origin+path,method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/data',keyPath,pagination:{kind:'none'}}};
  const created=await service.createSource({...input,requestId:randomUUID()});
  await service.inspectSource(created.id,{revision:created.revision});
  return {source:created,detail:null as any};
 };
 const datasetFor=async(created:any,fields:DataHttpField[],name:string)=>{
  const detail=await service.createDataset({requestId:randomUUID(),name,description:'',sourceId:created.id,sourceRevision:created.revision,mode:'copy',fields,status:'active'});
  const run=await service.startRun(detail.dataset.id,{requestId:randomUUID(),revision:detail.dataset.revision,kind:'sync'});
  assert.equal((await finished(service,run.id)).status,'succeeded');
  return service.getDataset(detail.dataset.id);
 };
 try{
  await shared.load();await ontology.load();
  // The quality test needs duplicate business keys, so the source itself declares no key path.
  const mainSource=await createSource('订单质量来源','/items',''),targetSource=await createSource('客户引用来源','/target','/code'),manySource=await createSource('大量问题来源','/many','/id');
  let main=await datasetFor(mainSource.source,[{name:'编号',path:'/id'},{name:'金额',path:'/amount'},{name:'日期',path:'/note'}],'订单质量数据集');
  const target=await datasetFor(targetSource.source,[{name:'代码',path:'/code'}],'客户引用数据集');
  const many=await datasetFor(manySource.source,[{name:'编号',path:'/id'},{name:'备注',path:'/note'}],'大量问题数据集');
  assert.deepEqual(main.dataset.qualityRules,[]);assert.equal(main.dataset.qualityPolicy,'off');assert.equal(main.dataset.qualityCheck,null);

  const rules=[
   rule('rule_missing1','日期必填','missing',['/note']),
   rule('rule_unique1','编号唯一','unique',['/id']),
   rule('rule_dup1','编号重复','duplicate',['/id']),
   rule('rule_fmt1','日期格式','format',['/note'],{kind:'date'}),
   rule('rule_range1','金额范围','range',['/amount'],{kind:'number',min:0,max:100}),
   rule('rule_ref1','客户引用','reference',['/id'],{datasetId:target.dataset.id,columnIds:['/code']}),
  ];
  await t.test('save validates columns, policies and reference targets instead of dropping rules',async()=>{
   await assert.rejects(service.saveDataset(main.dataset.id,{...inputOf(main,rules,'off'),revision:main.dataset.revision,qualityRules:[rule('rule_missing2','缺失列','missing',['/missing'])]}),code('QUALITY_RULE_COLUMN_UNKNOWN'));
   await assert.rejects(service.saveDataset(main.dataset.id,{...inputOf(main,[rule('rule_ref2','不存在引用','reference',['/id'],{datasetId:'f'.repeat(64),columnIds:['/code']})],'off'),revision:main.dataset.revision}),code('QUALITY_REFERENCE_UNAVAILABLE'));
   await assert.rejects(service.saveDataset(main.dataset.id,{...inputOf(main,rules,'block'),revision:main.dataset.revision,qualityRules:rules.map(item=>({...item,enabled:false}))}),code('QUALITY_RULES_REQUIRED'));
   main=await service.saveDataset(main.dataset.id,{...inputOf(main,rules,'off'),revision:main.dataset.revision});
   assert.equal(main.dataset.qualityRules!.length,6);assert.equal(main.dataset.qualityCheck,null);
  });

  await t.test('an evaluation locates row and column issues and stores a bounded summary',async()=>{
   const check=await service.runQualityCheck(main.dataset.id,{revision:main.dataset.revision});
   assert.equal(check.status,'failed');assert.equal(check.scope,'all-committed-rows');assert.equal(check.rowCount,4);assert.equal(check.issueCount,7);assert.equal(check.truncated,false);
   assert.equal(check.rules.find(item=>item.ruleId==='rule_missing1')!.issues[0]!.row,2);
   assert.deepEqual(check.rules.find(item=>item.ruleId==='rule_unique1')!.issues.map(item=>item.row),[1,2]);
   assert.deepEqual(check.rules.find(item=>item.ruleId==='rule_dup1')!.issues.map(item=>item.row),[2]);
   assert.deepEqual(check.rules.find(item=>item.ruleId==='rule_range1')!.issues.map(item=>item.row),[3]);
   assert.deepEqual(check.rules.find(item=>item.ruleId==='rule_ref1')!.issues.map(item=>item.row),[3]);
   assert.equal(JSON.stringify(check).includes('2026-01-01'),false,'raw cell values are never echoed');
   main=await service.getDataset(main.dataset.id);
   assert.equal(main.dataset.qualityCheck!.status,'failed');assert.equal(main.dataset.qualityCheck!.issueCount,7);assert.equal(main.dataset.qualityCheck!.stale,false);
   assert.equal(Object.hasOwn(main.dataset.qualityCheck!,'rules'),false);assert.equal(Object.hasOwn(main.dataset.qualityCheck!,'issues'),false);
   const stored=await service.qualityCheck(main.dataset.id);
   assert.equal(stored.datasetRevision,main.dataset.revision);assert.equal(stored.rules.length,6);
  });

  await t.test('a recheck reports resolved, remaining and new issues after new committed data',async()=>{
   records=[{id:'A',amount:10,note:'2026-01-01'},{id:'A',amount:20,note:'2026-01-02'},{id:'B',amount:200,note:'bad'},{id:'C',amount:30,note:'2026-02-01'}];
   const run=await service.startRun(main.dataset.id,{requestId:randomUUID(),revision:main.dataset.revision,kind:'sync'});
   assert.equal((await finished(service,run.id)).status,'succeeded');
   main=await service.getDataset(main.dataset.id);
   // The old evaluation belongs to the previous run but the rules and structure are unchanged, so it is not stale.
   assert.equal(main.dataset.qualityCheck!.stale,false);
   const check=await service.runQualityCheck(main.dataset.id,{revision:main.dataset.revision});
   assert.equal(check.status,'failed');assert.equal(check.issueCount,6);
   assert.deepEqual(check.comparison,{resolved:2,remains:5,new:1,partial:false});
  });

  await t.test('excessive issues keep exact counts and mark the stored sample truncated',async()=>{
   const saved=await service.saveDataset(many.dataset.id,{...inputOf(many,[rule('rule_missing3','备注必填','missing',['/note'])],'off'),revision:many.dataset.revision});
   const check=await service.runQualityCheck(many.dataset.id,{revision:saved.dataset.revision});
   assert.equal(check.issueCount,150);assert.equal(check.truncated,true);assert.equal(check.rules[0]!.issueCount,150);assert.equal(check.rules[0]!.issues.length,100);
   const next=await service.getDataset(many.dataset.id);
   assert.equal(next.dataset.qualityCheck!.truncated,true);assert.equal(next.dataset.qualityCheck!.issueCount,150);
  });

  await t.test('a block policy refuses a sync until the current rules have a passing evaluation',async()=>{
   main=await service.getDataset(main.dataset.id);
   const failing=[rule('rule_range2','金额范围','range',['/amount'],{kind:'number',min:0,max:100})];
   main=await service.saveDataset(main.dataset.id,{...inputOf(main,failing,'block'),revision:main.dataset.revision});
   await assert.rejects(service.startRun(main.dataset.id,{requestId:randomUUID(),revision:main.dataset.revision,kind:'sync'}),code('QUALITY_NOT_EVALUATED'));
   const check=await service.runQualityCheck(main.dataset.id,{revision:main.dataset.revision});
   assert.equal(check.status,'failed');
   main=await service.getDataset(main.dataset.id);
   await assert.rejects(service.startRun(main.dataset.id,{requestId:randomUUID(),revision:main.dataset.revision,kind:'sync'}),code('QUALITY_GATE_FAILED'));

   const passing=[rule('rule_range3','金额范围','range',['/amount'],{kind:'number',min:0,max:1000})];
   main=await service.saveDataset(main.dataset.id,{...inputOf(main,passing,'block'),revision:main.dataset.revision});
   assert.equal(main.dataset.qualityCheck!.stale,true,'changing rules makes the previous evaluation stale');
   await assert.rejects(service.startRun(main.dataset.id,{requestId:randomUUID(),revision:main.dataset.revision,kind:'sync'}),code('QUALITY_NOT_EVALUATED'));
   const passed=await service.runQualityCheck(main.dataset.id,{revision:main.dataset.revision});
   assert.equal(passed.status,'passed');
   main=await service.getDataset(main.dataset.id);
   const run=await service.startRun(main.dataset.id,{requestId:randomUUID(),revision:main.dataset.revision,kind:'sync'});
   assert.equal((await finished(service,run.id)).status,'succeeded');
  });

  await t.test('a dataset without quality configuration keeps the previous sync behaviour',async()=>{
   const legacy=await datasetFor(mainSource.source,[{name:'编号',path:'/id'},{name:'金额',path:'/amount'}],'无质量配置数据集');
   assert.deepEqual(legacy.dataset.qualityRules,[]);assert.equal(legacy.dataset.qualityPolicy,'off');assert.equal(legacy.dataset.qualityCheck,null);
   const run=await service.startRun(legacy.dataset.id,{requestId:randomUUID(),revision:legacy.dataset.revision,kind:'sync'});
   assert.equal((await finished(service,run.id)).status,'succeeded');
  });
 }finally{
  server.closeAllConnections();server.close();
  await runtime.close();
  await Promise.all([repo.close(),shared.close(),ontology.close()]);
  try{await cleanup(admin,[scope]);}finally{await admin.end({timeout:5});}
 }
});
