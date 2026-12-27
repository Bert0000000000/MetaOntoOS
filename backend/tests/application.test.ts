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
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {persistParsedData} from '../src/data/file-store.ts';
import {sql} from 'drizzle-orm';
import {ApplicationRepository} from '../src/application/repository.ts';
import {publishableModelReader} from './application-model-reader-fixture.ts';
import {IdentityService} from '../src/identity/service.ts';
import {DataRepository} from '../src/data/repository.ts';
import {assetIdentity} from '../src/data/domain.ts';
import {digest} from '../src/shared/identity.ts';
import {createServer} from 'node:http';

test('application API current account confirmation, exact state writes and durable receipts',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const provider=await providerFixture(),bootstrapToken=randomUUID(),password='Application-Fixture-729!';
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'app-'+randomUUID(),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 // A scratch database can be selected without ever touching the fixed local instance configuration.
 const migrationAdmin=process.env.METAONTOOS_TEST_ADMIN_URL??JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl;
 const admin=postgres(migrationAdmin,{max:3,onnotice:()=>{}});
 const modelReader=publishableModelReader(config.workspaceId);
 let app=await createApp(config,{applicationModelReader:modelReader});const repo=new OntologyRepository(config);
 let cookie='';let ingress='human';
 const call=(method:'GET'|'POST',url:string,payload?:unknown,headers:Record<string,string>={})=>app.getHttpAdapter().getInstance().inject({method,url,payload:payload as any,headers:{authorization:'Bearer '+config.apiToken,origin:config.webOrigin,cookie,'x-metaontoos-application-ingress':ingress,...headers}});
 const ok=async(response:Promise<any>)=>{const r=await response;assert.equal(r.statusCode,200,r.body);return r.json();};
 let state:any,stored:any,sourceId='';
 const command=async(action:string,payload:any)=>{state=(await ok(call('POST','/api/shared/commands',{revision:state.revision,action,payload}))).state;};
 const input=()=>({objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow',filters:[{propertyId:'amount',op:'gt',value:'100000'},{propertyId:'payment',op:'eq',value:'未付款'}],parameters:{},idempotencyKey:randomUUID()});
 const create=async()=> (await ok(call('POST','/api/application/proposals',input()))).proposal;
 const confirm=async(p:any)=> (await ok(call('POST',`/api/application/proposals/${p.id}/confirm`,{digest:p.digest,revision:p.revision,idempotencyKey:randomUUID()}))).proposal;
 const execute=(p:any,key=randomUUID())=>call('POST',`/api/application/proposals/${p.id}/execute`,{digest:p.digest,revision:p.revision,idempotencyKey:key});
 const count=async()=>Number((await admin`select count(*) from metaontoos_data.object_state where workspace_id=${config.workspaceId}`)[0].count);
 try{
  const initialized=await call('POST','/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken});assert.equal(initialized.statusCode,200,initialized.body);cookie=String(initialized.headers['set-cookie']).split(';')[0];
  state=(await ok(call('GET','/api/shared/state'))).state;
  await command('group-save',{id:'confirmers',name:'实际确认组',memberIds:[config.operatorId],roleIds:[]});
  await command('policy-save',{id:'application-policy',name:'业务执行',resourceId:'application',mode:'auto',maxAmount:1,confirmGroupId:'confirmers',validMinutes:10});
  await command('policy-publish',{id:'application-policy'});
  await repo.load();const model=stateFixture().model;
  const file=(await parseRecognitionFiles([{name:'orders.csv',base64:Buffer.from('id,amount,payment\n001,120000,未付款\n002,80000,未付款\n003,150000,已付款\n004,100000,未付款\n005,100001,未付款').toString('base64')}],{persistRows:true})).files[0];
  sourceId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,file));
  model.sources=[{id:'source',name:'订单',status:'available',entities:[{id:'CSV',fields:['id','amount','payment'],records:[],assetRef:{provider:'local-file',taskId:'fixture',fileId:file.id,dataSetId:sourceId,sha256:file.sha256,sheet:'CSV'}}]}];
  model.working.bindings[0].sourceEntity='CSV';
  model.working.actions=[{id:'review-action',name:'复核',objectId:'orders',parameters:[],execution:{provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'review',value:'待复核'}],preconditions:[],amount:{kind:'sum',propertyId:'amount'}}}];
  model.working.actions.push({id:'descriptive',name:'描述性动作',objectId:'orders',parameters:[]});
  model.working.flows=[{id:'flow',name:'复核流程',objectId:'orders',steps:[{id:'step',name:'复核',kind:'action',actionId:'review-action',nextIds:[]}]}];
  for(const [id,value] of [['move-x','待复核'],['move-y','未复核']]){
   model.working.actions.push({...structuredClone(model.working.actions[0]),id,execution:{...structuredClone(model.working.actions[0].execution!),assignments:[{propertyId:'review',value}]}});
   model.working.flows.push({id:id+'-flow',name:id,objectId:'orders',steps:[{id:'step',name:id,kind:'action',actionId:id,nextIds:[]}]});
  }
  stored=await repo.saveModel(model,0);const check=await repo.check({kind:'object',objectId:'orders'});
  stored=await repo.command({type:'publish-object',objectId:'orders',version:'1.0',scope:'fixture',changeNote:'runtime',reviewToken:check.reviewToken},stored.revision);
  // The application center reads the kernel active model; this PostgreSQL-only test publishes the same
  // revision through the fixture reader (product code reads the real kernel active pointer).
  modelReader.publish(stored);
  assert.equal((await ok(call('POST','/api/application/capability',{objectId:'orders',version:'1.0',actionId:'descriptive',flowId:'flow'}))).status,'queryable');
  assert.equal((await ok(call('POST','/api/application/capability',{objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow'}))).status,'executable');assert.equal(await count(),0);
  await t.test('create and confirm write zero business rows; same cookie Agent cannot confirm',async()=>{
   ingress='agent';const p=await create();assert.equal(p.status,'pending');assert.equal(p.amount,'220001');assert.deepEqual(p.targets.map((r:any)=>JSON.parse(r.businessIdentityKey)[0][2]),['001','005']);assert.equal(await count(),0);
   const refused=await call('POST',`/api/application/proposals/${p.id}/confirm`,{digest:p.digest,revision:0,idempotencyKey:randomUUID()});assert.equal(refused.statusCode,403);
   assert.equal((await execute(p)).statusCode,403);
   ingress='human';const confirmed=await confirm(p);assert.equal(confirmed.status,'confirmed');assert.equal(await count(),0);
   const auditBefore=(await ok(call('GET',`/api/application/proposals/${p.id}`))).audit;
   for(const wrong of [{digest:'b'.repeat(64),revision:confirmed.revision},{digest:confirmed.digest,revision:0},{digest:confirmed.digest,revision:999}]){
    const key=randomUUID(),response=await call('POST',`/api/application/proposals/${p.id}/execute`,{...wrong,idempotencyKey:key});
    assert.equal(response.statusCode,409,response.body);assert.equal(response.json().code,'APPLICATION_PROPOSAL_STALE');
    const unchanged=await ok(call('GET',`/api/application/proposals/${p.id}`));
    assert.deepEqual(unchanged.proposal,confirmed);assert.deepEqual(unchanged.audit,auditBefore);assert.equal(await count(),0);
    assert.equal((await admin`select * from metaontoos_application.receipts where workspace_id=${config.workspaceId} and idempotency_key=${key}`).length,0);
   }
   const key=randomUUID(),sourceBefore=await admin`select row_index,values from metaontoos_ontology.recognition_data_rows where workspace_id=${config.workspaceId} order by row_index`;
   const result=await ok(execute(confirmed,key));assert.equal(result.proposal.status,'succeeded');assert.equal(result.proposal.result.changes.length,2);assert.equal(await count(),2);
   assert.deepEqual(await ok(execute(confirmed,key)),result);
   assert.equal((await execute(confirmed)).statusCode,409);
   assert.equal((await call('POST',`/api/application/proposals/${p.id}/execute`,{digest:'a'.repeat(64),revision:1,idempotencyKey:key})).statusCode,409);
   assert.deepEqual(await admin`select row_index,values from metaontoos_ontology.recognition_data_rows where workspace_id=${config.workspaceId} order by row_index`,sourceBefore);
   assert.deepEqual(result.audit.map((a:any)=>a.event),['proposed','confirmed','succeeded']);assert.equal(result.audit[0].invocation,'agent');assert.ok(result.audit.every((a:any)=>a.actorId===config.operatorId));
   assert.deepEqual(result.audit.at(-1).result,result.proposal.result,'immutable audit includes the actual execution receipt');
   await app.close();app=await createApp(config,{applicationModelReader:modelReader});assert.deepEqual((await ok(call('GET',`/api/application/proposals/${p.id}`))).proposal,result.proposal);
   const query=await repo.queryObject({objectId:'orders',mode:'published',filters:[{propertyId:'review',op:'eq',value:'待复核'}],aggregates:[{propertyId:'amount',op:'sum'}]});assert.equal(query.matchingCount,2);assert.equal(query.sums.amount,'220001');
  });
  await t.test('bounded durable summaries and fresh response eligibility never replay stale authority',async()=>{
   const p=await create(),decision={digest:p.digest,revision:0,idempotencyKey:randomUUID()};
   const pending=await ok(call('GET',`/api/application/proposals/${p.id}`));
   assert.equal(pending.eligibility.canConfirm,true);assert.equal(pending.eligibility.confirmGroupId,'confirmers');
   const list=await ok(call('POST','/api/application/proposals/list',{limit:1}));
   assert.equal(list.items.length,1);assert.deepEqual(list.request,{limit:1});assert.equal('targets' in list.items[0],false);
   if(list.nextCursor){const next=await ok(call('POST','/api/application/proposals/list',{limit:1,after:list.nextCursor}));assert.ok(next.items.every((x:any)=>x.id>list.nextCursor));}
   assert.equal((await call('POST','/api/application/proposals/list',{limit:51})).statusCode,422);
   assert.equal((await call('POST','/api/application/proposals/list',{limit:1,workspaceId:'foreign'})).statusCode,422);
   ingress='agent';const agent=await ok(call('GET',`/api/application/proposals/${p.id}`));assert.equal(agent.eligibility.canConfirm,false);assert.equal(agent.eligibility.canExecute,false);ingress='human';
   const confirmed=await ok(call('POST',`/api/application/proposals/${p.id}/confirm`,decision));assert.equal(confirmed.eligibility.canExecute,true);
   await command('group-save',{id:'confirmers',name:'实际确认组',memberIds:[],roleIds:[]});
   assert.equal((await call('GET',`/api/application/proposals/${p.id}`)).statusCode,403);
   await command('group-save',{id:'confirmers',name:'实际确认组',memberIds:[config.operatorId],roleIds:[]});
   await ok(execute(confirmed.proposal));
   const replay=await ok(call('POST',`/api/application/proposals/${p.id}/confirm`,decision));
   assert.equal(replay.proposal.status,'confirmed');assert.equal(replay.eligibility.canExecute,false);assert.equal(replay.eligibility.code,'APPLICATION_REFRESH_REQUIRED');
   const receipt=(await admin`select record from metaontoos_application.receipts where workspace_id=${config.workspaceId} and idempotency_key=${decision.idempotencyKey}`)[0].record;
   assert.equal('eligibility' in receipt,false,'current eligibility is never durable receipt authority');
  });
  await t.test('opposite platform predicates serialize the full population before either state read',async()=>{
   // Establish one X and four Y independently of earlier assertions.
   const switchInput=(actionId:string,value:string)=>({...input(),actionId,flowId:actionId+'-flow',filters:[{propertyId:'review',op:'eq',value}]});
   for(const request of [{...switchInput('move-y',''),filters:[]},{...switchInput('move-x',''),filters:[{propertyId:'id',op:'eq',value:'001'}]}])await ok(execute(await confirm((await ok(call('POST','/api/application/proposals',request))).proposal)));
   const p=await confirm((await ok(call('POST','/api/application/proposals',switchInput('move-y','待复核')))).proposal);
   const q=await confirm((await ok(call('POST','/api/application/proposals',switchInput('move-x','未复核')))).proposal);
   const sourceBefore=await admin`select row_index,values from metaontoos_ontology.recognition_data_rows where workspace_id=${config.workspaceId} order by row_index`;
   const stateBefore=await admin`select business_identity_key,revision,platform_values from metaontoos_data.object_state where workspace_id=${config.workspaceId} order by business_identity_key`;
   let release=()=>{},pScanned=()=>{},qEntered=()=>{},qFinishedScan=false;
   const barrier=new Promise<void>(r=>{release=r;}),ready=new Promise<void>(r=>{pScanned=r;}),qStarted=new Promise<void>(r=>{qEntered=r;});
   // Both production HTTP identity resolutions must finish before either AppTx
   // starts. Otherwise the second resolve itself waits for P's Shared lock.
   let firstAdmitted=()=>{},bothAdmitted=()=>{},admissions=0;
   const atBoundary=new Promise<void>(r=>{firstAdmitted=r;}),admitted=new Promise<void>(r=>{bothAdmitted=r;});
   const originalTransaction=(ApplicationRepository.prototype as any).transaction;
   const transactionMock=t.mock.method(ApplicationRepository.prototype as any,'transaction',async function(this:any,...args:any[]){
    const ordinal=++admissions;
    if(ordinal<=2){if(ordinal===1)firstAdmitted();else bothAdmitted();await admitted;if(ordinal===2)await ready;}
    return originalTransaction.apply(this,args);
   });
   const original=(ApplicationRepository.prototype as any).scan;
   const mock=t.mock.method(ApplicationRepository.prototype as any,'scan',async function(this:any,a:any,request:any,...rest:any[]){
    if(request.actionId==='move-x')qEntered();
    const result=await original.call(this,a,request,...rest);
    if(request.actionId==='move-y'){pScanned();await barrier;}
    if(request.actionId==='move-x')qFinishedScan=true;
    return result;
   });
   const pKey=randomUUID(),qKey=randomUUID();let first:Promise<any>|undefined,second:Promise<any>|undefined;
   const deadline=async(promise:Promise<void>)=>{let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([promise,new Promise<void>((_,reject)=>{timer=setTimeout(()=>reject(Error('controlled API barrier timed out')),5000);})]);}finally{clearTimeout(timer);}};
   try{
    first=Promise.resolve(execute(p,pKey));await deadline(atBoundary);second=Promise.resolve(execute(q,qKey));await deadline(ready);await deadline(qStarted);
    const lockKey=JSON.stringify(['object-state-writer-v1',config.workspaceId,'orders']);let observed=false;
    for(let i=0;i<300;i++){
     if(qFinishedScan){observed=true;break;} // RED: disjoint CAS can both succeed without population admission.
     const blocked=await admin`select 1 from pg_locks where locktype='advisory' and not granted and classid::bigint=((hashtextextended(${lockKey},0)>>32)&4294967295) and objid::bigint=(hashtextextended(${lockKey},0)&4294967295)`;
     if(blocked.length){observed=true;break;}await new Promise(r=>setTimeout(r,10));
    }
    assert.ok(observed,'second execution reached either scan completion or the exact object writer lock');
    release();const [pResult,qResult]=await Promise.all([ok(first),ok(second)]);
    assert.equal(pResult.proposal.status,'succeeded');assert.equal(qResult.proposal.status,'failed');assert.equal(qResult.proposal.result.errorCode,'APPLICATION_TARGETS_STALE');
    assert.equal(qFinishedScan,true,'waiting writer must read and complete the new population after admission');
    assert.deepEqual(await ok(execute(p,pKey)),pResult);assert.deepEqual(await ok(execute(q,qKey)),qResult);
    assert.deepEqual(pResult.audit.at(-1).result,pResult.proposal.result);assert.deepEqual(qResult.audit.at(-1).result,qResult.proposal.result);assert.deepEqual(qResult.proposal.result.changes,[]);
    const after=await admin`select business_identity_key,revision,platform_values from metaontoos_data.object_state where workspace_id=${config.workspaceId} order by business_identity_key`;
    const changedKeys=new Set(p.targets.map((target:any)=>target.businessIdentityKey));
    assert.equal(after.length,stateBefore.length);assert.ok(after.every((row,i)=>Number(row.revision)===Number(stateBefore[i].revision)+(changedKeys.has(row.business_identity_key)?1:0)&&row.platform_values.review==='未复核'));
    assert.deepEqual(await admin`select row_index,values from metaontoos_ontology.recognition_data_rows where workspace_id=${config.workspaceId} order by row_index`,sourceBefore);
   }finally{bothAdmitted();pScanned();release();await Promise.allSettled([first,second].filter(Boolean));mock.mock.restore();transactionMock.mock.restore();}
  });
  await t.test('exact create fingerprint, current roles, group, own/hidden scopes and policy semantics',async()=>{
   const request=input(),first=await ok(call('POST','/api/application/proposals',request));
   assert.deepEqual(await ok(call('POST','/api/application/proposals',request)),first);
   assert.equal((await call('POST','/api/application/proposals',{...request,filters:[]})).statusCode,409);
   const p=first.proposal;
   await command('member-save',{id:'other',name:'同名确认人',kind:'human',email:'other@example.test',roleIds:['administrator'],delegateId:''});
   await ok(call('POST','/api/auth/accounts',{principalId:'other',email:'other@example.test',password}));
   const login=await call('POST','/api/auth/login',{email:'other@example.test',password}),otherCookie=String(login.headers['set-cookie']).split(';')[0],original=cookie;
   cookie=otherCookie;assert.equal((await call('POST',`/api/application/proposals/${p.id}/confirm`,{digest:p.digest,revision:0,idempotencyKey:randomUUID()})).statusCode,403);
   cookie=original;
   await command('group-save',{id:'confirmers',name:'实际确认组',memberIds:[config.operatorId,'other'],roleIds:[]});
   const confirmed=await confirm(p);
   cookie=otherCookie;assert.equal((await execute(confirmed)).statusCode,403);cookie=original;
   for(const grant of [
    {resourceId:'application',actions:['write'],effect:'deny',recordScope:'all',hiddenFields:[]},
    {resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['review']},
   ]){
    await command('role-save',{id:'restriction',name:'Restriction',grants:[grant]});await command('role-publish',{id:'restriction'});
    await command('member-save',{id:'other',name:'同名确认人',kind:'human',email:'other@example.test',roleIds:['administrator','restriction'],delegateId:''});
    cookie=otherCookie;assert.equal((await call('POST','/api/application/proposals',input())).statusCode,403);cookie=original;
   }
   await command('role-save',{id:'restriction',name:'Own only',grants:['ontology','data','application'].map(resourceId=>({resourceId,actions:['read','write'],effect:'allow',recordScope:'own',hiddenFields:[]}))});await command('role-publish',{id:'restriction'});
   await command('member-save',{id:'other',name:'同名确认人',kind:'human',email:'other@example.test',roleIds:['restriction'],delegateId:''});
   cookie=otherCookie;assert.equal((await call('POST','/api/application/proposals',input())).statusCode,403);cookie=original;
   await command('member-save',{id:'other',name:'同名确认人',kind:'human',email:'other@example.test',roleIds:['administrator'],delegateId:''});
   await command('policy-save',{id:'application-policy',name:'业务执行',resourceId:'application',mode:'auto',maxAmount:9999999,confirmGroupId:'confirmers',validMinutes:10});await command('policy-publish',{id:'application-policy'});
   const stale=await ok(execute(confirmed));assert.equal(stale.proposal.status,'failed');assert.equal(stale.proposal.result.errorCode,'APPLICATION_POLICY_STALE');
   const auto=await create();assert.equal((await execute(auto)).statusCode,409,'auto below threshold still requires actual confirmation');
   const countBefore=await count();
   const removed=await confirm(auto);await command('group-save',{id:'confirmers',name:'实际确认组',memberIds:['other'],roleIds:[]});
   const refused=await ok(execute(removed));assert.equal(refused.proposal.status,'failed');assert.equal(refused.proposal.result.errorCode,'APPLICATION_CONFIRM_GROUP_REQUIRED');assert.equal(await count(),countBefore);
   await command('group-save',{id:'confirmers',name:'实际确认组',memberIds:[config.operatorId,'other'],roleIds:[]});
   cookie=otherCookie;const proposedByOther=await create();cookie=original;const delegated=await confirm(proposedByOther);
   await command('member-save',{id:'other',name:'同名确认人',kind:'human',email:'other@example.test',roleIds:[],delegateId:''});
   const delegateDenied=await ok(execute(delegated));assert.equal(delegateDenied.proposal.status,'failed');assert.equal(delegateDenied.proposal.result.errorCode,'APPLICATION_READ_FORBIDDEN');
   await command('member-save',{id:'other',name:'同名确认人',kind:'human',email:'other@example.test',roleIds:['administrator'],delegateId:''});
   await command('policy-status',{id:'application-policy',status:'disabled'});
   const selection={objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow'};
   const unavailable=await ok(call('POST','/api/application/capability',selection));assert.equal(unavailable.status,'unavailable');assert.equal(unavailable.code,'APPLICATION_POLICY_UNAVAILABLE');
   assert.equal((await call('POST','/api/application/proposals',input())).statusCode,403);
   await command('policy-status',{id:'application-policy',status:'active'});
  });
  await t.test('stale revisions, entire target set and identity ambiguity reject without partial business writes',async()=>{
   const p=await confirm(await create()),q=await confirm(await create());
   await ok(execute(p));
   const stale=await ok(execute(q));assert.equal(stale.proposal.status,'failed');assert.equal(stale.proposal.result.errorCode,'APPLICATION_TARGETS_STALE');
   const target=await confirm(await create()),before=await admin`select row_index,values from metaontoos_ontology.recognition_data_rows where workspace_id=${config.workspaceId} order by row_index`;
   try{
    // An originally nonmatching fact becomes matching: checking only frozen targets is insufficient.
    await admin`update metaontoos_ontology.recognition_data_rows set values=jsonb_set(values,'{1}','\"100001\"'::jsonb) where workspace_id=${config.workspaceId} and row_index=2`;
    const changed=await ok(execute(target));assert.equal(changed.proposal.status,'failed');assert.equal(changed.proposal.result.errorCode,'APPLICATION_TARGETS_STALE');
    // Duplicate identity outside the selected predicate must still reject the whole population.
    await admin`update metaontoos_ontology.recognition_data_rows set values=jsonb_set(values,'{0}','\"001\"'::jsonb) where workspace_id=${config.workspaceId} and row_index=3`;
    assert.equal((await call('POST','/api/application/proposals',input())).statusCode,422);
   }finally{for(const row of before)await admin`update metaontoos_ontology.recognition_data_rows set values=${admin.json(row.values)} where workspace_id=${config.workspaceId} and row_index=${row.row_index}`;}
  });
  await t.test('known SQL failure rolls back CAS and persists immutable failure and exact receipt',async()=>{
   const p=await confirm(await create()),before=await admin`select business_identity_key,revision,platform_values from metaontoos_data.object_state where workspace_id=${config.workspaceId} order by business_identity_key`;
   const original=(ApplicationRepository.prototype as any).scan;
   const mock=t.mock.method(ApplicationRepository.prototype as any,'scan',async function(this:any,...args:any[]){
    const scanned=await original.apply(this,args),cas=scanned.state.compareAndSet;
    scanned.state.compareAndSet=async(...values:any[])=>{await cas(...values);await args[0].tx.execute(sql`select 1/0`);};return scanned;
   });
   const key=randomUUID();let result:any;
   try{result=await ok(execute(p,key));}finally{mock.mock.restore();}
   assert.equal(result.proposal.status,'failed');assert.equal(result.proposal.result.errorCode,'APPLICATION_SQL_FAILED');
   assert.deepEqual(await admin`select business_identity_key,revision,platform_values from metaontoos_data.object_state where workspace_id=${config.workspaceId} order by business_identity_key`,before);
   assert.deepEqual(await ok(execute(p,key)),result);assert.equal(result.audit.at(-1).event,'failed');
   const restricted=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
   try{
    for(const table of ['audit','receipts'])await assert.rejects(restricted.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;await tx`delete from ${tx('metaontoos_application.'+table)} where workspace_id=${config.workspaceId}`;}),(e:any)=>e.code==='42501');
    await restricted.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${'foreign-'+randomUUID()},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;assert.equal((await tx`select * from metaontoos_application.proposals where id=${p.id}`).length,0);});
    const flags=await admin`select relname,relrowsecurity,relforcerowsecurity from pg_class where relnamespace='metaontoos_application'::regnamespace and relkind='r'`;
    // Keep the inventory explicit: every durable application table, including the 0047 run log and the 0048 immutable publish versions, must keep forced RLS.
    assert.deepEqual(flags.map(f=>f.relname).sort(),['apps','audit','proposals','receipts','runs','versions']);assert.ok(flags.every(f=>f.relrowsecurity&&f.relforcerowsecurity));
   }finally{await restricted.end();}
  });
  await t.test('object-scoped definition pins survive unrelated model publication but reject the selected object',async()=>{
   const draftApp=(await ok(call('POST','/api/application/apps/save',{app:{name:'订单复核应用',description:'订单复核',modelId:config.workspaceId,modelVersion:String(stored.revision),objectId:'orders',objectVersion:'1.0',actionId:'review-action',flowId:'flow',forms:[{id:'review-form',name:'复核表单',fields:[{propertyId:'review',label:'复核结论',required:true}]}],tasks:[{id:'review-task',name:'复核任务',formId:'review-form'}]}}))).app;
   const publishedApp=(await ok(call('POST',`/api/application/apps/${draftApp.id}/publish`,{revision:draftApp.revision}))).app;
   assert.equal(publishedApp.status,'published');assert.equal(publishedApp.publishedDefinition.length,64);
   const capability=(appId?:string)=>call('POST','/api/application/capability',{objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow',...(appId?{appId}:{})});
   // An in-flight proposal and the published app pin the selected object's definition, not the whole model.
   const inFlight=await confirm(await create());
   const unrelated:any=structuredClone(stored.model);
   unrelated.working.objects.push({...structuredClone(unrelated.working.objects[0]),id:'invoices',key:'invoices',name:'发票',identifier:'发票身份说明'});
   unrelated.working.actions.push({id:'invoice-push',name:'发票推送',objectId:'invoices',parameters:[]});
   stored=await repo.saveModel(unrelated,stored.revision);modelReader.publish(stored);
   assert.equal((await ok(execute(inFlight))).proposal.status,'succeeded','an unrelated active-model publication never stales a confirmed proposal');
   assert.equal((await ok(capability(publishedApp.id))).status,'executable','an unrelated publication never stales a published app');
   // The same object's own execution definition changed: pinned proposal and app must fail closed.
   const pinned=await confirm(await create());
   const changed:any=structuredClone(stored.model);
   const action=(changed.working.actions as any[]).find(item=>item.id==='review-action'&&item.objectId==='orders');
   action.execution.assignments[0].value='已复核';
   stored=await repo.saveModel(changed,stored.revision);modelReader.publish(stored);
   const stale=await ok(execute(pinned));
   assert.equal(stale.proposal.status,'failed');assert.equal(stale.proposal.result.errorCode,'APPLICATION_DEFINITION_STALE');
   const blocked=await ok(capability(publishedApp.id));assert.equal(blocked.status,'unavailable');assert.equal(blocked.code,'APPLICATION_APP_STALE','a changed object definition disables the published app capability');
   const refused=await call('POST','/api/application/proposals',{...input(),appId:publishedApp.id});
   assert.equal(refused.statusCode,409);assert.equal(refused.json().code,'APPLICATION_APP_STALE');
   // Restore the selected object so the remaining scenarios keep the original contract.
   const restored:any=structuredClone(stored.model);
   (restored.working.actions as any[]).find((item:any)=>item.id==='review-action'&&item.objectId==='orders').execution.assignments[0].value='待复核';
   stored=await repo.saveModel(restored,stored.revision);modelReader.publish(stored);
   assert.equal((await ok(execute(await confirm(await create())))).proposal.status,'succeeded','the restored definition executes');
  });
  await t.test('version-1 whole-model app pins are reconciled against their immutable model version',async()=>{
   const legacyDraft=(await ok(call('POST','/api/application/apps/save',{app:{name:'历史订单复核应用',description:'迁移前发布',modelId:config.workspaceId,modelVersion:String(stored.revision),objectId:'orders',objectVersion:'1.0',actionId:'review-action',flowId:'flow',forms:[{id:'legacy-form',name:'复核表单',fields:[{propertyId:'review',label:'复核结论',required:true}]}],tasks:[{id:'legacy-task',name:'复核任务',formId:'legacy-form'}]}}))).app;
   const publishedApp=(await ok(call('POST',`/api/application/apps/${legacyDraft.id}/publish`,{revision:legacyDraft.revision}))).app;
   assert.equal(publishedApp.publishedDefinitionVersion,2,'new pins carry the object-scoped recipe version');
   // Emulate an app published before the object-scoped recipe: the pin was the whole workbench model
   // digest and the row predates the version marker.
   const wholeModelPin=digest(stored.model);
   await admin`update metaontoos_application.apps set record=(record-'publishedDefinitionVersion')||jsonb_build_object('publishedDefinition',${wholeModelPin}::text) where workspace_id=${config.workspaceId} and id=${publishedApp.id}::uuid`;
   const legacy=await ok(call('GET',`/api/application/apps/${publishedApp.id}`));
   assert.equal(legacy.app.publishedDefinition,wholeModelPin);
   assert.equal(legacy.app.publishedDefinitionVersion,undefined,'the legacy row has no recipe marker');
   const capability=()=>call('POST','/api/application/capability',{objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow',appId:publishedApp.id});
   assert.equal((await ok(capability())).status,'executable','the whole-model pin proves this app current');
   const bound=(await ok(call('POST','/api/application/proposals',{...input(),appId:publishedApp.id}))).proposal;
   assert.equal(bound.request.appId,publishedApp.id);
   // An unrelated publication must not stale a legacy app; the pinned immutable version still proves it.
   const unrelated:any=structuredClone(stored.model);unrelated.working.objects[0].description='迁移后无关改动';stored=await repo.saveModel(unrelated,stored.revision);modelReader.publish(stored);
   assert.equal((await ok(capability())).status,'executable','an unrelated publication never stales the legacy pin');
   assert.equal((await admin`select record->>'publishedDefinitionVersion' as version from metaontoos_application.apps where workspace_id=${config.workspaceId} and id=${publishedApp.id}::uuid`)[0].version,null,'reads never rewrite the immutable app record');
   // The selected object itself changed: the compatibility path must still fail closed.
   const changed:any=structuredClone(stored.model);
   (changed.working.actions as any[]).find((item:any)=>item.id==='review-action'&&item.objectId==='orders').execution.assignments[0].value='已复核';
   stored=await repo.saveModel(changed,stored.revision);modelReader.publish(stored);
   const blocked=await ok(capability());assert.equal(blocked.status,'unavailable');assert.equal(blocked.code,'APPLICATION_APP_STALE');
   const refused=await call('POST','/api/application/proposals',{...input(),appId:publishedApp.id});assert.equal(refused.statusCode,409);assert.equal(refused.json().code,'APPLICATION_APP_STALE');
   // Restore the shared fixture model for the remaining scenarios.
   const restored:any=structuredClone(stored.model);
   (restored.working.actions as any[]).find((item:any)=>item.id==='review-action'&&item.objectId==='orders').execution.assignments[0].value='待复核';
   stored=await repo.saveModel(restored,stored.revision);modelReader.publish(stored);
  });
  await t.test('proposal listing reports a stale policy per item instead of failing the page',async()=>{
   const pending=await create();
   await command('policy-save',{id:'application-policy',name:'业务执行',resourceId:'application',mode:'auto',maxAmount:9999998,confirmGroupId:'confirmers',validMinutes:10});
   await command('policy-publish',{id:'application-policy'});
   try{
    const page:any=await ok(call('POST','/api/application/proposals/list',{limit:50}));
    const item=page.items.find((entry:any)=>entry.id===pending.id);
    assert.ok(item,'a stale proposal is still listed instead of failing the page');
    assert.equal(item.refreshRequired,true);assert.equal(item.eligibility.canConfirm,false);assert.equal(item.eligibility.code,'APPLICATION_POLICY_STALE');
    // The strict gate stays on the exact read and on confirmation.
    const exact=await call('GET',`/api/application/proposals/${pending.id}`);
    assert.equal(exact.statusCode,409);assert.equal(exact.json().code,'APPLICATION_POLICY_STALE');
    assert.equal((await call('POST',`/api/application/proposals/${pending.id}/confirm`,{digest:pending.digest,revision:pending.revision,idempotencyKey:randomUUID()})).statusCode,409);
   }finally{
    await command('policy-save',{id:'application-policy',name:'业务执行',resourceId:'application',mode:'auto',maxAmount:9999999,confirmGroupId:'confirmers',validMinutes:10});
    await command('policy-publish',{id:'application-policy'});
    // The refresh hint is per item, not a blanket flag: current pinnings stay confirmable.
    const healthy=await create();
    const current:any=await ok(call('POST','/api/application/proposals/list',{limit:50}));
    const entry=current.items.find((candidate:any)=>candidate.id===healthy.id);
    assert.equal(entry.refreshRequired,false);assert.equal(entry.eligibility.canConfirm,true);
   }
  });
  await t.test('transient SQLSTATEs keep the attempt retryable instead of a durable failed receipt',async()=>{
   const inject=(sqlState:string)=>{
    const original=(ApplicationRepository.prototype as any).scan;
    return t.mock.method(ApplicationRepository.prototype as any,'scan',async function(this:any,...args:any[]){
     const scanned=await original.apply(this,args),cas=scanned.state.compareAndSet;
     scanned.state.compareAndSet=async(...values:any[])=>{await cas(...values);await args[0].tx.execute(sql.raw(`do $$ begin raise sqlstate '${sqlState}'; end $$;`));};return scanned;
    });
   };
   for(const sqlState of ['40001','40P01','57014']){
    const p=await confirm(await create()),key=randomUUID();
    const mock=inject(sqlState);let failure:any;
    try{failure=await execute(p,key);}finally{mock.mock.restore();}
    assert.equal(failure.statusCode,503,`${sqlState} is retryable`);assert.equal(failure.json().code,'APPLICATION_RETRYABLE');
    assert.equal((await admin`select * from metaontoos_application.receipts where workspace_id=${config.workspaceId} and idempotency_key=${key}`).length,0,'a retryable attempt never writes a receipt');
    const read=await ok(call('GET',`/api/application/proposals/${p.id}`));assert.equal(read.proposal.status,'confirmed','a retryable attempt never fails the proposal');
    assert.equal((await ok(execute(p,key))).proposal.status,'succeeded','the same idempotency key retries after a transient failure');
   }
   // Deterministic failures still persist an immutable failed receipt.
   const p=await confirm(await create()),key=randomUUID();
   const mock=inject('23505');let failed:any;
   try{failed=await ok(execute(p,key));}finally{mock.mock.restore();}
   assert.equal(failed.proposal.status,'failed');assert.equal(failed.proposal.result.errorCode,'APPLICATION_SQL_FAILED');
   assert.equal((await admin`select * from metaontoos_application.receipts where workspace_id=${config.workspaceId} and idempotency_key=${key}`).length,1);
   assert.deepEqual(await ok(execute(p,key)),failed,'a deterministic failed receipt replays unchanged');
  });
  await t.test('production broker and browser host enforce channel with the same valid cookie',async()=>{
   const brokerModule='../../integrations/dsh-workbench/src/personal-runtime-broker.mjs',hostModule='../../integrations/dsh-workbench/src/application-api-host.mjs';
   const {createRuntimeBroker}=await import(brokerModule);
   const {createApplicationApiHandler}=await import(hostModule);
   await app.listen(0,'127.0.0.1');const address=app.getHttpServer().address() as {port:number};
   const api={origin:`http://127.0.0.1:${address.port}`,token:config.apiToken,authMode:'account'};
   const broker=createRuntimeBroker({config:api,origin:config.webOrigin,workspaceId:config.workspaceId});
   const binding=await broker.resolve(cookie),server=createServer(broker.handler);
   const browser=createServer(createApplicationApiHandler({config:api,origin:config.webOrigin,authorize:()=>undefined}));
   await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));await new Promise<void>(r=>browser.listen(0,'127.0.0.1',r));
   const port=(s:any)=>(s.address() as {port:number}).port;
   const fetchBroker=(path:string,payload?:unknown,headers={})=>fetch(`http://127.0.0.1:${port(server)}${path}`,{method:payload===undefined?'GET':'POST',headers:{authorization:'Bearer '+binding.owner.capability,'content-type':'application/json',...headers},body:payload===undefined?undefined:JSON.stringify(payload)});
   try{
    const response=await fetchBroker('/api/application/proposals',input());assert.equal(response.status,200,await response.clone().text());const p=(await response.json()).proposal;
    assert.equal(p.proposer.invocation,'agent');
    const decision={digest:p.digest,revision:p.revision,idempotencyKey:randomUUID()};
    for(const endpoint of ['confirm','execute'])assert.equal((await fetchBroker(`/api/application/proposals/${p.id}/${endpoint}`,decision)).status,404);
    assert.equal((await fetchBroker('/api/application/proposals',input(),{'x-metaontoos-application-ingress':'human'})).status,403);
    assert.equal((await fetchBroker('/api/application/proposals?actor=human',input())).status,400);
    assert.equal((await fetchBroker(`/api/application/proposals/${p.id}`)).status,200);
    const browserCall=(headers={})=>fetch(`http://127.0.0.1:${port(browser)}/metaontoos-platform/application-api/proposals/${p.id}/confirm`,{method:'POST',headers:{cookie,origin:config.webOrigin,'content-type':'application/json',...headers},body:JSON.stringify(decision)});
    assert.equal((await browserCall({'x-metaontoos-application-ingress':'human'})).status,422);
    const confirmed=await browserCall();assert.equal(confirmed.status,200,await confirmed.clone().text());assert.equal((await confirmed.json()).proposal.status,'confirmed');
    assert.equal((await call('POST','/api/application/proposals',input(),{authorization:'Bearer '+binding.owner.capability})).statusCode,401,'runtime capability is not a backend host credential');
   }finally{await broker.close();server.closeAllConnections();browser.closeAllConnections();await Promise.all([new Promise<void>(r=>server.close(()=>r())),new Promise<void>(r=>browser.close(()=>r()))]);}
  });
  await t.test('first disabled asset insert wins serialization before execution, including absent settings',async()=>{
   const p=await confirm(await create()),identity=new IdentityService(config),appRepo=new ApplicationRepository(config,modelReader),data=new DataRepository(config);
   let release=()=>{},entered=()=>{};const ready=new Promise<void>(r=>{entered=r;}),barrier=new Promise<void>(r=>{release=r;});
   const key=JSON.stringify(['application-assets-v1',config.workspaceId]);
   const holder=admin.begin(async tx=>{await tx`select pg_advisory_xact_lock(hashtextextended(${key},0))`;entered();await barrier;});
   const blocked=async(n:number)=>{for(let i=0;i<300;i++){const count=await admin`select count(*) from pg_stat_activity where wait_event='advisory' and query like '%pg_advisory_xact_lock%'`;if(Number(count[0].count)>=n)return;await new Promise(r=>setTimeout(r,10));}throw Error('expected lock wait');};
   try{
    const actor=await identity.resolve(cookie),before=await admin`select revision from metaontoos_data.object_state where workspace_id=${config.workspaceId} order by business_identity_key`;
    assert.equal((await admin`select * from metaontoos_data.asset_settings where workspace_id=${config.workspaceId}`).length,0);
    await ready;const disable=data.forActor(actor).save(assetIdentity(sourceId,'table','CSV'),{revision:0,name:'CSV',description:'',status:'disabled'});
    await blocked(1);const execution=appRepo.execute({identity:actor,invocation:'human'},p.id,{digest:p.digest,revision:p.revision,idempotencyKey:randomUUID()});
    await blocked(2);release();await holder;await disable;
    const result=await execution;assert.equal(result.proposal.status,'failed');assert.match(result.proposal.result!.errorCode!,/ASSET_DISABLED|BOUND_SOURCE_UNAVAILABLE/);
    const unavailable=await ok(call('POST','/api/application/capability',{objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow'}));assert.equal(unavailable.status,'unavailable');
    assert.deepEqual(await admin`select revision from metaontoos_data.object_state where workspace_id=${config.workspaceId} order by business_identity_key`,before);
    await data.forActor(actor).save(assetIdentity(sourceId,'table','CSV'),{revision:1,name:'CSV',description:'',status:'active'});
   }finally{release();await holder;await identity.close();await appRepo.close();await data.close();}
  });
  await t.test('persisted session revocation and expiry after lock wait reject and record safe failure',async()=>{
   const identity=new IdentityService(config),appRepo=new ApplicationRepository(config,modelReader);
   try{
    const temp=(await identity.login({email:config.auth.bootstrapEmail,password})).cookie.split(';')[0],actor=await identity.resolve(temp);
    const p=(await appRepo.create({identity:actor,invocation:'human'},input())).proposal;
    const confirmed=(await appRepo.confirm({identity:actor,invocation:'human'},p.id,{digest:p.digest,revision:0,idempotencyKey:randomUUID()})).proposal;
    await identity.logout(temp);
    await assert.rejects(appRepo.execute({identity:actor,invocation:'human'},p.id,{digest:p.digest,revision:confirmed.revision,idempotencyKey:randomUUID()}),(e:any)=>e.code==='UNAUTHORIZED');
    const stored=(await ok(call('GET',`/api/application/proposals/${p.id}`))).proposal;assert.equal(stored.status,'failed');assert.equal(stored.result.errorCode,'UNAUTHORIZED');
    const live=(await identity.login({email:config.auth.bootstrapEmail,password})).cookie.split(';')[0],liveActor=await identity.resolve(live),pending=await confirm(await create());
    const expires=Date.now()+500;
    await admin`update metaontoos_identity.sessions set provider_expires_at=${new Date(expires).toISOString()} where workspace_id=${config.workspaceId} and id=${liveActor.sessionId!}`;
    let release=()=>{},entered=()=>{};const barrier=new Promise<void>(r=>{release=r;}),ready=new Promise<void>(r=>{entered=r;});
    const holder=admin.begin(async tx=>{await tx`select id from metaontoos_ontology.workspaces where id=${config.workspaceId} for update`;entered();await barrier;});
    await ready;const execution=appRepo.execute({identity:liveActor,invocation:'human'},pending.id,{digest:pending.digest,revision:pending.revision,idempotencyKey:randomUUID()}).then(value=>({value}),error=>({error}));
    await new Promise(r=>setTimeout(r,Math.max(0,expires-Date.now()+50)));release();await holder;
    const result=await execution;assert.ok('error' in result);assert.equal((result as any).error.code,'UNAUTHORIZED');
    assert.equal((await ok(call('GET',`/api/application/proposals/${pending.id}`))).proposal.result.errorCode,'UNAUTHORIZED');
   }finally{await identity.close();await appRepo.close();}
  });
  await t.test('ambiguous commit response is unknown and reconciles the durable same-key receipt',async()=>{
   const p=await confirm(await create()),key=randomUUID(),original=(ApplicationRepository.prototype as any).transaction;
   const mock=t.mock.method(ApplicationRepository.prototype as any,'transaction',async function(this:any,...args:any[]){await original.apply(this,args);throw Object.assign(Error('simulated connection loss after commit'),{code:'ECONNRESET'});});
   try{const unknown=await execute(p,key);assert.equal(unknown.statusCode,503);assert.equal(unknown.json().status,'unknown');assert.equal(unknown.json().code,'APPLICATION_COMMIT_UNKNOWN');}finally{mock.mock.restore();}
   const read=await ok(call('GET',`/api/application/proposals/${p.id}`));assert.equal(read.proposal.status,'succeeded');
   assert.deepEqual(await ok(execute(p,key)),read);
   assert.equal((await execute(p)).statusCode,409);
  });
  await t.test('application authoring validates published ontology references and gates execution on the published app',async()=>{
   const draft=(overrides:Record<string,unknown>={})=>({name:'订单复核应用',description:'订单复核流程',modelId:config.workspaceId,modelVersion:'1.0',objectId:'orders',objectVersion:'1.0',actionId:'review-action',flowId:'flow',forms:[{id:'form-1',name:'复核表单',fields:[{propertyId:'review',label:'复核',required:true}]}],tasks:[{id:'task-1',name:'复核任务',formId:'form-1'}],...overrides});
   const saveDraft=async(overrides:Record<string,unknown>={})=>(await ok(call('POST','/api/application/apps/save',{app:draft(overrides)}))).app;
   const app0=await saveDraft();
   assert.equal(app0.status,'draft');assert.equal(app0.revision,0);
   const listed=await ok(call('POST','/api/application/apps/list',{limit:10}));
   assert.ok(listed.items.some((item:any)=>item.id===app0.id));
   assert.equal((await ok(call('GET',`/api/application/apps/${app0.id}`))).app.id,app0.id);
   assert.equal((await call('POST','/api/application/apps/save',{id:app0.id,revision:3,app:draft()})).statusCode,409);
   assert.equal((await call('POST',`/api/application/apps/${app0.id}/retire`,{revision:0})).statusCode,409);
   const draftCreate=await call('POST','/api/application/proposals',{...input(),appId:app0.id});
   assert.equal(draftCreate.statusCode,422);assert.equal(draftCreate.json().code,'APPLICATION_APP_NOT_PUBLISHED');
   const draftCapability=await ok(call('POST','/api/application/capability',{objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow',appId:app0.id}));
   assert.equal(draftCapability.status,'unavailable');assert.equal(draftCapability.code,'APPLICATION_APP_NOT_PUBLISHED');
   modelReader.publish(stored,'1.0');
   const invalid=[{objectId:'missing-object'},{objectVersion:'9.9'},{actionId:'missing-action'},{modelVersion:'9.9'},{forms:[{id:'form-1',name:'复核表单',fields:[{propertyId:'missing-property',label:'缺失',required:true}]}]}];
   const codes=['APPLICATION_WITHDRAWN','APPLICATION_VERSION_STALE','APPLICATION_DEFINITION_ONLY','APPLICATION_APP_MODEL_STALE','APPLICATION_APP_FORM_INVALID'];
   for(let i=0;i<invalid.length;i++){const bad=await saveDraft(invalid[i]!);const response=await call('POST',`/api/application/apps/${bad.id}/publish`,{revision:0});assert.equal(response.statusCode,422,codes[i]);assert.equal(response.json().code,codes[i]);}
   const published=(await ok(call('POST',`/api/application/apps/${app0.id}/publish`,{revision:0}))).app;
   assert.equal(published.status,'published');assert.equal(published.revision,1);assert.equal(published.provider,'platform-property-update@1');assert.equal(typeof published.publishedDefinition,'string');
   assert.equal((await call('POST',`/api/application/apps/${app0.id}/publish`,{revision:1})).statusCode,409);
   const capability=await ok(call('POST','/api/application/capability',{objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow',appId:app0.id}));
   assert.equal(capability.status,'executable');assert.deepEqual(Object.keys(capability.selection).sort(),['actionId','flowId','objectId','version']);
   const bound=(await ok(call('POST','/api/application/proposals',{...input(),appId:app0.id}))).proposal;
   assert.equal(bound.request.appId,app0.id);
   assert.equal((await ok(execute(await confirm(bound)))).proposal.status,'succeeded');
   const retired=(await ok(call('POST',`/api/application/apps/${app0.id}/retire`,{revision:1}))).app;
   assert.equal(retired.status,'retired');assert.equal(retired.revision,2);
   assert.equal((await call('POST','/api/application/proposals',{...input(),appId:app0.id})).json().code,'APPLICATION_APP_RETIRED');
   assert.equal((await ok(call('POST','/api/application/capability',{objectId:'orders',version:'1.0',actionId:'review-action',flowId:'flow',appId:app0.id}))).code,'APPLICATION_APP_RETIRED');
   assert.equal((await call('POST','/api/application/apps/save',{id:app0.id,revision:2,app:draft()})).statusCode,409);
  });
  await t.test('a succeeded proposal can be explicitly compensated once with durable receipt and audit',async()=>{
   const p=await confirm(await create()),executed=(await ok(execute(p))).proposal;
   assert.equal(executed.status,'succeeded');assert.equal(executed.revision,2);
   const key=randomUUID(),inputValue={digest:executed.digest,revision:executed.revision,idempotencyKey:key};
   const compensated=await ok(call('POST',`/api/application/proposals/${p.id}/compensate`,inputValue));
   assert.equal(compensated.proposal.status,'compensated');assert.equal(compensated.proposal.revision,3);
   assert.equal(compensated.proposal.compensation.reverted.length,executed.targets.length);
   assert.deepEqual(compensated.audit.map((entry:any)=>entry.event),['proposed','confirmed','succeeded','compensated']);
   assert.equal(compensated.eligibility.canCompensate,false);
   const rows=await admin`select business_identity_key,platform_values from metaontoos_data.object_state where workspace_id=${config.workspaceId}`;
   for(const target of executed.targets){
    const row=rows.find((candidate:any)=>candidate.business_identity_key===target.businessIdentityKey)!;
    assert.equal(row.platform_values.review,target.before.review);
    const reverted=compensated.proposal.compensation.reverted.find((entry:any)=>entry.businessIdentityKey===target.businessIdentityKey);
    assert.equal(reverted.revision,target.revision+2);
   }
   assert.deepEqual(await ok(call('POST',`/api/application/proposals/${p.id}/compensate`,inputValue)),compensated);
   const again=await call('POST',`/api/application/proposals/${p.id}/compensate`,{digest:executed.digest,revision:2,idempotencyKey:randomUUID()});
   assert.equal(again.statusCode,409);assert.equal(again.json().code,'APPLICATION_NOT_COMPENSABLE');
   ingress='agent';assert.equal((await call('POST',`/api/application/proposals/${p.id}/compensate`,inputValue)).statusCode,403);ingress='human';
   const conflict=await confirm(await create()),conflicted=(await ok(execute(conflict))).proposal,first=conflicted.targets[0]!;
   await admin`update metaontoos_data.object_state set platform_values=jsonb_set(platform_values,'{review}',to_jsonb('外部改写'::text)) where workspace_id=${config.workspaceId} and business_identity_key=${first.businessIdentityKey}`;
   const rejected=await call('POST',`/api/application/proposals/${conflict.id}/compensate`,{digest:conflicted.digest,revision:conflicted.revision,idempotencyKey:randomUUID()});
   assert.equal(rejected.statusCode,409);assert.equal(rejected.json().code,'APPLICATION_COMPENSATION_CONFLICT');
   assert.equal((await ok(call('GET',`/api/application/proposals/${conflict.id}`))).proposal.status,'succeeded');
   assert.equal((await admin`select platform_values from metaontoos_data.object_state where workspace_id=${config.workspaceId} and business_identity_key=${first.businessIdentityKey}`)[0].platform_values.review,'外部改写');
  });
  await t.test('confirmed expiry and publication pins survive unrelated saves but formal deletion blocks older versions',async()=>{
   const expired=await confirm(await create());
   await admin`update metaontoos_application.proposals set record=jsonb_set(record,'{confirmation,expiresAt}',to_jsonb('2000-01-01T00:00:00.000Z'::text)) where workspace_id=${config.workspaceId} and id=${expired.id}`;
   const failed=await ok(execute(expired));assert.equal(failed.proposal.status,'failed');assert.equal(failed.proposal.result.errorCode,'APPLICATION_CONFIRMATION_EXPIRED');
   const p=await confirm(await create()),before=await count(),auditBefore=Number((await admin`select count(*) from metaontoos_application.audit where workspace_id=${config.workspaceId}`)[0].count);
   const model=structuredClone(stored.model);model.working.objects[0].description='unrelated draft change';stored=await repo.saveModel(model,stored.revision);
   assert.equal(await count(),before);assert.equal(Number((await admin`select count(*) from metaontoos_application.audit where workspace_id=${config.workspaceId}`)[0].count),auditBefore);
   assert.equal((await ok(execute(p))).proposal.status,'succeeded');
   const pending=await confirm(await create());
   for(const collection of ['flows','actions','identityRules','bindings','objects'] as const){const next=structuredClone(stored.model);next.working[collection]=[];stored=await repo.saveModel(next,stored.revision);}
   assert.equal((await ok(execute(pending))).proposal.status,'succeeded','draft removal alone is pending-deletion');
   const pendingDeletion=await confirm(await create()),check=await repo.check({kind:'object',objectId:'orders'});
   stored=await repo.command({type:'publish-object',objectId:'orders',version:'2.0',scope:'fixture',changeNote:'withdraw',reviewToken:check.reviewToken,acknowledgeBreaking:true},stored.revision);
   modelReader.publish(stored);
   const removed=await ok(execute(pendingDeletion));assert.equal(removed.proposal.status,'failed');assert.equal(removed.proposal.result.errorCode,'APPLICATION_WITHDRAWN');
   assert.equal((await call('POST','/api/application/proposals',input())).statusCode,409);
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
