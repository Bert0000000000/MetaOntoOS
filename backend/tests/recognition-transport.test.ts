import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRecognitionAnalyzer} from '../src/recognition/transport.ts';
import {RecognitionServiceImpl} from '../src/recognition/service.ts';
test('private bridge uses fixed route, scoped bearer, bounded actual result and cancellation',async t=>{
 let seen:any;const server=createServer(async(req,res)=>{seen={url:req.url,headers:req.headers};for await(const _ of req){}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({candidates:[],questions:[],execution:{provider:'configured',model:'actual',runId:'durable'}}));});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const origin=`http://127.0.0.1:${(server.address() as any).port}`,analyzer=createRecognitionAnalyzer({origin,token:'service-token-'.repeat(4)});
 const result=await analyzer({id:'test',files:[]} as any,{revision:1} as any,new AbortController().signal);assert.equal(result.execution.model,'actual');assert.equal(seen.url,'/metaontoos-platform/recognition-inference');assert.equal(seen.headers.cookie,undefined);assert.equal(seen.headers.origin,undefined);
 const cancel=new AbortController();cancel.abort();await assert.rejects(analyzer({} as any,{} as any,cancel.signal));
 assert.throws(()=>createRecognitionAnalyzer({origin:'https://example.com',token:'a'.repeat(40)}));
});

test('account inference carries only the initiating verified session to the private gateway',async t=>{
 let seen:any;const server=createServer(async(req,res)=>{seen=req.headers;for await(const _ of req){}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({candidates:[],questions:[],execution:{provider:'personal',model:'own',runId:'persisted'}}));});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const analyzer=createRecognitionAnalyzer({origin:`http://127.0.0.1:${(server.address() as any).port}`,token:'service-token-'.repeat(4)},{cookie:'metaontoos_session=initiating-session',accountId:'initiating-account'});
 await analyzer({id:'test',files:[]} as any,{revision:1} as any,new AbortController().signal);
 assert.equal(seen.cookie,'metaontoos_session=initiating-session');assert.equal(seen['x-metaontoos-account-match'],'initiating-account');assert.equal(seen.origin,undefined);
});

test('a truncated provider turn persists an explicit safe error rather than a connection failure',async t=>{
 const server=createServer(async(req,res)=>{for await(const _ of req){}res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({code:'INFERENCE_MAX_TOKENS',message:'provider-private-detail'}));});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const task={id:'task',revision:1,status:'running',files:[],runs:[]},snapshot={revision:0,model:{}};
 const repo={begin:async()=>({task,snapshot,runId:'run'}),settle:async(_id:string,_run:string,_result:unknown,error:unknown)=>({...task,status:'failed',error})};
 const service=new RecognitionServiceImpl(repo as any,createRecognitionAnalyzer({origin:`http://127.0.0.1:${(server.address() as any).port}`,token:'service-token-'.repeat(4)}));
 const result=await service.analyze('task',{revision:1});assert.equal(result.error?.code,'INFERENCE_MAX_TOKENS');assert.match(result.error!.message,/输出.*上限/);assert.equal(JSON.stringify(result).includes('provider-private-detail'),false);
});
