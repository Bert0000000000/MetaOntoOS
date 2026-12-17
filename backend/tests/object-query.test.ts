import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {sql} from 'drizzle-orm';
import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {persistParsedData} from '../src/data/file-store.ts';
import {createApp} from '../src/app.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {assertSharedAccess} from '../src/shared/domain.ts';
import type {SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';
import {providerFixture} from './identity-provider-fixture.ts';
import {openBoundObjectReader} from '../src/ontology/bound-data.ts';
import {queryBoundObject} from '../src/ontology/object-query.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

test('controlled query scans canonical facts once and returns exact complete aggregates through API',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-query-'+randomUUID()},repo=new OntologyRepository(config);
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 let app:Awaited<ReturnType<typeof createApp>>|undefined;
 try{
  await repo.load();
  const file=(await parseRecognitionFiles([{name:'orders.csv',base64:Buffer.from('id,amount,payment\n001,120000,未付款\n002,80000,未付款\n003,150000,已付款\n004,100000,未付款\n005,100001,未付款').toString('base64')}],{persistRows:true})).files[0];
  const id=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,file));
  const model=emptyModel();
  model.working.objects=[{id:'orders',name:'订单',key:'orders',parentId:'',identifier:'id',description:'',lifecycle:[],semanticRefs:[],properties:[
   ...['id','amount','payment'].map(key=>({id:'p_'+key,key,name:key,type:key==='amount'?'number':'string',origin:'source',required:true,description:''})),
   {id:'review',key:'review',name:'复核',type:'string',origin:'platform',required:true,description:''}]}];
  const ref={provider:'local-file',taskId:'manual',fileId:file.id,dataSetId:id,sha256:file.sha256,sheet:'CSV'};
  model.sources=[{id:'source',name:'file',status:'available',entities:[{id:'CSV',fields:['id','amount','payment'],records:[],assetRef:ref}]}];
  model.working.bindings=[{id:'binding',name:'binding',objectId:'orders',sourceId:'source',sourceEntity:'CSV',sourceKey:'id',mappings:['id','amount','payment'].map(key=>({propertyId:'p_'+key,sourceField:key}))}];
  model.working.measures=[{id:'m-amount',name:'总金额',objectId:'orders',propertyId:'p_amount',aggregation:'sum'},{id:'m-count',name:'订单数',objectId:'orders',aggregation:'count'},{id:'m-avg',name:'平均金额',objectId:'orders',propertyId:'p_amount',aggregation:'avg'}];
  let saved=await repo.saveModel(model,0);
  const base={objectId:'orders',mode:'draft',aggregates:[{op:'sum',propertyId:'p_amount'}]};
  const filters=[{propertyId:'p_amount',op:'gt',value:'100000'},{propertyId:'p_payment',op:'eq',value:'未付款'}];
  const query=(input:unknown)=>repo.queryObject(input);
  await t.test('five facts, strict boundary, paid exclusion, sums independent of pagination',async()=>{
   const all=await query({...base,pageSize:1});
   assert.equal(all.totalRows,5);assert.equal(all.matchingCount,5);assert.equal(all.sums.p_amount,'550001');assert.equal(all.rows.length,1);assert.equal(all.complete,true);
   assert.equal(all.rows[0].values.p_amount,120000);assert.equal(all.rows[0].rawValues.p_amount,'120000');assert.equal(all.rows[0].values.review,undefined);
   assert.equal(all.fields.find(p=>p.id==='p_amount')?.key,'amount');
   const sumMeasure=await repo.queryMeasure({measureId:'m-amount',mode:'draft'});
   assert.equal(sumMeasure.value,'550001');assert.equal(sumMeasure.matchingCount,5);assert.equal(sumMeasure.name,'总金额');
   const avgMeasure=await repo.queryMeasure({measureId:'m-avg',mode:'draft'});
   assert.equal(avgMeasure.value,'110000.2');
   const countMeasure=await repo.queryMeasure({measureId:'m-count',mode:'draft',filters});
   assert.equal(countMeasure.value,'2');
   const lineage=await repo.lineage({objectId:'orders',mode:'draft'});
   assert.equal(lineage.objectName,'订单');
   const amountProp=lineage.properties.find(p=>p.propertyId==='p_amount')!;
   assert.deepEqual(amountProp.sources,[{sourceName:'file',sourceEntity:'CSV',sourceField:'amount'}]);
   assert.deepEqual(amountProp.measures.map(m=>m.aggregation),['sum','avg']);
   let escaped:any;
   await repo.withBoundObjectReader({objectId:'orders',mode:'draft'},async reader=>{
    escaped=reader;reader.fields[0].id='tampered';reader.selection.objectId='other';
    assert.equal(reader.fields[0].id,'p_id');assert.equal(reader.selection.objectId,'orders');
   });
   assert.throws(()=>escaped.fields,(e:any)=>e.code==='BOUND_READER_CLOSED');
   assert.throws(()=>escaped.selection,(e:any)=>e.code==='BOUND_READER_CLOSED');
   for(const pageSize of [1,100]){
    const selected=await query({...base,filters,pageSize});
    assert.equal(selected.matchingCount,2);assert.equal(selected.sums.p_amount,'220001');assert.equal(selected.totalRows,5);
   }
   assert.deepEqual((await query({...base,filters,page:2,pageSize:1})).rows.map(row=>row.recordId),['005']);
   const none=await query({...base,filters:[{propertyId:'p_amount',op:'gt',value:'999999'}]});assert.equal(none.matchingCount,0);assert.equal(none.sums.p_amount,'0');
   for(const filters of [[{propertyId:'amount',op:'gt',value:1}],[{propertyId:'review',op:'eq',value:'pending'}],[{propertyId:'p_amount',op:'eq',value:true}]])await assert.rejects(query({...base,filters}));
  });
  await t.test('real protected HTTP route classifies query as read and validates strict envelope',async()=>{
   app=await createApp(config);const server=app.getHttpAdapter().getInstance();
   const call=(payload:unknown,authorized=true,url='/api/ontology/objects/query')=>server.inject({method:'POST',url,payload,headers:authorized?{authorization:`Bearer ${config.apiToken}`}:{}} as any);
   assert.equal((await call({request:base},false)).statusCode,401);
   const response=await call({request:{...base,filters}});assert.equal(response.statusCode,200,response.body);assert.equal(response.json().sums.p_amount,'220001');
   for(const payload of [{request:base,actor:'other'},{request:{...base,pageSize:101}},{request:{...base,filters:Array(11).fill(filters[0])}},{request:{...base,expression:'process.exit()'}}])assert.equal((await call(payload)).statusCode,422);
   assert.equal((await call({request:base},true,'/api/ontology/objects/query?workspace=other')).statusCode,422);
   assert.equal((await call({request:{...base,filters:[{propertyId:'p_payment',op:'eq',value:'x'.repeat(17000)}]}})).statusCode,413);
  });
  await t.test('same AppTx entry point shares current snapshot; persisted inline over-limit refuses incomplete totals',async()=>{
   const result=await repo.withRecognitionTransaction(async(tx,snapshot,scope)=>{
    let active=true;
    try{return await queryBoundObject(await openBoundObjectReader(tx,{snapshot,scope,assertDataRead:async()=>{},assertActive:()=>{assert.ok(active);}},{objectId:'orders',mode:'draft'}),{...base,filters});}finally{active=false;}
   },'read');
   assert.equal(result.sums.p_amount,'220001');
   const large=structuredClone(saved.model);
   (large.sources as any[]).push({id:'large',name:'large',status:'available',entities:[{id:'rows',fields:['id','amount','payment'],records:Array.from({length:50001},(_,i)=>({id:String(i),amount:1,payment:'未付款'}))}]});
   large.working.bindings=[{...large.working.bindings[0],sourceId:'large',sourceEntity:'rows'}];saved=await repo.saveModel(large,saved.revision);
   await assert.rejects(query(base),(e:any)=>e.code==='BOUND_SCAN_LIMIT');
   (large.sources as any[]).at(-1).entities[0].records.pop();saved=await repo.saveModel(large,saved.revision);
   const maximum=await query({...base,pageSize:1});assert.equal(maximum.totalRows,50000);assert.equal(maximum.sums.p_amount,'50000');assert.equal(maximum.rows.length,1);assert.equal(maximum.complete,true);
   saved=await repo.saveModel({...saved.model,working:model.working},saved.revision);
  });
  await t.test('frozen schema/source and canonical duplicate aliases',async()=>{
   const check=await repo.check({kind:'object',objectId:'orders'});
   saved=await repo.command({type:'publish-object',objectId:'orders',version:'1.0',scope:'test',changeNote:'query',reviewToken:check.reviewToken},saved.revision);
   const next=structuredClone(saved.model);next.working.bindings.push({...structuredClone(next.working.bindings[0]),id:'alias'});
   saved=await repo.saveModel(next,saved.revision);
   assert.equal((await query(base)).sums.p_amount,'550001');
   const changed=structuredClone(saved.model);changed.working.objects[0].properties.find(p=>p.id==='p_amount')!.name='draft amount';
   changed.working.objects[0].properties.push({...changed.working.objects[0].properties[1],id:'new_amount',key:'new_amount'});
   saved=await repo.saveModel(changed,saved.revision);
   const frozen=await query({...base,mode:'published',version:'1.0'});assert.equal(frozen.sums.p_amount,'550001');assert.equal(frozen.fields.find(p=>p.id==='p_amount')?.name,'amount');assert.ok(!frozen.fields.some(p=>p.id==='new_amount'));
   await assert.rejects(query({...base,mode:'published',version:'1.0',filters:[{propertyId:'new_amount',op:'eq',value:1}]}));saved=await repo.saveModel({...saved.model,working:model.working},saved.revision);
  });
  await t.test('decimal storage and disabled/foreign/incomplete sources fail without totals',async()=>{
   const decimalFile=structuredClone(file);decimalFile.sha256='e'.repeat(64);decimalFile.tables[0].rows=decimalFile.tables[0].rows.slice(0,3);decimalFile.tables[0].rowCount=3;
   decimalFile.tables[0].rows[1].values[1]='0.1';decimalFile.tables[0].rows[2].values[1]='0.2';
   const decimalId=await repo.withRecognitionTransaction(tx=>persistParsedData(tx,config.workspaceId,decimalFile));
   const next=structuredClone(saved.model);(next.sources as any[])[0].entities[0].assetRef={...ref,dataSetId:decimalId,sha256:decimalFile.sha256};saved=await repo.saveModel(next,saved.revision);
   assert.equal((await query(base)).sums.p_amount,'0.3');
   await repo.withRecognitionTransaction(tx=>tx.execute(sql`insert into metaontoos_data.asset_settings(workspace_id,dataset_id,kind,sheet,name,description,status,revision,updated_by) values(${config.workspaceId},${decimalId},'table','CSV','test','','disabled',1,${config.operatorId})`));
   await assert.rejects(query(base),(e:any)=>e.code==='ASSET_DISABLED');
   await admin`delete from metaontoos_data.asset_settings where workspace_id=${config.workspaceId}`;
   (next.sources as any[])[0].entities[0].assetRef.workspaceId='foreign';saved=await repo.saveModel(next,saved.revision);
   await assert.rejects(query(base),(e:any)=>e.code==='DATA_INCOMPLETE');
   delete (next.sources as any[])[0].entities[0].assetRef.workspaceId;saved=await repo.saveModel(next,saved.revision);
   await admin`update metaontoos_ontology.recognition_data_sets set metadata=jsonb_set(metadata,'{tables,0,scope}','"saved-sample"') where workspace_id=${config.workspaceId} and id=${decimalId}`;
   await assert.rejects(query(base),(e:any)=>e.code==='DATA_INCOMPLETE');
   saved=await repo.saveModel({...saved.model,sources:model.sources},saved.revision);
  });
  await t.test('hidden fields, own scope and denied data read cannot filter or aggregate',async()=>{
   const shared=new SharedRepository(config),guarded=new OntologyRepository(config,async(tx,action,scope)=>{
    const [row]=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${scope.workspaceId} for share`) as unknown as {state:SharedState}[];
    assertSharedAccess(row.state,scope.principalId??scope.operatorId,'ontology',action);
   });
   try{
    let state=(await shared.load()).state;
    const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
    const actor=guarded.forActor({principalId:'reader',createdAt:new Date().toISOString()});
    for(const [recordScope,hiddenFields,effect] of [['all',['p_amount'],'allow'],['own',[],'allow'],['all',[],'deny'],['all',[],'allow']] as const){
     await command('role-save',{id:'reader',name:'reader',grants:[{resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]},{resourceId:'data',actions:['read'],recordScope,hiddenFields,effect}]});await command('role-publish',{id:'reader'});
     await command('member-save',{id:'reader',name:'reader',kind:'human',email:'query@example.test',roleIds:['reader'],delegateId:''});
     if(recordScope==='all'&&hiddenFields.length===0&&effect==='allow')assert.equal((await actor.queryObject({...base,filters})).sums.p_amount,'220001');
     else await assert.rejects(actor.queryObject({...base,filters}),(e:any)=>e.status===403);
    }
   }finally{await guarded.close();await shared.close();}
  });
  await t.test('actual HTTP account read-only role, data revocation and logout are authoritative',async()=>{
   const provider=await providerFixture(),bootstrapToken=randomUUID(),password='Query-Fixture-Password-729!';
   const kernelFile=process.env.METAONTOOS_ACCEPTANCE_KERNEL_CONFIG;
   const kernel=kernelFile?(JSON.parse(await readFile(kernelFile,'utf8')) as {ontologyKernel?:typeof config.ontologyKernel}).ontologyKernel:undefined;
   const accountConfig={...config,...(kernel?{ontologyKernel:kernel}:{}),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
   const shared=new SharedRepository(config);
   let accountApp:Awaited<ReturnType<typeof createApp>>|undefined,broker:any,brokerServer:ReturnType<typeof createServer>|undefined,cleanupGraph:(()=>Promise<void>)|undefined;
   try{
    let state=(await shared.load()).state;
    state=(await shared.command({revision:state.revision,action:'role-save',payload:{id:'reader',name:'reader',grants:[
     {resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]},
     {resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]},
    ]}})).state;
    state=(await shared.command({revision:state.revision,action:'role-publish',payload:{id:'reader'}})).state;
    await shared.command({revision:state.revision,action:'member-save',payload:{id:'reader',name:'reader',kind:'human',email:'query@example.test',roleIds:['reader'],delegateId:''}});
    accountApp=await createApp(accountConfig);const server=accountApp.getHttpAdapter().getInstance();
    const call=(url:string,payload:unknown,cookie?:string)=>server.inject({method:'POST',url,payload,headers:{authorization:`Bearer ${config.apiToken}`,origin:accountConfig.webOrigin,...(cookie?{cookie}:{})}} as any);
    const initialized=await call('/api/auth/initialize',{email:'admin@example.test',password,bootstrapToken});assert.equal(initialized.statusCode,200,initialized.body);const adminCookie=String(initialized.headers['set-cookie']).split(';')[0];
    const created=await call('/api/auth/accounts',{principalId:'reader',email:'query@example.test',password},adminCookie);assert.equal(created.statusCode,200,created.body);
    const logged=await call('/api/auth/login',{email:'query@example.test',password});assert.equal(logged.statusCode,200,logged.body);const cookie=String(logged.headers['set-cookie']).split(';')[0];
    const success=await call('/api/ontology/objects/query',{request:{...base,filters}},cookie);assert.equal(success.statusCode,200,success.body);assert.equal(success.json().sums.p_amount,'220001');
    const tools=new Map<string,any>();let exec:any;
    if(!kernel){
     t.diagnostic('typed object-query host requires an ontologyKernel configuration; the HTTP authorization checks below still run');
    }else{
     const typeId='ot-query-'+randomUUID().replaceAll('-','').slice(0,12),version='1';
     const definition={modelId:typeId,version,objectTypes:[{id:typeId,name:'订单',key:'orders',properties:[
      {id:'p_amount',kind:'number' as const,required:true,name:'金额',key:'amount'},
      {id:'p_region',kind:'string' as const,required:true,name:'区域',key:'region'},
     ]}],relationTypes:[]};
     const digest=canonicalDigest(definition),model={modelId:typeId,version,digest},store=new Neo4jKernelStore(kernel),graph=new Neo4jClient(kernel);
     cleanupGraph=async()=>{await graph.transaction(tx=>tx.query('MATCH (n) WHERE n.namespace=$namespace AND n.workspaceId=$workspaceId DETACH DELETE n',{namespace:kernel.namespace,workspaceId:config.workspaceId}));};
     await store.transaction(config.workspaceId,true,async tx=>{
      await tx.saveModel({definition,revision:1,status:'published',digest});await tx.setActiveModel(model);
      for(const [index,[amount,region]] of [[220001,'华东'],[100,'华东'],[50,'华东'],[700,'华南'],[30,'华东']].entries()){
       await tx.appendObject({objectId:'order-'+(index+1),revision:1,typeId,model,values:{p_amount:amount,p_region:region}});
      }
     });
     await accountApp.listen(0,'127.0.0.1');
     const [{registerMetaOntoOSCharts},{createBindings},{createRuntimeBroker},{requestAccountApi,sessionProjection}]=await Promise.all([
      import(new URL('../../integrations/dsh-workbench/src/metaontoos-chart-host.mjs',import.meta.url).href),
      import(new URL('../../integrations/dsh-workbench/src/recognition-native.mjs',import.meta.url).href),
      import(new URL('../../integrations/dsh-workbench/src/personal-runtime-broker.mjs',import.meta.url).href),
      import(new URL('../../integrations/dsh-workbench/src/account-auth-host.mjs',import.meta.url).href),
     ]);
     const session={},agent={id:'query-agent',session},ctx={agents:{get:()=>agent},sessions:{get:()=>session},effect:(run:()=>unknown)=>run(),tools:{register:(tool:any)=>tools.set(tool.name,tool)}};
     broker=createRuntimeBroker({config:{origin:await accountApp.getUrl(),token:config.apiToken},origin:accountConfig.webOrigin,workspaceId:config.workspaceId});
     const grant=await broker.resolve(cookie);brokerServer=createServer(broker.handler);await new Promise<void>(resolve=>brokerServer!.listen(0,'127.0.0.1',resolve));
     const nativeConfig={origin:'http://127.0.0.1:'+(brokerServer.address() as any).port,token:grant.owner.capability,authMode:'account',applicationTransport:'personal-broker'};
     // The broker owns the live login grant; it forwards only typed tool reads to the account app.
     const bindings=createBindings(ctx,nativeConfig,{verify:async(value:string)=>{const response=await requestAccountApi(nativeConfig,'/session',{cookie:value});if(response.status!==200)throw Object.assign(Error('binding denied'),{status:response.status});return sessionProjection(response.payload);}}),execution={agent,signal:new AbortController().signal};
     registerMetaOntoOSCharts(ctx,{config:nativeConfig,origin:accountConfig.webOrigin,bindings});await bindings.bind(agent.id,cookie);exec=execution;
     const toolResult=await tools.get('metaontoos_object_query').execute({objectId:typeId,mode:'published',pageSize:1,filters:[{propertyId:'p_region',op:'eq',value:'华东'}],aggregates:[{propertyId:'p_amount',op:'sum'}]},exec);
     assert.equal(toolResult.totalRows,5);assert.equal(toolResult.matchingCount,4);assert.equal(toolResult.sums.p_amount,'220181');assert.equal(toolResult.aggregates['sum:p_amount'],'220181');assert.equal(toolResult.rows.length,1);assert.equal(toolResult.rows[0].recordId,'order-1');
     assert.equal(toolResult.complete,true);assert.deepEqual(toolResult.evidence,{complete:true,totalRows:5,scannedRows:5,sources:[]});
    }
    assert.equal((await call('/api/ontology/drafts',{},cookie)).statusCode,403);
    state=(await shared.load()).state;
    state=(await shared.command({revision:state.revision,action:'role-save',payload:{id:'reader',name:'reader',grants:[{resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}]}})).state;
    await shared.command({revision:state.revision,action:'role-publish',payload:{id:'reader'}});
    assert.equal((await call('/api/ontology/objects/query',{request:base},cookie)).statusCode,403);
    if(kernel)await assert.rejects(tools.get('metaontoos_object_query').execute({objectId:base.objectId,mode:'published'},exec),(error:any)=>error.status===403);
    assert.equal((await call('/api/auth/logout',{},cookie)).statusCode,200);
    assert.equal((await call('/api/ontology/objects/query',{request:base},cookie)).statusCode,401);
    if(kernel)await assert.rejects(tools.get('metaontoos_object_query').execute({objectId:base.objectId,mode:'published'},exec),(error:any)=>error.status===401);
   }finally{
    await broker?.close();if(brokerServer){brokerServer.closeAllConnections();await new Promise<void>(resolve=>brokerServer!.close(()=>resolve()));}
    await accountApp?.close();await shared.close();await cleanupGraph?.();await provider.close();
   }
  });
 }finally{
  await app?.close();await repo.close();
  await admin.begin(async tx=>{
   for(const table of ['sessions','accounts'])await tx.unsafe('delete from metaontoos_identity.'+table+' where workspace_id=$1',[config.workspaceId]);
   for(const table of ['asset_settings'])await tx.unsafe('delete from metaontoos_data.'+table+' where workspace_id=$1',[config.workspaceId]);
   for(const table of ['recognition_adoptions','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[config.workspaceId]);
   await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;
   for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[config.workspaceId]);
   await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;
  });await admin.end();
 }
});
