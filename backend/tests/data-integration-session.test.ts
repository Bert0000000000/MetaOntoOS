import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {setImmediate as nextTurn} from 'node:timers/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {IdentityService,type VerifiedIdentity} from '../src/identity/service.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataRepository} from '../src/data/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';
import {providerFixture} from './identity-provider-fixture.ts';
import type {DataDatasetInput,DataHttpSourceInput} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

function deferred<T>() {
  let resolve!:(value:T)=>void,reject!:(error:unknown)=>void;
  const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}

async function until<T>(description:string,read:()=>Promise<T|undefined>,timeout=10000):Promise<T> {
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline) {
    const value=await read();
    if(value!==undefined)return value;
    await nextTurn();
  }
  throw new Error('Timed out waiting for '+description);
}

// A clock deadline is meaningful only after PostgreSQL has confirmed that the
// business transaction is waiting on our lock. No arbitrary delay admits work.
async function sessionExpiry(expiresAt:string) {
  const deadline=Date.parse(expiresAt);
  assert.ok(Date.now()<deadline,'The resource lock must be reached before session expiry');
  await new Promise<void>(resolve=>{
    const signal=AbortSignal.timeout(Math.max(1,deadline-Date.now()+1));
    signal.addEventListener('abort',()=>resolve(),{once:true});
  });
  assert.ok(Date.now()>=deadline);
}

const dedicatedSession=process.env.NODE_ENV==='test'&&/^metaontoos_personal_ai_[a-f0-9]{10}$/.test(process.env.METAONTOOS_TEST_DATABASE_NAME??'');
test('data integration rechecks the persisted platform session at every durable boundary',{timeout:45000,skip:!dedicatedSession},async t=>{
  assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
  const base=await readConfig(),database=new URL(base.databaseUrl).pathname;
  assert.ok(process.env.NODE_ENV==='test'&&database==='/'+process.env.METAONTOOS_TEST_DATABASE_NAME&&/^\/metaontoos_personal_ai_[a-f0-9]{10}$/.test(database),'Dedicated acceptance database required');
  const saved=JSON.parse(await readFile(process.env.METAONTOOS_DATA_TEST_ADMIN_CONFIG??new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  assert.equal(new URL(saved.databaseUrl).pathname,database);
  const admin=postgres(saved.databaseUrl,{max:4,onnotice:()=>{}}),workspaceId='test-data-session-'+randomUUID();
  const provider=await providerFixture(),bootstrapToken=randomBytes(32).toString('base64url'),password='Data-Session-Fixture-729!';
  let sends=0,nextResponse:{entered:ReturnType<typeof deferred<void>>;release:ReturnType<typeof deferred<void>>}|undefined;
  const releases=new Set<()=>void>();
  const outbound=createServer(async(req,res)=>{
    for await(const _ of req){}
    sends++;
    const gate=nextResponse;nextResponse=undefined;
    if(gate){gate.entered.resolve();await gate.release.promise;}
    if(res.destroyed)return;
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({data:[{id:'A',amount:0},{id:'B',amount:10}]}));
  });
  await new Promise<void>(resolve=>outbound.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+(outbound.address() as {port:number}).port;
  const config={...base,workspaceId,vaultKey:randomBytes(32).toString('base64url'),dataNetwork:{allowedOrigins:[{origin,addresses:['127.0.0.1']}]},auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'data-session@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
  const shared=new SharedRepository(config),ontology=new OntologyRepository(config),identity=new IdentityService(config),repo=new DataIntegrationRepository(config),data=new DataRepository(config),runtime=new DataIntegrationRuntime();
  const serviceFor=(actor:VerifiedIdentity)=>new DataIntegrationServiceImpl(repo.forActor(actor),runtime,{...config,principalId:actor.principalId,sessionCreatedAt:actor.createdAt});
  const login=async()=>{
    const cookie=(await identity.login({email:config.auth.bootstrapEmail,password})).cookie.split(';')[0]!;
    return {cookie,actor:await identity.resolve(cookie)};
  };
  const holdResponse=()=>{
    assert.equal(nextResponse,undefined);
    const entered=deferred<void>(),release=deferred<void>();nextResponse={entered,release};
    const unblock=()=>{release.resolve();releases.delete(unblock);};releases.add(unblock);
    return {entered:entered.promise,release:unblock};
  };
  const holdLock=async(acquire:(tx:postgres.TransactionSql)=>Promise<unknown>)=>{
    const entered=deferred<number>(),release=deferred<void>();
    const unblock=()=>release.resolve();releases.add(unblock);
    const done=admin.begin(async tx=>{
      const [row]=await tx`select pg_backend_pid() as pid`;
      await acquire(tx);entered.resolve(row!.pid);await release.promise;
    });
    void done.catch(entered.reject);
    const pid=await entered.promise;
    return {pid,release:async()=>{unblock();await done;releases.delete(unblock);}};
  };
  const blockedBy=async(pid:number,queryPart:string)=>until('the business transaction to wait on the controlled resource lock',async()=>{
    const [row]=await admin`select a.pid from pg_stat_activity a where a.datname=current_database() and ${pid}::int=any(pg_blocking_pids(a.pid)) and a.query like ${'%'+queryPart+'%'}`;
    return row?.pid as number|undefined;
  });
  const counts=async()=>{
    const result:Record<string,number>={};
    for(const table of ['metaontoos_data.http_sources','metaontoos_data.integration_datasets','metaontoos_data.integration_runs','metaontoos_data.integration_run_rows','metaontoos_data.file_imports','metaontoos_data.file_import_files','metaontoos_ontology.recognition_data_sets','metaontoos_ontology.recognition_data_rows']) {
      const [row]=await admin`select count(*)::int as n from ${admin(table)} where workspace_id=${workspaceId}`;
      result[table]=row!.n;
    }
    return result;
  };
  const rejectedWithoutEffects=async(operation:()=>Promise<unknown>)=>{
    const before=await counts(),sent=sends,verified=provider.userRequests;
    let failure:{status?:number;code?:string}|undefined;
    try{await operation();}catch(error){failure=error as typeof failure;}
    const after=await counts();
    assert.deepEqual({status:failure?.status??200,code:failure?.code??null,rows:after,outboundRequests:sends-sent,identityRequests:provider.userRequests-verified},{status:401,code:'UNAUTHORIZED',rows:before,outboundRequests:0,identityRequests:0});
  };
  const terminal=async(id:string)=>until('a durable terminal integration run',async()=>{
    const [row]=await admin`select status,complete,error,row_count,page_count from metaontoos_data.integration_runs where workspace_id=${workspaceId} and id=${id}`;
    return row&&!['pending','running'].includes(row.status)?row:undefined;
  });
  const input:DataHttpSourceInput={name:'Session fixture',description:'',status:'active',config:{url:origin+'/items',method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'/data',keyPath:'/id',pagination:{kind:'none'}}};
  try {
    await shared.prepare();await ontology.load();
    const initialized=await identity.initialize({email:config.auth.bootstrapEmail,password,bootstrapToken});
    const cookie=initialized.cookie.split(';')[0]!,actor=await identity.resolve(cookie),service=serviceFor(actor);
    const source=await service.createSource({...input,requestId:randomUUID()});
    await service.inspectSource(source.id,{revision:source.revision});
    const datasetInput:DataDatasetInput={name:'Session dataset',description:'',sourceId:source.id,sourceRevision:source.revision,mode:'copy',fields:[{name:'编号',path:'/id'},{name:'金额',path:'/amount'}],status:'active'};
    const dataset=(await service.createDataset({...datasetInput,requestId:randomUUID()})).dataset;
    const good=await service.startRun(dataset.id,{requestId:randomUUID(),revision:dataset.revision,kind:'sync'});
    assert.equal((await terminal(good.id)).status,'succeeded');
    const imported=await service.importFiles({requestId:randomUUID(),files:[{name:'valid.csv',base64:Buffer.from('编号,金额\nA,0\nB,10\n').toString('base64')}]});
    assert.equal((await data.forActor(actor).rows(imported.assetIds[0]!,{})).pagination.total,2);
    assert.deepEqual((await service.rows(dataset.id,{})).rows.map(row=>row.values),[['A','0'],['B','10']]);
    assert.ok(actor.sessionId,'The fixture must use an actual persisted platform session');
    await identity.logout(cookie);
    await assert.rejects(identity.assertCurrentSession(cookie,actor),(error:any)=>error.status===401);

    await t.test('a resolved then logged-out identity cannot create a source',async()=>{
      await rejectedWithoutEffects(()=>repo.forActor(actor).createSource({...input,requestId:randomUUID()}));
    });
    await t.test('a resolved then logged-out identity cannot create a dataset',async()=>{
      await rejectedWithoutEffects(()=>repo.forActor(actor).createDataset({...datasetInput,requestId:randomUUID()}));
    });
    await t.test('a resolved then logged-out identity cannot persist file imports or canonical rows',async()=>{
      await rejectedWithoutEffects(()=>repo.forActor(actor).importFiles({requestId:randomUUID(),files:[{name:'revoked.csv',base64:Buffer.from('编号,金额\nC,20\n').toString('base64')}]}));
    });
    await t.test('source inspection cannot send HTTP using a logged-out identity',async()=>{
      await rejectedWithoutEffects(()=>service.inspectSource(source.id,{revision:source.revision}));
    });
    await t.test('the run store retains the bound identity and cannot start after logout',async()=>{
      await rejectedWithoutEffects(async()=>{
        const run=await service.startRun(dataset.id,{requestId:randomUUID(),revision:dataset.revision,kind:'sync'});
        await terminal(run.id);return run;
      });
    });
    await t.test('the asset repository cannot read data using a logged-out identity',async()=>{
      await rejectedWithoutEffects(()=>data.forActor(actor).rows(imported.assetIds[0]!,{}));
    });

    await t.test('expiry while the final file import waits on its resource lock rolls back all imported facts',async()=>{
      const session=await login(),expiresAt=new Date(Date.now()+3000).toISOString();
      // resolve() deliberately keeps sessionId out of HTTP projections and spreads.
      const expected:VerifiedIdentity={...session.actor,sessionId:session.actor.sessionId,dshAdmin:session.actor.dshAdmin,expiresAt},bound=repo.forActor(expected);
      const lock=await holdLock(tx=>tx`select pg_advisory_xact_lock(hashtextextended(${workspaceId+':file-import'},0))`);
      const before=await counts(),sent=sends;
      const pending=bound.importFiles({requestId:randomUUID(),files:[{name:'expired.csv',base64:Buffer.from('编号,金额\nD,30\n').toString('base64')}]});
      const settled=pending.then(()=>({status:200,code:null}),error=>({status:error.status,code:error.code}));
      try {
        await blockedBy(lock.pid,'pg_advisory_xact_lock');
        await sessionExpiry(expiresAt);await lock.release();
        const result=await settled;
        assert.deepEqual({result,rows:await counts(),outboundRequests:sends-sent},{result:{status:401,code:'UNAUTHORIZED'},rows:before,outboundRequests:0});
      } finally {await lock.release();await settled;}
    });

    await t.test('expiry while succeed waits for the dataset lock cannot replace the last usable version',async()=>{
      const session=await login(),expiresAt=new Date(Date.now()+3000).toISOString(),short=serviceFor({...session.actor,sessionId:session.actor.sessionId,dshAdmin:session.actor.dshAdmin,expiresAt}),gate=holdResponse();
      const [before]=await admin`select current_run_id,current_count,current_columns from metaontoos_data.integration_datasets where workspace_id=${workspaceId} and id=${dataset.id}`;
      const started=await short.startRun(dataset.id,{requestId:randomUUID(),revision:dataset.revision,kind:'sync'});
      await gate.entered;
      const lock=await holdLock(tx=>tx`select id from metaontoos_data.integration_datasets where workspace_id=${workspaceId} and id=${dataset.id} for update`);
      try {
        gate.release();
        await blockedBy(lock.pid,'for update of d');
        const [checkpoint]=await admin`select page_count,row_count from metaontoos_data.integration_runs where workspace_id=${workspaceId} and id=${started.id}`;
        assert.deepEqual(checkpoint,{page_count:1,row_count:2},'Real HTTP rows must be checkpointed before the blocked final commit');
        const sent=sends;await sessionExpiry(expiresAt);await lock.release();
        const result=await terminal(started.id);
        const [after]=await admin`select current_run_id,current_count,current_columns from metaontoos_data.integration_datasets where workspace_id=${workspaceId} and id=${dataset.id}`;
        assert.deepEqual({status:result.status,complete:result.complete,errorCode:result.error?.code??null,current:after,outboundRequests:sends-sent},{status:'failed',complete:false,errorCode:'UNAUTHORIZED',current:before,outboundRequests:0});
      } finally {gate.release();await lock.release();}
    });
  } finally {
    nextResponse=undefined;for(const release of releases)release();
    provider.flags({holdUser:false});
    try {await runtime.close();await Promise.all([identity.close(),repo.close(),data.close(),ontology.close(),shared.close(),provider.close()]);}
    finally {
      outbound.closeAllConnections();await new Promise<void>(resolve=>outbound.close(()=>resolve()));
      try {await admin.begin(async tx=>{
        for(const table of ['metaontoos_data.file_import_files','metaontoos_data.file_imports','metaontoos_data.integration_run_rows','metaontoos_data.integration_runs','metaontoos_data.integration_datasets','metaontoos_data.http_sources','metaontoos_data.asset_settings','metaontoos_ontology.recognition_data_rows','metaontoos_ontology.recognition_data_aliases','metaontoos_ontology.recognition_data_sets','metaontoos_ontology.model_history','metaontoos_ontology.draft_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_shared.secrets','metaontoos_shared.history'])await tx`delete from ${tx(table)} where workspace_id=${workspaceId}`;
        await tx`delete from metaontoos_ontology.workspaces where id=${workspaceId}`;
        await tx`delete from metaontoos_shared.workspaces where id=${workspaceId}`;
      });
        const [left]=await admin`select (select count(*) from metaontoos_shared.workspaces where id=${workspaceId})+(select count(*) from metaontoos_ontology.workspaces where id=${workspaceId})+(select count(*) from metaontoos_identity.sessions where workspace_id=${workspaceId})+(select count(*) from metaontoos_identity.accounts where workspace_id=${workspaceId}) as n`;
        assert.equal(Number(left!.n),0,'Fixture cleanup must remove only its own workspace and identity state');
      } finally {await admin.end();}
    }
  }
});
