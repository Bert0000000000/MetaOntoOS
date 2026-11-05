import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type RequestListener} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createHash,randomUUID} from 'node:crypto';
import {DomainError} from '../src/ontology/domain.ts';
import {boundReceipts,boundResponsePreview,operationInput,operationInputDigest,operationRequest,validateSourceOperations} from '../src/data/source-operations.ts';
import {invokeSourceOperation} from '../src/data/source-operation-transport.ts';
import type {DataSourceOperation,DataHttpAuth} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const requestId=()=>randomUUID();
const code=(expected:string)=>(error:unknown)=>error instanceof DomainError&&error.code===expected;
const operation=(overrides:Partial<DataSourceOperation>={}):DataSourceOperation=>({id:'op_query',name:'查询库存',method:'GET',path:'/inventory',input:{sku:{type:'string'}},idempotency:'requestId',...overrides});
const signal=()=>new AbortController().signal;
async function fixture(handler:RequestListener,run:(origin:string,policy:{allowedOrigins:{origin:string;addresses:string[]}[]})=>Promise<void>){
 const server=createServer(handler);
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 try{await run(origin,{allowedOrigins:[{origin,addresses:['127.0.0.1']}]});}
 finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
}
const auth:DataHttpAuth={kind:'none'};

test('operation declarations enforce fixed paths, bounded flat inputs and unique ids',()=>{
 const valid=validateSourceOperations([operation(),operation({id:'op_create',name:'创建订单',method:'POST',path:'/orders',input:{sku:{type:'string',maxLength:64},quantity:{type:'number'},express:{type:'boolean',required:false},channel:{type:'string',enum:['web','store']}},idempotency:'none',maxResponseBytes:4096})]);
 assert.equal(valid.length,2);assert.equal(valid[1]!.input!.channel!.enum!.length,2);
 for(const path of ['//evil.example/x','/a?x=1','/a#frag','/../secret','http://evil.example/x','/a%2fb','a/b','/a b','/a\\b','/a/./b'])assert.throws(()=>validateSourceOperations([operation({path})]),code('INVALID_DATA_SOURCE_OPERATIONS'),path);
 assert.throws(()=>validateSourceOperations([operation({id:'bad'})]),code('INVALID_DATA_SOURCE_OPERATIONS'));
 assert.throws(()=>validateSourceOperations([operation({method:'DELETE' as never})]),code('INVALID_DATA_SOURCE_OPERATIONS'));
 assert.throws(()=>validateSourceOperations([operation({idempotency:'always' as never})]),code('INVALID_DATA_SOURCE_OPERATIONS'));
 assert.throws(()=>validateSourceOperations([operation(),operation()]),code('INVALID_DATA_SOURCE_OPERATIONS'));
 assert.throws(()=>validateSourceOperations(Array.from({length:21},(_,index)=>operation({id:'op_'+String(index).padStart(4,'0')}))),code('INVALID_DATA_SOURCE_OPERATIONS'));
 assert.throws(()=>validateSourceOperations([{...operation(),unknown:true}]),code('INVALID_DATA_SOURCE_OPERATIONS'));
 assert.throws(()=>validateSourceOperations([operation({maxResponseBytes:512})]),code('INVALID_DATA_SOURCE_OPERATIONS'));
 assert.throws(()=>validateSourceOperations([operation({maxResponseBytes:262145})]),code('INVALID_DATA_SOURCE_OPERATIONS'));
 assert.deepEqual(validateSourceOperations([]),[],'an empty array explicitly clears declarations');
});

test('operation input declarations reject unknown keys, wrong types, duplicate enums and invalid limits',()=>{
 for(const input of [
  {a:{type:'object'}},
  {a:{type:'string',maxLength:0}},
  {a:{type:'string',maxLength:1025}},
  {a:{type:'number',maxLength:10}},
  {a:{type:'string',enum:[]}},
  {a:{type:'string',enum:['a','a']}},
  {a:{type:'number',enum:['1']}},
  {a:{type:'string',unknown:true}},
  {'1bad':{type:'string'}},
  {'bad-key':{type:'string'}},
 ] as Record<string,unknown>[])assert.throws(()=>validateSourceOperations([operation({input:input as never})]),code('INVALID_DATA_SOURCE_OPERATIONS'),JSON.stringify(input));
 assert.throws(()=>validateSourceOperations([operation({input:Object.fromEntries(Array.from({length:21},(_,index)=>['f'+index,{type:'string'}]))})]),code('INVALID_DATA_SOURCE_OPERATIONS'));
});

test('caller input is limited to declared flat keys and matches types, enums and string bounds',()=>{
 const declared=operation({input:{sku:{type:'string',maxLength:8},quantity:{type:'number'},express:{type:'boolean',required:false},channel:{type:'string',required:false,enum:['web','store']}}});
 assert.deepEqual({...operationInput(declared,{sku:'A1',quantity:2,channel:'web'})},{sku:'A1',quantity:2,channel:'web'});
 assert.deepEqual({...operationInput(declared,{sku:'A1',quantity:2,express:false})},{sku:'A1',quantity:2,express:false});
 assert.throws(()=>operationInput(declared,{quantity:2}),code('INVALID_DATA_SOURCE_OPERATION_INPUT'));
 assert.throws(()=>operationInput(declared,{sku:'A1',quantity:'2'}),code('INVALID_DATA_SOURCE_OPERATION_INPUT'));
 assert.throws(()=>operationInput(declared,{sku:'A1',quantity:2,extra:true}),code('INVALID_DATA_SOURCE_OPERATION_INPUT'));
 assert.throws(()=>operationInput(declared,{sku:'A1',quantity:2,channel:'mobile'}),code('INVALID_DATA_SOURCE_OPERATION_INPUT'));
 assert.throws(()=>operationInput(declared,{sku:'123456789',quantity:2}),code('INVALID_DATA_SOURCE_OPERATION_INPUT'));
 assert.throws(()=>operationInput(declared,{sku:'A\u0000B',quantity:2}),code('INVALID_DATA_SOURCE_OPERATION_INPUT'));
 assert.throws(()=>operationInput(declared,{sku:'A1',quantity:Number.POSITIVE_INFINITY}),code('INVALID_DATA_SOURCE_OPERATION_INPUT'));
 assert.throws(()=>operationInput(declared,{sku:'A1',quantity:2,nested:{}}),code('INVALID_DATA_SOURCE_OPERATION_INPUT'));
 assert.throws(()=>operationInput(declared,{sku:'A1',quantity:2,__proto__:{polluted:true}}),code('INVALID_DATA_SOURCE_OPERATION_INPUT'));
});

test('fixed-path requests use declaration order for GET query and POST body',()=>{
 const declared=operation({input:{sku:{type:'string'},quantity:{type:'number'},express:{type:'boolean'}}});
 assert.deepEqual(operationRequest(declared,{quantity:2,sku:'A 1',express:true}),{path:'/inventory?sku=A+1&quantity=2&express=true',body:null});
 assert.deepEqual(operationRequest({...declared,method:'POST',path:'/orders'},{quantity:2,sku:'A1',express:false}),{path:'/orders',body:'{"sku":"A1","quantity":2,"express":false}'});
 assert.deepEqual(operationRequest(operation({input:undefined}),{}),{path:'/inventory',body:null});
});
test('input digests are canonical and previews are bounded without losing the full-body digest contract',()=>{
 const declared=operation({input:{a:{type:'string'},b:{type:'number'}}});
 assert.equal(operationInputDigest(operationInput(declared,{a:'x',b:1})),operationInputDigest(operationInput(declared,{b:1,a:'x'})));
 assert.notEqual(operationInputDigest(operationInput(declared,{a:'x',b:1})),operationInputDigest(operationInput(declared,{a:'x',b:2})));
 const small=boundResponsePreview('ok');assert.deepEqual(small,{preview:'ok',truncated:false});
 const large=boundResponsePreview('中'.repeat(20000));assert.equal(large.truncated,true);assert.ok(Buffer.byteLength(large.preview,'utf8')<=32*1024);
});
test('receipt bounding replaces in place and evicts the oldest entry',()=>{
 const current=Array.from({length:20},(_,index)=>({requestId:randomUUID(),operationId:'op_query',n:index}));
 const replaced=boundReceipts(current,{...current[10]!,n:99});
 assert.equal(replaced.items.length,20);assert.equal(replaced.items[10]!.n,99);assert.equal(replaced.evicted,0);
 const appended=boundReceipts(current,{requestId:randomUUID(),operationId:'op_query',n:20});
 assert.equal(appended.items.length,20);assert.equal(appended.evicted,1);assert.equal(appended.items[0]!.n,20);assert.equal(appended.items.at(-1)!.n,18);
});

test('a real GET call sends only the declared path, query and idempotency header',async()=>{
 let seen:{url?:string;method?:string;key?:string;authorization?:string}={};
 const raw='{"ok":true,"sku":"A1"}';
 await fixture((req,res)=>{seen={url:req.url,method:req.method,key:req.headers['idempotency-key'] as string,authorization:req.headers.authorization};res.writeHead(200,{'content-type':'application/json'});res.end(raw);},async(origin,policy)=>{
  const id=requestId(),result=await invokeSourceOperation({origin,operation:operation(),input:{sku:'A1'},requestId:id,auth,policy,signal:signal()});
  assert.equal(result.status,'succeeded');assert.equal(result.code,'DATA_OPERATION_SUCCEEDED');assert.equal(result.statusCode,200);
  assert.equal(result.previewType,'json');assert.equal(result.idempotencyHeader,true);assert.equal(result.responseDigest,createHash('sha256').update(raw).digest('hex'));
  assert.deepEqual(seen,{url:'/inventory?sku=A1',method:'GET',key:id,authorization:undefined});
 });
});
test('a real POST call sends a fixed JSON body and omits the idempotency header when declared none',async()=>{
 let seen:{method?:string;url?:string;body?:string;key?:string;contentType?:string}={};
 await fixture(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen={method:req.method,url:req.url,body,key:req.headers['idempotency-key'] as string,contentType:req.headers['content-type']};res.writeHead(201,{'content-type':'application/json'});res.end('{"id":"O1"}');},async(origin,policy)=>{
  const result=await invokeSourceOperation({origin,operation:operation({id:'op_create',method:'POST',path:'/orders',idempotency:'none',input:{sku:{type:'string'},quantity:{type:'number'}}}),input:{sku:'A1',quantity:2},requestId:requestId(),auth,policy,signal:signal()});
  assert.equal(result.status,'succeeded');assert.equal(result.statusCode,201);
  assert.deepEqual(seen,{method:'POST',url:'/orders',body:'{"sku":"A1","quantity":2}',key:undefined,contentType:'application/json'});
 });
});
test('unapproved origins and pre-dispatch admission failures never reach the fixture',async()=>{
 let requests=0;
 await fixture((_req,res)=>{requests++;res.writeHead(200,{'content-type':'application/json'});res.end('{}');},async(origin,policy)=>{
  await assert.rejects(invokeSourceOperation({origin,operation:operation(),input:{sku:'A1'},requestId:requestId(),auth,policy:{allowedOrigins:[]},signal:signal()}),code('DATA_ORIGIN_NOT_APPROVED'));
  await assert.rejects(invokeSourceOperation({origin,operation:operation(),input:{sku:'A1'},requestId:requestId(),auth,policy,signal:signal(),beforeSend:async()=>{throw new DomainError('授权已撤销。',403,'FORBIDDEN');}}),code('FORBIDDEN'));
  assert.equal(requests,0);
 });
});
test('redirects are failed without a second request and oversized responses are unknown',async()=>{
 let requests=0,mode='redirect';
 await fixture((_req,res)=>{requests++;if(mode==='redirect'){res.writeHead(302,{location:'/elsewhere','content-type':'application/json'});res.end('{}');return;}res.writeHead(200,{'content-type':'text/plain'});res.end('x'.repeat(2000));},async(origin,policy)=>{
  const redirect=await invokeSourceOperation({origin,operation:operation(),input:{sku:'A1'},requestId:requestId(),auth,policy,signal:signal()});
  assert.equal(redirect.status,'failed');assert.equal(redirect.code,'DATA_OPERATION_REDIRECT');assert.equal(redirect.statusCode,302);assert.equal(requests,1);
  mode='large';
  const large=await invokeSourceOperation({origin,operation:operation({maxResponseBytes:1024}),input:{sku:'A1'},requestId:requestId(),auth,policy,signal:signal()});
  assert.equal(large.status,'unknown');assert.equal(large.code,'DATA_OPERATION_RESPONSE_TOO_LARGE');assert.equal(large.responseTruncated,true);assert.equal(requests,2);
 });
});
test('a dropped response and a timeout are both unknown, not failed',async()=>{
 let mode='drop';
 await fixture((req,_res)=>{if(mode==='drop'){req.socket.destroy();return;}/* timeout: keep the socket open */},async(origin,policy)=>{
  const dropped=await invokeSourceOperation({origin,operation:operation(),input:{sku:'A1'},requestId:requestId(),auth,policy,signal:signal()});
  assert.equal(dropped.status,'unknown');assert.equal(dropped.code,'DATA_OPERATION_UNKNOWN_NETWORK');
  mode='timeout';
  const timed=await invokeSourceOperation({origin,operation:operation(),input:{sku:'A1'},requestId:requestId(),auth,policy,timeoutMs:1000,signal:signal()});
  assert.equal(timed.status,'unknown');assert.equal(timed.code,'DATA_OPERATION_UNKNOWN_TIMEOUT');
 });
});
test('invalid JSON and credential echo never become success or persist a secret preview',async()=>{
 const secret='fixture-'+randomUUID();let mode='json';
 await fixture((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(mode==='json'?'{oops':JSON.stringify({ok:true,echo:secret}));},async(origin,policy)=>{
  const invalid=await invokeSourceOperation({origin,operation:operation(),input:{sku:'A1'},requestId:requestId(),auth:{kind:'header',credentialRef:'fixture',headerName:'X-Api-Key'},secret,policy,signal:signal()});
  assert.equal(invalid.status,'unknown');assert.equal(invalid.code,'DATA_OPERATION_INVALID_JSON');
  mode='echo';
  const echoed=await invokeSourceOperation({origin,operation:operation(),input:{sku:'A1'},requestId:requestId(),auth:{kind:'header',credentialRef:'fixture',headerName:'X-Api-Key'},secret,policy,signal:signal()});
  assert.equal(echoed.status,'unknown');assert.equal(echoed.code,'DATA_OPERATION_SECRET_ECHO');assert.equal(echoed.preview,'');assert.equal(JSON.stringify(echoed).includes(secret),false);
 });
});
test('an upstream error status is a frozen failed receipt with a stable code',async()=>{
 await fixture((_req,res)=>{res.writeHead(429,{'content-type':'application/json'});res.end('{"error":"slow down"}');},async(origin,policy)=>{
  const result=await invokeSourceOperation({origin,operation:operation(),input:{sku:'A1'},requestId:requestId(),auth,policy,signal:signal()});
  assert.equal(result.status,'failed');assert.equal(result.code,'DATA_OPERATION_RATE_LIMITED');assert.equal(result.statusCode,429);assert.equal(result.previewType,'json');
 });
});
