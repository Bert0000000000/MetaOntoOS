import test from 'node:test';
import assert from 'node:assert/strict';
import { query, probe, expectUniqueConstraintFailure, verifyObjectPage, verifyRestoredGraph } from './neo4j.mjs';

test('restore namespace occupancy is rejected before any mutation',async()=>{
  const original=globalThis.fetch;const statements=[];
  globalThis.fetch=async(_url,options)=>{statements.push(JSON.parse(options.body).statement);return{ok:true,json:async()=>({data:{values:[[statements.length===1?0:1]]}})};};
  try{await assert.rejects(probe({origin:'http://127.0.0.1:56642',username:'x',password:'p',runId:'occupied-restore',fixture:{}}),/restore namespace already exists/);assert.equal(statements.length,2);assert(statements.every(s=>s.startsWith('MATCH ')));}finally{globalThis.fetch=original;}
});

test('graph fidelity checks labels, all properties and endpoints after run normalization',()=>{
  const sample={runId:'run',restoreId:'run-restore',nodes:[['a',['G0A'],{run:'run',value:1}],['b',['G0A'],{run:'run',value:2}]],edges:[['a','EDGE',{run:'run',quantity:7},'b']],restoredNodes:[[0,['G0A'],{run:'run-restore',value:1,g0ExportIndex:0}],[1,['G0A'],{run:'run-restore',value:2,g0ExportIndex:1}]],restoredEdges:[[0,'EDGE',{run:'run-restore',quantity:7},1]]};
  verifyRestoredGraph(sample);
  for(const mutate of [s=>s.restoredNodes[0][1].push('WrongLabel'),s=>s.restoredNodes[0][2].value=9,s=>s.restoredEdges[0][2].quantity=8,s=>s.restoredEdges[0][3]=0]){const changed=structuredClone(sample);mutate(changed);assert.throws(()=>verifyRestoredGraph(changed),/property fidelity mismatch/);}
});

test('unique violation evidence accepts only the explicit constraint code',async()=>{
  const error=code=>Object.assign(new Error('query failed'),{neo4jCodes:[code]});
  assert.equal(await expectUniqueConstraintFailure(async()=>{throw error('Neo.ClientError.Schema.ConstraintValidationFailed');}),true);
  for(const unexpected of [new Error('network disconnected'),new Error('cleanup failed'),error('Neo.ClientError.Statement.SyntaxError'),Object.assign(new Error('mixed errors'),{neo4jCodes:['Neo.ClientError.Schema.ConstraintValidationFailed','Neo.ClientError.Statement.SyntaxError']})])await assert.rejects(expectUniqueConstraintFailure(async()=>{throw unexpected;}),e=>e===unexpected);
  await assert.rejects(expectUniqueConstraintFailure(async()=>[]),/Duplicate identity accepted/);
});

test('object page compares names and values as well as identity and order',()=>{
  const expected=[{key:'k1',name:'Material',value:1001}];
  verifyObjectPage([['k1','Material',1001]],expected);
  for(const rows of [[['k1','wrong',1001]],[['k1','Material',0]],[['wrong','Material',1001]],[]])assert.throws(()=>verifyObjectPage(rows,expected),/property pagination oracle mismatch/);
});

test('probe refuses remote, production ports and ambiguous targets before network writes',async()=>{
  const original=globalThis.fetch;let requests=0;
  globalThis.fetch=async()=>{requests++;throw new Error('Network must not be reached');};
  try{
    for(const origin of ['http://127.0.0.1:7474','http://localhost:56542','https://localhost:56642','http://example.com:56642','http://127.0.0.1:56642/db','http://127.0.0.1:56642/?x=1','http://127.0.0.1:56642/#fragment','http://user:pass@127.0.0.1:56642']){
      await assert.rejects(probe({origin,username:'neo4j',password:'test',runId:'test',fixture:{}}),/dedicated Neo4j target/);
    }
    assert.equal(requests,0);
  }finally{globalThis.fetch=original;}
});

test('dedicated origins reach namespace check and refuse an already occupied run',async()=>{
  const original=globalThis.fetch;let requests=0;
  globalThis.fetch=async()=>{requests++;return{ok:true,status:202,json:async()=>({data:{values:[[1]]}})};};
  try{
    for(const origin of ['http://127.0.0.1:56642','http://localhost:56642'])await assert.rejects(probe({origin,username:'neo4j',password:'test',runId:'occupied',fixture:{}}),/namespace already exists/);
    assert.equal(requests,2);
  }finally{globalThis.fetch=original;}
});

test('Neo4j rejects body errors despite accepted HTTP status and excludes server messages',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,status:202,json:async()=>({errors:[{code:'Neo.ClientError.Statement.SyntaxError',message:'secret must never appear'}]})});
  try {await assert.rejects(query({origin:'http://127.0.0.1',username:'test',password:'secret'},'bad'),e=>e.message.includes('SyntaxError')&&!e.message.includes('secret'));}finally{globalThis.fetch=original;}
});

test('Neo4j query reads committed values',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,status:202,json:async()=>({data:{values:[[1]]}})});
  try{assert.deepEqual(await query({origin:'http://127.0.0.1',username:'test',password:'secret'},'RETURN 1'),[[1]]);}finally{globalThis.fetch=original;}
});
