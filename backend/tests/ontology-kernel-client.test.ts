import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import {StoreOutcomeUnknown} from '../src/ontology-kernel/contracts.ts';

function fixture(responses:Array<object|Error>){
  const calls:Array<{url:string;method:string}>=[];
  const fetcher=(async(url:any,init:any)=>{calls.push({url:String(url),method:init.method});const item=responses.shift();if(item instanceof Error)throw item;return new Response(JSON.stringify(item),{status:202});}) as typeof fetch;
  return {client:new Neo4jClient({origin:'http://localhost:7474',username:'user',password:'secret',fetch:fetcher}),calls};
}
test('202 with body errors is a sanitized failure and rolls back',async()=>{
  const {client,calls}=fixture([{transaction:{id:'a'}},{errors:[{code:'Neo.ClientError.Statement.SyntaxError',message:'secret raw query'}]},{}]);
  await assert.rejects(client.transaction(async tx=>tx.query('bad')),(e:any)=>e.code==='STORE_QUERY_FAILED'&&!e.message.includes('secret'));
  assert.equal(calls.at(-1)?.method,'DELETE');
});
test('commit transport loss is unknown and never sends rollback or retries',async()=>{
  const {client,calls}=fixture([{transaction:{id:'a'}},{data:{fields:['n'],values:[[1]]}},new Error('lost')]);
  await assert.rejects(client.transaction(async tx=>tx.query('RETURN 1 AS n')),StoreOutcomeUnknown);
  assert.equal(calls.length,3);assert.ok(calls.at(-1)?.url.endsWith('/a/commit'));
});
test('callback errors retain their identity even when rollback also fails',async()=>{
  const {client,calls}=fixture([{transaction:{id:'a'}},new Error('rollback lost')]);const error=new Error('domain rejection');
  await assert.rejects(client.transaction(async()=>{throw error;}),e=>e===error);
  assert.equal(calls.at(-1)?.method,'DELETE');
});
test('commit body errors are definite errors rather than successful receipt',async()=>{
  const {client}=fixture([{transaction:{id:'a'}},{errors:[{code:'Neo.ClientError.Transaction.TransactionTimedOut'}]}]);
  await assert.rejects(client.transaction(async()=>42),{code:'STORE_QUERY_FAILED'});
});
test('commit HTTP gateway failure and success without commit proof remain unknown',async()=>{
  const client=new Neo4jClient({origin:'http://localhost:7474',username:'user',password:'secret',fetch:(async(url:any)=>new Response(JSON.stringify(String(url).endsWith('/commit')?{error:'gateway'}:{transaction:{id:'a'}}),{status:String(url).endsWith('/commit')?502:202})) as typeof fetch});
  await assert.rejects(client.transaction(async()=>42),StoreOutcomeUnknown);
  const {client:empty}=fixture([{transaction:{id:'a'}},{}]);
  await assert.rejects(empty.transaction(async()=>42),StoreOutcomeUnknown);
});
test('successful explicit transaction uses the documented paths and returns decoded rows',async()=>{
  const {client,calls}=fixture([{transaction:{id:'x/y'}},{data:{fields:['n'],values:[[42]]}},{bookmarks:['committed']}]);
  assert.deepEqual(await client.transaction(tx=>tx.query('RETURN 42 AS n')),[{n:42}]);
  assert.ok(calls[1].url.endsWith('/tx/x%2Fy'));assert.ok(calls[2].url.endsWith('/tx/x%2Fy/commit'));
});
test('malformed query success is a protocol failure rather than an empty result',async()=>{
  const {client,calls}=fixture([{transaction:{id:'a'}},{},{}]);
  await assert.rejects(client.transaction(tx=>tx.query('RETURN 1')),{code:'STORE_PROTOCOL_FAILED'});
  assert.equal(calls.at(-1)?.method,'DELETE');
});
