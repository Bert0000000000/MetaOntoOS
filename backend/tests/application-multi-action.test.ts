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
import {fingerprint} from '../src/application/provider.ts';
import {publishableModelReader} from './application-model-reader-fixture.ts';

test('builder v2 apps publish every bound action, accept any binding and stale the whole app on drift',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const provider=await providerFixture(),bootstrapToken=randomUUID(),password='Application-Fixture-729!';
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'app-'+randomUUID(),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 const migrationAdmin=process.env.METAONTOOS_TEST_ADMIN_URL??JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl;
 const admin=postgres(migrationAdmin,{max:3,onnotice:()=>{}});
 const modelReader=publishableModelReader(config.workspaceId);
 const app=await createApp(config,{applicationModelReader:modelReader});const repo=new OntologyRepository(config);
 let cookie='',state:any,stored:any,publishedApp:any,activeModelVersion='';
 const call=(method:'GET'|'POST',url:string,payload?:unknown,headers:Record<string,string>={})=>app.getHttpAdapter().getInstance().inject({method,url,payload:payload as any,headers:{authorization:'Bearer '+config.apiToken,origin:config.webOrigin,cookie,'x-metaontoos-application-ingress':'human',...headers}});
 const ok=async(response:Promise<any>)=>{const r=await response;assert.equal(r.statusCode,200,r.body);return r.json();};
 const command=async(action:string,payload:any)=>{state=(await ok(call('POST','/api/shared/commands',{revision:state.revision,action,payload}))).state;};
 const binding={provider:'platform-property-update',version:1,resourceId:'application',preconditions:[]};
 const ordersBinding={id:'orders-review',objectId:'orders',objectVersion:'1.0',actionId:'review-action',flowId:'review-flow'};
 const invoicesBinding={id:'invoices-approve',objectId:'invoices',objectVersion:'1.0',actionId:'approve-action',flowId:'approve-flow'};
 const unboundSelection={objectId:'orders',version:'1.0',actionId:'unbound-action',flowId:'unbound-flow'};
 const baseForms=()=>[{id:'form-orders',name:'订单复核表单',bindingId:'orders-review',fields:[{propertyId:'review',label:'复核结论',required:true}]},{id:'form-invoices',name:'发票审批表单',bindingId:'invoices-approve',fields:[{propertyId:'approval',label:'审批结论',required:true}]}];
 const baseBuilder=()=>({version:2,theme:'graphite',bindings:[structuredClone(ordersBinding),structuredClone(invoicesBinding)],pages:[{id:'page-orders',title:'订单复核',bindingId:'orders-review',blocks:[{id:'orders-table',type:'table',title:'待复核订单',columns:['review'],pageSize:10},{id:'orders-form',type:'form',title:'复核',formId:'form-orders'}]},{id:'page-invoices',title:'发票审批',bindingId:'invoices-approve',blocks:[{id:'invoices-table',type:'table',title:'待审批发票',columns:['approval'],pageSize:10},{id:'invoices-form',type:'form',title:'审批',formId:'form-invoices'}]}],actions:[{id:'action-orders',label:'提交复核',description:'',formId:'form-orders',emphasis:'primary'},{id:'action-invoices',label:'提交审批',description:'',formId:'form-invoices',emphasis:'primary'}],events:[]});
 const draft=(overrides:Record<string,unknown>={})=>({name:'订单与发票处理应用',description:'多动作应用',modelId:config.workspaceId,modelVersion:activeModelVersion,objectId:'orders',objectVersion:'1.0',actionId:'review-action',flowId:'review-flow',forms:baseForms(),tasks:[{id:'task-orders',name:'复核任务',formId:'form-orders'},{id:'task-invoices',name:'审批任务',formId:'form-invoices'}],builder:baseBuilder(),...overrides});
 const saveDraft=async(overrides:Record<string,unknown>={})=>(await ok(call('POST','/api/application/apps/save',{app:draft(overrides)}))).app;
 const capability=async(selection:any)=>(await ok(call('POST','/api/application/capability',{...selection,appId:publishedApp.id})));
 const proposalInput=(selection:any,parameters:any)=>({...selection,filters:[],parameters,idempotencyKey:randomUUID(),appId:publishedApp.id});
 try{
  const initialized=await call('POST','/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken});assert.equal(initialized.statusCode,200,initialized.body);cookie=String(initialized.headers['set-cookie']).split(';')[0];
  state=(await ok(call('GET','/api/shared/state'))).state;
  await command('group-save',{id:'confirmers',name:'实际确认组',memberIds:[config.operatorId],roleIds:[]});
  await command('policy-save',{id:'application-policy',name:'业务执行',resourceId:'application',mode:'auto',maxAmount:1,confirmGroupId:'confirmers',validMinutes:10});
  await command('policy-publish',{id:'application-policy'});
  await repo.load();const model=stateFixture().model;
  const file=(await parseRecognitionFiles([{name:'orders.csv',base64:Buffer.from('id,amount,payment\n001,120000,未付款\n002,80000,未付款\n003,150000,已付款\n004,100000,未付款\n005,100001,未付款').toString('base64')}],{persistRows:true})).files[0]!;
  const sourceId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,file));
  model.sources=[{id:'source',name:'业务数据',status:'available',entities:[{id:'CSV',fields:['id','amount','payment'],records:[],assetRef:{provider:'local-file',taskId:'fixture',fileId:file.id,dataSetId:sourceId,sha256:file.sha256,sheet:'CSV'}}]}] as any;
  const orders=model.working.objects[0]!;
  const invoices={...structuredClone(orders),id:'invoices',key:'invoices',name:'发票',description:'',properties:[
   {id:'id',name:'编号',key:'id',type:'string' as const,origin:'source' as const,required:true,description:''},
   {id:'amount',name:'金额',key:'amount',type:'number' as const,origin:'source' as const,required:true,description:''},
   {id:'approval',name:'审批',key:'approval',type:'string' as const,origin:'platform' as const,required:true,description:'',defaultRule:{kind:'literal' as const,value:'待审批'}},
   {id:'remark',name:'备注',key:'remark',type:'string' as const,origin:'platform' as const,required:true,description:'',defaultRule:{kind:'literal' as const,value:'—'}},
  ]};
  (model.working.objects as any[]).push(invoices);
  (model.working.identityRules as any[]).push({id:'identity-invoices',name:'发票身份',objectId:'invoices',keys:['id'],runtime:{kind:'exact-tuple',version:1}});
  (model.working.bindings as any[])=[{id:'binding',name:'订单绑定',objectId:'orders',sourceId:'source',sourceEntity:'CSV',sourceKey:'id',mappings:[{propertyId:'id',sourceField:'id'},{propertyId:'amount',sourceField:'amount'},{propertyId:'payment',sourceField:'payment'}]},{id:'binding-invoices',name:'发票绑定',objectId:'invoices',sourceId:'source',sourceEntity:'CSV',sourceKey:'id',mappings:[{propertyId:'id',sourceField:'id'},{propertyId:'amount',sourceField:'amount'}]}];
  (model.working.actions as any[])=[
   {id:'review-action',name:'复核',objectId:'orders',parameters:[{name:'conclusion',type:'string',required:true,propertyId:'review'}],execution:{...binding,assignments:[{propertyId:'review',parameter:'conclusion'}],amount:{kind:'sum',propertyId:'amount'}}},
   {id:'approve-action',name:'审批',objectId:'invoices',parameters:[{name:'decision',type:'string',required:true,propertyId:'approval'}],execution:{...binding,assignments:[{propertyId:'approval',parameter:'decision'}],amount:{kind:'sum',propertyId:'amount'}}},
   {id:'unbound-action',name:'归档',objectId:'orders',parameters:[],execution:{...binding,assignments:[{propertyId:'review',value:'已归档'}],amount:{kind:'nonmonetary'}}},
  ];
  (model.working.flows as any[])=[
   {id:'review-flow',name:'复核流程',objectId:'orders',steps:[{id:'step',name:'复核',kind:'action',actionId:'review-action',nextIds:[]}]},
   {id:'approve-flow',name:'审批流程',objectId:'invoices',steps:[{id:'step',name:'审批',kind:'action',actionId:'approve-action',nextIds:[]}]},
   {id:'unbound-flow',name:'归档流程',objectId:'orders',steps:[{id:'step',name:'归档',kind:'action',actionId:'unbound-action',nextIds:[]}]},
  ];
  stored=await repo.saveModel(model,0);
  for(const objectId of ['orders','invoices']){
   const check=await repo.check({kind:'object',objectId});
   stored=await repo.command({type:'publish-object',objectId,version:'1.0',scope:'fixture',changeNote:'multi-action',reviewToken:check.reviewToken},stored.revision);
  }
  modelReader.publish(stored);
  activeModelVersion=String(stored.revision);

  await t.test('v2 publish resolves every binding and pins one aggregate digest',async()=>{
   const draftApp=await saveDraft();
   assert.equal(draftApp.status,'draft');
   const published=(await ok(call('POST',`/api/application/apps/${draftApp.id}/publish`,{revision:0}))).app;
   publishedApp=published;
   assert.equal(published.status,'published');assert.equal(published.revision,1);
   assert.equal(published.publishedDefinitionVersion,2);assert.equal(published.provider,'platform-property-update@1');
   assert.equal(published.publishedBindings.length,2);
   assert.deepEqual(published.publishedBindings.map((item:any)=>item.id),['orders-review','invoices-approve']);
   assert.deepEqual(published.publishedBindings.map((item:any)=>item.selection),[ordersBinding,invoicesBinding].map(({objectId,objectVersion,actionId,flowId})=>({objectId,version:objectVersion,actionId,flowId})));
   for(const item of published.publishedBindings){
    assert.match(item.definition,/^[0-9a-f]{64}$/);assert.equal(item.provider,'platform-property-update@1');
   }
   assert.notEqual(published.publishedBindings[0].definition,published.publishedBindings[1].definition,'each bound selection keeps its own executable definition');
   const aggregate=fingerprint(published.publishedBindings.map(({id,selection,definition}:any)=>({id,selection,definition})).sort((left:any,right:any)=>left.id<right.id?-1:left.id>right.id?1:0));
   assert.match(published.publishedDefinition,/^[0-9a-f]{64}$/);assert.equal(published.publishedDefinition,aggregate);
   const read=(await ok(call('GET',`/api/application/apps/${draftApp.id}`))).app;
   assert.deepEqual(read.publishedBindings,published.publishedBindings);
   assert.equal((await call('POST',`/api/application/apps/${draftApp.id}/publish`,{revision:1})).statusCode,409);
  });

  await t.test('assistant catalogs and generates/publishes a runnable app through the agent channel without a proposal',async()=>{
   const agent={'x-metaontoos-application-ingress':'agent'},agentCall=(url:string,payload?:unknown)=>call('POST',url,payload,agent);
   const countApps=async()=>Number((await admin`select count(*)::int as n from metaontoos_application.apps where workspace_id=${config.workspaceId}`)[0]!.n);
   const countProposals=async()=>Number((await admin`select count(*)::int as n from metaontoos_application.proposals where workspace_id=${config.workspaceId}`)[0]!.n);
   const proposalsBefore=await countProposals();
   const catalog=await ok(agentCall('/api/application/authoring/catalog',{}));
   assert.equal(catalog.modelId,config.workspaceId);assert.equal(catalog.modelVersion,activeModelVersion);assert.equal(catalog.truncated,false);
   assert.deepEqual(catalog.options.map((option:any)=>[option.objectId,option.actionId,option.flowId]).sort(),[['invoices','approve-action','approve-flow'],['orders','review-action','review-flow'],['orders','unbound-action','unbound-flow']].sort());
   const filtered=await ok(agentCall('/api/application/authoring/catalog',{objectId:'invoices'}));
   assert.deepEqual(filtered.options.map((option:any)=>option.actionId),['approve-action']);
   assert.equal((await agentCall('/api/application/authoring/catalog',{extra:true})).statusCode,422);

   const generated=await ok(agentCall('/api/application/apps/generate',{objectId:'orders',objectVersion:'1.0',actionId:'review-action',flowId:'review-flow',name:'订单复核快速应用',description:'从对话生成',theme:'azure'}));
   const app=generated.app;
   assert.equal(app.status,'published');assert.equal(app.revision,1);assert.equal(app.publishedVersion,1);assert.equal(app.name,'订单复核快速应用');
   assert.equal(app.modelId,config.workspaceId);assert.equal(app.modelVersion,activeModelVersion);
   assert.deepEqual(app.forms,[{id:'form-1',name:'业务表单',fields:[{propertyId:'review',label:'复核',required:true}]}]);
   assert.equal(app.builder.version,1);assert.equal(app.builder.theme,'azure');assert.equal(app.builder.bindings,undefined);
   assert.equal(app.publishedDefinitionVersion,2);assert.match(app.publishedDefinition,/^[0-9a-f]{64}$/);assert.equal(app.provider,'platform-property-update@1');
   assert.equal(await countProposals(),proposalsBefore,'generating an app must not create a business proposal');
   const read=await ok(call('GET',`/api/application/apps/${app.id}`));assert.equal(read.app.status,'published');assert.deepEqual(read.app.builder,app.builder);
   const versions=await ok(call('GET',`/api/application/apps/${app.id}/versions`));assert.deepEqual(versions.items.map((item:any)=>[item.version,item.appRevision]),[[1,1]]);
   const run=await ok(call('POST','/api/application/runs/start',{appId:app.id}));
   assert.equal(run.run.status,'active');assert.equal(run.run.appVersion,1);assert.equal(run.appSnapshot.name,'订单复核快速应用');

   const beforeDraft=await countApps();
   const generatedDraft=await ok(agentCall('/api/application/apps/generate',{objectId:'invoices',objectVersion:'1.0',actionId:'approve-action',flowId:'approve-flow',publish:false}));
   assert.equal(generatedDraft.app.status,'draft');assert.equal(generatedDraft.app.revision,0);assert.equal(generatedDraft.app.publishedVersion,undefined);assert.equal(generatedDraft.app.name,'审批应用');
   assert.deepEqual(generatedDraft.app.forms[0].fields,[{propertyId:'approval',label:'审批',required:true},{propertyId:'remark',label:'备注',required:false}]);
   assert.equal(await countApps(),beforeDraft+1);
   const draftVersions=await ok(call('GET',`/api/application/apps/${generatedDraft.app.id}/versions`));assert.deepEqual(draftVersions.items,[]);

   const beforeInvalid=await countApps();
   const stale=await agentCall('/api/application/apps/generate',{objectId:'orders',objectVersion:'9.9',actionId:'review-action',flowId:'review-flow'});
   assert.equal(stale.statusCode,422,stale.body);assert.equal(stale.json().code,'APPLICATION_VERSION_STALE');
   const malformed=await agentCall('/api/application/apps/generate',{objectId:'orders',objectVersion:'1.0',actionId:'review-action',flowId:'review-flow',publish:'yes'});
   assert.equal(malformed.statusCode,422,malformed.body);assert.equal(malformed.json().code,'INVALID_APPLICATION_REQUEST');
   assert.equal(await countApps(),beforeInvalid,'failed generation must not leave an app row behind');
   assert.equal(await countProposals(),proposalsBefore);

   const humanOnly=await call('POST','/api/application/apps/save',{app:draft()},{'x-metaontoos-application-ingress':'agent'});
   assert.equal(humanOnly.statusCode,403,humanOnly.body);assert.equal(humanOnly.json().code,'APPLICATION_HUMAN_REQUIRED');
   const publishHumanOnly=await call('POST',`/api/application/apps/${generatedDraft.app.id}/publish`,{revision:0},{'x-metaontoos-application-ingress':'agent'});
   assert.equal(publishHumanOnly.statusCode,403,publishHumanOnly.body);assert.equal(publishHumanOnly.json().code,'APPLICATION_HUMAN_REQUIRED');
   assert.equal(await countProposals(),proposalsBefore);
  });

  await t.test('any published binding is usable while an unbound selection is refused with SELECTION_MISMATCH',async()=>{
   for(const [selection,parameters] of [[{objectId:'orders',version:'1.0',actionId:'review-action',flowId:'review-flow'},{conclusion:'待复核'}],[{objectId:'invoices',version:'1.0',actionId:'approve-action',flowId:'approve-flow'},{decision:'待审批'}]] as any[]){
    const cap=await capability(selection);
    assert.equal(cap.status,'executable');assert.deepEqual(cap.selection,selection);
    const created=(await ok(call('POST','/api/application/proposals',proposalInput(selection,parameters)))).proposal;
    assert.equal(created.status,'pending');assert.equal(created.request.appId,publishedApp.id);
    assert.equal(created.targets.length,5);
   }
   const refused=await call('POST','/api/application/proposals',proposalInput(unboundSelection,{}));
   assert.equal(refused.statusCode,422);assert.equal(refused.json().code,'APPLICATION_APP_SELECTION_MISMATCH');
   const unavailable=await capability(unboundSelection);
   assert.equal(unavailable.status,'unavailable');assert.equal(unavailable.code,'APPLICATION_APP_SELECTION_MISMATCH');
  });

  await t.test('drift of either binding stales the whole app and restoring recovers',async()=>{
   const ordersSelection={objectId:'orders',version:'1.0',actionId:'review-action',flowId:'review-flow'};
   const invoicesSelection={objectId:'invoices',version:'1.0',actionId:'approve-action',flowId:'approve-flow'};
   const changed=structuredClone(stored.model);
   changed.working.flows.find((flow:any)=>flow.id==='approve-flow')!.steps[0]!.name='审批（改名）';
   let next=await repo.saveModel(changed,stored.revision);modelReader.publish(next);activeModelVersion=String(next.revision);
   // The invoices binding drifted; the untouched orders binding must refuse too.
   assert.equal((await capability(ordersSelection)).status,'unavailable');
   assert.equal((await capability(ordersSelection)).code,'APPLICATION_APP_STALE');
   assert.equal((await capability(invoicesSelection)).code,'APPLICATION_APP_STALE');
   const staleCreate=await call('POST','/api/application/proposals',proposalInput(ordersSelection,{conclusion:'待复核'}));
   assert.equal(staleCreate.statusCode,409);assert.equal(staleCreate.json().code,'APPLICATION_APP_STALE');
   next=await repo.saveModel(structuredClone(stored.model),next.revision);modelReader.publish(next);activeModelVersion=String(next.revision);
   assert.equal((await capability(ordersSelection)).status,'executable');
   assert.equal((await capability(invoicesSelection)).status,'executable');
   assert.equal((await ok(call('POST','/api/application/proposals',proposalInput(ordersSelection,{conclusion:'待复核'})))).proposal.status,'pending');
   // A stored binding whose persisted definition no longer matches current scope stales the app as well.
   const original=publishedApp.publishedBindings[1].definition;
   await admin`update metaontoos_application.apps set record=jsonb_set(record,'{publishedBindings,1,definition}',to_jsonb(${'b'.repeat(64)}::text)) where workspace_id=${config.workspaceId} and id=${publishedApp.id}::uuid`;
   assert.equal((await capability(ordersSelection)).code,'APPLICATION_APP_STALE');
   assert.equal((await call('POST','/api/application/proposals',proposalInput(ordersSelection,{conclusion:'待复核'}))).statusCode,409);
   await admin`update metaontoos_application.apps set record=jsonb_set(record,'{publishedBindings,1,definition}',to_jsonb(${original}::text)) where workspace_id=${config.workspaceId} and id=${publishedApp.id}::uuid`;
   assert.equal((await capability(ordersSelection)).status,'executable');
  });

  await t.test('publishing rejects unused bindings, cross-binding fields and weakened action collection',async()=>{
   const rejectSave=async(overrides:Record<string,unknown>,label:string)=>{
    const response=await call('POST','/api/application/apps/save',{app:draft(overrides)});
    assert.equal(response.statusCode,422,`${label}: ${response.body}`);assert.equal(response.json().code,'INVALID_APPLICATION_REQUEST',label);
   };
   const rejectDraft=async(overrides:Record<string,unknown>,code:string,label:string)=>{
    const saved=await saveDraft(overrides);
    const response=await call('POST',`/api/application/apps/${saved.id}/publish`,{revision:0});
    assert.equal(response.statusCode,422,`${label}: ${response.body}`);assert.equal(response.json().code,code,label);
   };
   const rejectPersisted=async(change:(value:any)=>void,label:string)=>{
    const saved=await saveDraft();
    const rows=await admin`select record from metaontoos_application.apps where workspace_id=${config.workspaceId} and id=${saved.id}::uuid`;
    const record=rows[0]!.record;
    change(record.builder);
    await admin`update metaontoos_application.apps set record=jsonb_set(record,'{builder}',${admin.json(record.builder)}::jsonb) where workspace_id=${config.workspaceId} and id=${saved.id}::uuid`;
    const response=await call('POST',`/api/application/apps/${saved.id}/publish`,{revision:0});
    assert.equal(response.statusCode,422,`${label}: ${response.body}`);assert.equal(response.json().code,'APPLICATION_APP_BUILDER_INVALID',label);
   };
   const builder=()=>structuredClone(draft().builder) as any;
   let changed=builder();changed.pages=changed.pages.filter((page:any)=>page.bindingId==='orders-review');
   await rejectSave({builder:changed},'binding without a page is refused by the public contract');
   changed=builder();changed.actions=changed.actions.filter((item:any)=>item.formId!=='form-invoices');
   await rejectSave({builder:changed},'binding without an action is refused by the public contract');
   await rejectPersisted(value=>{value.pages=value.pages.filter((page:any)=>page.bindingId==='orders-review');},'persisted binding without a page is refused again at publish');
   await rejectPersisted(value=>{value.actions=value.actions.filter((item:any)=>item.formId!=='form-invoices');},'persisted binding without an action is refused again at publish');
   await rejectPersisted(value=>{value.bindings=[];},'tampered persisted v2 builder with empty bindings fails closed instead of crashing');
   await rejectPersisted(value=>{delete value.bindings;},'tampered persisted v2 builder missing bindings fails closed instead of publishing as v1');
   changed=builder();changed.bindings[1].flowId='missing-flow';
   await rejectDraft({builder:changed},'APPLICATION_FLOW_UNSUPPORTED','binding resolution maps provider failures to 422');
   let forms=baseForms();forms[1]!.fields=[{propertyId:'review',label:'复核结论',required:true}];
   await rejectDraft({forms},'APPLICATION_APP_FORM_INVALID','form field belongs to another binding object');
   changed=builder();changed.pages[1].blocks[0].columns=['review'];
   await rejectDraft({builder:changed},'APPLICATION_APP_BUILDER_INVALID','table column belongs to another binding object');
   forms=baseForms();forms[1]!.fields=[{propertyId:'remark',label:'备注',required:true}];
   await rejectDraft({forms},'APPLICATION_APP_BUILDER_INVALID','action form omits a formal parameter');
   forms=baseForms();forms[1]!.fields=[{propertyId:'approval',label:'审批结论',required:false}];
   await rejectDraft({forms},'APPLICATION_APP_BUILDER_INVALID','action form weakens a required parameter');
   // The contract normally blocks a top-level selection diverging from bindings[0]; the backend must too.
   const saved=await saveDraft();
   await admin`update metaontoos_application.apps set record=jsonb_set(record,'{builder,bindings,0,objectId}',to_jsonb('invoices'::text)) where workspace_id=${config.workspaceId} and id=${saved.id}::uuid`;
   const mismatch=await call('POST',`/api/application/apps/${saved.id}/publish`,{revision:0});
   assert.equal(mismatch.statusCode,422);assert.equal(mismatch.json().code,'APPLICATION_APP_BUILDER_INVALID');
  });
 }finally{
  await app.close();await repo.close();await provider.close();
  await admin.begin(async tx=>{
   for(const table of ['metaontoos_application.versions','metaontoos_application.runs','metaontoos_application.apps','metaontoos_application.receipts','metaontoos_application.audit','metaontoos_application.proposals','metaontoos_data.object_state','metaontoos_data.asset_settings','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_ontology.draft_history','metaontoos_ontology.model_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.history','metaontoos_shared.secrets']){
    if((await tx`select to_regclass(${table}) as present`)[0]!.present)await tx`delete from ${tx(table)} where workspace_id=${config.workspaceId}`;
   }
   await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;
  });await admin.end();
 }
});
