import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {sql} from 'drizzle-orm';
import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {stateFixture} from './object-state-fixture.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {persistParsedData} from '../src/data/file-store.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {assertSharedAccess} from '../src/shared/domain.ts';
import type {SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';

test('formal platform state: projected defaults, atomic internal CAS, persistence, schema and RLS',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-state-'+randomUUID()},repo=new OntologyRepository(config);
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 const query={objectId:'orders',mode:'published',aggregates:[{op:'sum',propertyId:'amount'}]};
 let saved=await repo.load();
 const publish=async(version:string)=>{const check=await repo.check({kind:'object',objectId:'orders'});saved=await repo.command({type:'publish-object',objectId:'orders',version,scope:'test',changeNote:'test',reviewToken:check.reviewToken,acknowledgeBreaking:true},saved.revision);};
 try{
  const file=(await parseRecognitionFiles([{name:'state-orders.csv',base64:Buffer.from('id,amount,payment\n001,120000,未付款\n002,80000,未付款\n003,150000,已付款\n004,100000,未付款\n005,100001,未付款').toString('base64')}],{persistRows:true})).files[0];
  const dataset=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,file));
  const model=stateFixture().model;
  (model.sources as any[])[0].entities=[{id:'CSV',fields:['id','amount','payment'],records:[],assetRef:{provider:'local-file',taskId:'manual',fileId:file.id,dataSetId:dataset,sha256:file.sha256,sheet:'CSV'}}];
  model.working.bindings[0].sourceEntity='CSV';
  saved=await repo.saveModel(model,saved.revision);await publish('1.0');
  const sourceRows=()=>admin`select original_row,values from metaontoos_ontology.recognition_data_rows where workspace_id=${config.workspaceId} and dataset_id=${dataset} order by original_row`;
  const originalRows=JSON.stringify(await sourceRows());
  await t.test('read projects explicit default with five stable identities and zero state writes',async()=>{
   const result=await repo.queryObject(query);
   assert.deepEqual(result.rows.map(r=>r.values.review),Array(5).fill('未复核'));
   assert.equal(result.sums.amount,'550001');
   assert.deepEqual(result.rows.map(r=>(r as any).state.revision),[0,0,0,0,0]);
   assert.equal(new Set(result.rows.map(r=>(r as any).state.businessIdentityKey)).size,5);
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.object_state where workspace_id=${config.workspaceId}`)[0].n,0);
  });
  // Dynamic loading follows the behavior assertion so the first RED is the missing composition.
  const {openObjectStateSession}=await import('../src/data/object-state.ts');
  await t.test('default state session is read-only even after a successful full scan',async()=>{
   await repo.withBoundObjectReader({objectId:'orders',mode:'published'},async(reader,tx,snapshot)=>{
    const session=(await openObjectStateSession(tx,{scope:config,snapshot},reader))!;let row:any;
    await session.reader.scan({maxRows:50000},async batch=>{row=batch[0];});
    const lockKey=JSON.stringify(['object-state-writer-v1',config.workspaceId,'orders']);
    assert.equal((await tx.execute(sql`select 1 from pg_locks where pid=pg_backend_pid() and locktype='advisory' and classid::bigint=((hashtextextended(${lockKey},0)>>32)&4294967295) and objid::bigint=(hashtextextended(${lockKey},0)&4294967295)`) as unknown as any[]).length,0);
    await assert.rejects(session.compareAndSet({executionId:randomUUID(),assertWrite:async()=>{}},[{businessIdentityKey:row.state.businessIdentityKey,expectedRevision:0,values:{review:'forbidden'}}]),(e:any)=>e.code==='STATE_WRITE_ADMISSION_REQUIRED');
   });
  });
  await t.test('writer admission refuses retained snapshot isolation before state SELECT',async()=>{
   const {drizzle}=await import('drizzle-orm/postgres-js'),{openBoundObjectReader}=await import('../src/ontology/bound-data.ts');
   const connection=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
   try{await drizzle(connection).transaction(async tx=>{
    await tx.execute(sql`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`);
    const reader=await openBoundObjectReader(tx as any,{scope:config,snapshot:saved,assertActive:()=>{},assertDataRead:async()=>{}},{objectId:'orders',mode:'published'});
    await assert.rejects(openObjectStateSession(tx as any,{scope:config,snapshot:saved},reader,{mode:'write',assertWrite:async()=>{}}),(e:any)=>e.code==='STATE_WRITE_ISOLATION_REQUIRED');
   },{isolationLevel:'repeatable read'});}finally{await connection.end();}
  });
  const useState=async<T>(run:(session:any,tx:any)=>Promise<T>)=>repo.withBoundObjectReader({objectId:'orders',mode:'published'},async(reader,tx,snapshot)=>{
   const session=await openObjectStateSession(tx,{scope:config,snapshot},reader,{mode:'write',assertWrite:async()=>{}});assert.ok(session);return run(session!,tx);
  });
  let identities:string[]=[];
  const filters=[{propertyId:'amount',op:'gt',value:'100000'},{propertyId:'payment',op:'eq',value:'未付款'}];
  const execution=()=>({executionId:randomUUID(),assertWrite:async()=>{}});
  const before=JSON.stringify(saved.model.releases[0].snapshot.sources);
  await t.test('writer rejects before full scan and updates only 001/005 using expected revision',async()=>{
   await useState(async session=>{
    await assert.rejects(session.compareAndSet(execution(),[]),(e:any)=>e.code==='STATE_SCAN_REQUIRED');
    await session.reader.scan({maxRows:50000},async(rows:any[])=>{identities.push(...rows.filter(r=>['001','005'].includes(r.values.id)).map(r=>r.state.businessIdentityKey));});
    const applied=await session.compareAndSet(execution(),identities.map(key=>({businessIdentityKey:key,expectedRevision:0,values:{review:'待复核'}})));
    assert.deepEqual(applied.map((r:any)=>r.revision),[1,1]);
   });
   const selected=await repo.queryObject({...query,filters:[...filters,{propertyId:'review',op:'eq',value:'待复核'}],pageSize:1});
   assert.equal(selected.matchingCount,2);assert.equal(selected.sums.amount,'220001');assert.equal(selected.rows.length,1);
   assert.deepEqual((await repo.queryObject(query)).rows.map(r=>r.values.review),['待复核','未复核','未复核','未复核','待复核']);
   assert.equal(JSON.stringify((await repo.load()).model.releases[0].snapshot.sources),before);
   assert.equal(JSON.stringify(await sourceRows()),originalRows);
   const states=await admin`select platform_values,updated_by,execution_id,object_version from metaontoos_data.object_state where workspace_id=${config.workspaceId}`;
   assert.equal(states.length,2);for(const row of states){assert.deepEqual(row.platform_values,{review:'待复核'});assert.equal(row.updated_by,config.principalId??config.operatorId);assert.ok(row.execution_id);assert.equal(row.object_version,'1.0');}
  });
  await t.test('stale batch rolls back all targets even when caller catches error',async()=>{
   await useState(async session=>{
    await session.reader.scan({maxRows:50000},async()=>{});
    await assert.rejects(session.compareAndSet(execution(),[
     {businessIdentityKey:identities[0],expectedRevision:1,values:{review:'should rollback'}},
     {businessIdentityKey:identities[1],expectedRevision:0,values:{review:'stale'}},
    ]),(e:any)=>e.code==='STATE_REVISION_CONFLICT');
   });
   assert.deepEqual((await repo.queryObject(query)).rows.filter(r=>(r as any).state.revision).map(r=>r.values.review),['待复核','待复核']);
  });
  await t.test('ownership, types, unknown identity and revoked write gate fail closed',async()=>{
   await useState(async session=>{
    await session.reader.scan({maxRows:50000},async()=>{});
    for(const values of [{amount:'1'},{review:false},{unknown:'x'}])await assert.rejects(session.compareAndSet(execution(),[{businessIdentityKey:identities[0],expectedRevision:1,values}]));
    await assert.rejects(session.compareAndSet(execution(),[{businessIdentityKey:'["foreign"]',expectedRevision:0,values:{review:'x'}}]));
    await assert.rejects(session.compareAndSet({executionId:randomUUID(),assertWrite:async()=>{throw Error('revoked');}},[{businessIdentityKey:identities[0],expectedRevision:1,values:{review:'x'}}]),/revoked/);
    let checks=0;
    await assert.rejects(session.compareAndSet({executionId:randomUUID(),assertWrite:async()=>{if(++checks===2)throw Error('expired before success');}},[{businessIdentityKey:identities[0],expectedRevision:1,values:{review:'must roll back'}}]),/expired before success/);
   });
   assert.equal((await repo.queryObject(query)).rows[0].values.review,'待复核');
   let escaped:any;await useState(async session=>{escaped=session;await session.reader.scan({maxRows:50000},async()=>{});});
   await assert.rejects(escaped.compareAndSet(execution(),[{businessIdentityKey:identities[0],expectedRevision:1,values:{review:'escaped'}}]),(e:any)=>e.code==='BOUND_READER_CLOSED');
  });
  await t.test('SQL CAS refuses insert collision and changed persisted revision, with no transaction escape',async()=>{
   for(const zero of [true,false]){
    const rollback=Error('rollback only this test transaction');
    await assert.rejects(useState(async(session,tx)=>{
     let all:any[]=[];await session.reader.scan({maxRows:50000},async(rows:any[])=>{all.push(...rows);});
     const row=all[zero?1:0],key=row.state.businessIdentityKey;
     if(zero)await tx.execute(sql`insert into metaontoos_data.object_state(workspace_id,object_id,identity_schema_fingerprint,business_identity_key,platform_schema_fingerprint,platform_values,revision,updated_by,execution_id,object_version) values(${config.workspaceId},'orders',${row.state.identitySchemaFingerprint},${key},${row.state.platformSchemaFingerprint},'{"review":"collision"}',1,${config.operatorId},${randomUUID()}::uuid,'1.0')`);
     else await tx.execute(sql`update metaontoos_data.object_state set revision=revision+1 where workspace_id=${config.workspaceId} and business_identity_key=${key}`);
     await assert.rejects(session.compareAndSet(execution(),[{businessIdentityKey:key,expectedRevision:zero?0:1,values:{review:'conflict'}}]),(e:any)=>e.code==='STATE_REVISION_CONFLICT');
     throw rollback;
    }),e=>e===rollback);
   }
   assert.deepEqual((await repo.queryObject(query)).rows.map(r=>r.state!.revision),[1,0,0,0,1]);
  });
  await t.test('reconstruction and ordinary model projection rebuild preserve state',async()=>{
   const reopened=new OntologyRepository(config);try{assert.equal((await reopened.queryObject(query)).rows[0].values.review,'待复核');}finally{await reopened.close();}
   const next=structuredClone(saved.model);next.working.objects[0].description='unrelated draft save';saved=await repo.saveModel(next,saved.revision);
   assert.equal((await repo.queryObject(query)).rows[0].values.review,'待复核');
   const deletion=structuredClone(saved.model);deletion.working.bindings=[];deletion.working.identityRules=[];saved=await repo.saveModel(deletion,saved.revision);
   deletion.working.objects=[];saved=await repo.saveModel(deletion,saved.revision);
   assert.equal((await repo.queryObject(query)).rows[0].values.review,'待复核');
   saved=await repo.saveModel({...saved.model,working:next.working},saved.revision);
  });
  await t.test('RLS hides foreign workspace state and denies cross-workspace writes; restricted grants',async()=>{
   await repo.withRecognitionTransaction(async tx=>{
    assert.equal((await tx.execute(sql`select * from metaontoos_data.object_state where workspace_id=${'foreign-'+randomUUID()}`) as any[]).length,0);
    await tx.execute(sql`select set_config('metaontoos.workspace_id',${'foreign-'+randomUUID()},true)`);
    assert.equal((await tx.execute(sql`select * from metaontoos_data.object_state where workspace_id=${config.workspaceId}`) as any[]).length,0);
    await assert.rejects(tx.transaction(async nested=>nested.execute(sql`insert into metaontoos_data.object_state(workspace_id,object_id,identity_schema_fingerprint,business_identity_key,platform_schema_fingerprint,platform_values,revision,updated_by,execution_id,object_version) values(${config.workspaceId},'orders',${'a'.repeat(64)},'[]',${'a'.repeat(64)},'{"review":"forged"}',1,'forged',${randomUUID()}::uuid,'1.0')`)),(e:any)=>(e.cause?.code??e.code)==='42501');
   });
   const [flags]=await admin`select relrowsecurity,relforcerowsecurity from pg_class where oid='metaontoos_data.object_state'::regclass`;
   assert.ok(flags.relrowsecurity&&flags.relforcerowsecurity);
   const [grants]=await admin`select has_table_privilege('metaontoos_ontology_app','metaontoos_data.object_state','DELETE') as deletion,has_table_privilege('metaontoos_ontology_app','metaontoos_data.object_state','UPDATE') as updating`;
   assert.equal(grants.deletion,false);assert.equal(grants.updating,true);
  });
  await t.test('current actor read checks reject hidden fields, own scope and denied data before state composition',async()=>{
   const shared=new SharedRepository(config),guarded=new OntologyRepository(config,async(tx,action,scope)=>{
    const [row]=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${scope.workspaceId} for share`) as unknown as {state:SharedState}[];
    assertSharedAccess(row.state,scope.principalId??scope.operatorId,'ontology',action);
   });
   try{
    let state=(await shared.load()).state;
    const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
    for(const [recordScope,hiddenFields,effect] of [['all',['review'],'allow'],['own',[],'allow'],['all',[],'deny'],['all',[],'allow']] as const){
     await command('role-save',{id:'state-reader',name:'state-reader',grants:[{resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]},{resourceId:'data',actions:['read'],recordScope,hiddenFields,effect}]});
     await command('role-publish',{id:'state-reader'});await command('member-save',{id:'state-reader',name:'state-reader',kind:'human',email:'state@example.test',roleIds:['state-reader'],delegateId:''});
     const actor=guarded.forActor({principalId:'state-reader',createdAt:new Date().toISOString()});
     if(recordScope==='all'&&effect==='allow'){
      const result=await actor.queryObject(query);
      assert.equal(result.rows[0].values.amount,120000);
      assert.equal(result.sums.amount,'550001');
      if(!hiddenFields.length)assert.equal(result.rows[0].values.review,'待复核');
      else{
       // A released reader may still query the data plane, but the hidden property must not leak
       // through projected values, raw values, field metadata or the authorization mask signal.
       assert.deepEqual(hiddenFields,['review']);
       assert.equal(result.rows[0].values.review,undefined);
       assert.equal(result.rows[0].rawValues.review,undefined);
       assert.ok(!result.fields.some((field:any)=>field.id==='review'));
       assert.deepEqual((result as any).hiddenFields,['review']);
      }
     }
     else await assert.rejects(actor.queryObject(query),(e:any)=>e.status===403);
    }
   }finally{await guarded.close();await shared.close();}
  });
  await t.test('patch null clearing and new release cannot guess defaults; old version remains frozen',async()=>{
   const compatible=structuredClone(saved.model);compatible.working.identityRules[0].runtime={version:1,kind:'exact-tuple'};
   compatible.working.objects[0].properties[3].defaultRule={value:'未复核',kind:'literal'};
   saved=await repo.saveModel(compatible,saved.revision);await publish('1.0.1');
   assert.equal((await repo.queryObject(query)).rows[0].values.review,'待复核');
   const object=structuredClone(saved.model.working.objects[0]);object.properties[3].defaultRule=null;
   saved=await repo.command({type:'save-definition',collection:'objects',definition:object},saved.revision);await publish('1.1');
   const result=await repo.queryObject(query);
   assert.equal(result.rows[1].values.review,null);assert.equal(result.rows[0].values.review,'待复核');
   assert.equal((await repo.queryObject({...query,version:'1.0'})).rows[1].values.review,'未复核');
   const rule={...saved.model.working.identityRules[0],runtime:null};
   saved=await repo.command({type:'save-definition',collection:'identityRules',definition:rule as any},saved.revision);await publish('1.2');
   await assert.rejects(repo.queryObject(query),(e:any)=>e.code==='STATE_IDENTITY_UNAVAILABLE');
   assert.equal((await repo.queryObject({...query,version:'1.0'})).rows[0].values.review,'待复核');
  });
  await t.test('identity or platform schema changes never silently rebind existing state',async()=>{
   const next=structuredClone(saved.model);next.working.identityRules[0].runtime={kind:'exact-tuple',version:1};next.working.identityRules[0].keys=['payment'];
   saved=await repo.saveModel(next,saved.revision);await publish('1.3');
   await assert.rejects(repo.queryObject(query),(e:any)=>e.code==='STATE_IDENTITY_SCHEMA_CHANGED');
   next.working.identityRules[0].keys=['id'];next.working.objects[0].properties[3].type='boolean';
   saved=await repo.saveModel({...saved.model,working:next.working},saved.revision);await publish('1.4');
   await assert.rejects(repo.queryObject(query),(e:any)=>e.code==='STATE_PROPERTY_SCHEMA_CHANGED');
   assert.equal((await repo.queryObject({...query,version:'1.0'})).rows[0].values.review,'待复核');
  });
 }finally{
  await repo.close();
  await admin.begin(async tx=>{
   if((await tx`select to_regclass('metaontoos_data.object_state') as name`)[0].name)await tx`delete from metaontoos_data.object_state where workspace_id=${config.workspaceId}`;
   for(const table of ['objects','model_history','draft_history','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[config.workspaceId]);
   await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;
   for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[config.workspaceId]);
   await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;
  });await admin.end();
 }
});

test('identity safety validates complete canonical population before any write, even outside filters',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-state-identities-'+randomUUID()},repo=new OntologyRepository(config);
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 let saved=await repo.load(),version=0;
 const install=async(model:any)=>{
  saved=await repo.saveModel({...saved.model,...model,releases:saved.model.releases},saved.revision);
  const check=await repo.check({kind:'object',objectId:'orders'});
  saved=await repo.command({type:'publish-object',objectId:'orders',version:`2.${version++}`,scope:'test',changeNote:'test',reviewToken:check.reviewToken,acknowledgeBreaking:true},saved.revision);
 };
 const query={objectId:'orders',mode:'published',filters:[{propertyId:'amount',op:'gt',value:'100000'}]};
 try{
  await t.test('leading zero textual identities remain distinct; descriptive identifier is ignored',async()=>{
   const model=stateFixture().model;(model.sources as any[])[0].entities[0].records.push({id:'1',amount:1,payment:'未付款'});
   await install(model);
   const result=await repo.queryObject({...query,filters:[]});
   assert.equal(new Set(result.rows.map(r=>r.state!.businessIdentityKey)).size,6);
   assert.notEqual(result.rows[0].state!.businessIdentityKey,result.rows[5].state!.businessIdentityKey);
  });
  await t.test('duplicate in nonmatching rows names the frozen release and refuses query and CAS',async()=>{
   const model=stateFixture().model;(model.sources as any[])[0].entities[0].records.push({id:'002',amount:2,payment:'已付款'});await install(model);
   const actionable=(e:any)=>e.code==='STATE_IDENTITY_DUPLICATE'
    &&/正式对象版本 orders@2\.1/.test(e.message)
    &&/身份规则 identity/.test(e.message)
    &&/键 id/.test(e.message)
    &&/其他已发布版本/.test(e.message);
   await assert.rejects(repo.queryObject(query),actionable);
   const {openObjectStateSession}=await import('../src/data/object-state.ts');
   await repo.withBoundObjectReader({objectId:'orders',mode:'published'},async(reader,tx,snapshot)=>{
    const session=(await openObjectStateSession(tx,{scope:config,snapshot},reader,{mode:'write',assertWrite:async()=>{}}))!;
    await assert.rejects(session.reader.scan({maxRows:50000},async()=>{}),actionable);
    await assert.rejects(session.compareAndSet({executionId:randomUUID(),assertWrite:async()=>{}},[]),(e:any)=>e.code==='STATE_SCAN_REQUIRED');
   });
  });
  await t.test('missing identity anywhere refuses execution; example never acts as a default',async()=>{
   const model=stateFixture().model;(model.sources as any[])[0].entities[0].records[1].id='';await install(model);
   await assert.rejects(repo.queryObject(query),(e:any)=>e.code==='STATE_IDENTITY_MISSING');
   const valid=stateFixture().model;valid.working.objects[0].properties[3].defaultRule=null;valid.working.objects[0].properties[3].example='未复核';await install(valid);
   assert.equal((await repo.queryObject(query)).rows[0].values.review,null);
   assert.equal((await admin`select count(*)::int as n from metaontoos_data.object_state where workspace_id=${config.workspaceId}`)[0].n,0);
  });
  await t.test('platform decimal defaults participate in exact predicate and full aggregate before paging',async()=>{
   const model=stateFixture().model;Object.assign(model.working.objects[0].properties[3],{type:'number',defaultRule:{kind:'literal',value:'0.1'}});await install(model);
   const result=await repo.queryObject({...query,filters:[{propertyId:'review',op:'gt',value:'0.09'}],aggregates:[{propertyId:'review',op:'sum'}],pageSize:1});
   assert.equal(result.sums.review,'0.5');assert.equal(result.matchingCount,5);assert.equal(result.rows.length,1);assert.equal(result.rows[0].rawValues.review,'0.1');
  });
  await t.test('UTF8 index bounds reject long incompressible or multibyte identities before writes',async()=>{
   for(const identity of [randomBytes(900).toString('base64url'),'汉'.repeat(400)]){
    const model=stateFixture().model;(model.sources as any[])[0].entities[0].records[0].id=identity;await install(model);
    await assert.rejects(repo.queryObject(query),(e:any)=>e.code==='STATE_IDENTITY_INVALID');
   }
   const model=stateFixture().model;(model.sources as any[])[0].entities[0].records[0].id=randomBytes(675).toString('base64url');await install(model);
   const {openObjectStateSession}=await import('../src/data/object-state.ts');
   await repo.withBoundObjectReader({objectId:'orders',mode:'published'},async(reader,tx,snapshot)=>{
    const session=(await openObjectStateSession(tx,{scope:config,snapshot},reader,{mode:'write',assertWrite:async()=>{}}))!;let key='';
    await session.reader.scan({maxRows:50000},async rows=>{key=(rows[0] as any).state.businessIdentityKey;});
    const applied=await session.compareAndSet({executionId:randomUUID(),assertWrite:async()=>{}},[{businessIdentityKey:key,expectedRevision:0,values:{review:'long identity success'}}]);
    assert.equal(applied[0].revision,1);
   });
   assert.equal((await repo.queryObject(query)).rows[0].values.review,'long identity success');
  });
 }finally{
  await repo.close();await admin.begin(async tx=>{
   await tx`delete from metaontoos_data.object_state where workspace_id=${config.workspaceId}`;
   for(const table of ['objects','model_history','draft_history','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[config.workspaceId]);
   await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;
  });await admin.end();
 }
});
