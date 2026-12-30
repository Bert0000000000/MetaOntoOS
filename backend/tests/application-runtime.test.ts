import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {providerFixture} from './identity-provider-fixture.ts';
import {stateFixture} from './object-state-fixture.ts';
import {publishableModelReader} from './application-model-reader-fixture.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {persistParsedData} from '../src/data/file-store.ts';

// Real PostgreSQL regression for application runtime sessions and event rules.
// Every run uses a fresh workspace/account fixture and removes only its own rows.
test('application runtime sessions and event rules persist against real PostgreSQL',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const provider=await providerFixture(),bootstrapToken=randomUUID(),password='Application-Runtime-Fixture-729!';
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'app-runtime-'+randomUUID(),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 // A scratch database can be selected without ever touching the fixed local instance configuration.
 const migrationAdmin=process.env.METAONTOOS_TEST_ADMIN_URL??JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl;
 const admin=postgres(migrationAdmin,{max:3,onnotice:()=>{}});
 const modelReader=publishableModelReader(config.workspaceId);
 let app=await createApp(config,{applicationModelReader:modelReader});const repo=new OntologyRepository(config);
 let cookie='',otherCookie='',operatorAccountId='',otherAccountId='',state:any,stored:any,app1:any,app2:any,run1:any,run2:any,run2b:any,run2c:any,otherRun:any,run2cFinal:any;
 const call=(method:'GET'|'POST',url:string,payload?:unknown,headers:Record<string,string>={})=>app.getHttpAdapter().getInstance().inject({method,url,payload:payload as any,headers:{authorization:'Bearer '+config.apiToken,origin:config.webOrigin,cookie,'x-metaontoos-application-ingress':'human',...headers}});
 const ok=async(response:Promise<any>)=>{const r=await response;assert.equal(r.statusCode,200,r.body);return r.json();};
 const fail=async(response:Promise<any>,status:number,code:string)=>{const r=await response;assert.equal(r.statusCode,status,r.body);assert.equal(r.json().code,code,r.body);return r.json();};
 let stateReady:any;
 const command=async(action:string,payload:any)=>{state=(await ok(call('POST','/api/shared/commands',{revision:state.revision,action,payload}))).state;};
 const proposalInput=(appId?:string)=>({objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow',filters:[{propertyId:'amount',op:'gt',value:'100000'},{propertyId:'payment',op:'eq',value:'unpaid'}],parameters:{},idempotencyKey:randomUUID(),...(appId?{appId}:{})});
 const startRun=async(appId:string,headers:Record<string,string>={})=>(await ok(call('POST','/api/application/runs/start',{appId},headers))).run;
 const readRun=async(id:string,headers:Record<string,string>={})=>(await ok(call('GET',`/api/application/runs/${id}`,undefined,headers))).run;
 const readRunView=async(id:string,headers:Record<string,string>={})=>await ok(call('GET',`/api/application/runs/${id}`,undefined,headers));
 const startRunView=async(appId:string,headers:Record<string,string>={})=>await ok(call('POST','/api/application/runs/start',{appId},headers));
 const listRuns=async(body:unknown,headers:Record<string,string>={})=>await ok(call('POST','/api/application/runs/list',body,headers));
 const closeRun=async(id:string,headers:Record<string,string>={})=>(await ok(call('POST',`/api/application/runs/${id}/close`,{},headers))).run;
 const emitEvent=async(id:string,body:unknown,headers:Record<string,string>={})=>(await ok(call('POST',`/api/application/runs/${id}/events`,body,headers))).run;
 const runsInDb=async()=>await admin`select id::text, account_id::text, app_id::text, status, record from metaontoos_application.runs where workspace_id=${config.workspaceId} order by id`;
 const storedRun=async(id:string)=>((await admin`select account_id::text, app_id::text, status, record from metaontoos_application.runs where workspace_id=${config.workspaceId} and id=${id}::uuid`)[0]);
 const storedApp=async(id:string)=>((await admin`select record from metaontoos_application.apps where workspace_id=${config.workspaceId} and id=${id}::uuid`)[0].record);
 const eventKeys=['app-open','record-selected','request-failed','proposal-created','proposal-confirmed','proposal-succeeded','proposal-failed','proposal-compensated'] as const;
 const rulesByTrigger:Record<string,{ruleId:string;effect:string;message:string}[]>={
  'app-open':[{ruleId:'open-refresh',effect:'refresh-records',message:''},{ruleId:'open-notice',effect:'notice',message:'Welcome to the orders review app'}],
  'record-selected':[{ruleId:'selected-notice',effect:'notice',message:'Record selected'}],
  'request-failed':[{ruleId:'request-failed-notice',effect:'notice',message:'Request failed'}],
  'proposal-created':[{ruleId:'created-notice',effect:'notice',message:'Proposal created'},{ruleId:'created-refresh',effect:'refresh-records',message:''}],
  'proposal-confirmed':[{ruleId:'confirmed-open',effect:'open-proposal',message:''}],
  'proposal-succeeded':[{ruleId:'succeeded-refresh',effect:'refresh-records',message:''}],
  'proposal-failed':[{ruleId:'failed-notice',effect:'notice',message:'Execution failed'}],
  'proposal-compensated':[{ruleId:'compensated-open',effect:'open-proposal',message:''}],
 };
 try{
  const initialized=await call('POST','/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken});assert.equal(initialized.statusCode,200,initialized.body);cookie=String(initialized.headers['set-cookie']).split(';')[0];
  state=(await ok(call('GET','/api/shared/state'))).state;
  await command('group-save',{id:'confirmers',name:'Confirmers',memberIds:[config.operatorId],roleIds:[]});
  await command('policy-save',{id:'application-policy',name:'Business execution',resourceId:'application',mode:'auto',maxAmount:1,confirmGroupId:'confirmers',validMinutes:10});
  await command('policy-publish',{id:'application-policy'});
  await repo.load();const model=stateFixture().model;
  const file=(await parseRecognitionFiles([{name:'orders.csv',base64:Buffer.from('id,amount,payment\n001,120000,unpaid\n002,80000,unpaid\n003,150000,paid\n004,100000,unpaid\n005,100001,unpaid').toString('base64')}],{persistRows:true})).files[0];
  const sourceId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,file));
  model.sources=[{id:'source',name:'Orders',status:'available',entities:[{id:'CSV',fields:['id','amount','payment'],records:[],assetRef:{provider:'local-file',taskId:'fixture',fileId:file.id,dataSetId:sourceId,sha256:file.sha256,sheet:'CSV'}}]}];
  model.working.bindings[0].sourceEntity='CSV';
  model.working.actions=[{id:'review-action',name:'Review',objectId:'orders',parameters:[],execution:{provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'review',value:'pending-review'}],preconditions:[],amount:{kind:'sum',propertyId:'amount'}}}];
  model.working.flows=[{id:'flow',name:'Review flow',objectId:'orders',steps:[{id:'step',name:'Review',kind:'action',actionId:'review-action',nextIds:[]}]}];
  stored=await repo.saveModel(model,0);const check=await repo.check({kind:'object',objectId:'orders'});
  stored=await repo.command({type:'publish-object',objectId:'orders',version:'1.0',scope:'fixture',changeNote:'runtime',reviewToken:check.reviewToken},stored.revision);
  modelReader.publish(stored);
  const builder={
   version:1,theme:'graphite',
   pages:[{id:'page-1',title:'Orders',blocks:[{id:'table-1',type:'table',title:'Orders table',columns:['review'],pageSize:10},{id:'form-block-1',type:'form',title:'Review form',formId:'form-1'}]}],
   actions:[{id:'action-1',label:'Submit review',description:'',formId:'form-1',emphasis:'primary'}],
   events:[
    {id:'open-refresh',trigger:'app-open',effect:'refresh-records',message:''},
    {id:'open-notice',trigger:'app-open',effect:'notice',message:'Welcome to the orders review app'},
    {id:'selected-notice',trigger:'record-selected',effect:'notice',message:'Record selected'},
    {id:'created-notice',trigger:'proposal-created',effect:'notice',message:'Proposal created'},
    {id:'created-refresh',trigger:'proposal-created',effect:'refresh-records',message:''},
    {id:'confirmed-open',trigger:'proposal-confirmed',effect:'open-proposal',message:''},
    {id:'succeeded-refresh',trigger:'proposal-succeeded',effect:'refresh-records',message:''},
    {id:'failed-notice',trigger:'proposal-failed',effect:'notice',message:'Execution failed'},
    {id:'compensated-open',trigger:'proposal-compensated',effect:'open-proposal',message:''},
    {id:'request-failed-notice',trigger:'request-failed',effect:'notice',message:'Request failed'},
   ],
  };
  const draft=(name:string)=>({name,description:'Runtime regression fixture',modelId:config.workspaceId,modelVersion:String(stored.revision),objectId:'orders',objectVersion:'1.0',actionId:'review-action',flowId:'flow',forms:[{id:'form-1',name:'Review form',fields:[{propertyId:'review',label:'Review',required:true}]}],tasks:[{id:'task-1',name:'Review task',formId:'form-1'}],builder:structuredClone(builder)});
  app1=(await ok(call('POST','/api/application/apps/save',{app:draft('Orders review')}))).app;
  app1=(await ok(call('POST',`/api/application/apps/${app1.id}/publish`,{revision:app1.revision}))).app;
  assert.equal(app1.status,'published');assert.equal(app1.revision,1);assert.equal(app1.publishedVersion,1);assert.match(app1.publishedDefinition,/^[a-f0-9]{64}$/);
  app2=(await ok(call('POST','/api/application/apps/save',{app:draft('Orders review secondary')}))).app;
  app2=(await ok(call('POST',`/api/application/apps/${app2.id}/publish`,{revision:app2.revision}))).app;
  assert.equal(app2.status,'published');assert.equal(app2.publishedVersion,1);assert.notEqual(app2.id,app1.id);
  // A second real account in the same workspace: same tenant, different account-scoped runs and proposals.
  await command('member-save',{id:'other',name:'Second administrator',kind:'human',email:'other@example.test',roleIds:['administrator'],delegateId:''});
  await ok(call('POST','/api/auth/accounts',{principalId:'other',email:'other@example.test',password}));
  const login=await call('POST','/api/auth/login',{email:'other@example.test',password});assert.equal(login.statusCode,200,login.body);
  otherCookie=String(login.headers['set-cookie']).split(';')[0];assert.ok(otherCookie);

  await t.test('appPublish stores immutable version 1 and version reads enforce contract, access and immutability',async()=>{
   // The publish response already carries publishedVersion; the version row was written in the same transaction.
   const versionRows=await admin`select app_id::text, version, record from metaontoos_application.versions where workspace_id=${config.workspaceId} and app_id=${app1.id}::uuid`;
   assert.equal(versionRows.length,1);assert.equal(versionRows[0].app_id,app1.id);assert.equal(versionRows[0].version,1);
   const storedVersion=versionRows[0].record;
   assert.equal(storedVersion.appId,app1.id);assert.equal(storedVersion.version,1);assert.equal(storedVersion.appRevision,1);assert.equal(storedVersion.appName,app1.name);
   assert.equal(storedVersion.definition,app1.publishedDefinition);assert.equal(storedVersion.definitionVersion,2);assert.equal(storedVersion.provider,app1.provider);
   assert.equal(storedVersion.publishedAt,app1.publishedAt);assert.deepEqual(storedVersion.publishedBy,app1.publishedBy);assert.deepEqual(storedVersion.snapshot,app1);
   const listedView=await ok(call('GET',`/api/application/apps/${app1.id}/versions`));
   assert.deepEqual(Object.keys(listedView).sort(),['appId','items']);assert.equal(listedView.appId,app1.id);assert.equal(listedView.items.length,1);
   const summary=listedView.items[0];
   assert.deepEqual(Object.keys(summary).sort(),['appId','appName','appRevision','definition','definitionVersion','provider','publishedAt','publishedBy','version']);
   assert.deepEqual(summary,{appId:app1.id,version:1,appRevision:1,appName:app1.name,definition:app1.publishedDefinition,definitionVersion:2,provider:app1.provider,publishedAt:app1.publishedAt,publishedBy:app1.publishedBy});
   assert.equal('snapshot' in summary,false);
   const full=await ok(call('GET',`/api/application/apps/${app1.id}/versions/1`));
   assert.deepEqual(Object.keys(full),['version']);assert.deepEqual(full.version,storedVersion);assert.deepEqual(full.version.snapshot,app1);
   // Another authorised account in the same workspace may read history; a role-less member may not.
   assert.deepEqual(await ok(call('GET',`/api/application/apps/${app1.id}/versions`,undefined,{cookie:otherCookie})),listedView);
   assert.deepEqual(await ok(call('GET',`/api/application/apps/${app1.id}/versions/1`,undefined,{cookie:otherCookie})),full);
   await command('member-save',{id:'version-reader',name:'Version reader without access',kind:'human',email:'reader@example.test',roleIds:[],delegateId:''});
   await ok(call('POST','/api/auth/accounts',{principalId:'version-reader',email:'reader@example.test',password}));
   const readerLogin=await call('POST','/api/auth/login',{email:'reader@example.test',password});assert.equal(readerLogin.statusCode,200,readerLogin.body);
   const readerCookie=String(readerLogin.headers['set-cookie']).split(';')[0];assert.ok(readerCookie);
   await fail(call('GET',`/api/application/apps/${app1.id}/versions`,undefined,{cookie:readerCookie}),403,'APPLICATION_READ_FORBIDDEN');
   await fail(call('GET',`/api/application/apps/${app1.id}/versions/1`,undefined,{cookie:readerCookie}),403,'APPLICATION_READ_FORBIDDEN');
   // A draft has no versions; unknown apps and unknown or malformed version numbers are indistinguishable 404s.
   const draftOnly=(await ok(call('POST','/api/application/apps/save',{app:draft('Versionless draft')}))).app;
   assert.equal(draftOnly.status,'draft');assert.equal('publishedVersion' in draftOnly,false);
   assert.deepEqual(await ok(call('GET',`/api/application/apps/${draftOnly.id}/versions`)),{appId:draftOnly.id,items:[]});
   await fail(call('GET',`/api/application/apps/${draftOnly.id}/versions/1`),404,'APPLICATION_APP_VERSION_NOT_FOUND');
   await fail(call('GET',`/api/application/apps/${app1.id}/versions/2`),404,'APPLICATION_APP_VERSION_NOT_FOUND');
   for(const version of ['0','-1','01','1.5','abc']){
    await fail(call('GET',`/api/application/apps/${app1.id}/versions/${version}`),404,'APPLICATION_APP_VERSION_NOT_FOUND');
   }
   await fail(call('GET',`/api/application/apps/${randomUUID()}/versions`),404,'APPLICATION_APP_NOT_FOUND');
   await fail(call('GET',`/api/application/apps/${randomUUID()}/versions/1`),404,'APPLICATION_APP_NOT_FOUND');
   await fail(call('GET','/api/application/apps/not-a-uuid/versions'),404,'APPLICATION_APP_NOT_FOUND');
   // Host authentication, ingress and identity-header rules match other application reads.
   await fail(call('GET',`/api/application/apps/${app1.id}/versions`,undefined,{cookie:''}),401,'UNAUTHORIZED');
   await fail(call('GET',`/api/application/apps/${app1.id}/versions/1`,undefined,{cookie:''}),401,'UNAUTHORIZED');
   await fail(call('GET',`/api/application/apps/${app1.id}/versions`,undefined,{'x-metaontoos-application-ingress':'browser'}),403,'APPLICATION_INGRESS_REQUIRED');
   await fail(call('GET',`/api/application/apps/${app1.id}/versions`,undefined,{'x-account-id':'forged'}),422,'CALLER_IDENTITY_FORBIDDEN');
   await fail(call('GET',`/api/application/apps/${app1.id}/versions/1?actor=other`),422,'CALLER_IDENTITY_FORBIDDEN');
   await fail(call('GET',`/api/application/apps/${app1.id}/versions/1?version=2`),422,'CALLER_IDENTITY_FORBIDDEN');
   // The migration grants the application role only SELECT/INSERT (the runtime's own reads above show SELECT works);
   // the admin connection cannot impersonate that role, so the denial of UPDATE/DELETE is asserted on the catalog ACL.
   for(const [privilege,allowed] of [['SELECT',true],['INSERT',true],['UPDATE',false],['DELETE',false],['TRUNCATE',false]] as const){
    assert.equal((await admin`select has_table_privilege('metaontoos_ontology_app','metaontoos_application.versions',${privilege}) as allowed`)[0].allowed,allowed,`${privilege} privilege for application role`);
   }
   const acl=await admin`select c.relrowsecurity, c.relforcerowsecurity,
    coalesce(bool_or(g.grantee=0),false) as public_grant,
    coalesce(bool_or(r.rolname='metaontoos_ontology_app' and g.privilege_type='SELECT'),false) as app_select,
    coalesce(bool_or(r.rolname='metaontoos_ontology_app' and g.privilege_type='INSERT'),false) as app_insert,
    coalesce(bool_or(r.rolname='metaontoos_ontology_app' and g.privilege_type='UPDATE'),false) as app_update,
    coalesce(bool_or(r.rolname='metaontoos_ontology_app' and g.privilege_type='DELETE'),false) as app_delete
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    left join lateral aclexplode(c.relacl) g on true left join pg_roles r on r.oid=g.grantee
    where n.nspname='metaontoos_application' and c.relname='versions' group by c.relrowsecurity,c.relforcerowsecurity`;
   assert.deepEqual({...acl[0]},{relrowsecurity:true,relforcerowsecurity:true,public_grant:false,app_select:true,app_insert:true,app_update:false,app_delete:false});
   const policies=await admin`select policyname, qual, with_check from pg_policies where schemaname='metaontoos_application' and tablename='versions'`;
   assert.equal(policies.length,1);assert.equal(policies[0].policyname,'workspace_scope');
   assert.match(policies[0].qual,/current_setting\('metaontoos\.workspace_id'/);assert.match(policies[0].with_check,/metaontoos_ontology\.workspaces/);
   assert.deepEqual((await admin`select record from metaontoos_application.versions where workspace_id=${config.workspaceId} and app_id=${app1.id}::uuid`)[0].record,storedVersion);
  });

  await t.test('runStart creates one active run, resumes it, survives a backend restart and refuses invalid apps',async()=>{
   const firstView=await startRunView(app1.id),first=firstView.run;
   assert.match(first.id,/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
   assert.equal(first.appId,app1.id);assert.equal(first.appName,app1.name);assert.equal(first.appRevision,1);assert.equal(first.appVersion,1);assert.equal(first.appDefinition,app1.publishedDefinition);assert.deepEqual(firstView.appSnapshot,app1,'a new run returns its startup immutable app snapshot');
   assert.equal(first.status,'active');assert.equal(first.revision,0);assert.equal(first.closedAt,null);assert.equal(first.eventCount,0);assert.equal(first.lastTrigger,null);assert.deepEqual(first.events,[]);
   assert.ok(!Number.isNaN(Date.parse(first.startedAt)));assert.equal(first.updatedAt,first.startedAt);
   assert.deepEqual(Object.keys(first).sort(),['appDefinition','appId','appName','appRevision','appVersion','closedAt','eventCount','events','id','lastTrigger','revision','startedAt','status','updatedAt']);
   const resumed=await startRunView(app1.id);
   assert.deepEqual(resumed.run,first,'resuming returns the existing active run unchanged');
   assert.deepEqual(resumed.appSnapshot,app1,'resuming keeps returning the startup snapshot');
   assert.deepEqual(await readRun(first.id),first);
   assert.deepEqual(await readRunView(first.id),{run:first,appSnapshot:app1});
   const row=await storedRun(first.id);
   operatorAccountId=row.account_id;assert.match(operatorAccountId,/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);assert.notEqual(operatorAccountId,config.operatorId);
   assert.equal(row.app_id,app1.id);assert.equal(row.status,'active');assert.deepEqual(row.record,first);
   // Durability: a fresh backend instance still reads the same PostgreSQL row and pinned snapshot.
   await app.close();app=await createApp(config,{applicationModelReader:modelReader});
   assert.deepEqual(await readRun(first.id),first);
   assert.deepEqual(await readRunView(first.id),{run:first,appSnapshot:app1});
   const second=await startRun(app2.id);
   assert.equal(second.status,'active');assert.equal(second.appId,app2.id);assert.notEqual(second.id,first.id);
   const rows=await runsInDb();
   assert.equal(rows.length,2);
   assert.deepEqual(rows.map((r:any)=>[r.account_id,r.app_id,r.status]).sort(),[[operatorAccountId,app1.id,'active'],[operatorAccountId,app2.id,'active']].sort());
   // Invalid starts never insert a run.
   await fail(call('POST','/api/application/runs/start',{}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST','/api/application/runs/start',{appId:'not-a-uuid'}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST','/api/application/runs/start',{appId:app1.id,accountId:'forged'}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST','/api/application/runs/start',{appId:randomUUID()}),404,'APPLICATION_APP_NOT_FOUND');
   const draftApp=(await ok(call('POST','/api/application/apps/save',{app:draft('Orders draft only')}))).app;
   assert.equal(draftApp.status,'draft');
   await fail(call('POST','/api/application/runs/start',{appId:draftApp.id}),422,'APPLICATION_APP_NOT_PUBLISHED');
   assert.equal((await runsInDb()).length,2);
   assert.equal((await startRun(app1.id)).id,first.id);
   run1=first;run2=second;
  });

  await t.test('runList is account-scoped, app-filtered, summary-only and cursor paginated',async()=>{
   assert.ok(run2,'runStart fixture must exist');
   // Build several closed runs plus one active run for app2 under the original account.
   const closedA=await closeRun(run2.id);assert.equal(closedA.status,'closed');
   run2b=await startRun(app2.id);const closedB=await closeRun(run2b.id);assert.equal(closedB.status,'closed');
   run2c=await startRun(app2.id);assert.equal(run2c.status,'active');
   otherRun=await startRun(app1.id,{cookie:otherCookie});
   assert.equal(otherRun.appId,app1.id);assert.equal(otherRun.status,'active');assert.notEqual(otherRun.id,run1.id);
   // One active run per (account, app) at the database level.
   const activeGroups=await admin`select account_id::text, app_id::text, count(*)::int as active from metaontoos_application.runs where workspace_id=${config.workspaceId} and status='active' group by account_id, app_id`;
   assert.ok(activeGroups.every((row:any)=>row.active===1));
   const expectedOperatorRuns=[run1.id,run2.id,run2b.id,run2c.id];
   const all=await listRuns({limit:50});
   assert.deepEqual(all.request,{limit:50});
   assert.equal(all.nextCursor,null);
   assert.equal(all.items.length,4);
   assert.deepEqual(new Set(all.items.map((item:any)=>item.id)),new Set(expectedOperatorRuns));
   for(const item of all.items){
    assert.deepEqual(Object.keys(item).sort(),['appId','appName','appRevision','appVersion','closedAt','eventCount','id','lastTrigger','startedAt','status','updatedAt']);
    assert.equal(item.appVersion,1);
    assert.equal('appDefinition' in item,false);assert.equal('events' in item,false);assert.equal('revision' in item,false);assert.equal('appSnapshot' in item,false);
   }
   const filtered=await listRuns({limit:50,appId:app1.id});
   assert.deepEqual(filtered.request,{limit:50,appId:app1.id});
   assert.deepEqual(filtered.items.map((item:any)=>item.id),[run1.id]);assert.equal(filtered.nextCursor,null);
   // Cursor pagination returns the same descending order as the full list and ends with a null cursor.
   const paged:any[]=[];let after:string|undefined;
   for(let page=0;page<10;page++){
    const result=await listRuns({limit:1,...(after?{after}:{})});
    assert.equal(result.items.length,1);
    paged.push(result.items[0]);
    if(!result.nextCursor)break;
    assert.equal(result.nextCursor,result.items[0].id);
    after=result.nextCursor;
   }
   assert.deepEqual(paged,all.items);
   const pair=await listRuns({limit:2});
   assert.equal(pair.items.length,2);assert.equal(pair.nextCursor,pair.items[1].id);
   const pairNext=await listRuns({limit:2,after:pair.nextCursor});
   assert.equal(pairNext.items.length,2);assert.equal(pairNext.nextCursor,null);
   assert.deepEqual([...pair.items,...pairNext.items].map((item:any)=>item.id),all.items.map((item:any)=>item.id));
   // Another account never sees the operator runs; filtering by an app it has not opened is empty.
   const otherList=await listRuns({limit:50},{cookie:otherCookie});
   assert.deepEqual(otherList.items.map((item:any)=>item.id),[otherRun.id]);assert.equal(otherList.nextCursor,null);
   assert.equal(otherList.items.some((item:any)=>expectedOperatorRuns.includes(item.id)),false);
   const otherForApp2=await listRuns({limit:50,appId:app2.id},{cookie:otherCookie});
   assert.deepEqual(otherForApp2.items,[]);assert.equal(otherForApp2.nextCursor,null);
   const otherRow=(await runsInDb()).find((row:any)=>row.id===otherRun.id);
   assert.ok(otherRow,'the other account run must be persisted');
   otherAccountId=otherRow.account_id;
   assert.match(otherAccountId,/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
   assert.notEqual(otherAccountId,operatorAccountId);
   const dbRows=await runsInDb();
   assert.equal(dbRows.filter((row:any)=>row.account_id===operatorAccountId).length,4);
   assert.equal(dbRows.filter((row:any)=>row.account_id===otherAccountId).length,1);
   // Resuming stays isolated per account.
   assert.equal((await startRun(app1.id)).id,run1.id);
   assert.equal((await startRun(app1.id,{cookie:otherCookie})).id,otherRun.id);
   // Invalid list requests are rejected by contract validation.
   await fail(call('POST','/api/application/runs/list',{}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST','/api/application/runs/list',{limit:0}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST','/api/application/runs/list',{limit:51}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST','/api/application/runs/list',{limit:10,after:'bad'}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST','/api/application/runs/list',{limit:10,workspaceId:'foreign'}),422,'INVALID_APPLICATION_REQUEST');
   assert.equal((await listRuns({limit:50})).items.length,4);
  });

  await t.test('runRead, runClose and runEvent refuse unauthenticated, cross-account, unknown and malformed access',async()=>{
   const before=await readRun(run1.id);
   const dbBefore=await storedRun(run1.id);
   // Host authentication and trusted ingress are required on every runtime route.
   await fail(call('GET',`/api/application/runs/${run1.id}`,undefined,{cookie:''}),401,'UNAUTHORIZED');
   await fail(call('POST','/api/application/runs/start',{appId:app1.id},{cookie:''}),401,'UNAUTHORIZED');
   await fail(call('POST','/api/application/runs/list',{limit:10},{cookie:''}),401,'UNAUTHORIZED');
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'app-open'},{cookie:''}),401,'UNAUTHORIZED');
   await fail(call('POST',`/api/application/runs/${run1.id}/close`,{},{cookie:''}),401,'UNAUTHORIZED');
   for(const request of [
    call('GET',`/api/application/runs/${run1.id}`,undefined,{'x-metaontoos-application-ingress':'browser'}),
    call('POST','/api/application/runs/start',{appId:app1.id},{'x-metaontoos-application-ingress':'browser'}),
    call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'app-open'},{'x-metaontoos-application-ingress':'browser'}),
    call('POST',`/api/application/runs/${run1.id}/close`,{},{'x-metaontoos-application-ingress':'browser'}),
   ])await fail(request,403,'APPLICATION_INGRESS_REQUIRED');
   await fail(call('GET',`/api/application/runs/${run1.id}`,undefined,{'x-account-id':'forged'}),422,'CALLER_IDENTITY_FORBIDDEN');
   await fail(call('GET',`/api/application/runs/${run1.id}?actor=other`),422,'CALLER_IDENTITY_FORBIDDEN');
   // Another account in the same workspace cannot read, append to or close this run.
   await fail(call('GET',`/api/application/runs/${run1.id}`,undefined,{cookie:otherCookie}),404,'APPLICATION_RUN_NOT_FOUND');
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'app-open'},{cookie:otherCookie}),404,'APPLICATION_RUN_NOT_FOUND');
   await fail(call('POST',`/api/application/runs/${run1.id}/close`,{},{cookie:otherCookie}),404,'APPLICATION_RUN_NOT_FOUND');
   // Unknown or malformed run ids are indistinguishable to the caller.
   for(const id of [randomUUID(),'not-a-uuid']){
    await fail(call('GET',`/api/application/runs/${id}`),404,'APPLICATION_RUN_NOT_FOUND');
    await fail(call('POST',`/api/application/runs/${id}/events`,{trigger:'app-open'}),404,'APPLICATION_RUN_NOT_FOUND');
    await fail(call('POST',`/api/application/runs/${id}/close`,{}),404,'APPLICATION_RUN_NOT_FOUND');
   }
   // Unbound / malformed events are rejected before any run mutation.
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'proposal-created'}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'app-open',proposalId:randomUUID()}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'unknown-trigger'}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'app-open',extra:'field'}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{}),422,'INVALID_APPLICATION_REQUEST');
   await fail(call('POST',`/api/application/runs/${run1.id}/close`,{reason:'x'}),422,'INVALID_APPLICATION_REQUEST');
   assert.deepEqual(await readRun(run1.id),before);
   assert.deepEqual(await storedRun(run1.id),dbBefore);
  });

  await t.test('runEvent records matched rule snapshots and enforces proposal binding and status constraints',async()=>{
   const p1=(await ok(call('POST','/api/application/proposals',proposalInput(app1.id)))).proposal;
   assert.equal(p1.status,'pending');assert.equal(p1.request.appId,app1.id);assert.equal(p1.proposer.accountId,operatorAccountId);
   let current=await emitEvent(run1.id,{trigger:'proposal-created',proposalId:p1.id});
   assert.equal(current.status,'active');assert.equal(current.revision,1);assert.equal(current.eventCount,1);assert.equal(current.lastTrigger,'proposal-created');
   assert.deepEqual(Object.keys(current).sort(),['appDefinition','appId','appName','appRevision','appVersion','closedAt','eventCount','events','id','lastTrigger','revision','startedAt','status','updatedAt']);
   assert.equal(current.appDefinition,run1.appDefinition);assert.equal(current.appVersion,1);
   assert.equal(current.events.length,1);
   let event=current.events[0];
   assert.deepEqual(Object.keys(event).sort(),['at','id','proposalId','proposalStatus','rules','seq','trigger']);
   assert.equal(event.seq,1);assert.equal(event.trigger,'proposal-created');assert.equal(event.proposalId,p1.id);assert.equal(event.proposalStatus,'pending');
   assert.deepEqual(event.rules,rulesByTrigger['proposal-created']);assert.ok(!Number.isNaN(Date.parse(event.at)));
   assert.deepEqual(await readRun(run1.id),current);
   assert.deepEqual((await storedRun(run1.id)).record,current);
   // A pending proposal cannot advance any later lifecycle trigger, and the run stays unchanged.
   for(const trigger of ['proposal-confirmed','proposal-succeeded','proposal-failed','proposal-compensated']){
    await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger,proposalId:p1.id}),409,'APPLICATION_RUN_EVENT_STATE_MISMATCH');
   }
   assert.deepEqual(await readRun(run1.id),current);assert.deepEqual((await storedRun(run1.id)).record,current);
   // Real confirm transition then proposal-confirmed is accepted; proposal-created no longer matches.
   const confirmed=(await ok(call('POST',`/api/application/proposals/${p1.id}/confirm`,{digest:p1.digest,revision:p1.revision,idempotencyKey:randomUUID()}))).proposal;
   assert.equal(confirmed.status,'confirmed');
   const firstEvent=current.events[0];
   current=await emitEvent(run1.id,{trigger:'proposal-confirmed',proposalId:p1.id});
   event=current.events.at(-1);
   assert.equal(event.seq,2);assert.equal(event.trigger,'proposal-confirmed');assert.equal(event.proposalId,p1.id);assert.equal(event.proposalStatus,'confirmed');
   assert.deepEqual(event.rules,rulesByTrigger['proposal-confirmed']);assert.equal(current.eventCount,2);assert.equal(current.revision,2);
   assert.deepEqual(current.events[0],firstEvent,'earlier event snapshots are retained verbatim');
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'proposal-created',proposalId:p1.id}),409,'APPLICATION_RUN_EVENT_STATE_MISMATCH');
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'proposal-succeeded',proposalId:p1.id}),409,'APPLICATION_RUN_EVENT_STATE_MISMATCH');
   // Real execute transition then proposal-succeeded is accepted.
   const executed=(await ok(call('POST',`/api/application/proposals/${p1.id}/execute`,{digest:p1.digest,revision:confirmed.revision,idempotencyKey:randomUUID()}))).proposal;
   assert.equal(executed.status,'succeeded');
   current=await emitEvent(run1.id,{trigger:'proposal-succeeded',proposalId:p1.id});
   event=current.events.at(-1);
   assert.equal(event.seq,3);assert.equal(event.proposalStatus,'succeeded');assert.equal(event.proposalId,p1.id);
   assert.deepEqual(event.rules,rulesByTrigger['proposal-succeeded']);assert.equal(current.eventCount,3);assert.equal(current.revision,3);
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'proposal-confirmed',proposalId:p1.id}),409,'APPLICATION_RUN_EVENT_STATE_MISMATCH');
   // Failed and compensated outcomes reach the durable proposal status; exercise those trigger mappings.
   const p2=(await ok(call('POST','/api/application/proposals',proposalInput(app1.id)))).proposal;
   assert.equal(p2.status,'pending');
   await admin`update metaontoos_application.proposals set record=jsonb_set(record,'{status}','"failed"'::jsonb) where workspace_id=${config.workspaceId} and id=${p2.id}::uuid`;
   current=await emitEvent(run1.id,{trigger:'proposal-failed',proposalId:p2.id});
   event=current.events.at(-1);
   assert.equal(event.seq,4);assert.equal(event.proposalId,p2.id);assert.equal(event.proposalStatus,'failed');
   assert.deepEqual(event.rules,rulesByTrigger['proposal-failed']);
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'proposal-failed',proposalId:p1.id}),409,'APPLICATION_RUN_EVENT_STATE_MISMATCH');
   await admin`update metaontoos_application.proposals set record=jsonb_set(record,'{status}','"compensated"'::jsonb) where workspace_id=${config.workspaceId} and id=${p2.id}::uuid`;
   current=await emitEvent(run1.id,{trigger:'proposal-compensated',proposalId:p2.id});
   event=current.events.at(-1);
   assert.equal(event.seq,5);assert.equal(event.proposalId,p2.id);assert.equal(event.proposalStatus,'compensated');
   assert.deepEqual(event.rules,rulesByTrigger['proposal-compensated']);
   // Proposal ownership/app binding: other account's proposal or another app's proposal is rejected.
   const pOther=(await ok(call('POST','/api/application/proposals',proposalInput(app1.id),{cookie:otherCookie}))).proposal;
   assert.equal(pOther.proposer.accountId,otherAccountId);
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'proposal-created',proposalId:pOther.id}),422,'APPLICATION_RUN_PROPOSAL_MISMATCH');
   await fail(call('POST',`/api/application/runs/${otherRun.id}/events`,{trigger:'proposal-created',proposalId:p1.id},{cookie:otherCookie}),422,'APPLICATION_RUN_PROPOSAL_MISMATCH');
   const pApp2=(await ok(call('POST','/api/application/proposals',proposalInput(app2.id)))).proposal;
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'proposal-created',proposalId:pApp2.id}),422,'APPLICATION_RUN_PROPOSAL_MISMATCH');
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'proposal-created',proposalId:randomUUID()}),422,'APPLICATION_RUN_PROPOSAL_MISMATCH');
   assert.deepEqual(await readRun(run1.id),current,'rejected proposal events never mutate the run');
   assert.deepEqual((await storedRun(run1.id)).record,current);
   // Non-proposal triggers carry no proposal binding and snapshot only their matching rules.
   for(const trigger of ['app-open','record-selected','request-failed'] as const){
    current=await emitEvent(run1.id,{trigger});
    event=current.events.at(-1);
    assert.equal(event.trigger,trigger);assert.equal(event.proposalId,null);assert.equal(event.proposalStatus,null);
    assert.equal(event.proposalId,null);assert.deepEqual(event.rules,rulesByTrigger[trigger]);
    assert.equal(current.lastTrigger,trigger);
   }
   assert.equal(current.eventCount,8);assert.equal(current.revision,8);assert.equal(current.events.length,8);
   assert.deepEqual(current.events.map((item:any)=>item.seq),[1,2,3,4,5,6,7,8]);
   assert.deepEqual(await readRun(run1.id),current);
   assert.deepEqual((await storedRun(run1.id)).record,current);
   // Every trigger in the builder definition is represented in rulesByTrigger.
   assert.deepEqual(new Set(builder.events.map(item=>item.trigger)),new Set(eventKeys));
  });

  await t.test('runEvent retains only the newest maxRunEvents while eventCount and seq keep increasing',async()=>{
   assert.ok(run2c,'active app2 run must exist');
   let current=await readRun(run2c.id);
   assert.equal(current.events.length,0);assert.equal(current.eventCount,0);
   for(let i=1;i<=101;i++){
    current=await emitEvent(run2c.id,{trigger:'app-open'});
    assert.equal(current.eventCount,i,'eventCount after '+i+' events');
    assert.equal(current.revision,i,'revision after '+i+' events');
    assert.equal(current.events.length,Math.min(i,100),'retained events after '+i+' events');
    assert.equal(current.lastTrigger,'app-open');
   }
   assert.deepEqual(current.events.map((item:any)=>item.seq),Array.from({length:100},(_,index)=>index+2));
   assert.deepEqual(current.events[0].rules,rulesByTrigger['app-open']);
   assert.deepEqual(current.events.at(-1).rules,rulesByTrigger['app-open']);
   assert.equal(current.events[99].seq,101);
   const row=await storedRun(run2c.id);
   assert.deepEqual(row.record,current);assert.equal(row.record.events.length,100);assert.equal(row.record.eventCount,101);
   run2cFinal=current;
  });

  await t.test('started runs keep their pinned version across definition drift and retirement; runClose is idempotent',async()=>{
   assert.ok(run2cFinal,'bounded-events run must exist');
   // A published app is immutable; simulate durable drift of the live apps row and verify the started run
   // keeps replaying the rules of the version it was started with, while new starts fail closed as stale.
   const originalAppRecord=await storedApp(app2.id);const fake='f'.repeat(64);assert.notEqual(fake,app2.publishedDefinition);
   const versionBefore=(await admin`select record from metaontoos_application.versions where workspace_id=${config.workspaceId} and app_id=${app2.id}::uuid and version=1`)[0].record;
   assert.deepEqual(versionBefore.snapshot,app2);
   let afterDrift:any;
   try{
    await admin`update metaontoos_application.apps set record=jsonb_set(record,'{publishedDefinition}',to_jsonb(${fake}::text)) where workspace_id=${config.workspaceId} and id=${app2.id}::uuid`;
    assert.equal((await storedApp(app2.id)).publishedDefinition,fake);
    // The active run still reads its startup snapshot (not the drifted app row) and accepts events per startup rules.
    assert.deepEqual((await readRunView(run2c.id)).appSnapshot,app2);
    afterDrift=await emitEvent(run2c.id,{trigger:'app-open'});
    assert.equal(afterDrift.revision,run2cFinal.revision+1);assert.equal(afterDrift.eventCount,run2cFinal.eventCount+1);assert.equal(afterDrift.appVersion,1);assert.equal(afterDrift.appDefinition,app2.publishedDefinition);
    assert.equal(afterDrift.events.at(-1).seq,run2cFinal.eventCount+1);assert.deepEqual(afterDrift.events.at(-1).rules,rulesByTrigger['app-open']);
    assert.deepEqual((await storedRun(run2c.id)).record,afterDrift);
    // Starting (even resuming an active run) refuses to pin a version that no longer matches the live published definition.
    await fail(call('POST','/api/application/runs/start',{appId:app2.id}),409,'APPLICATION_APP_STALE');
    assert.deepEqual((await admin`select record from metaontoos_application.versions where workspace_id=${config.workspaceId} and app_id=${app2.id}::uuid`)[0].record,versionBefore,'version records are never rewritten by live-row drift');
   }finally{
    await admin`update metaontoos_application.apps set record=${admin.json(originalAppRecord)} where workspace_id=${config.workspaceId} and id=${app2.id}::uuid`;
   }
   assert.deepEqual(await storedApp(app2.id),originalAppRecord);
   const resumedAfterRestore=await startRunView(app2.id);
   assert.equal(resumedAfterRestore.run.id,run2c.id);assert.deepEqual(resumedAfterRestore.appSnapshot,app2);
   // Closing a run with recorded events keeps the immutable history and bumps only the run envelope.
   const beforeClose=await readRun(run1.id);assert.equal(beforeClose.status,'active');assert.equal(beforeClose.eventCount,8);
   const closed=await closeRun(run1.id);
   assert.equal(closed.status,'closed');assert.ok(closed.closedAt&&!Number.isNaN(Date.parse(closed.closedAt)));
   assert.equal(closed.revision,beforeClose.revision+1);assert.equal(closed.updatedAt,closed.closedAt);
   assert.equal(closed.eventCount,beforeClose.eventCount);assert.equal(closed.lastTrigger,beforeClose.lastTrigger);
   assert.deepEqual(closed.events,beforeClose.events);assert.equal(closed.appDefinition,beforeClose.appDefinition);
   assert.deepEqual(await readRun(run1.id),closed);assert.deepEqual((await storedRun(run1.id)).record,closed);
   assert.equal((await storedRun(run1.id)).status,'closed');
   assert.deepEqual(await closeRun(run1.id),closed,'closing an already closed run is idempotent');
   assert.deepEqual((await storedRun(run1.id)).record,closed);
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'app-open'}),409,'APPLICATION_RUN_CLOSED');
   assert.deepEqual((await storedRun(run1.id)).record,closed);
   // Starting again after close creates a fresh active run and leaves the closed run intact.
   const restarted=await startRun(app1.id);
   assert.notEqual(restarted.id,run1.id);assert.equal(restarted.status,'active');assert.equal(restarted.appId,app1.id);
   assert.equal(restarted.revision,0);assert.equal(restarted.eventCount,0);assert.deepEqual(restarted.events,[]);assert.equal(restarted.lastTrigger,null);assert.equal(restarted.closedAt,null);
   assert.deepEqual(await readRun(run1.id),closed);
   const app1Rows=(await runsInDb()).filter((row:any)=>row.account_id===operatorAccountId&&row.app_id===app1.id);
   assert.deepEqual(app1Rows.map((row:any)=>row.status).sort(),['active','closed']);
   // Retiring the app blocks new sessions, but runs already started keep using their pinned version:
   // an existing active run can still be resumed, events still replay startup rules, reads still
   // return the startup snapshot, and close still succeeds.
   const retired=(await ok(call('POST',`/api/application/apps/${app1.id}/retire`,{revision:app1.revision}))).app;
   assert.equal(retired.status,'retired');assert.equal(retired.revision,app1.revision+1);assert.equal(retired.publishedVersion,1);
   const restartedActive=await startRun(app1.id);
   assert.equal(restartedActive.id,restarted.id,'a retired app resumes its existing active run instead of creating a new one');
   assert.deepEqual((await readRunView(restarted.id)).appSnapshot,app1,'resuming after retirement keeps the pinned startup snapshot');
   const emittedAfterRetire=await emitEvent(restarted.id,{trigger:'app-open'});
   assert.equal(emittedAfterRetire.status,'active');assert.equal(emittedAfterRetire.revision,1);assert.equal(emittedAfterRetire.eventCount,1);assert.equal(emittedAfterRetire.appVersion,1);
   assert.deepEqual(emittedAfterRetire.events[0].rules,rulesByTrigger['app-open']);
   assert.deepEqual(await readRun(restarted.id),emittedAfterRetire);
   assert.deepEqual((await readRunView(restarted.id)).appSnapshot,app1,'startup snapshot stays readable after retirement');
   assert.deepEqual((await storedRun(restarted.id)).record,emittedAfterRetire);
   // Version history itself remains readable after retirement.
   const historyAfterRetire=await ok(call('GET',`/api/application/apps/${app1.id}/versions`));
   assert.deepEqual(historyAfterRetire.items.map((item:any)=>item.version),[1]);
   assert.deepEqual((await ok(call('GET',`/api/application/apps/${app1.id}/versions/1`))).version.snapshot,app1);
   // The closed-status check precedes app state; the closed run still reports closed.
   await fail(call('POST',`/api/application/runs/${run1.id}/events`,{trigger:'app-open'}),409,'APPLICATION_RUN_CLOSED');
   assert.deepEqual(await readRun(run1.id),closed);
   assert.equal((await readRun(run1.id)).appDefinition,run1.appDefinition);
   const listed=await listRuns({limit:50,appId:app1.id});
   assert.deepEqual(new Set(listed.items.map((item:any)=>item.id)),new Set([run1.id,restarted.id]));
   assert.equal(listed.items.find((item:any)=>item.id===restarted.id).status,'active');
   assert.equal(listed.items.some((item:any)=>'events' in item||'appDefinition' in item),false);
   const closedAfterRetire=await closeRun(restarted.id);
   assert.equal(closedAfterRetire.status,'closed');assert.equal(closedAfterRetire.revision,emittedAfterRetire.revision+1);assert.ok(closedAfterRetire.closedAt);
   assert.deepEqual(await readRun(restarted.id),closedAfterRetire);
   assert.deepEqual((await storedRun(restarted.id)).record,closedAfterRetire);
   assert.deepEqual((await readRunView(restarted.id)).appSnapshot,app1);
   assert.equal((await storedRun(restarted.id)).status,'closed');
   await fail(call('POST','/api/application/runs/start',{appId:app1.id}),422,'APPLICATION_APP_RETIRED');
   const finalRows=await runsInDb();
   assert.equal(finalRows.filter((row:any)=>row.account_id===operatorAccountId&&row.app_id===app1.id&&row.status==='active').length,0);
   assert.equal(finalRows.filter((row:any)=>row.account_id===operatorAccountId&&row.app_id===app1.id).length,2);
  });
  await t.test('legacy published apps are lazily snapshotted as version 1 and legacy runs keep working',async()=>{
   assert.ok(operatorAccountId,'operator account must exist');
   const legacyId=randomUUID(),legacyRaw:any=structuredClone(app1);
   delete legacyRaw.publishedVersion;delete legacyRaw.publishedDefinitionVersion;legacyRaw.id=legacyId;legacyRaw.name='Legacy orders review';
   await admin`insert into metaontoos_application.apps(workspace_id,id,record) values(${config.workspaceId},${legacyId}::uuid,${admin.json(legacyRaw)})`;
   // A legacy published app has no version row yet and its live record is untouched until a run starts.
   assert.deepEqual(await ok(call('GET',`/api/application/apps/${legacyId}/versions`)),{appId:legacyId,items:[]});
   assert.deepEqual(await storedApp(legacyId),legacyRaw);
   const now=new Date().toISOString();
   // A pre-version run record carries no appVersion and only appDefinition: it stays readable without a snapshot.
   const legacyRunId=randomUUID();
   const legacyRunRecord:any={id:legacyRunId,appId:legacyId,appName:legacyRaw.name,appRevision:1,appDefinition:legacyRaw.publishedDefinition,status:'active',revision:0,startedAt:now,updatedAt:now,closedAt:null,eventCount:0,lastTrigger:null,events:[]};
   await admin`insert into metaontoos_application.runs(workspace_id,id,account_id,app_id,status,record) values(${config.workspaceId},${legacyRunId}::uuid,${operatorAccountId}::uuid,${legacyId}::uuid,'active',${admin.json(legacyRunRecord)})`;
   const legacyView=await readRunView(legacyRunId);
   assert.deepEqual(Object.keys(legacyView),['run']);assert.deepEqual(legacyView.run,legacyRunRecord);assert.equal('appVersion' in legacyView.run,false);
   const legacyListed=await listRuns({limit:50,appId:legacyId});
   assert.equal(legacyListed.items.length,1);assert.equal(legacyListed.items[0].appVersion,null);assert.equal('appSnapshot' in legacyListed.items[0],false);
   // Without a snapshot a legacy run may only replay rules while its definition hash still matches the live app row.
   const legacyEvent=await emitEvent(legacyRunId,{trigger:'app-open'});
   assert.equal(legacyEvent.eventCount,1);assert.equal('appVersion' in legacyEvent,false);assert.deepEqual(legacyEvent.events[0].rules,rulesByTrigger['app-open']);
   assert.equal((await closeRun(legacyRunId)).status,'closed');
   assert.deepEqual((await storedRun(legacyRunId)).record,{...legacyRunRecord,status:'closed',closedAt:(await storedRun(legacyRunId)).record.closedAt,revision:2,updatedAt:(await storedRun(legacyRunId)).record.updatedAt,eventCount:1,lastTrigger:'app-open',events:legacyEvent.events});
   // A legacy-format active run whose definition drifted cannot recover its startup rules and fails closed.
   const legacyOtherId=randomUUID(),legacyOtherRaw={...structuredClone(legacyRaw),id:legacyOtherId,name:'Legacy orders review drifted'};
   await admin`insert into metaontoos_application.apps(workspace_id,id,record) values(${config.workspaceId},${legacyOtherId}::uuid,${admin.json(legacyOtherRaw)})`;
   const legacyStaleId=randomUUID(),staleDefinition='e'.repeat(64);assert.notEqual(staleDefinition,legacyRaw.publishedDefinition);
   const legacyStaleRecord={...legacyRunRecord,id:legacyStaleId,appId:legacyOtherId,appName:legacyOtherRaw.name,appDefinition:staleDefinition};
   await admin`insert into metaontoos_application.runs(workspace_id,id,account_id,app_id,status,record) values(${config.workspaceId},${legacyStaleId}::uuid,${operatorAccountId}::uuid,${legacyOtherId}::uuid,'active',${admin.json(legacyStaleRecord)})`;
   await fail(call('POST',`/api/application/runs/${legacyStaleId}/events`,{trigger:'app-open'}),409,'APPLICATION_APP_STALE');
   assert.deepEqual((await storedRun(legacyStaleId)).record,legacyStaleRecord);
   assert.deepEqual(Object.keys(await readRunView(legacyStaleId)),['run']);
   // Starting a run for the legacy published app creates version 1 once, writes publishedVersion back, and pins the run to it.
   const expectedLegacyPublished={...legacyRaw,publishedVersion:1,publishedDefinitionVersion:1};
   const legacyStart=await startRunView(legacyId);
   assert.equal(legacyStart.run.appVersion,1);assert.equal(legacyStart.run.appDefinition,legacyRaw.publishedDefinition);assert.equal(legacyStart.run.appName,legacyRaw.name);
   assert.deepEqual(legacyStart.appSnapshot,expectedLegacyPublished);
   assert.deepEqual((await readRunView(legacyStart.run.id)).appSnapshot,expectedLegacyPublished);
   assert.deepEqual(await storedApp(legacyId),{...legacyRaw,publishedVersion:1});
   const legacyVersions=await admin`select version, record from metaontoos_application.versions where workspace_id=${config.workspaceId} and app_id=${legacyId}::uuid order by version`;
   assert.equal(legacyVersions.length,1);assert.equal(legacyVersions[0].version,1);assert.deepEqual(legacyVersions[0].record.snapshot,expectedLegacyPublished);
   assert.equal(legacyVersions[0].record.definition,legacyRaw.publishedDefinition);assert.equal(legacyVersions[0].record.definitionVersion,1);
   // Starting again reuses both the active run and version 1 (no duplicate version rows or numbering gaps).
   const legacyResume=await startRunView(legacyId);
   assert.equal(legacyResume.run.id,legacyStart.run.id);assert.deepEqual(legacyResume.appSnapshot,expectedLegacyPublished);
   assert.equal((await admin`select count(*)::int as n from metaontoos_application.versions where workspace_id=${config.workspaceId} and app_id=${legacyId}::uuid`)[0].n,1);
   // Drift after starting never interrupts the pinned legacy-app run, while a new start is rejected as stale.
   const legacyOriginal=await storedApp(legacyId),legacyFake='d'.repeat(64);assert.notEqual(legacyFake,legacyOriginal.publishedDefinition);
   try{
    await admin`update metaontoos_application.apps set record=jsonb_set(record,'{publishedDefinition}',to_jsonb(${legacyFake}::text)) where workspace_id=${config.workspaceId} and id=${legacyId}::uuid`;
    const pinnedAfterDrift=await emitEvent(legacyStart.run.id,{trigger:'app-open'});
    assert.equal(pinnedAfterDrift.eventCount,1);assert.equal(pinnedAfterDrift.appVersion,1);assert.deepEqual(pinnedAfterDrift.events[0].rules,rulesByTrigger['app-open']);
    assert.deepEqual((await readRunView(legacyStart.run.id)).appSnapshot,expectedLegacyPublished);
    await fail(call('POST','/api/application/runs/start',{appId:legacyId}),409,'APPLICATION_APP_STALE');
    await fail(call('POST',`/api/application/runs/${legacyStaleId}/events`,{trigger:'app-open'}),409,'APPLICATION_APP_STALE');
   }finally{
    await admin`update metaontoos_application.apps set record=${admin.json(legacyOriginal)} where workspace_id=${config.workspaceId} and id=${legacyId}::uuid`;
   }
   assert.deepEqual(await storedApp(legacyId),legacyOriginal);
   const legacyClosedAfterDrift=await closeRun(legacyStart.run.id);
   assert.equal(legacyClosedAfterDrift.status,'closed');assert.equal(legacyClosedAfterDrift.revision,2);assert.equal(legacyClosedAfterDrift.eventCount,1);
   assert.deepEqual((await readRunView(legacyStart.run.id)).appSnapshot,expectedLegacyPublished);
  });
 }finally{
  await app.close();await repo.close();await provider.close();
  await admin.begin(async tx=>{
   for(const table of ['metaontoos_application.versions','metaontoos_application.runs','metaontoos_application.apps','metaontoos_application.receipts','metaontoos_application.audit','metaontoos_application.proposals','metaontoos_data.object_state','metaontoos_data.asset_settings','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_ontology.draft_history','metaontoos_ontology.model_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.history','metaontoos_shared.secrets']){
    if((await tx`select to_regclass(${table}) as present`)[0].present)await tx`delete from ${tx(table)} where workspace_id=${config.workspaceId}`;
   }
   await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;
  });await admin.end();
 }
});
