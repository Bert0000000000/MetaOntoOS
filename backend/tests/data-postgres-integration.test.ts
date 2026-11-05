import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';

const quote=(value:string)=>'"'+value.replaceAll('"','""')+'"';
const finished=async(service:DataIntegrationServiceImpl,id:string)=>{
 for(let n=0;n<400;n++){const run=await service.getRun(id);if(!['pending','running'].includes(run.status))return run;await new Promise(resolve=>setTimeout(resolve,20));}
 throw new Error('PostgreSQL integration run did not finish');
};

test('a real PostgreSQL source becomes a checked dataset, an immutable run version and a resumable failure boundary',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Disposable workspace mutation opt-in required.');
 const base=await readConfig(),scope='test-postgres-'+randomBytes(8).toString('hex');
 const adminConfig=JSON.parse(await readFile(process.env.METAONTOOS_DATA_TEST_ADMIN_CONFIG??new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const suffix=randomBytes(6).toString('hex'),schema='r2a_service_'+suffix,role='r2a_service_reader_'+suffix,password=randomBytes(18).toString('base64url');
 const config={...base,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422,addresses:['127.0.0.1']}]}};
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config);
 let successRun=0;
 try{
  await shared.load();await ontology.load();
  let state=(await shared.load()).state;
  const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  await admin.unsafe(`create schema ${quote(schema)}`);
  await admin.unsafe(`create table ${quote(schema)}.items(id integer primary key,name text not null,amount numeric(12,2),active boolean,note text)`);
  await admin.unsafe(`insert into ${quote(schema)}.items values (1,'A',0,true,null),(2,'B',10.5,false,'x'),(3,'C',20,true,'y'),(4,'D',30,false,null),(5,'E',40,true,'z')`);
  await admin.unsafe(`create role ${quote(role)} login password '${password}'`);
  await admin.unsafe(`grant connect on database ${quote('postgres')} to ${quote(role)}`);
  await admin.unsafe(`grant usage on schema ${quote(schema)} to ${quote(role)}`);
  await admin.unsafe(`grant select on ${quote(schema)}.items to ${quote(role)}`);
  await command('credential-save',{id:'pg-key',name:'PG acceptance',subjectIds:[config.operatorId],resourceIds:['data'],secret:password});

  const input={name:'PG 订单',description:'只读数据库来源',status:'active' as const,connector:{type:'postgresql' as const,version:1},config:{host:'127.0.0.1',port:56422,database:'postgres',schema,user:role,auth:{kind:'password' as const,credentialRef:'pg-key'},tls:{mode:'disable' as const}}};
  const source=await service.createPostgresSource!({...input,requestId:randomUUID()});
  assert.equal(source.connector.type,'postgresql');assert.equal(source.capabilities.operations.read,true);assert.equal(source.capabilities.operations.incremental,true);assert.equal(source.capabilities.incrementalMode,'watermark');assert.equal(source.capabilities.operations.delete,false);assert.equal(source.capabilities.operations.upsert,false);assert.equal(source.capabilities.operations.write,false);
  assert.deepEqual((await service.connectors!()).items.map(item=>item.type),['file','http-json','postgresql']);
  assert.equal((await service.sources()).items.length,0,'PostgreSQL sources stay out of the HTTP-oriented list');
  assert.deepEqual((await service.postgresSources!()).items.map(item=>item.id),[source.id]);
  const spec=await service.specPostgresConfig!({config:input.config});assert.equal(spec.capabilities.operations.write,false);

  const check=await service.checkPostgresSource!(source.id,{revision:source.revision});
  assert.equal(check.connector,'postgresql');assert.equal(check.readOnly,true);assert.equal(check.canRead,true);
  assert.deepEqual(check.tables!.find(table=>table.name==='items')!.primaryKey,['id']);
  const readBy=await service.discoverPostgresSource!(source.id,{revision:source.revision});
  assert.equal(readBy.revision,source.revision);assert.equal(readBy.tables.length,1);assert.equal(JSON.stringify(check).includes(password),false);

  const table=check.tables!.find(item=>item.name==='items')!;
  const fields=table.columns.filter(column=>['id','name','amount','active','note'].includes(column.name)).map(column=>({name:column.name,path:'/'+column.name.replace(/~/g,'~0').replace(/\//g,'~1')}));
  const created=await service.createDataset({requestId:randomUUID(),name:'PG 同步副本',description:'',sourceId:source.id,sourceRevision:source.revision,mode:'copy',fields,status:'active',postgres:{schema,table:'items',keyColumns:['id'],pageSize:2}});
  assert.equal((created.source as {connector:{type:string}}).connector.type,'postgresql');
  assert.equal((await service.datasets()).items.length,0,'PostgreSQL datasets stay out of the HTTP-oriented list');
  assert.equal((await service.getDataset(created.dataset.id)).dataset.name,'PG 同步副本');

  await t.test('one bounded sync commits an immutable version that survives source reads',async()=>{
   const started=await service.startRun(created.dataset.id,{requestId:randomUUID(),revision:created.dataset.revision,kind:'sync'});
   const done=await finished(service,started.id);assert.equal(done.status,'succeeded');assert.equal(done.rowCount,5);assert.equal(done.pageCount,3);assert.equal(done.complete,true);
   successRun=1;
   const page=await service.rows(created.dataset.id,{pageSize:2,page:3});
   assert.deepEqual(page.rows,[{row:5,values:['5','E','40.00','true','z']}]);
   assert.equal(page.pagination.total,5);
   assert.equal(JSON.stringify(page).includes(password),false);
   assert.equal(JSON.stringify(await service.getDataset(created.dataset.id)).includes(password),false);
  });

  await t.test('a revoked privilege fails the run without replacing the usable version and is not resumable',async()=>{
   const before=(await service.getDataset(created.dataset.id)).dataset.currentRunId;assert.ok(before);assert.equal(successRun,1);
   await admin.unsafe(`revoke select on ${quote(schema)}.items from ${quote(role)}`);
   const started=await service.startRun(created.dataset.id,{requestId:randomUUID(),revision:created.dataset.revision,kind:'sync'});
   const failed=await finished(service,started.id);
   assert.equal(failed.status,'failed');assert.equal(failed.complete,false);assert.equal(failed.error?.code,'DATA_POSTGRES_PERMISSION_DENIED');assert.equal(failed.canResume,false);
   assert.equal((await service.getDataset(created.dataset.id)).dataset.currentRunId,before);
   assert.equal(JSON.stringify(failed).includes(password),false);
   await admin.unsafe(`grant select on ${quote(schema)}.items to ${quote(role)}`);
  });

  await t.test('an unapproved database target can be registered but never checked or read',async()=>{
   const unapproved=await service.createPostgresSource!({...input,name:'未批准目标',config:{...input.config,port:56423},requestId:randomUUID()});
   await assert.rejects(service.checkPostgresSource!(unapproved.id,{revision:unapproved.revision}),e=>(e as {code?:string}).code==='DATA_POSTGRES_TARGET_NOT_APPROVED');
  });
 }finally{
  await runtime.close();
  await Promise.all([repo.close(),shared.close(),ontology.close()]);
  await admin.unsafe(`drop schema if exists ${quote(schema)} cascade`).catch(()=>{});
  await admin.unsafe(`drop role if exists ${quote(role)}`).catch(()=>{});
  try{
   await admin.begin(async tx=>{
    for(const table of ['metaontoos_data.integration_run_rows','metaontoos_data.integration_runs','metaontoos_data.integration_datasets','metaontoos_data.http_sources','metaontoos_ontology.model_history','metaontoos_ontology.draft_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.secrets','metaontoos_shared.history'])await tx`delete from ${tx(table)} where workspace_id=${scope}`;
    await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
   });
  }finally{await admin.end({timeout:1});}
 }
});
