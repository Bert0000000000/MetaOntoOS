import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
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
test('published models and active pointers are read in one query each instead of per-model round trips',async()=>{
  const definitions=[
    {modelId:'a',version:'1',objectTypes:[],relationTypes:[]},
    {modelId:'b',version:'1',objectTypes:[],relationTypes:[]},
  ];
  const rows=definitions.map((definition,index)=>({revision:index+1,status:'published',digest:String(index+1).repeat(64),definition:JSON.stringify(definition),modelId:definition.modelId,version:definition.version}));
  const calls:string[]=[];
  const fakeFetch=async(input:any,init:any)=>{
    const url=String(input),method=init?.method??'GET';
    calls.push(method+' '+url.replace(/^.*\/db\/neo4j\/query\/v2/,''));
    if(url.endsWith('/tx')&&method==='POST')return Response.json({transaction:{id:'t1'}});
    if(url.endsWith('/tx/t1/commit'))return Response.json({bookmarks:['b1']});
    if(url.endsWith('/tx/t1')&&method==='POST'){
      const {statement}=JSON.parse(init.body);
      if(statement.includes('RETURN properties(r) AS r ORDER BY i.modelId,i.version')){
        return Response.json({data:{fields:['r'],values:rows.map(row=>[row])}});
      }
      if(statement.includes('MATCH (a:OntoKernelActiveModel')&&statement.includes('RETURN a.modelId AS modelId')){
        return Response.json({data:{fields:['modelId','version','digest'],values:rows.map(row=>[row.modelId,row.version,row.digest])}});
      }
    }
    throw new Error('Unexpected Neo4j request: '+method+' '+url+' '+String(init?.body??''));
  };
  const store=new Neo4jKernelStore({origin:'http://neo4j.test',username:'u',password:'p',namespace:'ns',fetch:fakeFetch as any});
  const result=await store.transaction('w',false,async tx=>{
    const records=await tx.listPublishedModels!();
    const active=await tx.listActiveModels!();
    return {records,active};
  });
  assert.deepEqual(result.records.map(record=>record.definition),definitions);
  assert.deepEqual(result.records.map(record=>record.digest),rows.map(row=>row.digest));
  assert.deepEqual(result.active,rows.map(row=>({modelId:row.modelId,version:row.version,digest:row.digest})));
  assert.equal(calls.filter(call=>call==='POST /tx/t1').length,2,'two catalog reads must cost two queries, not one query per model');
});
test('model directory pages read current revisions with the page instead of getModel per row',async()=>{
  const definitions=[
    {modelId:'a',version:'1',objectTypes:[],relationTypes:[]},
    {modelId:'b',version:'2',objectTypes:[],relationTypes:[]},
  ];
  const rows=definitions.map((definition,index)=>({revision:index+1,status:'published',digest:String(index+1).repeat(64),definition:JSON.stringify(definition),modelId:definition.modelId,version:definition.version}));
  const calls:string[]=[];
  const fakeFetch=async(input:any,init:any)=>{
    const url=String(input),method=init?.method??'GET';
    calls.push(method+' '+url.replace(/^.*\/db\/neo4j\/query\/v2/,''));
    if(url.endsWith('/tx')&&method==='POST')return Response.json({transaction:{id:'t1'}});
    if(url.endsWith('/tx/t1/commit'))return Response.json({bookmarks:['b1']});
    if(url.endsWith('/tx/t1')&&method==='POST'){
      const {statement}=JSON.parse(init.body);
      if(statement.includes('RETURN count(i) AS total'))return Response.json({data:{fields:['total'],values:[[rows.length]]}});
      if(statement.includes('RETURN i.modelId AS modelId,i.version AS version,properties(r) AS r ORDER BY modelId,version SKIP $offset LIMIT $limit')){
        return Response.json({data:{fields:['modelId','version','r'],values:rows.map(row=>[row.modelId,row.version,row])}});
      }
    }
    throw new Error('Unexpected Neo4j request: '+method+' '+url+' '+String(init?.body??''));
  };
  const store=new Neo4jKernelStore({origin:'http://neo4j.test',username:'u',password:'p',namespace:'ns',fetch:fakeFetch as any});
  const page=await store.transaction('w',false,tx=>tx.listModels!({offset:0,limit:50}));
  assert.equal(page.total,rows.length);
  assert.deepEqual(page.items.map(record=>record.definition),definitions);
  assert.deepEqual(page.items.map(record=>record.digest),rows.map(row=>row.digest));
  assert.equal(calls.filter(call=>call==='POST /tx/t1').length,2,'one page must cost a count query and one row query, not getModel per model');
});
