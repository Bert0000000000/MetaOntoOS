import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataRepository} from '../src/data/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';
import {createApp} from '../src/app.ts';
import {DataIntegrationRunStore} from '../src/data/integration-runs.ts';
import {readHttpPage} from '../src/data/http-transport.ts';
import {projectHttpRecords} from '../src/data/http-domain.ts';
import {assetIdentity} from '../src/data/domain.ts';
import type {DataHttpConfig,DataHttpSourceInput,DataIntegrationRun} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const finished=async(service:DataIntegrationServiceImpl,id:string)=>{
 for(let n=0;n<200;n++){const run=await service.getRun(id);if(!['pending','running'].includes(run.status))return run;await new Promise(resolve=>setTimeout(resolve,20));}
 throw new Error('integration run did not finish');
};
test('independent file and HTTP integration persist real facts, immutable versions, checkpoints and authorization',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Disposable workspace mutation opt-in required.');
 const source=await readConfig(),scope='test-integration-'+randomUUID(),otherScope='test-integration-'+randomUUID();
 const adminConfig=JSON.parse(await readFile(process.env.METAONTOOS_DATA_TEST_ADMIN_CONFIG??new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const secret='integration-test-secret-'+randomUUID(),seen:number[]=[],records=Array.from({length:55},(_,i)=>({id:'item-'+(i+1),amount:i,active:i%2===0}));
 let failurePage=-1,slow=false,onPage:((page:number)=>Promise<void>)|undefined,onResponseClose:(()=>void)|undefined;
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url!,'http://test');const page=Number(url.searchParams.get('page')??1);seen.push(page);
  res.once('close',()=>onResponseClose?.());
  if(req.headers.authorization!=='Bearer '+secret){res.writeHead(401,{'content-type':'application/json'});res.end(JSON.stringify({secret}));return;}
  await onPage?.(page);
  if(slow)await new Promise(resolve=>setTimeout(resolve,150));
  if(res.destroyed)return;
  if(page===failurePage){res.writeHead(503,{'content-type':'application/json'});res.end('{"internal":"never-return-provider-body"}');return;}
  const amplified=()=>Array.from({length:11},()=>{let value:any='v'.repeat(16000);for(let n=0;n<49;n++)value={n:value};return value;});
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({data:url.pathname==='/empty'?[]:url.pathname==='/amplify'?amplified():records.slice((page-1)*20,page*20)}));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+(server.address() as any).port;
 const config={...source,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[{origin,addresses:['127.0.0.1']}]}};
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),data=new DataRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime();
 const service=new DataIntegrationServiceImpl(repo,runtime,config);
 const otherShared=new SharedRepository({...config,workspaceId:otherScope}),otherOntology=new OntologyRepository({...config,workspaceId:otherScope}),otherRepo=new DataIntegrationRepository({...config,workspaceId:otherScope});
 const otherService=new DataIntegrationServiceImpl(otherRepo,runtime,{...config,workspaceId:otherScope});
 let snapshotSource:any,dataset:any,liveDataset:any;
 try{
  await shared.load();await ontology.load();await otherShared.load();await otherOntology.load();
  let state=(await shared.load()).state;
  const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  await command('credential-save',{id:'integration-key',name:'HTTP test credential',subjectIds:[config.operatorId],resourceIds:['data'],secret});
  const input:DataHttpSourceInput={name:'HTTP inventory',description:'test scope',status:'active',config:{url:origin+'/items',method:'GET',query:{},body:null,auth:{kind:'bearer',credentialRef:'integration-key'},recordsPath:'/data',keyPath:'/id',pagination:{kind:'page',parameter:'page',sizeParameter:'size',size:20,start:1}}};
  await t.test('file entry is independent of ontology recognition and retries reuse canonical data',async()=>{
   const requestId=randomUUID(),files=[{name:'independent.csv',base64:Buffer.from('编号,成本\nA,0\nB,10\n').toString('base64')}];
   const first=await service.importFiles({requestId,files}),again=await service.importFiles({requestId,files:files.map(file=>({base64:file.base64,name:file.name}))});
   assert.deepEqual(again,first);assert.equal(first.assetIds.length,1);
   const duplicate=await service.importFiles({requestId:randomUUID(),files});assert.deepEqual(duplicate.assetIds,first.assetIds);assert.equal(duplicate.reusedAssets,1);
   assert.equal((await admin`select count(*)::int as n from metaontoos_ontology.recognition_tasks where workspace_id=${scope}`)[0]!.n,0);
   assert.equal((await data.rows(first.assetIds[0]!,{})).pagination.total,2);
   assert.equal((await data.get(first.assetIds[0]!)).sources[0]!.entry,'data-import');
   await assert.rejects(service.importFiles({requestId,files:[{name:'other.csv',base64:Buffer.from('X\nZ\n').toString('base64')}]}),e=>(e as any).status===409);
   assert.equal((await ontology.load()).revision,0);
  });
  await t.test('source checking and dataset creation bind the current configuration and credential',async()=>{
   const requestId=randomUUID();snapshotSource=await service.createSource({...input,requestId});
   assert.equal((await service.createSource({...input,requestId})).id,snapshotSource.id);
   const inspection=await service.inspectSource(snapshotSource.id,{revision:snapshotSource.revision});
   assert.equal(inspection.sampleCount,20);assert.ok(inspection.fields.some(f=>f.path==='/amount'));
   assert.equal(JSON.stringify(inspection).includes(secret),false);
   dataset=await service.createDataset({requestId:randomUUID(),sourceId:snapshotSource.id,sourceRevision:snapshotSource.revision,name:'Inventory snapshot',description:'',mode:'copy',fields:[{name:'编号',path:'/id'},{name:'成本',path:'/amount'}],status:'active'});
   assert.equal(dataset.dataset.currentRunId,null);
   await assert.rejects(otherService.getDataset(dataset.dataset.id),e=>(e as any).status===404);
  });
  let good:DataIntegrationRun;
  await t.test('real pagination commits one immutable version and exact last page',async()=>{
   seen.length=0;const requestId=randomUUID();const first=await service.startRun(dataset.dataset.id,{requestId,revision:dataset.dataset.revision,kind:'sync'});
   assert.equal((await service.startRun(dataset.dataset.id,{requestId,revision:dataset.dataset.revision,kind:'sync'})).id,first.id);
   good=await finished(service,first.id);assert.equal(good.status,'succeeded');assert.equal(good.rowCount,55);assert.equal(good.pageCount,3);assert.equal(good.complete,true);
   assert.deepEqual(seen,[1,2,3]);
   const page=await service.rows(dataset.dataset.id,{pageSize:20,page:3});assert.equal(page.rows.length,15);assert.deepEqual(page.rows.at(-1),{row:55,values:['item-55','54']});
   const asset=await data.get(assetIdentity(dataset.dataset.id,'table','接口记录'));assert.equal(asset.integration?.currentRunId,good.id);assert.equal(asset.asset.rowCount,55);
   assert.deepEqual((await data.rows(asset.asset.id,{pageSize:20,page:3})).rows,page.rows);
   const fresh=new DataIntegrationRepository(config);try{assert.equal((await fresh.getDataset(dataset.dataset.id)).dataset.currentRunId,good.id);}finally{await fresh.close();}
  });
  await t.test('failed page preserves the previous version and explicit resume uses its checkpoint',async()=>{
   failurePage=2;seen.length=0;const run=await service.startRun(dataset.dataset.id,{requestId:randomUUID(),revision:dataset.dataset.revision,kind:'sync'});
   const failed=await finished(service,run.id);assert.equal(failed.status,'failed');assert.equal(failed.pageCount,1);assert.equal(failed.canResume,true);
   assert.equal((await service.getDataset(dataset.dataset.id)).dataset.currentRunId,good!.id);
   assert.equal(JSON.stringify(failed).includes('never-return-provider-body'),false);
   failurePage=-1;seen.length=0;await service.resumeRun(run.id,{revision:failed.revision});const resumed=await finished(service,run.id);
   assert.equal(resumed.status,'succeeded');assert.equal(resumed.attempt,2);assert.equal(resumed.rowCount,55);assert.deepEqual(seen,[2,3]);
   assert.equal((await service.rows(dataset.dataset.id,{runId:good!.id,pageSize:20,page:3})).rows.length,15);
  });
  await t.test('live reads require an explicit query and are not counted as copied facts',async()=>{
   const live=await service.createDataset({requestId:randomUUID(),sourceId:snapshotSource.id,sourceRevision:snapshotSource.revision,name:'On demand',description:'',mode:'live',fields:[{name:'编号',path:'/id'}],status:'active'});liveDataset=live;
   const before=seen.length;await assert.rejects(service.rows(live.dataset.id,{}),e=>(e as any).code==='DATA_RUN_REQUIRED');assert.equal(seen.length,before);
   const run=await service.startRun(live.dataset.id,{requestId:randomUUID(),revision:live.dataset.revision,kind:'query'});assert.equal((await finished(service,run.id)).status,'succeeded');
   assert.equal((await service.getDataset(live.dataset.id)).dataset.currentRunId,null);assert.equal((await service.rows(live.dataset.id,{})).pagination.total,55);
   assert.equal((await data.list({})).summary.storedRows,57);
  });
  await t.test('cancel stops new requests and never switches the successful version',async()=>{
   slow=true;const run=await service.startRun(dataset.dataset.id,{requestId:randomUUID(),revision:dataset.dataset.revision,kind:'sync'});
   await service.getRun(run.id);await service.cancelRun(run.id,{revision:run.revision});
   assert.equal((await finished(service,run.id)).status,'cancelled');slow=false;
   assert.notEqual((await service.getDataset(dataset.dataset.id)).dataset.currentRunId,run.id);
  });
  await t.test('an empty HTTP source can be checked and materialized with explicitly declared fields',async()=>{
   const empty=await service.createSource({...input,name:'Empty',config:{...input.config,url:origin+'/empty'},requestId:randomUUID()});
   const inspection=await service.inspectSource(empty.id,{revision:empty.revision});assert.equal(inspection.sampleCount,0);assert.deepEqual(inspection.fields,[]);
   const target=await service.createDataset({requestId:randomUUID(),sourceId:empty.id,sourceRevision:empty.revision,name:'Empty dataset',description:'',mode:'copy',fields:[{name:'编号',path:'/id'}],status:'active'});
   const run=await service.startRun(target.dataset.id,{requestId:randomUUID(),revision:target.dataset.revision,kind:'sync'});assert.equal((await finished(service,run.id)).status,'succeeded');
   const page=await service.rows(target.dataset.id,{});assert.equal(page.pagination.total,0);assert.equal(page.pagination.totalPages,1);assert.deepEqual(page.rows,[]);
  });
  await t.test('masked readers cannot inspect raw configuration or use metadata edits to bypass hidden values',async()=>{
   await command('role-save',{id:'masked',name:'Masked',grants:[{resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['成本']},{resourceId:'data',actions:['write'],effect:'allow',recordScope:'all',hiddenFields:[]}]});await command('role-publish',{id:'masked'});
   await command('member-save',{id:'reader',name:'Reader',kind:'human',email:'reader@example.test',roleIds:['masked'],delegateId:''});
   const actor={principalId:'reader',createdAt:new Date().toISOString()},readerRepo=repo.forActor(actor),readerService=new DataIntegrationServiceImpl(readerRepo,runtime,{...config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt});
   const readerData=data.forActor(actor),assetId=assetIdentity(dataset.dataset.id,'table','接口记录');
   assert.deepEqual((await readerService.rows(dataset.dataset.id,{pageSize:1})).rows[0]!.values,['item-1']);
   assert.deepEqual((await readerData.get(assetId)).columns.map(c=>c.name),['编号']);assert.equal((await readerData.get(assetId)).canEdit,false);
   await assert.rejects(readerService.sources(),e=>(e as any).status===403);await assert.rejects(readerService.getDataset(dataset.dataset.id),e=>(e as any).status===403);
   await assert.rejects(readerService.rows(liveDataset.dataset.id,{pageSize:1}),e=>(e as any).code==='DATA_CREDENTIAL_UNAVAILABLE');
   await assert.rejects(readerData.rows(assetIdentity(liveDataset.dataset.id,'table','接口记录'),{pageSize:1}),e=>(e as any).code==='DATA_CREDENTIAL_UNAVAILABLE');
   await assert.rejects(readerService.importFiles({requestId:randomUUID(),files:[{name:'bad.csv',base64:'AA=='}]}),e=>(e as any).status===403);
   const appRole=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});try{await appRole.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${otherScope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;assert.equal((await tx`select id from metaontoos_data.integration_datasets where workspace_id=${scope}`).length,0);assert.equal((await tx`select run_id from metaontoos_data.integration_run_rows where workspace_id=${scope}`).length,0);});}finally{await appRole.end();}
   await command('member-status',{id:'reader',status:'disabled'});await assert.rejects(readerService.rows(dataset.dataset.id,{}),e=>(e as any).status===403);
  });
  await t.test('executor interruption persists a resumable checkpoint without changing the usable version',async()=>{
   const interruptedRuntime=new DataIntegrationRuntime(),interruptedService=new DataIntegrationServiceImpl(repo,interruptedRuntime,config);
   slow=true;const run=await interruptedService.startRun(dataset.dataset.id,{requestId:randomUUID(),revision:dataset.dataset.revision,kind:'sync'});
   await interruptedRuntime.close();slow=false;
   const stopped=await service.getRun(run.id);assert.equal(stopped.status,'interrupted');assert.equal(stopped.canResume,true);
   await service.resumeRun(run.id,{revision:stopped.revision});assert.equal((await finished(service,run.id)).status,'succeeded');assert.equal((await service.getRun(run.id)).rowCount,55);
  });
  await t.test('a crash after the terminal page resumes by committing the checkpoint without rereading the source',async()=>{
   const store=new DataIntegrationRunStore(config,repo.connection),owner=randomUUID();
   const started=await store.createRun(dataset.dataset.id,{requestId:randomUUID(),revision:dataset.dataset.revision,kind:'sync'},owner);let held=await store.execution(started.id,owner);assert.ok(held);
   for(;;){const page=await readHttpPage(held!.snapshot.source.config as DataHttpConfig,{policy:config.dataNetwork,position:{index:held!.checkpoint.index,cursor:held!.checkpoint.cursor},signal:AbortSignal.timeout(12000),beforeSend:()=>store.authorizeSend(started.id,owner)});held=await store.appendPage(started.id,owner,page,projectHttpRecords(page.records,held!.snapshot.fields,held!.row_count+1),1);if(page.done)break;}
   await admin`update metaontoos_data.integration_runs set lease_until=now()-interval '1 second' where workspace_id=${scope} and id=${started.id}`;
   const interrupted=await service.getRun(started.id);assert.equal(interrupted.status,'interrupted');seen.length=0;
   await service.resumeRun(started.id,{revision:interrupted.revision});const committed=await finished(service,started.id);assert.equal(committed.status,'succeeded');assert.equal(committed.rowCount,55);assert.equal(committed.pageCount,3);assert.deepEqual(seen,[]);
  });
  await t.test('credential revocation between pages cannot commit fetched rows or replace the previous usable version',async()=>{
   const before=(await service.getDataset(dataset.dataset.id)).dataset.currentRunId;
   onPage=async page=>{if(page===2){onPage=undefined;await command('credential-rotate',{id:'integration-key',secret:secret+'-during-run'});}};
   const started=await service.startRun(dataset.dataset.id,{requestId:randomUUID(),revision:dataset.dataset.revision,kind:'sync'}),failed=await finished(service,started.id);
   assert.equal(failed.status,'failed');assert.equal(failed.pageCount,1);assert.equal(failed.rowCount,20);assert.equal((await service.getDataset(dataset.dataset.id)).dataset.currentRunId,before);
   assert.equal(failed.canResume,false);
   await command('credential-rotate',{id:'integration-key',secret});await service.inspectSource(snapshotSource.id,{revision:snapshotSource.revision});
   await assert.rejects(service.resumeRun(failed.id,{revision:failed.revision}),e=>(e as any).status===409);
  });
  await t.test('projected values are independently bounded even when the source response is small',async()=>{
   const source=await service.createSource({...input,name:'Projection budget',config:{...input.config,url:origin+'/amplify',keyPath:'',pagination:{kind:'none'}},requestId:randomUUID()});
   await service.inspectSource(source.id,{revision:source.revision});
   const target=await service.createDataset({requestId:randomUUID(),sourceId:source.id,sourceRevision:source.revision,name:'Projected budget',description:'',mode:'copy',fields:Array.from({length:50},(_,n)=>({name:'字段'+n,path:'/n'.repeat(n)})),status:'active'});
   const started=await service.startRun(target.dataset.id,{requestId:randomUUID(),revision:target.dataset.revision,kind:'sync'}),failed=await finished(service,started.id);
   assert.equal(failed.status,'failed');assert.equal(failed.error?.code,'DATA_RUN_LIMIT');assert.equal(failed.rowCount,0);assert.equal((await service.getDataset(target.dataset.id)).dataset.currentRunId,null);
  });
  await t.test('the final version transaction cannot pass an expired absolute execution deadline',async()=>{
   const before=(await service.getDataset(dataset.dataset.id)).dataset.currentRunId,store=new DataIntegrationRunStore(config,repo.connection),owner=randomUUID();
   const started=await store.createRun(dataset.dataset.id,{requestId:randomUUID(),revision:dataset.dataset.revision,kind:'sync'},owner);let held=await store.execution(started.id,owner);
   for(;;){const page=await readHttpPage(held!.snapshot.source.config as DataHttpConfig,{policy:config.dataNetwork,position:{index:held!.checkpoint.index,cursor:held!.checkpoint.cursor},signal:AbortSignal.timeout(12000),beforeSend:()=>store.authorizeSend(started.id,owner)});held=await store.appendPage(started.id,owner,page,projectHttpRecords(page.records,held!.snapshot.fields,held!.row_count+1),1);if(page.done)break;}
   await admin`update metaontoos_data.integration_runs set attempt_deadline=clock_timestamp()-interval '1 millisecond' where workspace_id=${scope} and id=${started.id}`;
   const priorRequests=seen.length;await assert.rejects(store.authorizeSend(started.id,owner),e=>(e as any).code==='DATA_RUN_LIMIT');assert.equal(seen.length,priorRequests);
   await assert.rejects(store.succeed(started.id,owner),e=>(e as any).code==='DATA_RUN_LIMIT');assert.equal((await service.getDataset(dataset.dataset.id)).dataset.currentRunId,before);
   await store.fail(started.id,owner,'failed',{code:'DATA_RUN_LIMIT',message:'Test deadline'},false,0);
  });
  await t.test('hard-crash recovery settles the old deadline instead of issuing a fresh execution budget',async()=>{
   const store=new DataIntegrationRunStore(config,repo.connection),owner=randomUUID(),run=await store.createRun(dataset.dataset.id,{requestId:randomUUID(),revision:dataset.dataset.revision,kind:'sync'},owner);
   await admin`update metaontoos_data.integration_runs set attempt_deadline=clock_timestamp()-interval '1 second',lease_until=clock_timestamp()-interval '1 second',elapsed_ms=0 where workspace_id=${scope} and id=${run.id}`;
   const recovered=await service.getRun(run.id);assert.equal(recovered.status,'interrupted');assert.equal(recovered.canResume,false);assert.equal(recovered.error?.code,'DATA_RUN_LIMIT');
   await assert.rejects(service.resumeRun(run.id,{revision:recovered.revision}),e=>(e as any).code==='DATA_RUN_NOT_RESUMABLE');
  });
  await t.test('business API preserves host authentication, identity and route boundaries',async()=>{
   const app=await createApp(config);try{const http=app.getHttpAdapter().getInstance(),headers={authorization:'Bearer '+config.apiToken};
    assert.equal((await http.inject({method:'GET',url:'/api/data/integration/sources'})).statusCode,401);
    assert.equal((await http.inject({method:'GET',url:'/api/data/integration/sources',headers:{...headers,'x-workspace-id':otherScope}})).statusCode,422);
    assert.equal((await http.inject({method:'GET',url:'/api/data/integration/datasets?workspaceId='+otherScope,headers})).statusCode,422);
    const result=await http.inject({method:'GET',url:'/api/data/integration/datasets/'+dataset.dataset.id,headers});assert.equal(result.statusCode,200);assert.equal(result.json().dataset.id,dataset.dataset.id);assert.equal(result.body.includes(secret),false);
    const row=await http.inject({method:'GET',url:'/api/data/integration/datasets/'+dataset.dataset.id+'/rows?page=3&pageSize=20',headers});assert.equal(row.statusCode,200);assert.equal(row.json().rows.length,15);
    const invalid=await http.inject({method:'POST',url:'/api/data/integration/imports',headers,payload:{requestId:randomUUID(),files:[],workspaceId:otherScope}});assert.equal(invalid.statusCode,422);
    assert.equal((await http.inject({method:'POST',url:'/api/data/integration/imports',headers,payload:{requestId:randomUUID()}})).statusCode,422);
    let entered!:()=>void,release!:()=>void,closed!:()=>void;const waiting=new Promise<void>(resolve=>{entered=resolve;}),released=new Promise<void>(resolve=>{release=resolve;}),connectionClosed=new Promise<void>(resolve=>{closed=resolve;});
    const previous=(await service.getDataset(dataset.dataset.id)).dataset.currentRunId;
    onPage=async()=>{onPage=undefined;entered();await released;};onResponseClose=closed;
    try{
     const started=await http.inject({method:'POST',url:'/api/data/integration/datasets/'+dataset.dataset.id+'/runs',headers,payload:{requestId:randomUUID(),revision:dataset.dataset.revision,kind:'sync'}});assert.equal(started.statusCode,200);await waiting;
     const assetId=assetIdentity(dataset.dataset.id,'table','接口记录'),asset=(await data.get(assetId)).asset;
     const stop=await http.inject({method:'PUT',url:'/api/data/assets/'+assetId,headers,payload:{revision:asset.revision,name:asset.name,description:asset.description,status:'disabled'}});assert.equal(stop.statusCode,200);
     await Promise.race([connectionClosed,new Promise<never>((_resolve,reject)=>setTimeout(()=>reject(new Error('Source request was not aborted by asset stop')),2000))]);
     assert.equal((await finished(service,started.json().id)).status,'cancelled');assert.equal((await service.getDataset(dataset.dataset.id)).dataset.currentRunId,previous);
    }finally{onPage=undefined;onResponseClose=undefined;release();const current=(await data.get(assetIdentity(dataset.dataset.id,'table','接口记录'))).asset;if(current.status==='disabled')await data.save(current.id,{revision:current.revision,name:current.name,description:current.description,status:'active'});dataset=await service.getDataset(dataset.dataset.id);}
   }finally{await app.close();}
  });
  await t.test('credentials rotation and source changes invalidate the prior check and run snapshot',async()=>{
   await command('credential-rotate',{id:'integration-key',secret:secret+'-rotated'});
   await assert.rejects(service.startRun(dataset.dataset.id,{requestId:randomUUID(),revision:dataset.dataset.revision,kind:'sync'}),e=>(e as any).code==='DATA_SOURCE_CHECK_REQUIRED');
   const changed=await service.saveSource(snapshotSource.id,{...input,revision:snapshotSource.revision,name:'Changed'});assert.equal(changed.check,null);
   await assert.rejects(service.saveSource(snapshotSource.id,{...input,revision:snapshotSource.revision}),e=>(e as any).status===409);
   await command('credential-revoke',{id:'integration-key'});const disabled=await service.saveSource(snapshotSource.id,{...input,revision:changed.revision,status:'disabled'});assert.equal(disabled.status,'disabled');
  });
 }finally{
  await runtime.close();await Promise.all([repo.close(),data.close(),shared.close(),ontology.close(),otherRepo.close(),otherShared.close(),otherOntology.close()]);
  try{await admin.begin(async tx=>{
   for(const table of ['metaontoos_data.file_import_files','metaontoos_data.file_imports','metaontoos_data.integration_run_rows','metaontoos_data.integration_runs','metaontoos_data.integration_datasets','metaontoos_data.http_sources','metaontoos_ontology.model_history','metaontoos_ontology.draft_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.secrets','metaontoos_shared.history'])await tx`delete from ${tx(table)} where workspace_id in (${scope},${otherScope})`;
   await tx`delete from metaontoos_ontology.workspaces where id in (${scope},${otherScope})`;await tx`delete from metaontoos_shared.workspaces where id in (${scope},${otherScope})`;
  });}finally{await admin.end();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
 }
});
