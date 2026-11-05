import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {providerFixture} from './identity-provider-fixture.ts';
import {stateFixture} from './object-state-fixture.ts';
import {publishableModelReader} from './application-model-reader-fixture.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {persistParsedData} from '../src/data/file-store.ts';
import {createHttpApplicationService} from '../../frontend/packages/workbench/src/services/http-application-service.ts';
// Integration runtime modules are JavaScript; load the same production entrypoints by URL.
const {createApplicationApiHandler}=await import(new URL('../../integrations/dsh-workbench/src/application-api-host.mjs',import.meta.url).href);
const {createRuntimeBroker}=await import(new URL('../../integrations/dsh-workbench/src/personal-runtime-broker.mjs',import.meta.url).href);
const {registerMetaOntoOSApplication}=await import(new URL('../../integrations/dsh-workbench/src/metaontoos-application-host.mjs',import.meta.url).href);
const {personalApplicationTools}=await import(new URL('../../integrations/dsh-workbench/test/helpers/personal-application-tools.mjs',import.meta.url).href);

// Real restricted database + C1 CAS + application HTTP + human proxy/native-tool consumers.
// Identity-provider and native runtime binding fixtures are explicit; no external model is used.
const dedicatedTest=process.env.NODE_ENV==='test'&&/^metaontoos_personal_ai_[a-f0-9]{10}$/.test(process.env.METAONTOOS_TEST_DATABASE_NAME??'');
test('sequential two-field actions reconcile full CAS state through HTTP and actual broker tools',{skip: !dedicatedTest},async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');assert.equal(process.env.NODE_ENV,'test');
 const saved={...await readConfig(),legacyModeling:{mode:'writable' as const}},adminSaved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 assert.match(process.env.METAONTOOS_TEST_DATABASE_NAME??'',/^metaontoos_personal_ai_[a-f0-9]{10}$/);
 for(const url of [saved.databaseUrl,adminSaved.databaseUrl])assert.equal(new URL(url).pathname,'/'+process.env.METAONTOOS_TEST_DATABASE_NAME);
 const provider=await providerFixture(),bootstrapToken=randomUUID(),password='Application-Merged-Fixture-729!';
 const config={...saved,workspaceId:'app-merged-'+randomUUID(),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 const modelReader=publishableModelReader(config.workspaceId),admin=postgres(adminSaved.databaseUrl,{max:1,onnotice:()=>{}}),app=await createApp(config,{applicationModelReader:modelReader}),repo=new OntologyRepository(config);
 const servers:ReturnType<typeof createServer>[]=[],oldOrigin=process.env.METAONTOOS_PUBLIC_ORIGIN;let broker:any,service:any,cookie='';
 const listen=async(handler:any)=>{const server=createServer(handler);servers.push(server);await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+(server.address() as any).port;};
 try{
  await app.listen(0,'127.0.0.1');const api=await app.getUrl(),backendConfig={origin:api,token:config.apiToken};
  const call=async(path:string,body?:unknown,ingress='human',extra:Record<string,string>={})=>{
   const response=await fetch(api+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+config.apiToken,origin:config.webOrigin,cookie,'content-type':'application/json','x-metaontoos-application-ingress':ingress,...extra},body:body===undefined?undefined:JSON.stringify(body)});
   const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return {response,value} as any;
  };
  const initialized=await call('/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken});cookie=initialized.response.headers.get('set-cookie').split(';')[0];
  let shared=(await call('/api/shared/state')).value.state;
  for(const [action,payload] of [
   ['group-save',{id:'confirmers',name:'Actual confirmers',memberIds:[config.operatorId],roleIds:[]}],
   ['policy-save',{id:'application-policy',name:'Business execution',resourceId:'application',mode:'manual',maxAmount:1,confirmGroupId:'confirmers',validMinutes:10}],
   ['policy-publish',{id:'application-policy'}],
  ] as const)shared=(await call('/api/shared/commands',{revision:shared.revision,action,payload})).value.state;
  await repo.load();const model=stateFixture().model;
  model.working.objects[0].properties.push({id:'note',key:'note',name:'Retained note',type:'string',origin:'platform',required:true,description:'',defaultRule:{kind:'literal',value:'initial'}});
  const file=(await parseRecognitionFiles([{name:'orders.csv',base64:Buffer.from('id,amount,payment\n001,120000,未付款\n002,80000,未付款\n003,150000,已付款\n004,100000,未付款\n005,100001,未付款').toString('base64')}],{persistRows:true})).files[0];
  const dataSetId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,file));
  model.sources=[{id:'source',name:'Orders',status:'available',entities:[{id:'CSV',fields:['id','amount','payment'],records:[],assetRef:{provider:'local-file',taskId:'fixture',fileId:file.id,dataSetId,sha256:file.sha256,sheet:'CSV'}}]}];model.working.bindings[0].sourceEntity='CSV';
  model.working.actions=['both','partial'].map(id=>({id,name:id,objectId:'orders',parameters:[],execution:{provider:'platform-property-update',version:1,resourceId:'application',assignments:[{propertyId:'review',value:id==='both'?'待复核':'已复核'},...(id==='both'?[{propertyId:'note',value:'retained-from-first-action'}]:[])],preconditions:[],amount:{kind:'sum',propertyId:'amount'}}}));
  model.working.flows=['both','partial'].map(id=>({id:id+'-flow',name:id,objectId:'orders',steps:[{id:'step',name:id,kind:'action',actionId:id,nextIds:[]}]}));
  let stored=await repo.saveModel(model,0);const check=await repo.check({kind:'object',objectId:'orders'});
  stored=await repo.command({type:'publish-object',objectId:'orders',version:'1.0',scope:'fixture',changeNote:'two-field regression',reviewToken:check.reviewToken},stored.revision);modelReader.publish(stored);
  const facts=()=>admin`select row_index,values from metaontoos_ontology.recognition_data_rows where workspace_id=${config.workspaceId} order by row_index`;
  const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex'),before=hash(await facts());
  const humanOrigin=await listen(createApplicationApiHandler({config:backendConfig,origin:config.webOrigin,authorize:()=>undefined}));
  service=createHttpApplicationService({fetch:(url:any,init:any)=>fetch(humanOrigin+url,{...init,headers:{...init.headers,cookie,origin:config.webOrigin}})});
  broker=createRuntimeBroker({config:backendConfig,origin:config.webOrigin,workspaceId:config.workspaceId});
  const owner=(await broker.resolve(cookie)).owner,brokerOrigin=await listen(broker.handler),binding={cookie,abort:new AbortController()};
  process.env.METAONTOOS_PUBLIC_ORIGIN=config.webOrigin;
  const bindings={require:async()=>binding,valid:()=>true},tools=await personalApplicationTools({brokerOrigin,capability:owner.capability,bindings});
  const exec={agent:{id:'fixture-native-agent'},signal:new AbortController().signal},input=(id:string)=>({objectId:'orders',version:'1.0',actionId:id,flowId:id+'-flow',filters:[{propertyId:'amount',op:'gt',value:'100000'},{propertyId:'payment',op:'eq',value:'未付款'}],parameters:{},idempotencyKey:randomUUID()});
  const rows=()=>admin`select business_identity_key,revision,platform_values from metaontoos_data.object_state where workspace_id=${config.workspaceId} order by business_identity_key`;
  let final:any;
  await t.test('human HTTP service accepts first full write then partial update and exact same-key replay',async()=>{
   for(const id of ['both','partial']){
    const pending=await service.create(input(id));assert.equal((await rows()).length,id==='both'?0:2);
    const confirmed=await service.confirm(pending.proposal.id,{digest:pending.proposal.digest,revision:0,idempotencyKey:randomUUID()});
    assert.equal((await rows()).length,id==='both'?0:2);
    const decision={digest:confirmed.proposal.digest,revision:1,idempotencyKey:randomUUID()};
    final=await service.execute(confirmed.proposal.id,decision);
    assert.equal(final.proposal.status,'succeeded');
    assert.deepEqual(final.proposal.targets.map((x:any)=>JSON.parse(x.businessIdentityKey)[0][2]),['001','005']);
    assert.equal(final.proposal.amount,'220001');
    const expected={review:id==='both'?'待复核':'已复核',note:'retained-from-first-action'};
    for(const change of final.proposal.result.changes){assert.equal(change.revision,id==='both'?1:2);assert.deepEqual(change.values,expected);}
    for(const row of await rows()){assert.deepEqual(row.platform_values,expected);assert.equal(Number(row.revision),id==='both'?1:2);}
    const auditBefore=await admin`select id,record from metaontoos_application.audit where workspace_id=${config.workspaceId} order by id`;
    assert.deepEqual(await service.execute(confirmed.proposal.id,decision),final);
    assert.deepEqual(await service.read(confirmed.proposal.id),final);
    assert.deepEqual(await admin`select id,record from metaontoos_application.audit where workspace_id=${config.workspaceId} order by id`,auditBefore);
    assert.equal((await rows()).every(r=>Number(r.revision)===(id==='both'?1:2)),true);
    assert.deepEqual(final.audit.map((a:any)=>a.event),['proposed','confirmed','succeeded']);
    assert.deepEqual(final.audit.at(-1).result,final.proposal.result);
   }
  });
  await t.test('registered personal tools propose/read via production broker and native read recovers retained state',async()=>{
   const pending=await tools.get('metaontoos_propose_action').execute(input('partial'),exec);
   assert.equal(pending.proposal.proposer.invocation,'agent');assert.equal(pending.proposal.proposer.accountId,owner.accountId);
   assert.equal((await tools.get('metaontoos_get_proposal').execute({id:pending.proposal.id},exec)).proposal.status,'pending');
   assert.ok(final,'previous real producer regression must succeed');
   const read=await tools.get('metaontoos_get_proposal').execute({id:final.proposal.id},exec);assert.deepEqual(read.proposal,final.proposal);assert.equal(read.eligibility.canExecute,false);
   const direct=new Map();registerMetaOntoOSApplication({effect:(f:any)=>f(),tools:{register:(tool:any)=>{direct.set(tool.name,tool);return()=>{};}}},{config:backendConfig,origin:config.webOrigin,bindings});
   assert.equal((await direct.get('metaontoos_propose_action').execute(input('partial'),exec)).proposal.proposer.invocation,'agent');
   assert.deepEqual((await direct.get('metaontoos_get_proposal').execute({id:final.proposal.id},exec)).proposal,final.proposal);
   const auditBefore=await admin`select id,record from metaontoos_application.audit where workspace_id=${config.workspaceId} order by id`;
   for(const headers of [{'x-metaontoos-application-ingress':'human'},{'x-principal-id':'forged'},{'x-account-id':'forged'}] as Record<string,string>[]){
    const denied=await fetch(brokerOrigin+'/api/application/proposals',{method:'POST',headers:{authorization:'Bearer '+owner.capability,'content-type':'application/json',...headers},body:JSON.stringify(input('partial'))});assert.equal(denied.status,403);
   }
   for(const suffix of ['confirm','execute']){
    const denied=await fetch(brokerOrigin+'/api/application/proposals/'+pending.proposal.id+'/'+suffix,{method:'POST',headers:{authorization:'Bearer '+owner.capability,'content-type':'application/json'},body:JSON.stringify({digest:pending.proposal.digest,revision:0,idempotencyKey:randomUUID()})});assert.equal(denied.status,404);
   }
   assert.deepEqual(await admin`select id,record from metaontoos_application.audit where workspace_id=${config.workspaceId} order by id`,auditBefore);
   assert.equal(hash(await facts()),before);assert.equal((await rows()).every(r=>Number(r.revision)===2),true);
   const query=await repo.queryObject({objectId:'orders',mode:'published',filters:[],aggregates:[{propertyId:'amount',op:'sum'}]});assert.equal(query.sums.amount,'550001');
   assert.deepEqual(query.rows.map(r=>[r.values.id,r.values.review,r.values.note]),[['001','已复核','retained-from-first-action'],['002','未复核','initial'],['003','未复核','initial'],['004','未复核','initial'],['005','已复核','retained-from-first-action']]);
  });
 }finally{
  service?.dispose();if(oldOrigin===undefined)delete process.env.METAONTOOS_PUBLIC_ORIGIN;else process.env.METAONTOOS_PUBLIC_ORIGIN=oldOrigin;
  for(const server of servers.reverse()){server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
  await broker?.close();await app.close();await repo.close();await provider.close();
  await admin.begin(async tx=>{
   for(const table of ['metaontoos_application.receipts','metaontoos_application.audit','metaontoos_application.proposals','metaontoos_data.object_state','metaontoos_data.asset_settings','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_ontology.draft_history','metaontoos_ontology.model_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.history','metaontoos_shared.secrets'])await tx`delete from ${tx(table)} where workspace_id=${config.workspaceId}`;
   await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;
  });await admin.end();
 }
});
