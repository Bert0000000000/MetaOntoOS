import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';
import type {DataDatasetDetail,DataHttpSourceInput} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const quote=(value:string)=>'"'+value.replaceAll('"','""')+'"';
const finished=async(service:DataIntegrationServiceImpl,id:string)=>{
 for(let n=0;n<400;n++){const run=await service.getRun(id);if(!['pending','running'].includes(run.status))return run;await new Promise(resolve=>setTimeout(resolve,20));}
 throw new Error('integration run did not finish');
};
const datasetInput=(detail:DataDatasetDetail)=>({name:detail.dataset.name,description:detail.dataset.description,sourceId:detail.dataset.sourceId,sourceRevision:detail.dataset.sourceRevision,mode:detail.dataset.mode,fields:detail.dataset.fields,status:detail.dataset.status,...(detail.dataset.postgres?{postgres:detail.dataset.postgres}:{}),...(detail.dataset.incremental?{incremental:detail.dataset.incremental}:{}),...(detail.dataset.schedule?{schedule:detail.dataset.schedule}:{})});
const adminConfig=async()=>JSON.parse(await readFile(process.env.METAONTOOS_DATA_TEST_ADMIN_CONFIG??new URL('../.local/migration-admin.json',import.meta.url),'utf8'));

async function cleanup(admin:ReturnType<typeof postgres>,scopes:string[]){
 await admin.begin(async tx=>{
  // The workspace cascade would hit the append-only guard; clear the log explicitly first.
  await tx`alter table metaontoos_data.metadata_change_log disable trigger metadata_change_log_immutable`;
  for(const scope of scopes)await tx`delete from metaontoos_data.metadata_change_log where workspace_id=${scope}`;
  await tx`alter table metaontoos_data.metadata_change_log enable trigger metadata_change_log_immutable`;
  for(const table of ['metaontoos_data.file_import_files','metaontoos_data.file_imports','metaontoos_data.integration_run_rows','metaontoos_data.integration_runs','metaontoos_data.integration_datasets','metaontoos_data.http_sources','metaontoos_ontology.model_history','metaontoos_ontology.draft_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.secrets','metaontoos_shared.history'])
   for(const scope of scopes)await tx`delete from ${tx(table)} where workspace_id=${scope}`;
  for(const scope of scopes){await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;await tx`delete from metaontoos_shared.workspaces where id=${scope}`;}
 });
}

test('HTTP dataset contracts version, gate, approve and keep bounded readable history',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Disposable workspace mutation opt-in required.');
 const source=await readConfig(),scope='test-contract-http-'+randomUUID();
 const admin=postgres((await adminConfig()).databaseUrl,{max:1,onnotice:()=>{}});
 const records=[{id:'A',amount:0,note:'x'},{id:'B',amount:10,note:'y'}];
 const server=createServer((req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({data:req.url?.startsWith('/items')?records:[]}));});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+(server.address() as {port:number}).port;
 const config={...source,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[{origin,addresses:['127.0.0.1']}]}};
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config);
 const sourceInput:DataHttpSourceInput={name:'契约接口',description:'',status:'active',config:{url:origin+'/items',method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/data',keyPath:'/id',pagination:{kind:'none'}}};
 try{
  await shared.load();await ontology.load();
  const snapshot=await service.createSource({...sourceInput,requestId:randomUUID()});
  await service.inspectSource(snapshot.id,{revision:snapshot.revision});
  let detail=await service.createDataset({requestId:randomUUID(),name:'契约数据集',description:'',sourceId:snapshot.id,sourceRevision:snapshot.revision,mode:'copy',fields:[{name:'编号',path:'/id'},{name:'成本',path:'/amount'}],status:'active'});

  await t.test('creation derives version 1 from the declared structure and exposes an UNCHANGED check',async()=>{
   const contract=detail.dataset.contract!;
   assert.equal(contract.version,1);assert.equal(contract.compatPolicy,'strict');assert.deepEqual(contract.primaryKey,[]);
   assert.deepEqual(contract.columns.map(column=>[column.id,column.name,column.type,column.nullable]),[['/id','编号','unknown',true],['/amount','成本','unknown',true]]);
   assert.equal(detail.dataset.contractCheck!.result,'UNCHANGED');assert.equal(detail.dataset.contractCheck!.contractVersion,1);
   assert.equal((await service.getDataset(detail.dataset.id)).contractHistory,undefined);
  });

  await t.test('an unchanged save keeps the version; a policy change advances it and is readable in history',async()=>{
   const unchanged=await service.saveDataset(detail.dataset.id,{...datasetInput(detail),revision:detail.dataset.revision});
   assert.equal(unchanged.dataset.contract!.version,1);assert.equal(unchanged.dataset.contractCheck!.result,'UNCHANGED');
   assert.equal(unchanged.dataset.revision,1);

   const additive=await service.saveDataset(detail.dataset.id,{...datasetInput(unchanged),revision:unchanged.dataset.revision,contract:{compatPolicy:'additive'}});
   assert.equal(additive.dataset.contract!.version,2);assert.equal(additive.dataset.contract!.compatPolicy,'additive');
   assert.equal(additive.dataset.contractCheck!.result,'COMPATIBLE');
   assert.deepEqual(additive.dataset.contractCheck!.changes.map(change=>change.kind),['policy-changed']);
   assert.deepEqual(additive.contractHistory!.map(item=>[item.version,item.compatPolicy]),[[1,'strict']]);
   detail=additive;
  });

  await t.test('an added nullable column is COMPATIBLE, not blocking, and advances the contract',async()=>{
   const added=await service.saveDataset(detail.dataset.id,{...datasetInput(detail),fields:[...detail.dataset.fields,{name:'备注',path:'/note'}],revision:detail.dataset.revision});
   assert.equal(added.dataset.contract!.version,3);
   assert.equal(added.dataset.contractCheck!.result,'COMPATIBLE');
   assert.deepEqual(added.dataset.contractCheck!.changes.map(change=>[change.kind,change.severity,change.noted]),[['column-added','COMPATIBLE',false]]);
   assert.deepEqual(added.contractHistory!.map(item=>item.version),[1,2]);
   detail=added;
  });

  await t.test('a removed column is rejected without an approval reason and keeps the committed version',async()=>{
   const before=await service.getDataset(detail.dataset.id);
   const removed=[...detail.dataset.fields].filter(field=>field.path!=='/note');
   await assert.rejects(service.saveDataset(before.dataset.id,{...datasetInput(before),fields:removed,revision:before.dataset.revision}),error=>(error as {status?:number;code?:string}).status===422&&(error as {code?:string}).code==='CONTRACT_BREAKING_REQUIRES_APPROVAL'&&(error as Error).message.includes('删除列 备注'));
   await assert.rejects(service.saveDataset(before.dataset.id,{...datasetInput(before),fields:removed,revision:before.dataset.revision,acknowledgeBreakingContract:true}),error=>(error as {code?:string}).code==='CONTRACT_APPROVAL_REASON_REQUIRED');
   const after=await service.getDataset(before.dataset.id);
   assert.equal(after.dataset.revision,before.dataset.revision);
   assert.equal(after.dataset.contract!.version,3);assert.equal(after.dataset.contract!.columns.length,3);
  });

  await t.test('an explicit approval advances the version, records the reason and keeps old versions readable',async()=>{
   const before=await service.getDataset(detail.dataset.id),removed=detail.dataset.fields.filter(field=>field.path!=='/note');
   const approved=await service.saveDataset(before.dataset.id,{...datasetInput(before),fields:removed,revision:before.dataset.revision,acknowledgeBreakingContract:true,contractApprovalReason:'已核对下游消费方，确认移除备注列'});
   assert.equal(approved.dataset.contract!.version,4);
   assert.equal(approved.dataset.contract!.approvedAt!==undefined,true);
   assert.equal(approved.dataset.contract!.approvalReason,'已核对下游消费方，确认移除备注列');
   assert.deepEqual(approved.dataset.contract!.columns.map(column=>column.id),['/id','/amount']);
   assert.deepEqual(approved.dataset.contractCheck!.changes.map(change=>change.kind),['column-removed']);
   assert.deepEqual(approved.contractHistory!.map(item=>item.version),[1,2,3]);
   assert.equal(approved.contractHistory!.find(item=>item.version===3)!.columns.length,3,'the superseded version remains readable');
   assert.equal((await service.saveDataset(before.dataset.id,{...datasetInput(approved),revision:approved.dataset.revision})).dataset.contract!.version,4);
   detail=approved;
  });

  await t.test('a dataset created before contracts keeps syncing, and its first save establishes version 1',async()=>{
   const legacy=await service.createDataset({requestId:randomUUID(),name:'旧数据集',description:'',sourceId:snapshot.id,sourceRevision:snapshot.revision,mode:'copy',fields:[{name:'编号',path:'/id'},{name:'成本',path:'/amount'}],status:'active'});
   await admin`update metaontoos_data.integration_datasets set payload=payload-'contract'-'contractHistory'-'contractCheck' where workspace_id=${scope} and id=${legacy.dataset.id}`;
   const inherited=await service.getDataset(legacy.dataset.id);
   assert.equal(inherited.dataset.contract,undefined);assert.equal(inherited.contractHistory,undefined);
   const run=await service.startRun(legacy.dataset.id,{requestId:randomUUID(),revision:inherited.dataset.revision,kind:'sync'});
   const done=await finished(service,run.id);
   assert.equal(done.status,'succeeded');assert.equal(done.contract,undefined,'a dataset without a contract is not gated');
   const current=await service.getDataset(legacy.dataset.id);
   const established=await service.saveDataset(current.dataset.id,{...datasetInput(current),revision:current.dataset.revision});
   assert.equal(established.dataset.contract!.version,1);assert.equal(established.dataset.contractCheck!.result,'UNCHANGED');
  });
 }finally{
  await runtime.close();
  await Promise.all([repo.close(),shared.close(),ontology.close()]);
  server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
  try{await cleanup(admin,[scope]);}finally{await admin.end({timeout:1});}
 }
});

test('a PostgreSQL sync reports drift and contract side by side and demands explicit approval for a breaking structure',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Disposable database mutation opt-in required.');
 const base=await readConfig(),scope='test-contract-pg-'+randomBytes(8).toString('hex');
 const admin=postgres((await adminConfig()).databaseUrl,{max:1,onnotice:()=>{}});
 const suffix=randomBytes(6).toString('hex'),schema='r3a_contract_'+suffix,role='r3a_contract_'+suffix,password=randomBytes(18).toString('base64url');
 const config={...base,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422,addresses:['127.0.0.1']}]}};
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config);
 try{
  await shared.load();await ontology.load();
  let state=(await shared.load()).state;
  const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  await admin.unsafe(`create schema ${quote(schema)}`);
  await admin.unsafe(`create table ${quote(schema)}.items(id integer primary key,name text not null,amount numeric(12,2),note text)`);
  await admin.unsafe(`insert into ${quote(schema)}.items values (1,'A',0,'x'),(2,'B',10.5,'y')`);
  await admin.unsafe(`create role ${quote(role)} login password '${password}'`);
  await admin.unsafe(`grant connect on database ${quote('postgres')} to ${quote(role)}`);
  await admin.unsafe(`grant usage on schema ${quote(schema)} to ${quote(role)}`);
  await admin.unsafe(`grant select on ${quote(schema)}.items to ${quote(role)}`);
  await command('credential-save',{id:'pg-key',name:'R3a acceptance',subjectIds:[config.operatorId],resourceIds:['data'],secret:password});

  const sourceInput={name:'契约数据库',description:'',status:'active' as const,connector:{type:'postgresql' as const,version:1},config:{host:'127.0.0.1',port:56422,database:'postgres',schema,user:role,auth:{kind:'password' as const,credentialRef:'pg-key'},tls:{mode:'disable' as const}}};
  const source=await service.createPostgresSource!({...sourceInput,requestId:randomUUID()});
  await service.checkPostgresSource!(source.id,{revision:source.revision});
  let detail=await service.createDataset({requestId:randomUUID(),name:'契约副本',description:'',sourceId:source.id,sourceRevision:source.revision,mode:'copy',fields:[{name:'id',path:'/id'},{name:'name',path:'/name'},{name:'amount',path:'/amount'},{name:'note',path:'/note'}],status:'active',postgres:{schema,table:'items',keyColumns:['id'],pageSize:2}});
  const resync=async()=>{const current=await service.getDataset(detail.dataset.id);const run=await service.startRun(current.dataset.id,{requestId:randomUUID(),revision:current.dataset.revision,kind:'sync'});return finished(service,run.id);};

  await t.test('the contract is derived from the full discovered table, including nullability, key and types',async()=>{
   const contract=detail.dataset.contract!;
   assert.equal(contract.version,1);assert.deepEqual(contract.primaryKey,['id']);
   assert.deepEqual(contract.columns.map(column=>[column.name,column.type,column.nullable,column.unique]),[
    ['id','int4',false,true],['name','text',false,false],['amount','numeric',true,false],['note','text',true,false],
   ]);
   const first=await resync();
   assert.equal(first.status,'succeeded');assert.equal(first.contract!.result,'UNCHANGED');assert.deepEqual(first.drift!.added,[]);
  });

  await t.test('a nullable source column is a compatible contract change and a non-blocking drift at the same time',async()=>{
   await admin.unsafe(`alter table ${quote(schema)}.items add column extra text`);
   const done=await resync();
   assert.equal(done.status,'succeeded');
   assert.deepEqual(done.drift!.added,['extra']);assert.equal(done.drift!.blocking,false);
   assert.equal(done.contract!.result,'COMPATIBLE');
   assert.deepEqual(done.contract!.changes.map(change=>[change.kind,change.column]),[['column-added','extra']]);
   assert.equal((await service.getRun(done.id)).contract!.result,'COMPATIBLE','both reports survive independently');
   assert.ok((await service.getDataset(detail.dataset.id)).dataset.schema!.columns.some(column=>column.name==='extra'));
  });

  await t.test('a required source column breaks the contract and blocks the run before any row is read',async()=>{
   await admin.unsafe(`alter table ${quote(schema)}.items add column required text not null default 'x'`);
   const current=await service.getDataset(detail.dataset.id);
   const started=await service.startRun(current.dataset.id,{requestId:randomUUID(),revision:current.dataset.revision,kind:'sync'});
   const blocked=await finished(service,started.id);
   assert.equal(blocked.status,'failed');assert.equal(blocked.complete,false);assert.equal(blocked.rowCount,0);
   assert.equal(blocked.error?.code,'CONTRACT_BREAKING_REQUIRES_APPROVAL');
   assert.equal(blocked.contract!.result,'BREAKING');assert.equal(blocked.drift!.blocking,true);
   assert.ok(blocked.contract!.changes.some(change=>change.kind==='column-added'&&change.column==='required'));
   assert.equal(blocked.drift!.added.includes('required'),true,'the drift report is not replaced by the contract report');
   assert.equal((await service.getDataset(detail.dataset.id)).dataset.contract!.version,1);
  });

  await t.test('re-checking the source and saving with an explicit approval advances the contract and unblocks sync',async()=>{
   await service.checkPostgresSource!(source.id,{revision:source.revision});
   const current=await service.getDataset(detail.dataset.id);
   await assert.rejects(service.saveDataset(current.dataset.id,{...datasetInput(current),revision:current.dataset.revision}),error=>(error as {code?:string}).code==='CONTRACT_BREAKING_REQUIRES_APPROVAL');
   const approved=await service.saveDataset(current.dataset.id,{...datasetInput(current),revision:current.dataset.revision,acknowledgeBreakingContract:true,contractApprovalReason:'新增必填列已由上游确认，接受契约升级'});
   assert.equal(approved.dataset.contract!.version,2);
   assert.equal(approved.dataset.contract!.approvalReason,'新增必填列已由上游确认，接受契约升级');
   assert.equal(approved.dataset.contractCheck!.result,'BREAKING');
   assert.deepEqual(approved.contractHistory!.map(item=>item.version),[1]);
   assert.deepEqual(approved.dataset.contract!.columns.map(column=>column.name),['id','name','amount','note','extra','required']);
   detail=approved;
   const done=await resync();
   assert.equal(done.status,'succeeded');assert.equal(done.contract!.result,'UNCHANGED');assert.deepEqual(done.drift!.added,[]);
  });

  await t.test('a removed source column is gated at save time after the source check is refreshed',async()=>{
   await admin.unsafe(`alter table ${quote(schema)}.items drop column note`);
   await service.checkPostgresSource!(source.id,{revision:source.revision});
   const current=await service.getDataset(detail.dataset.id);
   const fields=current.dataset.fields.filter(field=>field.path!=='/note');
   await assert.rejects(service.saveDataset(current.dataset.id,{...datasetInput(current),fields,revision:current.dataset.revision}),error=>(error as {code?:string}).code==='CONTRACT_BREAKING_REQUIRES_APPROVAL');
   const approved=await service.saveDataset(current.dataset.id,{...datasetInput(current),fields,revision:current.dataset.revision,acknowledgeBreakingContract:true,contractApprovalReason:'上游已删除备注列'});
   assert.equal(approved.dataset.contract!.version,3);
   assert.deepEqual(approved.dataset.contract!.columns.map(column=>column.name),['id','name','amount','extra','required']);
   assert.deepEqual(approved.contractHistory!.map(item=>item.version),[1,2]);
   detail=approved;
  });

  await t.test('a stored structure that no longer matches the contract is rejected when a sync run is created',async()=>{
   await admin`update metaontoos_data.integration_datasets set payload=jsonb_set(payload,'{contract,columns}',(payload->'contract'->'columns')-0) where workspace_id=${scope} and id=${detail.dataset.id}`;
   const current=await service.getDataset(detail.dataset.id);
   await assert.rejects(service.startRun(current.dataset.id,{requestId:randomUUID(),revision:current.dataset.revision,kind:'sync'}),error=>(error as {status?:number;code?:string}).status===409&&(error as {code?:string}).code==='CONTRACT_BREAKING_REQUIRES_APPROVAL');
  });
 }finally{
  await runtime.close();
  await Promise.all([repo.close(),shared.close(),ontology.close()]);
  await admin.unsafe(`drop schema if exists ${quote(schema)} cascade`).catch(()=>{});
  await admin.unsafe(`drop role if exists ${quote(role)}`).catch(()=>{});
  try{await cleanup(admin,[scope]);}finally{await admin.end({timeout:1});}
 }
});
