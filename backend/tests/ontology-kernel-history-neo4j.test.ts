import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';

/**
 * The history browse is a store-level query. A real graph is opt-in via
 * METAONTOOS_NEO4J_ORIGIN (see ontology-kernel-neo4j-conformance.test.ts); this suite pins the
 * adapter contract with an injected transport: newest-first, bounded, parameterised and strict
 * about malformed rows.
 */
type Call={url:string;body:any};
function fakeTransport(rows:unknown[][],calls:Call[]){
  return (async (url:any,init?:any)=>{
    calls.push({url:String(url),body:init?.body===undefined?undefined:JSON.parse(String(init.body))});
    const path=new URL(String(url)).pathname;
    if(path==='/db/neo4j/query/v2/tx')return new Response(JSON.stringify({transaction:{id:'t1'}}),{status:200,headers:{'Content-Type':'application/json'}});
    if(path==='/db/neo4j/query/v2/tx/t1')return new Response(JSON.stringify({data:{fields:['revision'],values:rows}}),{status:200,headers:{'Content-Type':'application/json'}});
    if(path==='/db/neo4j/query/v2/tx/t1/commit')return new Response(JSON.stringify({bookmarks:['b1']}),{status:200,headers:{'Content-Type':'application/json'}});
    return new Response(JSON.stringify({errors:[{message:'unexpected'}]}),{status:404,headers:{'Content-Type':'application/json'}});
  }) as typeof fetch;
}
test('object history is newest-first, bounded by the caller and fully parameterised',async()=>{
  const calls:Call[]=[];
  const store=new Neo4jKernelStore({origin:'http://neo4j.test',username:'u',password:'p',namespace:'ns',fetch:fakeTransport([[3],[2],[1]],calls)});
  const ids=await store.transaction('w',false,tx=>tx.objectRevisionIds!('object-1',20));
  assert.deepEqual(ids,[3,2,1]);
  const query=calls.find(call=>call.url.endsWith('/tx/t1')&&String(call.body?.statement).includes('HAS_REVISION'))!;
  assert.ok(query,'history query must reach the store');
  assert.match(String(query.body.statement),/ORDER BY r\.revision DESC LIMIT \$limit/);
  assert.equal(query.body.parameters.limit,20);
  assert.equal(query.body.parameters.namespace,'ns');
  assert.equal(query.body.parameters.workspaceId,'w');
  assert.equal(query.body.parameters.key,JSON.stringify(['ns','w','object','object-1']));
  assert.equal(String(query.body.statement).includes('object-1'),false,'identity must not be interpolated');
});
test('history limits outside 1..50 are rejected before the history query is sent',async()=>{
  const calls:Call[]=[];
  const store=new Neo4jKernelStore({origin:'http://neo4j.test',username:'u',password:'p',namespace:'ns',fetch:fakeTransport([[1]],calls)});
  for(const limit of [0,-1,51,1.5,Number.MAX_SAFE_INTEGER])await assert.rejects(store.transaction('w',false,tx=>tx.objectRevisionIds!('object-1',limit as number)),{code:'INVALID_REQUEST'},String(limit));
  assert.equal(calls.some(call=>String(call.body?.statement).includes('HAS_REVISION')),false);
});
test('a malformed revision row fails the read instead of fabricating history',async()=>{
  const store=new Neo4jKernelStore({origin:'http://neo4j.test',username:'u',password:'p',namespace:'ns',fetch:fakeTransport([[2],[0]],[])});
  await assert.rejects(store.transaction('w',false,tx=>tx.objectRevisionIds!('object-1',20)),{code:'STORE_PROTOCOL_FAILED'});
});
