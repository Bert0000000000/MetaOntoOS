import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type RequestListener} from 'node:http';
import type {AddressInfo} from 'node:net';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {DataIntegrationRepository} from '../src/data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from '../src/data/integration-service.ts';
import type {DataSourceOperation,DataHttpConfig} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

test('declared source operations invoke once per request id, retain bounded receipts and keep unknown results unknown',async()=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit disposable-workspace mutation opt-in is required.');
 const sourceConfig=await readConfig(),scope='test-source-operations-'+randomUUID(),admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
 const seen:{path:string;method:string;idempotency?:string}[]=[];
 let large=true;
 const handler:RequestListener=(req,res)=>{
  const path=new URL(req.url??'/','http://fixture').pathname;seen.push({path,method:req.method??'',idempotency:req.headers['idempotency-key'] as string|undefined});
  if(path==='/inventory'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,sku:new URL(req.url??'/','http://fixture').searchParams.get('sku')}));return;}
  if(path==='/drop'){req.socket.destroy();return;}
  if(path==='/large'){res.writeHead(200,{'content-type':'text/plain'});res.end('x'.repeat(2000));return;}
  if(path==='/redirect'){res.writeHead(302,{location:'/elsewhere','content-type':'application/json'});res.end('{}');return;}
  if(path==='/count'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,large}));return;}
  res.writeHead(404,{'content-type':'application/json'});res.end('{}');
 };
 const server=createServer(handler);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const config={...sourceConfig,workspaceId:scope,auth:undefined,dataNetwork:{allowedOrigins:[{origin,addresses:['127.0.0.1']}]}};
 const shared=new SharedRepository(config),ontology=new OntologyRepository(config),repo=new DataIntegrationRepository(config),runtime=new DataIntegrationRuntime(),service=new DataIntegrationServiceImpl(repo,runtime,config);
 const configFor=(url:string):DataHttpConfig=>({url,method:'GET',query:{},body:null,auth:{kind:'none'},recordsPath:'',keyPath:'',pagination:{kind:'none'}});
 const operations:DataSourceOperation[]=[
  {id:'op_query',name:'查询库存',method:'GET',path:'/inventory',input:{sku:{type:'string'},verbose:{type:'boolean',required:false}},idempotency:'requestId',maxResponseBytes:4096},
  {id:'op_drop',name:'断开响应',method:'GET',path:'/drop',idempotency:'none'},
  {id:'op_large',name:'超大响应',method:'GET',path:'/large',idempotency:'none',maxResponseBytes:1024},
  {id:'op_redirect',name:'重定向',method:'GET',path:'/redirect',idempotency:'none'},
 ];
 try{
  await shared.load();await ontology.load();
  const created=await repo.createSource({name:'受控源操作',description:'',status:'active',config:configFor(origin+'/ignored'),operations,requestId:randomUUID()});
  assert.equal(created.revision,0);assert.equal(created.operations?.length,4);assert.equal(created.operationSummary?.operations,4);assert.equal(created.operationSummary?.receipts,0);
  const id=randomUUID();
  const first=await service.invokeSourceOperation(created.id,'op_query',{revision:0,requestId:id,input:{sku:'A1'}});
  assert.equal(first.replayed,false);assert.equal(first.receipt.status,'succeeded');assert.equal(first.receipt.code,'DATA_OPERATION_SUCCEEDED');assert.equal(first.receipt.statusCode,200);assert.equal(first.receipt.idempotencyHeader,true);
  assert.equal(first.receipt.requestId,id);assert.equal(first.sourceRevision,2);
  assert.equal(seen.filter(item=>item.path==='/inventory').length,1);assert.equal(seen[0]!.idempotency,id);assert.equal(seen[0]!.method,'GET');
  const replay=await service.invokeSourceOperation(created.id,'op_query',{revision:0,requestId:id,input:{sku:'A1'}});
  assert.equal(replay.replayed,true);assert.equal(replay.receipt.requestId,id);assert.equal(seen.filter(item=>item.path==='/inventory').length,1,'replay never calls upstream again');
  await assert.rejects(service.invokeSourceOperation(created.id,'op_query',{revision:2,requestId:id,input:{sku:'B2'}}),{code:'DATA_SOURCE_OPERATION_REQUEST_CONFLICT'});
  const second=await service.invokeSourceOperation(created.id,'op_query',{revision:2,requestId:randomUUID(),input:{sku:'B2'}});
  assert.equal(second.replayed,false);assert.equal(second.sourceRevision,4);assert.equal(seen.filter(item=>item.path==='/inventory').length,2);
  await assert.rejects(service.invokeSourceOperation(created.id,'op_query',{revision:0,requestId:randomUUID(),input:{sku:'C3'}}),{code:'REVISION_CONFLICT'});
  const list=await service.sourceOperationReceipts(created.id,'op_query',{page:1,pageSize:10});
  assert.equal(list.total,2);assert.equal(list.items.length,2);assert.deepEqual(new Set(list.items.map(item=>item.requestId)),new Set([id,second.receipt.requestId]));
  assert.equal((await service.sourceOperationReceipt(created.id,'op_query',id)).status,'succeeded');

  const dropId=randomUUID(),dropped=await service.invokeSourceOperation(created.id,'op_drop',{revision:4,requestId:dropId});
  assert.equal(dropped.receipt.status,'unknown');assert.equal(dropped.receipt.code,'DATA_OPERATION_UNKNOWN_NETWORK');assert.equal(dropped.receipt.preview,'');
  const reconciled=await service.reconcileSourceOperation(created.id,'op_drop',{requestId:dropId});
  assert.equal(reconciled.reconciled,false);assert.equal(reconciled.reason,'UPSTREAM_RECONCILE_UNAVAILABLE');assert.equal(reconciled.receipt.status,'unknown');assert.match(reconciled.message,/未重试写操作/);
  const droppedReplay=await service.invokeSourceOperation(created.id,'op_drop',{revision:4,requestId:dropId});
  assert.equal(droppedReplay.replayed,true);assert.equal(seen.filter(item=>item.path==='/drop').length,1);

  const redirect=await service.invokeSourceOperation(created.id,'op_redirect',{revision:dropped.sourceRevision,requestId:randomUUID()});
  assert.equal(redirect.receipt.status,'failed');assert.equal(redirect.receipt.code,'DATA_OPERATION_REDIRECT');assert.equal(redirect.receipt.statusCode,302);assert.equal(seen.filter(item=>item.path==='/redirect').length,1);
  const oversized=await service.invokeSourceOperation(created.id,'op_large',{revision:redirect.sourceRevision,requestId:randomUUID()});
  assert.equal(oversized.receipt.status,'unknown');assert.equal(oversized.receipt.code,'DATA_OPERATION_RESPONSE_TOO_LARGE');assert.equal(oversized.receipt.responseTruncated,true);

  const blocked=await repo.createSource({name:'未获准目标',description:'',status:'active',config:configFor('http://127.0.0.1:1/x'),operations:[{id:'op_block',name:'未获准',method:'GET',path:'/x',idempotency:'none'}],requestId:randomUUID()});
  await assert.rejects(service.invokeSourceOperation(blocked.id,'op_block',{revision:blocked.revision,requestId:randomUUID()}),{code:'DATA_ORIGIN_NOT_APPROVED'});
  assert.equal((await service.sourceOperationReceipts(blocked.id,'op_block',{})).total,0,'a blocked destination leaves no pending receipt');

  const current=oversized.sourceRevision;
  const saved=await repo.saveSource(created.id,{name:'受控源操作（已改名）',description:'',status:'disabled',config:configFor(origin+'/ignored'),operations,revision:current});
  assert.equal(saved.operationSummary?.receipts??0,5,'a normal save preserves existing receipts');
  await assert.rejects(service.invokeSourceOperation(created.id,'op_query',{revision:saved.revision,requestId:randomUUID(),input:{sku:'D4'}}),{code:'DATA_INTEGRATION_DISABLED'});
  await assert.rejects(async()=>repo.saveSource(created.id,{name:'坏路径',description:'',status:'active',config:configFor(origin+'/ignored'),operations:[{id:'op_bad1',name:'坏路径',method:'GET',path:'/a?b=1',idempotency:'none'}],revision:saved.revision}),{code:'INVALID_DATA_SOURCE_OPERATIONS'});

  const counting=await repo.createSource({name:'回执容量',description:'',status:'active',config:configFor(origin+'/ignored'),operations:[{id:'op_count',name:'计数',method:'GET',path:'/count',idempotency:'none'}],requestId:randomUUID()});
  let revision=counting.revision;
  for(let index=0;index<21;index++){const result=await service.invokeSourceOperation(counting.id,'op_count',{revision,requestId:randomUUID()});revision=result.sourceRevision;}
  const bounded=await service.sourceOperationReceipts(counting.id,'op_count',{page:1,pageSize:20});
  assert.equal(bounded.total,20);assert.ok(bounded.evicted>=1);assert.equal(bounded.items.length,20);
 }finally{
  runtime.close();await shared.close();await ontology.close();await repo.close();
  await new Promise<void>(resolve=>{server.closeAllConnections();server.close(()=>resolve());});
  await admin.begin(async tx=>{
   await tx`delete from metaontoos_data.integration_run_rows where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.integration_runs where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.integration_datasets where workspace_id=${scope}`;
   await tx`delete from metaontoos_data.http_sources where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.draft_history where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.model_history where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.objects where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;
   await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;
   await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
   await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
  });
  await admin.end();
 }
});
