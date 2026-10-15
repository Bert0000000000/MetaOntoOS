import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRecognitionAnalyzer} from '../src/recognition/transport.ts';
test('private bridge uses fixed route, scoped bearer, bounded actual result and cancellation',async t=>{
 let seen:any;const server=createServer(async(req,res)=>{seen={url:req.url,headers:req.headers};for await(const _ of req){}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({candidates:[],questions:[],execution:{provider:'configured',model:'actual',runId:'durable'}}));});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const origin=`http://127.0.0.1:${(server.address() as any).port}`,analyzer=createRecognitionAnalyzer({origin,token:'service-token-'.repeat(4)});
 const result=await analyzer({id:'test',files:[]} as any,{revision:1} as any,new AbortController().signal);assert.equal(result.execution.model,'actual');assert.equal(seen.url,'/metaontoos-platform/recognition-inference');assert.equal(seen.headers.cookie,undefined);assert.equal(seen.headers.origin,undefined);
 const cancel=new AbortController();cancel.abort();await assert.rejects(analyzer({} as any,{} as any,cancel.signal));
 assert.throws(()=>createRecognitionAnalyzer({origin:'https://example.com',token:'a'.repeat(40)}));
});
